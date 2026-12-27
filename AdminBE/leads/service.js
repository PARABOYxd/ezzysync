const repository = require('./repository');
const whatsapp = require('./whatsapp');
const ai = require('./ai');
const { normalizePhone, phoneKey } = require('./phone');

/** The leads inbox: who wrote, what the AI suggests, and what we send. */

const PAGE_SIZE = 30;
const MESSAGES_SHOWN = 300;
const MAX_TEXT = 4000;
/** People often send three short messages in a row; the AI waits and answers them together. */
const DRAFT_DELAY_MS = Number(process.env.LEADS_DRAFT_DELAY_MS) || 6000;
/** Protects the Gemini bill if somebody floods the number. */
const MAX_AUTO_DRAFTS_PER_DAY = 300;
/** Writing first to many strangers is what gets a WhatsApp number banned. */
const MAX_FIRST_CONTACTS_PER_DAY = 20;
const MIN_SEND_GAP_MS = Number(process.env.LEADS_SEND_GAP_MS) || 1500;
const SYNC_EVERY_MS = 60 * 1000;

const EDITABLE_STATUS = ['new', 'talking', 'demo', 'customer', 'closed', 'ignored'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class LeadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function mustGetLead(id) {
  const lead = UUID.test(id) ? await repository.getLead(id) : null;
  if (!lead) throw new LeadError('This lead was not found.', 404);
  return lead;
}

// ------------------------------------------------------------------- reading

let lastSync = 0;
/** New walkthrough forms become leads. Runs when the inbox is opened, at most once a minute unless forced. */
async function syncRequests(force = false) {
  if (!force && Date.now() - lastSync < SYNC_EVERY_MS) return;
  lastSync = Date.now();
  await repository.syncRequests();
}

const toLead = (l) => ({
  id: l.id, name: l.name, agencyName: l.agency_name, phone: l.phone, email: l.email, city: l.city, source: l.source, status: l.status,
  notes: l.notes, unread: l.unread, lastMessage: l.last_message, lastDirection: l.last_direction, lastMessageAt: l.last_message_at,
  aiDraft: l.ai_draft, aiNote: l.ai_note, needsHuman: l.needs_human, createdAt: l.created_at,
});

async function list(q) {
  await syncRequests();
  const filter = typeof q.filter === 'string' && Object.hasOwn(repository.FILTERS, q.filter) ? q.filter : 'open';
  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 100) : '';
  const page = Math.min(10000, Math.max(1, Number.parseInt(q.page, 10) || 1));
  const [{ rows, total }, counts] = await Promise.all([
    repository.listLeads({ filter, search, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    repository.countLeads(),
  ]);
  return { leads: rows.map(toLead), counts, pagination: { page, limit: PAGE_SIZE, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) } };
}

async function summary() {
  await syncRequests();
  const counts = await repository.countLeads();
  return { counts, whatsapp: whatsapp.getState().status };
}

async function get(id) {
  const lead = await mustGetLead(id);
  const [messages, request, account] = await Promise.all([
    repository.listMessages(id, MESSAGES_SHOWN),
    repository.getRequest(id),
    repository.getAccount(lead),
  ]);
  return {
    lead: toLead(lead),
    messages: messages.map((m) => ({ id: m.id, direction: m.direction, sentFrom: m.sent_from, text: m.text, aiWritten: m.ai_written, status: m.status, at: m.created_at })),
    request: request && {
      id: request.id, status: request.status, createdAt: request.created_at, speciality: request.travel_speciality,
      website: request.website_link || request.website_or_instagram || '', instagram: request.instagram_link || '',
    },
    account: account && { id: account.id, name: account.name, planId: account.plan_id },
    drafting: drafting.has(id) || draftTimers.has(id),
    aiReady: ai.isConfigured(),
  };
}

async function markRead(id) {
  await mustGetLead(id);
  await repository.updateLead(id, { unread: 0 });
}

const TEXT_FIELDS = { name: ['name', 120], agencyName: ['agency_name', 160], city: ['city', 80], notes: ['notes', 4000] };

async function update(id, body) {
  const lead = await mustGetLead(id);
  const changes = {};
  for (const [field, [column, max]] of Object.entries(TEXT_FIELDS)) {
    if (body?.[field] === undefined) continue;
    if (typeof body[field] !== 'string') throw new LeadError('Details must be text.');
    changes[column] = body[field].trim().slice(0, max);
  }
  if (body?.status !== undefined) {
    if (!EDITABLE_STATUS.includes(body.status)) throw new LeadError('Choose a status from the list.');
    changes.status = body.status;
    if (['closed', 'ignored'].includes(body.status)) Object.assign(changes, { needs_human: false, ai_draft: '', ai_note: '', unread: 0 });
  }
  if (body?.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (!phone) throw new LeadError('Enter a full phone number with country code.');
    if (phone !== lead.phone) {
      const other = await repository.findLead({ phone });
      if (other && other.id !== id) throw new LeadError(`This number already belongs to ${other.name || other.agency_name || 'another lead'}.`);
      // The old WhatsApp address belonged to the old number.
      Object.assign(changes, { phone, phone_key: phoneKey(phone), wa_jid: null });
    }
  }
  await repository.updateLead(id, changes);
  if (changes.status) cancelDraft(id);
  return get(id);
}

// ----------------------------------------------------------------- receiving

async function receive({ phone, jid, fromMe, name, text, waMessageId, at }) {
  let lead = await repository.findLead({ phone, jid });
  if (!lead) {
    // A message we sent from the phone does not make a stranger a lead.
    if (fromMe) return;
    const { skip_saved_contacts: skipSaved } = await repository.getSession();
    // Friends and family: nothing about them is stored or shown to the AI.
    if (skipSaved && await repository.isSavedContact(phone)) return;
    // The form may be newer than the last sync.
    await syncRequests(true);
    lead = (await repository.findLead({ phone, jid })) || (await repository.createWhatsappLead({ phone, jid, name }));
  }
  if (lead.status === 'ignored') return;

  const direction = fromMe ? 'outbound' : 'inbound';
  const isNew = await repository.saveMessage({
    leadId: lead.id, direction, sentFrom: fromMe ? 'phone' : 'lead', text, status: fromMe ? 'sent' : 'received', waMessageId, at,
  });
  if (!isNew) return;
  await repository.rememberJid(lead.id, jid);
  if (name) await repository.fillName(lead.id, name);
  await repository.noteMessage(lead.id, { direction, text, at });
  await noteConversation(lead);
  if (fromMe) {
    cancelDraft(lead.id);
    return;
  }
  if (lead.status === 'closed') await repository.updateLead(lead.id, { status: 'talking' });
  // An old message that arrives late, after we already answered, needs no reply.
  if ((await repository.getLead(lead.id)).last_direction === 'inbound') await scheduleDraft(lead.id);
}

/** Once both sides have written, the lead is being talked to. */
async function noteConversation(lead) {
  if (lead.status !== 'new') return;
  const { inbound, outbound } = await repository.hasMessages(lead.id);
  if (inbound && outbound) await repository.advanceStatus(lead.id, 'talking', ['new']);
}

// ----------------------------------------------------------------- AI drafts

const draftTimers = new Map();
const drafting = new Map(); // leadId -> number of the newest run
let draftRun = 0;
let autoDrafts = { day: '', count: 0 };

function cancelDraft(leadId) {
  clearTimeout(draftTimers.get(leadId));
  draftTimers.delete(leadId);
  drafting.delete(leadId);
}

function mayAutoDraft() {
  const day = new Date().toISOString().slice(0, 10);
  if (autoDrafts.day !== day) autoDrafts = { day, count: 0 };
  if (autoDrafts.count >= MAX_AUTO_DRAFTS_PER_DAY) return false;
  autoDrafts.count += 1;
  return true;
}

async function scheduleDraft(leadId) {
  cancelDraft(leadId);
  if (!ai.isConfigured() || !(await repository.getSession()).auto_draft) return;
  draftTimers.set(leadId, setTimeout(() => {
    draftTimers.delete(leadId);
    if (!mayAutoDraft()) return;
    draft(leadId).catch((err) => console.warn('[Leads] No AI draft:', err.message));
  }, DRAFT_DELAY_MS));
}

/** Writes and stores a suggested reply. A newer message or a sent reply makes this one void. */
async function draft(leadId, instruction = '') {
  const lead = await mustGetLead(leadId);
  if (lead.status === 'ignored') throw new LeadError('This chat is marked as not a lead.');
  cancelDraft(leadId);
  draftRun += 1;
  const run = draftRun;
  drafting.set(leadId, run);
  try {
    const [messages, request, account] = await Promise.all([
      repository.listMessages(leadId, 40), repository.getRequest(leadId), repository.getAccount(lead),
    ]);
    const result = await ai.writeReply({
      lead, request, account, messages: messages.filter((m) => m.status !== 'failed'), instruction: String(instruction || '').trim().slice(0, 300),
    });
    if (drafting.get(leadId) !== run) return null;
    await repository.updateLead(leadId, { ai_draft: result.reply, ai_note: result.note, needs_human: result.needsHuman });
    if (result.wantsDemo) await repository.advanceStatus(leadId, 'demo', ['new', 'talking']);
    return result;
  } catch (err) {
    if (err instanceof ai.AiError) throw new LeadError(err.message, 503);
    throw err;
  } finally {
    if (drafting.get(leadId) === run) drafting.delete(leadId);
  }
}

// ------------------------------------------------------------------- sending

const sending = new Set();
let nextSendAt = 0;

/** One message at a time with a small gap, as a person would type. */
async function waitTurn() {
  const now = Date.now();
  const at = Math.max(now, nextSendAt);
  nextSendAt = at + MIN_SEND_GAP_MS;
  if (at > now) await new Promise((r) => { setTimeout(r, at - now); });
}

async function send(leadId, body) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) throw new LeadError('Write a message first.');
  if (text.length > MAX_TEXT) throw new LeadError(`The message is too long. The limit is ${MAX_TEXT} letters.`);
  const lead = await mustGetLead(leadId);
  if (lead.status === 'ignored') throw new LeadError('This chat is marked as not a lead. Change its status first.');
  if (whatsapp.getState().status !== 'connected') throw new LeadError('WhatsApp is not connected. Connect it first, then send.', 409);
  if (sending.has(leadId)) throw new LeadError('A message is already being sent.', 409);
  sending.add(leadId);
  try {
    if (await repository.sentJustNow(leadId, text)) throw new LeadError('This message was just sent.', 409);
    const before = await repository.hasMessages(leadId);
    if (!before.inbound && !before.outbound && (await repository.countFirstContacts()) >= MAX_FIRST_CONTACTS_PER_DAY) {
      throw new LeadError(`You have written first to ${MAX_FIRST_CONTACTS_PER_DAY} new people today. Wait until tomorrow, so WhatsApp does not block the number.`, 429);
    }
    let jid = lead.wa_jid;
    if (!jid) {
      if (!lead.phone) throw new LeadError('This lead has no phone number. Add one first.');
      jid = await whatsapp.findJid(lead.phone);
      if (!jid) throw new LeadError('This number is not on WhatsApp.');
      await repository.rememberJid(leadId, jid);
    }
    cancelDraft(leadId);
    await waitTurn();
    const waMessageId = whatsapp.newMessageId();
    const at = new Date();
    await repository.saveMessage({
      leadId, direction: 'outbound', sentFrom: 'admin', text, aiWritten: Boolean(lead.ai_draft) && lead.ai_draft.trim() === text, status: 'sending', waMessageId, at,
    });
    try {
      await whatsapp.sendText(jid, text, waMessageId);
    } catch (err) {
      // A timeout may still have gone out, so it is not called failed: that would invite sending twice.
      const unsure = err.message === 'timeout';
      await repository.setMessageStatus(waMessageId, unsure ? 'unknown' : 'failed');
      console.warn('[Leads] WhatsApp send problem:', err.message);
      throw new LeadError(unsure ? 'WhatsApp did not confirm the message. Check on your phone before sending again.' : 'WhatsApp could not send the message. Try again.', 502);
    }
    await repository.setMessageStatus(waMessageId, 'sent');
    await repository.noteMessage(leadId, { direction: 'outbound', text, at });
    await noteConversation(lead);
    return get(leadId);
  } catch (err) {
    if (err instanceof whatsapp.WhatsappError) throw new LeadError(err.message, 409);
    throw err;
  } finally {
    sending.delete(leadId);
  }
}

// ------------------------------------------------------------ WhatsApp and app

async function whatsappStatus() {
  const [state, session] = [whatsapp.getState(), await repository.getSession()];
  return {
    ...state,
    autoDraft: session.auto_draft,
    skipSavedContacts: session.skip_saved_contacts,
    aiReady: ai.isConfigured(),
    alsoInCrm: state.status === 'connected' ? await repository.crmUsingNumber(state.phone).catch(() => null) : null,
  };
}

async function updateSettings(body) {
  for (const field of ['autoDraft', 'skipSavedContacts']) {
    if (body?.[field] !== undefined && typeof body[field] !== 'boolean') throw new LeadError('Settings must be on or off.');
  }
  await repository.setSettings({ autoDraft: body?.autoDraft, skipSavedContacts: body?.skipSavedContacts });
  return whatsappStatus();
}

whatsapp.setMessageHandler(receive);

module.exports = { LeadError, list, summary, get, markRead, update, draft, send, whatsappStatus, updateSettings };
