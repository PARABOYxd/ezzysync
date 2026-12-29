const { randomUUID } = require('node:crypto');
const repository = require('./repository');
const whatsapp = require('./whatsapp');
const mailbox = require('./mailbox');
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
/** Two robots answering each other must stop by themselves. */
const MAX_AUTO_REPLIES_PER_LEAD = 10;
const MAX_AUTO_REPLIES_PER_DAY = 150;
const AUTO_REPLY_WITHIN_MS = 24 * 60 * 60 * 1000;
const MAX_DRAFT_TRIES = 3;
const ALERT_EVERY_MS = 60 * 60 * 1000;

const CHANNELS = ['whatsapp', 'email'];
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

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

/** Ways to write to a lead, the one to use first in front. */
function channelsOf(lead) {
  const open = CHANNELS.filter((c) => (c === 'email' ? EMAIL.test(lead.email) && mailbox.getState().status !== 'not_set' : lead.phone || lead.wa_jid));
  // Where they wrote last. Somebody who only filled the form gets an email.
  const best = lead.last_channel || (lead.source === 'whatsapp' ? 'whatsapp' : 'email');
  return open.sort((a, b) => (b === best) - (a === best));
}

const toLead = (l) => ({
  id: l.id, name: l.name, agencyName: l.agency_name, phone: l.phone, email: l.email, city: l.city, source: l.source, status: l.status,
  notes: l.notes, unread: l.unread, lastMessage: l.last_message, lastDirection: l.last_direction, lastMessageAt: l.last_message_at,
  channels: channelsOf(l), draftChannel: l.draft_channel, lastChannel: l.last_channel,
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
  return { counts, whatsapp: whatsapp.getState().status, email: mailbox.getState().status };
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
    messages: messages.map((m) => ({ id: m.id, direction: m.direction, sentFrom: m.sent_from, text: m.text, aiWritten: m.ai_written, status: m.status, at: m.created_at, channel: m.channel, subject: m.subject })),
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
  if (body?.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (email && !EMAIL.test(email)) throw new LeadError('Enter a full email address.');
    changes.email = email;
  }
  // "I looked at it": a person took over.
  if (body?.needsHuman === false) changes.needs_human = false;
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
  await repository.rememberJid(lead.id, jid);
  if (name) await repository.fillName(lead.id, name);
  await record(lead, { fromMe, text, id: waMessageId, at, channel: 'whatsapp' });
}

/** Saves a message of either channel once, moves the lead along and asks for an AI reply when one is due. */
async function record(lead, { fromMe, text, id, at, channel, subject = '' }) {
  const direction = fromMe ? 'outbound' : 'inbound';
  const isNew = await repository.saveMessage({
    leadId: lead.id, direction, sentFrom: fromMe ? 'phone' : 'lead', text, status: fromMe ? 'sent' : 'received', waMessageId: id, at, channel, subject,
  });
  if (!isNew) return;
  await repository.noteMessage(lead.id, { direction, text, at, channel });
  await noteConversation(lead);
  if (fromMe) {
    cancelDraft(lead.id);
    return;
  }
  if (lead.status === 'closed') await repository.updateLead(lead.id, { status: 'talking' });
  // An old message that arrives late, after we already answered, needs no reply.
  if ((await repository.getLead(lead.id)).last_direction === 'inbound') await scheduleDraft(lead.id);
}

const mailId = (messageId) => `mail:${messageId}`;

/** One email from the mailbox. `head` is known already; `load` downloads the text. */
async function receiveMail({ key, head, load }) {
  if (head.own) return receiveOwnMail(head, load);
  if (head.bounced) return receiveBounce(head);
  const skip = (reason) => repository.addSkipped({ key, from: head.from, subject: head.subject, reason, at: head.at });
  // "I am on holiday": answering it would only start a loop.
  if (head.autoReply) return skip('Automatic reply');

  let lead = (await repository.findLeadByMessages(head.answersTo.map(mailId))) || (await repository.findLeadByEmail(head.from.email));
  if (!lead) {
    if (head.automatic) return head.automatic === 'Our own system' ? undefined : skip(head.automatic);
    await syncRequests(true); // the form may be newer than the last sync
    lead = await repository.findLeadByEmail(head.from.email);
  }
  const mail = await load();
  let unsorted = false;
  if (!lead) {
    try {
      const { isLead, reason } = await ai.sortEmail(mail);
      if (!isLead) return skip(reason || 'Not about EzzySync');
    } catch (err) {
      if (!(err instanceof ai.AiError)) throw err;
      unsorted = true; // better one email too many than a lost customer
    }
  }
  return saveMail(lead, mail, key, unsorted);
}

async function saveMail(lead, mail, key, unsorted = false) {
  const target = lead || (await repository.createEmailLead({ email: mail.from.email, name: mail.from.name.slice(0, 120) }));
  if (target.status === 'ignored') return;
  // They answered from another address: that is where they read now.
  if (target.email.toLowerCase() !== mail.from.email) await repository.updateLead(target.id, { email: mail.from.email });
  if (mail.from.name) await repository.fillName(target.id, mail.from.name.slice(0, 120));
  await record(target, { text: mail.text || mail.subject || '(empty email)', id: mailId(mail.messageId || key), at: mail.at, channel: 'email', subject: mail.subject });
  if (unsorted) await askPerson(target.id, 'AI could not check this email. See if it is a lead.');
}

/** An email a person sent from Gmail itself. Our servers' emails are left out: some hold passwords and login codes. */
async function receiveOwnMail(head, load) {
  if (!head.typed) return;
  let lead = null;
  for (const email of head.to) lead ??= await repository.findLeadByEmail(email);
  if (!lead || lead.status === 'ignored') return;
  const mail = await load();
  if (!mail.text) return;
  await record(lead, { fromMe: true, text: mail.text, id: mailId(mail.messageId), at: mail.at, channel: 'email', subject: mail.subject });
}

/** Gmail says one of our emails could not be delivered. */
async function receiveBounce(head) {
  const ids = head.answersTo.map(mailId);
  const lead = await repository.findLeadByMessages(ids);
  if (!lead) return;
  for (const id of ids) await repository.setBounced(id);
  await askPerson(lead.id, 'Our email could not be delivered. Check the address, or write on WhatsApp.');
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

const wantsDrafts = async () => ai.isConfigured() && (await repository.getSession()).auto_draft;

async function scheduleDraft(leadId) {
  cancelDraft(leadId);
  if (!(await wantsDrafts())) return;
  draftTimers.set(leadId, setTimeout(() => {
    draftTimers.delete(leadId);
    if (!mayAutoDraft()) return;
    draft(leadId)
      .then((result) => result && autoReply(leadId, result))
      .catch((err) => console.warn('[Leads] No AI draft:', err.message));
  }, DRAFT_DELAY_MS));
}

/** Writes and stores a suggested reply. A newer message or a sent reply makes this one void. */
async function draft(leadId, { instruction, channel: wanted } = {}) {
  const lead = await mustGetLead(leadId);
  if (lead.status === 'ignored') throw new LeadError('This chat is marked as not a lead.');
  const channels = channelsOf(lead);
  const channel = channels.includes(wanted) ? wanted : channels[0] || 'whatsapp';
  cancelDraft(leadId);
  draftRun += 1;
  const run = draftRun;
  drafting.set(leadId, run);
  try {
    const [messages, request, account] = await Promise.all([
      repository.listMessages(leadId, 40), repository.getRequest(leadId), repository.getAccount(lead),
    ]);
    const result = await ai.writeReply({
      channel, lead, request, account, messages: messages.filter((m) => m.status !== 'failed'), instruction: String(instruction || '').trim().slice(0, 300),
    });
    if (drafting.get(leadId) !== run) return null;
    await repository.updateLead(leadId, { ai_draft: result.reply, draft_channel: channel, ai_note: result.note, needs_human: result.needsHuman });
    if (result.wantsDemo) await repository.advanceStatus(leadId, 'demo', ['new', 'talking']);
    return { ...result, channel };
  } catch (err) {
    if (err instanceof ai.AiError) throw new LeadError(err.message, 503);
    throw err;
  } finally {
    if (drafting.get(leadId) === run) drafting.delete(leadId);
  }
}

// --------------------------------------------------------------- automatic replies

const lastAlert = new Map(); // leadId -> time

/** Marks a lead for a person, and tells them by email when nobody is expected to be watching. */
async function askPerson(leadId, note) {
  if (note) await repository.updateLead(leadId, { needs_human: true, ai_note: note });
  const session = await repository.getSession();
  if (!session.auto_whatsapp_since && !session.auto_email_since && !session.auto_form_since) return;
  const { user } = mailbox.getState();
  if (!user || Date.now() - (lastAlert.get(leadId) || 0) < ALERT_EVERY_MS) return;
  lastAlert.set(leadId, Date.now());
  const lead = await repository.getLead(leadId);
  const who = lead.name || lead.agency_name || lead.phone || lead.email;
  await mailbox.send({
    to: user,
    subject: `Lead needs your answer: ${who}`,
    text: [`${who} is waiting for you.`, lead.ai_note, lead.last_message && `Last message: ${lead.last_message}`, 'Open the Leads page in the admin to answer.'].filter(Boolean).join('\n\n'),
    messageId: `<${randomUUID()}@ezzysync.com>`,
  }).catch((err) => console.warn('[Leads] Could not send the alert email:', err.message));
}

/** Sends a fresh AI reply by itself, if that is switched on for this kind of message and nothing speaks against it. */
async function autoReply(leadId, { reply, needsHuman, channel }) {
  if (needsHuman) {
    await askPerson(leadId);
    return;
  }
  const [lead, session] = await Promise.all([repository.getLead(leadId), repository.getSession()]);
  const isForm = !lead.last_message_at;
  const since = isForm ? session.auto_form_since : session[`auto_${lead.last_channel}_since`];
  const at = isForm ? lead.created_at : lead.last_message_at;
  // Only what came in after it was switched on: old chats never get a surprise reply.
  if (!since || at < since || Date.now() - at > AUTO_REPLY_WITHIN_MS) return;
  if (isForm ? channel !== 'email' : lead.last_direction !== 'inbound') return;
  const sent = await repository.countAutoReplies(leadId);
  if (sent.lead >= MAX_AUTO_REPLIES_PER_LEAD || sent.everybody >= MAX_AUTO_REPLIES_PER_DAY) {
    await askPerson(leadId, 'The daily limit of automatic replies is reached.');
    return;
  }
  try {
    if (channel === 'email' && !isForm) {
      const last = (await repository.listMessages(leadId, 20)).filter((m) => m.direction === 'inbound' && m.channel === 'email').at(-1);
      if (last && await mailbox.isAnswered(last.wa_message_id.replace(/^mail:/, ''))) return;
    }
    await send(leadId, { text: reply, channel }, true);
  } catch (err) {
    // Not tried again: it may have gone out after all.
    await askPerson(leadId, `Could not send the AI reply by itself. ${err instanceof LeadError ? err.message : ''}`.trim());
    if (!(err instanceof LeadError)) console.error('[Leads] Automatic reply failed:', err);
  }
}

const tries = new Map(); // `${leadId}:${time of the message}` -> number of drafts asked for

/** Every minute: new forms, new emails, and anybody who was left without a reply. */
async function tick() {
  await syncRequests(true);
  await mailbox.check();
  if (!(await wantsDrafts())) return;
  for (const lead of await repository.listUnanswered()) {
    if (draftTimers.has(lead.id) || drafting.has(lead.id)) continue;
    const key = `${lead.id}:${+(lead.last_message_at || lead.created_at)}`;
    const count = (tries.get(key) || 0) + 1;
    if (tries.size > 1000) tries.clear(); // only recent leads matter
    tries.set(key, count);
    if (count > MAX_DRAFT_TRIES) {
      tries.delete(key);
      await askPerson(lead.id, 'AI could not write a reply.');
    } else await scheduleDraft(lead.id);
  }
}

let ticking = false;
let ticker = null;
function startAutomation() {
  const run = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await tick();
    } catch (err) {
      console.error('[Leads] Background check failed:', err.message);
    } finally {
      ticking = false;
    }
  };
  run();
  ticker = setInterval(run, SYNC_EVERY_MS);
  ticker.unref();
}

async function stopAutomation() {
  clearInterval(ticker);
  for (const id of [...draftTimers.keys()]) cancelDraft(id);
  await mailbox.shutdown();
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

async function send(leadId, body, auto = false) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) throw new LeadError('Write a message first.');
  if (text.length > MAX_TEXT) throw new LeadError(`The message is too long. The limit is ${MAX_TEXT} letters.`);
  const lead = await mustGetLead(leadId);
  if (lead.status === 'ignored') throw new LeadError('This chat is marked as not a lead. Change its status first.');
  const channels = channelsOf(lead);
  const channel = body.channel === undefined ? channels[0] : body.channel;
  if (!channels.includes(channel)) throw new LeadError(channel === 'email' ? 'Cannot write by email: this lead has no address, or Gmail is not set up.' : 'This lead has no phone number. Add one first.');
  if (sending.has(leadId)) throw new LeadError('A message is already being sent.', 409);
  sending.add(leadId);
  try {
    if (await repository.sentJustNow(leadId, text)) throw new LeadError('This message was just sent.', 409);
    const route = await (channel === 'email' ? byEmail : byWhatsapp)(lead);
    cancelDraft(leadId);
    await waitTurn();
    const at = new Date();
    await repository.saveMessage({
      leadId, direction: 'outbound', sentFrom: auto ? 'auto' : 'admin', text, aiWritten: auto || (Boolean(lead.ai_draft) && lead.ai_draft.trim() === text),
      status: 'sending', waMessageId: route.id, at, channel, subject: route.subject,
    });
    try {
      await route.deliver(text);
    } catch (err) {
      // Something that may still have gone out is not called failed: that would invite sending twice.
      const unsure = err.unsure || err.message === 'timeout';
      await repository.setMessageStatus(route.id, unsure ? 'unknown' : 'failed');
      console.warn(`[Leads] ${channel} send problem:`, err.message);
      if (err instanceof mailbox.MailError) throw new LeadError(err.message, 502);
      throw new LeadError(unsure ? 'WhatsApp did not confirm the message. Check on your phone before sending again.' : 'WhatsApp could not send the message. Try again.', 502);
    }
    await repository.setMessageStatus(route.id, 'sent');
    await repository.noteMessage(leadId, { direction: 'outbound', text, at, channel });
    await noteConversation(lead);
    return get(leadId);
  } catch (err) {
    if (err instanceof whatsapp.WhatsappError) throw new LeadError(err.message, 409);
    throw err;
  } finally {
    sending.delete(leadId);
  }
}

async function byWhatsapp(lead) {
  if (whatsapp.getState().status !== 'connected') throw new LeadError('WhatsApp is not connected. Connect it first, then send.', 409);
  const before = await repository.hasMessages(lead.id, 'whatsapp');
  if (!before.inbound && !before.outbound && (await repository.countFirstContacts()) >= MAX_FIRST_CONTACTS_PER_DAY) {
    throw new LeadError(`You have written first to ${MAX_FIRST_CONTACTS_PER_DAY} new people today. Wait until tomorrow, so WhatsApp does not block the number.`, 429);
  }
  let jid = lead.wa_jid;
  if (!jid) {
    jid = await whatsapp.findJid(lead.phone);
    if (!jid) throw new LeadError('This number is not on WhatsApp.');
    await repository.rememberJid(lead.id, jid);
  }
  const id = whatsapp.newMessageId();
  return { id, subject: '', deliver: (text) => whatsapp.sendText(jid, text, id) };
}

/** An answer goes into the same conversation as their last email. */
async function byEmail(lead) {
  const last = (await repository.listMessages(lead.id, MESSAGES_SHOWN)).filter((m) => m.channel === 'email' && m.direction === 'inbound').at(-1);
  const messageId = `<${randomUUID()}@ezzysync.com>`;
  const answersTo = last?.wa_message_id?.startsWith('mail:<') ? last.wa_message_id.slice(5) : '';
  const subject = !last ? 'Your EzzySync request' : /^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject || 'Your email'}`;
  return { id: mailId(messageId), subject, deliver: (text) => mailbox.send({ to: lead.email, subject, text, messageId, answersTo }) };
}

// ------------------------------------------------------------ WhatsApp and app

async function whatsappStatus() {
  const [state, session] = [whatsapp.getState(), await repository.getSession()];
  return {
    ...state,
    autoDraft: session.auto_draft,
    skipSavedContacts: session.skip_saved_contacts,
    autoWhatsapp: Boolean(session.auto_whatsapp_since),
    autoEmail: Boolean(session.auto_email_since),
    autoForm: Boolean(session.auto_form_since),
    aiReady: ai.isConfigured(),
    email: mailbox.getState(),
    alsoInCrm: state.status === 'connected' ? await repository.crmUsingNumber(state.phone).catch(() => null) : null,
  };
}

const AUTO = ['autoWhatsapp', 'autoEmail', 'autoForm'];

async function updateSettings(body) {
  const changes = {};
  for (const field of ['autoDraft', 'skipSavedContacts', ...AUTO]) {
    if (body?.[field] === undefined) continue;
    if (typeof body[field] !== 'boolean') throw new LeadError('Settings must be on or off.');
    changes[field] = body[field];
  }
  // Without AI replies there is nothing to send by itself, and the other way round.
  if (changes.autoDraft === false) for (const field of AUTO) changes[field] = false;
  else if (AUTO.some((field) => changes[field])) changes.autoDraft = true;
  await repository.setSettings(changes);
  return whatsappStatus();
}

const listSkipped = async () => ({
  emails: (await repository.listSkipped()).map((m) => ({ id: m.id, from: m.from_email, name: m.from_name, subject: m.subject, reason: m.reason, at: m.received_at })),
});

/** "This is a lead after all": reads the email again and puts it in the inbox. */
async function keepSkipped(id) {
  const skipped = UUID.test(id) ? await repository.getSkipped(id) : null;
  if (!skipped) throw new LeadError('This email was not found.', 404);
  const [validity, uid] = skipped.mail_key.split(':');
  const mail = await mailbox.readOne(Number(uid), validity).catch((err) => { throw new LeadError(err instanceof mailbox.MailError ? err.message : 'Could not reach Gmail. Try again.', 502); });
  if (!mail) throw new LeadError('This email is no longer in Gmail.', 404);
  await saveMail(await repository.findLeadByEmail(mail.from.email), mail, skipped.mail_key);
  await repository.removeSkipped(id);
  return { leadId: (await repository.findLeadByEmail(mail.from.email))?.id };
}

whatsapp.setMessageHandler(receive);
mailbox.setMailHandler(receiveMail);

module.exports = {
  LeadError, list, summary, get, markRead, update, draft, send, whatsappStatus, updateSettings, listSkipped, keepSkipped, startAutomation, stopAutomation, tick,
};
