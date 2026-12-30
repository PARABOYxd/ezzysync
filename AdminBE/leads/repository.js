const { query } = require('../db');
const { normalizePhone, phoneKey } = require('./phone');

/** Every database statement of the leads inbox. */

const OPEN = ['new', 'talking', 'demo'];
const FILTERS = {
  open: `l.status IN ('new', 'talking', 'demo')`,
  waiting: `l.last_direction = 'inbound' AND l.status NOT IN ('closed', 'ignored')`,
  new: `l.status = 'new'`,
  talking: `l.status = 'talking'`,
  demo: `l.status = 'demo'`,
  customer: `l.status = 'customer'`,
  closed: `l.status = 'closed'`,
  ignored: `l.status = 'ignored'`,
  needs: `l.needs_human AND l.status NOT IN ('closed', 'ignored')`,
  // We wrote last and heard nothing for two days.
  followup: `l.last_direction = 'outbound' AND l.status IN ('new', 'talking', 'demo') AND l.last_message_at < now() - interval '2 days'`,
};

const LEAD = `
  l.id, l.name, l.agency_name, l.phone, l.email, l.city, l.source, l.status, l.notes, l.unread, l.wa_jid,
  l.last_message, l.last_direction, l.last_message_at, l.ai_draft, l.ai_note, l.needs_human, l.created_at, l.last_channel, l.draft_channel`;

async function listLeads({ filter, search, limit, offset }) {
  const params = [];
  let where = FILTERS[filter];
  if (search) {
    params.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`);
    where += ` AND (l.name ILIKE $1 OR l.agency_name ILIKE $1 OR l.email ILIKE $1 OR l.phone ILIKE $1 OR l.last_message ILIKE $1)`;
  }
  const total = await query(`SELECT COUNT(*)::int AS n FROM admin_leads l WHERE ${where}`, params);
  const { rows } = await query(
    `SELECT ${LEAD} FROM admin_leads l WHERE ${where}
      ORDER BY COALESCE(l.last_message_at, l.created_at) DESC, l.id
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { rows, total: total.rows[0].n };
}

async function countLeads() {
  const parts = Object.entries(FILTERS).map(([name, sql]) => `(COUNT(*) FILTER (WHERE ${sql}))::int AS "${name}"`);
  const { rows } = await query(
    `SELECT ${parts.join(', ')} FROM admin_leads l`
  );
  return rows[0];
}

async function getLead(id) {
  const { rows } = await query(`SELECT ${LEAD} FROM admin_leads l WHERE l.id = $1`, [id]);
  return rows[0] || null;
}

/** The newest walkthrough form this lead filled, if any. */
async function getRequest(leadId) {
  const { rows } = await query(
    `SELECT w.id, w.status, w.created_at, w.travel_speciality, w.website_link, w.instagram_link, w.website_or_instagram, w.state
       FROM admin_lead_requests r JOIN walkthrough_requests w ON w.id = r.request_id
      WHERE r.lead_id = $1 ORDER BY w.created_at DESC LIMIT 1`,
    [leadId]
  );
  return rows[0] || null;
}

/** The CRM account with this phone or email, when the lead already is a customer. */
async function getAccount(lead) {
  const key = phoneKey(lead.phone);
  const { rows } = await query(
    `SELECT id, COALESCE(NULLIF(company_name, ''), name) AS name, plan_id
       FROM tenants
      WHERE ($1::text IS NOT NULL AND RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1)
         OR ($2 <> '' AND LOWER(email) = $2)
      ORDER BY created_at DESC LIMIT 1`,
    [key, String(lead.email || '').toLowerCase()]
  );
  return rows[0] || null;
}

async function findLead({ phone, jid }) {
  const { rows } = await query(
    `SELECT ${LEAD} FROM admin_leads l
      WHERE ($1::text IS NOT NULL AND l.phone_key = $1) OR ($2::text IS NOT NULL AND l.wa_jid = $2)
      ORDER BY (l.phone_key IS NOT DISTINCT FROM $1) DESC LIMIT 1`,
    [phoneKey(phone), jid || null]
  );
  return rows[0] || null;
}

async function createWhatsappLead({ phone, jid, name }) {
  const { rows } = await query(
    `INSERT INTO admin_leads (name, phone, phone_key, wa_jid, source) VALUES ($1, $2, $3, $4, 'whatsapp') RETURNING id`,
    [name || '', phone || '', phoneKey(phone), jid || null]
  );
  return getLead(rows[0].id);
}

async function createEmailLead({ email, name }) {
  const { rows } = await query(`INSERT INTO admin_leads (name, email, source) VALUES ($1, $2, 'email') RETURNING id`, [name || '', email]);
  return getLead(rows[0].id);
}

async function findLeadByEmail(email) {
  if (!email) return null;
  const { rows } = await query(`SELECT ${LEAD} FROM admin_leads l WHERE LOWER(l.email) = $1 ORDER BY COALESCE(l.last_message_at, l.created_at) DESC LIMIT 1`, [email.toLowerCase()]);
  return rows[0] || null;
}

/** The lead we were writing to in any of these messages. */
async function findLeadByMessages(messageIds) {
  if (!messageIds.length) return null;
  const { rows } = await query(
    `SELECT ${LEAD} FROM admin_leads l JOIN admin_lead_messages m ON m.lead_id = l.id WHERE m.wa_message_id = ANY($1) ORDER BY m.created_at DESC LIMIT 1`,
    [messageIds]
  );
  return rows[0] || null;
}

/** Remembers where to write to a lead. Another lead may already hold the address; then nothing changes. */
async function rememberJid(leadId, jid) {
  await query(
    `UPDATE admin_leads SET wa_jid = $2 WHERE id = $1 AND wa_jid IS DISTINCT FROM $2
        AND NOT EXISTS (SELECT 1 FROM admin_leads o WHERE o.wa_jid = $2 AND o.id <> $1)`,
    [leadId, jid]
  );
}

async function fillName(leadId, name) {
  await query(`UPDATE admin_leads SET name = $2 WHERE id = $1 AND name = ''`, [leadId, name]);
}

async function updateLead(id, fields) {
  const columns = Object.keys(fields); // fixed names from the service, never from the request
  if (!columns.length) return;
  await query(
    `UPDATE admin_leads SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
    [id, ...columns.map((c) => fields[c])]
  );
}

/** Moves a lead forward on its own: never back, and never out of a status chosen as final. */
async function advanceStatus(id, status, from) {
  await query(`UPDATE admin_leads SET status = $2, updated_at = now() WHERE id = $1 AND status = ANY($3)`, [id, status, from]);
}

// ------------------------------------------------------------------ messages

async function listMessages(leadId, limit) {
  const { rows } = await query(
    `SELECT * FROM (
       SELECT id, direction, sent_from, text, ai_written, status, created_at, seq, channel, subject, wa_message_id
         FROM admin_lead_messages WHERE lead_id = $1 ORDER BY created_at DESC, seq DESC LIMIT $2
     ) m ORDER BY created_at, seq`,
    [leadId, limit]
  );
  return rows;
}

/** Saves a message once: WhatsApp can deliver the same one again after a reconnect. Returns false if it was known. */
async function saveMessage({ leadId, direction, sentFrom, text, aiWritten = false, status, waMessageId, at = null, channel = 'whatsapp', subject = '' }) {
  const { rowCount } = await query(
    `INSERT INTO admin_lead_messages (lead_id, direction, sent_from, text, ai_written, status, wa_message_id, created_at, channel, subject)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, now()), $9, $10)
     ON CONFLICT (wa_message_id) DO NOTHING`,
    [leadId, direction, sentFrom, text, aiWritten, status, waMessageId, at, channel, subject]
  );
  return rowCount > 0;
}

/** Puts a message on the lead's row, unless a newer one is already there. */
async function noteMessage(leadId, { direction, text, at, channel }) {
  const inbound = direction === 'inbound';
  await query(
    `UPDATE admin_leads SET
        unread = CASE WHEN $2 THEN unread + 1 ELSE 0 END,
        last_message = CASE WHEN last_message_at IS NULL OR $4 >= last_message_at THEN $3 ELSE last_message END,
        last_direction = CASE WHEN last_message_at IS NULL OR $4 >= last_message_at THEN $5 ELSE last_direction END,
        last_channel = CASE WHEN last_message_at IS NULL OR $4 >= last_message_at THEN $6 ELSE last_channel END,
        last_message_at = GREATEST(last_message_at, $4),
        ai_draft = '', draft_channel = '', ai_note = '', needs_human = FALSE, updated_at = now()
      WHERE id = $1`,
    [leadId, inbound, text.slice(0, 200), at, direction, channel]
  );
}

const STATUS_RANK = `ARRAY['sending', 'failed', 'unknown', 'sent', 'delivered', 'read']`;
async function setMessageStatus(waMessageId, status) {
  await query(
    `UPDATE admin_lead_messages SET status = $2
      WHERE wa_message_id = $1 AND direction = 'outbound'
        AND array_position(${STATUS_RANK}, $2) > COALESCE(array_position(${STATUS_RANK}, status), 0)`,
    [waMessageId, status]
  );
}

/** An email that came back: stronger than "sent". */
async function setBounced(messageId) {
  await query(`UPDATE admin_lead_messages SET status = 'failed' WHERE wa_message_id = $1 AND direction = 'outbound'`, [messageId]);
}

/** A message we sent, for a phone that asks for it again. */
async function getSentText(waMessageId) {
  const { rows } = await query(`SELECT text FROM admin_lead_messages WHERE wa_message_id = $1 AND direction = 'outbound'`, [waMessageId]);
  return rows[0]?.text || null;
}

async function sentJustNow(leadId, text) {
  const { rowCount } = await query(
    `SELECT 1 FROM admin_lead_messages
      WHERE lead_id = $1 AND direction = 'outbound' AND text = $2 AND status <> 'failed' AND created_at > now() - interval '15 seconds' LIMIT 1`,
    [leadId, text]
  );
  return rowCount > 0;
}

/** People written to in the last 24 hours who had never written to us. */
async function countFirstContacts() {
  const { rows } = await query(
    `SELECT COUNT(DISTINCT m.lead_id)::int AS n FROM admin_lead_messages m
      WHERE m.direction = 'outbound' AND m.channel = 'whatsapp' AND m.sent_from IN ('admin', 'auto') AND m.status <> 'failed' AND m.created_at > now() - interval '24 hours'
        AND NOT EXISTS (SELECT 1 FROM admin_lead_messages i WHERE i.lead_id = m.lead_id AND i.direction = 'inbound' AND i.created_at < m.created_at)`
  );
  return rows[0].n;
}

/** Replies that went out by themselves in the last 24 hours: to one lead, and to everybody. */
async function countAutoReplies(leadId) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS everybody, (COUNT(*) FILTER (WHERE lead_id = $1))::int AS lead
       FROM admin_lead_messages WHERE sent_from = 'auto' AND created_at > now() - interval '24 hours'`,
    [leadId]
  );
  return rows[0];
}

/** Leads of the last day that should have an AI reply and have none: the server restarted, or the AI failed. */
async function listUnanswered() {
  const { rows } = await query(
    `SELECT ${LEAD} FROM admin_leads l
      WHERE l.ai_draft = '' AND NOT l.needs_human AND (
        (l.last_direction = 'inbound' AND l.status NOT IN ('closed', 'ignored') AND l.last_message_at > now() - interval '24 hours')
        OR (l.last_message_at IS NULL AND l.source = 'walkthrough' AND l.status = 'new' AND l.email <> '' AND l.created_at > now() - interval '24 hours'))
      ORDER BY COALESCE(l.last_message_at, l.created_at) LIMIT 20`
  );
  return rows;
}

async function hasMessages(leadId, channel = null) {
  const { rows } = await query(
    `SELECT EXISTS (SELECT 1 FROM admin_lead_messages WHERE lead_id = $1 AND direction = 'inbound' AND ($2::text IS NULL OR channel = $2)) AS inbound,
            EXISTS (SELECT 1 FROM admin_lead_messages WHERE lead_id = $1 AND direction = 'outbound' AND status <> 'failed' AND ($2::text IS NULL OR channel = $2)) AS outbound`,
    [leadId, channel]
  );
  return rows[0];
}

// --------------------------------------------------------- walkthrough requests

/** Turns new walkthrough forms into leads, and marks approved ones as customers. */
async function syncRequests() {
  const { rows } = await query(
    `SELECT w.id, w.name, w.agency_name, w.email, w.phone, w.city, w.status, w.created_at
       FROM walkthrough_requests w
      WHERE NOT EXISTS (SELECT 1 FROM admin_lead_requests r WHERE r.request_id = w.id)
      ORDER BY w.created_at LIMIT 500`
  );
  for (const w of rows) {
    const phone = normalizePhone(w.phone);
    const key = phoneKey(phone);
    const email = String(w.email || '').trim().toLowerCase();
    // One statement, so two syncs at the same moment cannot make two leads.
    await query(
      `WITH existing AS (
         SELECT id FROM admin_leads WHERE ($3::text IS NOT NULL AND phone_key = $3) OR ($4 <> '' AND LOWER(email) = $4 AND ($3::text IS NULL OR phone_key IS NULL))
          ORDER BY (phone_key IS NOT DISTINCT FROM $3) DESC LIMIT 1
       ), added AS (
         INSERT INTO admin_leads (name, agency_name, phone, phone_key, email, city, source, status, created_at)
         SELECT $5, $6, $2, $3, $4, $7, 'walkthrough', $8, $9 WHERE NOT EXISTS (SELECT 1 FROM existing)
         ON CONFLICT DO NOTHING RETURNING id
       ), lead AS (SELECT id FROM existing UNION ALL SELECT id FROM added)
       INSERT INTO admin_lead_requests (request_id, lead_id) SELECT $1, id FROM lead ON CONFLICT DO NOTHING`,
      [w.id, phone, key, email, w.name || '', w.agency_name || '', w.city || '',
        w.status === 'approved' ? 'customer' : w.status === 'rejected' ? 'closed' : 'new', w.created_at]
    );
    // A WhatsApp lead who then fills the form: the form has the better details.
    await query(
      `UPDATE admin_leads l SET
          name = COALESCE(NULLIF($2, ''), l.name), agency_name = COALESCE(NULLIF($3, ''), l.agency_name),
          email = COALESCE(NULLIF($4, ''), l.email), city = COALESCE(NULLIF($5, ''), l.city),
          phone = CASE WHEN l.phone_key IS NULL AND f.is_free THEN $7 ELSE l.phone END,
          phone_key = CASE WHEN l.phone_key IS NULL AND f.is_free THEN $8 ELSE l.phone_key END,
          status = CASE WHEN $6 = 'pending' AND l.status IN ('ignored', 'closed') THEN 'new' ELSE l.status END
         FROM admin_lead_requests r,
              (SELECT $8::text IS NOT NULL AND NOT EXISTS (SELECT 1 FROM admin_leads WHERE phone_key = $8) AS is_free) f
        WHERE r.request_id = $1 AND l.id = r.lead_id`,
      [w.id, w.name || '', w.agency_name || '', email, w.city || '', w.status, phone, key]
    );
  }
  await query(
    `UPDATE admin_leads l SET status = 'customer', updated_at = now()
      WHERE l.status = ANY($1) AND EXISTS (
        SELECT 1 FROM admin_lead_requests r JOIN walkthrough_requests w ON w.id = r.request_id
         WHERE r.lead_id = l.id AND w.status = 'approved')`,
    [OPEN]
  );
}

// -------------------------------------------------------------- WhatsApp link

async function getSession() {
  const { rows } = await query(
    `SELECT linked, phone, auto_draft, skip_saved_contacts, auto_whatsapp_since, auto_email_since, auto_form_since FROM admin_whatsapp_session WHERE id = 1`
  );
  return rows[0];
}

async function setLinked(linked, phone = '') {
  await query(`UPDATE admin_whatsapp_session SET linked = $1, phone = $2, updated_at = now() WHERE id = 1`, [linked, phone]);
}

/** A setting that is left out stays. An automatic reply that is already on keeps its starting time. */
async function setSettings({ autoDraft, skipSavedContacts, autoWhatsapp, autoEmail, autoForm }) {
  const since = (column, param) => `${column} = CASE WHEN ${param}::boolean IS NULL THEN ${column} WHEN ${param} THEN COALESCE(${column}, now()) END`;
  await query(
    `UPDATE admin_whatsapp_session SET auto_draft = COALESCE($1, auto_draft), skip_saved_contacts = COALESCE($2, skip_saved_contacts),
        ${since('auto_whatsapp_since', '$3')}, ${since('auto_email_since', '$4')}, ${since('auto_form_since', '$5')}, updated_at = now()
      WHERE id = 1`,
    [autoDraft ?? null, skipSavedContacts ?? null, autoWhatsapp ?? null, autoEmail ?? null, autoForm ?? null]
  );
}

// --------------------------------------------------------------------- email

async function getMailState() {
  return (await query('SELECT account, uid_validity, last_uid FROM admin_email_state WHERE id = 1')).rows[0];
}

async function setMailState({ account, uidValidity, lastUid }) {
  await query('UPDATE admin_email_state SET account = $1, uid_validity = $2, last_uid = $3 WHERE id = 1', [account, uidValidity, lastUid]);
}

async function addSkipped({ key, from, subject, reason, at }) {
  await query(
    `INSERT INTO admin_email_skipped (mail_key, from_email, from_name, subject, reason, received_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (mail_key) DO NOTHING`,
    [key, from.email, from.name.slice(0, 200), subject, reason.slice(0, 200), at]
  );
  await query(`DELETE FROM admin_email_skipped WHERE received_at < now() - interval '30 days'`);
}

async function listSkipped() {
  return (await query('SELECT id, from_email, from_name, subject, reason, received_at FROM admin_email_skipped ORDER BY received_at DESC LIMIT 100')).rows;
}

async function getSkipped(id) {
  return (await query('SELECT id, mail_key FROM admin_email_skipped WHERE id = $1', [id])).rows[0] || null;
}

async function removeSkipped(id) {
  await query('DELETE FROM admin_email_skipped WHERE id = $1', [id]);
}

/** The agency whose CRM has this same number linked, if any: both would answer the same people. */
async function crmUsingNumber(phone) {
  const key = phoneKey(phone);
  if (!key) return null;
  const { rows } = await query(
    `SELECT COALESCE(NULLIF(t.company_name, ''), t.name) AS name
       FROM whatsapp_sessions s JOIN tenants t ON t.id = s.tenant_id
      WHERE s.status = 'connected' AND RIGHT(regexp_replace(COALESCE(s.phone_number, ''), '\\D', '', 'g'), 10) = $1 LIMIT 1`,
    [key]
  );
  return rows[0]?.name || null;
}

async function saveContacts(contacts) {
  const byKey = new Map(contacts.map((c) => [phoneKey(c.phone), c.name]).filter(([key]) => key));
  if (!byKey.size) return;
  await query(
    `INSERT INTO admin_whatsapp_contacts (phone_key, name) SELECT * FROM unnest($1::text[], $2::text[])
     ON CONFLICT (phone_key) DO UPDATE SET name = EXCLUDED.name`,
    [[...byKey.keys()], [...byKey.values()]]
  );
}

async function isSavedContact(phone) {
  const { rowCount } = await query('SELECT 1 FROM admin_whatsapp_contacts WHERE phone_key = $1', [phoneKey(phone)]);
  return rowCount > 0;
}

async function loadAuth() {
  return (await query('SELECT category, key_id, value FROM admin_whatsapp_auth')).rows;
}

async function saveAuth(entries) {
  if (!entries.length) return;
  await query(
    `INSERT INTO admin_whatsapp_auth (category, key_id, value) SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
     ON CONFLICT (category, key_id) DO UPDATE SET value = EXCLUDED.value`,
    [entries.map((e) => e.category), entries.map((e) => e.keyId), entries.map((e) => e.value)]
  );
}

async function deleteAuth(entries) {
  if (!entries.length) return;
  await query(
    `DELETE FROM admin_whatsapp_auth a USING unnest($1::text[], $2::text[]) AS d(category, key_id)
      WHERE a.category = d.category AND a.key_id = d.key_id`,
    [entries.map((e) => e.category), entries.map((e) => e.keyId)]
  );
}

/** Forgets the pairing and the address book that came with it. Leads and chats stay. */
async function clearAuth() {
  await query('DELETE FROM admin_whatsapp_auth');
  await query('DELETE FROM admin_whatsapp_contacts');
}

module.exports = {
  OPEN, FILTERS, listLeads, countLeads, getLead, getRequest, getAccount, findLead, createWhatsappLead, createEmailLead,
  findLeadByEmail, findLeadByMessages, rememberJid, fillName, countAutoReplies, listUnanswered, getMailState, setMailState, addSkipped, listSkipped,
  getSkipped, removeSkipped,
  updateLead, advanceStatus, listMessages, saveMessage, noteMessage, setMessageStatus, setBounced, getSentText, sentJustNow, countFirstContacts, hasMessages,
  syncRequests, getSession, setLinked, setSettings, crmUsingNumber, saveContacts, isSavedContact, loadAuth, saveAuth, deleteAuth, clearAuth,
};
