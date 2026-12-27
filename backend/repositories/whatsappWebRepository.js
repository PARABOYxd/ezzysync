const { query } = require('../config/db');
const { escapeLike, canonicalPhone } = require('../utils/sqlSearch');
const { isRealContactName } = require('../utils/contactName');
const {
  getCachedCounts,
  setCachedCounts,
  invalidateTenantChatCounts,
} = require('../services/whatsappChatCountsCache');

/**
 * Every database statement for the WhatsApp Web (Baileys) feature.
 *
 * The service layer above this owns the socket lifecycle and the AI decisions;
 * it should not also be writing SQL. Keeping the statements here means a
 * schema change has one place to land, and the service reads as the flow it
 * actually is rather than a wall of embedded queries.
 *
 * Every function takes tenantId first and scopes on it, matching the tenant
 * isolation rule described in config/db.js.
 */

/* ------------------------------------------------------------------ *
 * Sessions
 * ------------------------------------------------------------------ */

async function getSession(tenantId) {
  const { rows } = await query(
    `SELECT status, qr_code_data, phone_number, connected_at, ai_autopilot_enabled, ignore_saved_contacts
     FROM whatsapp_sessions WHERE tenant_id = $1`,
    [tenantId]
  );
  return rows[0] || null;
}

async function getAutopilotDefault(tenantId) {
  const { rows } = await query(
    `SELECT ai_autopilot_enabled FROM whatsapp_sessions WHERE tenant_id = $1`,
    [tenantId]
  );
  return rows[0]?.ai_autopilot_enabled === true;
}

/* ------------------------------------------------------------------ *
 * The agent's address book
 * ------------------------------------------------------------------ */

const phoneKeyOf = (phone) => String(phone || '').replace(/\D/g, '').slice(-10);

async function getIgnoreSavedContacts(tenantId) {
  const { rows } = await query(
    `SELECT ignore_saved_contacts FROM whatsapp_sessions WHERE tenant_id = $1`,
    [tenantId]
  );
  return rows[0]?.ignore_saved_contacts === true;
}

async function setIgnoreSavedContacts(tenantId, enabled) {
  await query(
    `INSERT INTO whatsapp_sessions (tenant_id, status, ignore_saved_contacts, updated_at)
     VALUES ($1, 'disconnected', $2, now())
     ON CONFLICT (tenant_id) DO UPDATE SET ignore_saved_contacts = $2, updated_at = now()`,
    [tenantId, Boolean(enabled)]
  );
}

/** Remembers contacts WhatsApp reports as saved in the phone. `contacts` is [{ phone, name }]. */
async function upsertSavedContacts(tenantId, contacts) {
  const byKey = new Map();
  for (const c of contacts) {
    const key = phoneKeyOf(c.phone);
    const name = String(c.name || '').trim().slice(0, 200);
    if (key.length >= 7 && isRealContactName(name)) byKey.set(key, name);
  }
  if (byKey.size === 0) return 0;

  const values = [tenantId];
  const placeholders = [...byKey].map(([key, name]) => {
    values.push(key, name);
    return `($1, $${values.length - 1}, $${values.length})`;
  });
  await query(
    `INSERT INTO whatsapp_saved_contacts (tenant_id, phone_key, name) VALUES ${placeholders.join(',')}
     ON CONFLICT (tenant_id, phone_key) DO UPDATE SET name = EXCLUDED.name, updated_at = now()`,
    values
  );
  return byKey.size;
}

/** A contact removed from the phone book is no longer "known". */
async function removeSavedContact(tenantId, phone) {
  await query(`DELETE FROM whatsapp_saved_contacts WHERE tenant_id = $1 AND phone_key = $2`, [tenantId, phoneKeyOf(phone)]);
}

async function isSavedContact(tenantId, phone) {
  const key = phoneKeyOf(phone);
  if (key.length < 7) return false;
  const { rows } = await query(
    `SELECT 1 FROM whatsapp_saved_contacts WHERE tenant_id = $1 AND phone_key = $2`,
    [tenantId, key]
  );
  return rows.length > 0;
}

async function getSavedContactName(tenantId, phone) {
  const key = phoneKeyOf(phone);
  if (key.length < 7) return '';
  const { rows } = await query(
    `SELECT name FROM whatsapp_saved_contacts WHERE tenant_id = $1 AND phone_key = $2 LIMIT 1`,
    [tenantId, key]
  );
  return String(rows[0]?.name || '').trim();
}

async function countSavedContacts(tenantId) {
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM whatsapp_saved_contacts WHERE tenant_id = $1`, [tenantId]);
  return rows[0].n;
}

async function saveQrCode(tenantId, qrCodeData) {
  await query(
    `INSERT INTO whatsapp_sessions (tenant_id, status, qr_code_data, updated_at)
     VALUES ($1, 'qrcode', $2, now())
     ON CONFLICT (tenant_id) DO UPDATE
     SET status = 'qrcode', qr_code_data = $2, updated_at = now()`,
    [tenantId, qrCodeData]
  );
}

async function markConnected(tenantId, phoneNumber) {
  await query(
    `INSERT INTO whatsapp_sessions (tenant_id, status, qr_code_data, phone_number, connected_at, updated_at)
     VALUES ($1, 'connected', NULL, $2, now(), now())
     ON CONFLICT (tenant_id) DO UPDATE
     SET status = 'connected', qr_code_data = NULL, phone_number = $2, connected_at = now(), updated_at = now()`,
    [tenantId, phoneNumber]
  );
}

/** Used for a clean logout: the number is cleared along with the status. */
async function markLoggedOut(tenantId) {
  await query(
    `UPDATE whatsapp_sessions
     SET status = 'disconnected', qr_code_data = NULL, phone_number = '', updated_at = now()
     WHERE tenant_id = $1`,
    [tenantId]
  );
}

/** Used for a dropped socket, where the pairing itself may still be valid. */
async function setSessionStatus(tenantId, status) {
  await query(
    `UPDATE whatsapp_sessions SET status = $2, qr_code_data = NULL, updated_at = now() WHERE tenant_id = $1`,
    [tenantId, status]
  );
}

/** An agency that never linked a number has no row yet, so this must create it. */
async function setAutopilotDefault(tenantId, enabled) {
  await query(
    `INSERT INTO whatsapp_sessions (tenant_id, status, ai_autopilot_enabled, updated_at)
     VALUES ($1, 'disconnected', $2, now())
     ON CONFLICT (tenant_id) DO UPDATE SET ai_autopilot_enabled = $2, updated_at = now()`,
    [tenantId, Boolean(enabled)]
  );
}

/**
 * Sessions worth resuming on boot. 'connecting' is included so a session
 * caught mid-restart by a server restart is not stranded.
 */
async function listResumableTenantIds() {
  const { rows } = await query(
    `SELECT tenant_id FROM whatsapp_sessions WHERE status IN ('connected', 'connecting')`
  );
  return rows.map((r) => r.tenant_id);
}

/* ------------------------------------------------------------------ *
 * Chats
 * ------------------------------------------------------------------ */

async function findChatByPhone(tenantId, phone, jid = null, altJid = null) {
  const rawDigits = String(phone || '').replace(/[^\d]/g, '');
  const last10 = rawDigits.slice(-10);
  const cleanJid = String(jid || '').trim();
  const cleanAltJid = String(altJid || '').trim();

  const { rows } = await query(
    `SELECT * FROM whatsapp_chats
     WHERE tenant_id = $1
       AND (
         ($2 <> '' AND jid = $2)
         OR ($6 <> '' AND jid = $6)
         OR phone = $3
         OR ($4 <> '' AND regexp_replace(phone, '[^0-9]', '', 'g') = $4)
         OR ($5 <> '' AND RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $5)
       )
     ORDER BY COALESCE(last_message_timestamp, updated_at) DESC
     LIMIT 1`,
    [tenantId, cleanJid, phone, rawDigits, last10, cleanAltJid]
  );
  return rows[0] || null;
}

async function findChatById(tenantId, chatId) {
  const { rows } = await query(
    `SELECT * FROM whatsapp_chats WHERE id = $1 AND tenant_id = $2`,
    [chatId, tenantId]
  );
  return rows[0] || null;
}

/**
 * The chat for this person, creating it only if it does not exist yet.
 *
 * An upsert, not a plain insert, because the caller reaches here after a
 * separate "is there a chat?" lookup - and two messages arriving together both
 * pass that check and both try to create one. That check-then-insert is how
 * the duplicate chats were being produced in the first place; merging them
 * afterwards was treating the symptom.
 *
 * The conflict target is phone_key (the last ten digits, or the handle for
 * Instagram), so "9664029765" and "919664029765" land on the same row instead
 * of becoming two.
 *
 * On conflict nothing already known is overwritten: an existing name or linked
 * lead is kept, and a blank jid is filled in rather than replaced. The loser of
 * the race gets the winner's row back and carries on.
 */
/**
 * `openedByUs: true` is a chat the business started (new chat, voucher). The
 * customer has said nothing, so there is no 24-hour window and nothing unread.
 * Stamping last_inbound_at here told the window check a closed conversation
 * was open, and Meta then refused the send.
 */
async function createChat(tenantId, { phone, jid, customerName = '', pushName = '', leadId, bookingId = null, assignedTo = '', lastMessage, aiEnabled, transport = 'web', openedByUs = false }) {
  const { rows } = await query(
    `INSERT INTO whatsapp_chats
       (tenant_id, phone, jid, customer_name, push_name, lead_id, booking_id, assigned_to, last_message, last_message_timestamp, last_inbound_at, unread_count, ai_enabled, transport, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $10, $5, $11, $12, $6, now(),
             CASE WHEN $9::boolean THEN NULL ELSE now() END,
             CASE WHEN $9::boolean THEN 0 ELSE 1 END,
             $7, $8, now(), now())
     ON CONFLICT (tenant_id, phone_key) DO UPDATE SET
       last_message = EXCLUDED.last_message,
       last_message_timestamp = now(),
       last_inbound_at = CASE WHEN $9::boolean THEN whatsapp_chats.last_inbound_at ELSE now() END,
       updated_at = now(),
       customer_name = COALESCE(NULLIF(whatsapp_chats.customer_name, ''), EXCLUDED.customer_name),
       push_name = COALESCE(NULLIF(EXCLUDED.push_name, ''), whatsapp_chats.push_name),
       lead_id = COALESCE(whatsapp_chats.lead_id, EXCLUDED.lead_id),
       booking_id = COALESCE(whatsapp_chats.booking_id, EXCLUDED.booking_id),
       assigned_to = COALESCE(NULLIF(whatsapp_chats.assigned_to, ''), NULLIF(EXCLUDED.assigned_to, ''), whatsapp_chats.assigned_to),
       jid = COALESCE(NULLIF(whatsapp_chats.jid, ''), EXCLUDED.jid)
     RETURNING *`,
    [tenantId, phone, jid, customerName || '', leadId, lastMessage, aiEnabled, transport, openedByUs, pushName || '', bookingId || null, assignedTo || '']
  );
  invalidateTenantChatCounts(tenantId);
  return rows[0];
}

/** An inbound message: bumps unread, refreshes the routable jid, and restarts
 * the customer service window. */
async function recordInboundOnChat(chatId, { lastMessage, pushName, jid }) {
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET last_message = $1,
         last_message_timestamp = now(),
         -- What the 24-hour window is measured from on the Cloud API. Every
         -- customer message restarts it, including a quick-reply button tap.
         last_inbound_at = now(),
         unread_count = unread_count + 1,
         push_name = COALESCE(NULLIF($2, ''), push_name),
         jid = $4,
         -- The message physically arrived on the QR socket, so that is the
         -- connection replies must go back out on. Without this a chat first
         -- opened while only Cloud API was configured stayed 'cloud_api'
         -- forever, and every reply was posted to Meta - failing with
         -- "WhatsApp is not connected or permissions expired" while the
         -- header showed the QR number happily connected.
         transport = 'web',
         updated_at = now()
     WHERE id = $3
     RETURNING tenant_id`,
    [lastMessage, pushName || '', chatId, jid]
  );
  if (rows[0]?.tenant_id) invalidateTenantChatCounts(rows[0].tenant_id);
}

// A contact marked Not a Lead never gets an automatic message. Same key as
// phone_key: the last ten digits.
const NOT_A_NON_LEAD = 'NOT EXISTS (SELECT 1 FROM whatsapp_non_leads n WHERE n.tenant_id = c.tenant_id AND n.phone_key = c.phone_key)';

/**
 * Chats that currently have AI enabled, have not opted out or escalated, and
 * whose latest message is an inbound message from the customer within `hours`.
 */
async function listWaitingAiChatIds(tenantId, { limit = 100, hours = 12 } = {}) {
  const { rows } = await query(
    `SELECT c.id
       FROM whatsapp_chats c
      CROSS JOIN LATERAL (
        SELECT m.direction, m.message_timestamp
          FROM whatsapp_messages m
         WHERE m.tenant_id = c.tenant_id AND m.chat_id = c.id AND m.direction <> 'internal'
         ORDER BY m.message_timestamp DESC, m.seq DESC
         LIMIT 1
      ) last_msg
      WHERE c.tenant_id = $1
        AND ${NOT_A_NON_LEAD}
        AND c.ai_enabled = TRUE
        AND COALESCE(c.opted_out, FALSE) = FALSE
        AND COALESCE(c.needs_human, FALSE) = FALSE
        AND last_msg.direction = 'inbound'
        AND last_msg.message_timestamp >= now() - ($2::int * interval '1 hour')
      ORDER BY last_msg.message_timestamp DESC
      LIMIT $3`,
    [tenantId, hours, limit]
  );
  return rows.map((r) => r.id);
}

/** Applies one AI decision to every existing conversation at once.
 * The tenant-level default only ever decided the starting point for chats
 * created after it was set, so an owner who switched it on saw nothing happen
 * on the chats they already had. Turning it on also clears a stale handoff
 * flag, otherwise those chats stay silent anyway. */
async function setAiEnabledForAllChats(tenantId, enabled) {
  const { rowCount } = await query(
    `UPDATE whatsapp_chats c
     SET ai_enabled = $2,
         needs_human = CASE WHEN $2::boolean THEN FALSE ELSE needs_human END,
         handoff_reason = CASE WHEN $2::boolean THEN NULL ELSE handoff_reason END,
         updated_at = now()
     WHERE c.tenant_id = $1 AND c.ai_enabled IS DISTINCT FROM $2
       AND (NOT $2::boolean OR (COALESCE(c.opted_out, FALSE) = FALSE AND ${NOT_A_NON_LEAD}))`,
    [tenantId, Boolean(enabled)]
  );
  if (rowCount > 0) invalidateTenantChatCounts(tenantId);
  return rowCount;
}

/** How many conversations the AI is currently answering for this tenant,
 * and how many it has handed back to a person. */
async function countChatsByAiState(tenantId) {
  const { rows } = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE ai_enabled)::int AS ai_on,
       COUNT(*) FILTER (WHERE needs_human)::int AS needs_human
     FROM whatsapp_chats WHERE tenant_id = $1`,
    [tenantId]
  );
  return { total: rows[0].total, aiOn: rows[0].ai_on, needsHuman: rows[0].needs_human };
}

/** An AI reply: the chat's own AI flag is untouched. */
async function recordAiReplyOnChat(chatId, lastMessage) {
  const { rows } = await query(
    `UPDATE whatsapp_chats SET last_message = $1, last_message_timestamp = now(), updated_at = now() WHERE id = $2 RETURNING tenant_id`,
    [lastMessage, chatId]
  );
  if (rows[0]?.tenant_id) invalidateTenantChatCounts(rows[0].tenant_id);
}

/**
 * A human replying - from the app or from the linked phone - is a takeover:
 * autopilot stands down and any escalation is considered handled.
 */
async function recordHumanReplyOnChat(chatId, lastMessage) {
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET last_message = $1, last_message_timestamp = now(), unread_count = 0,
         ai_enabled = FALSE, needs_human = FALSE, handoff_reason = NULL, updated_at = now()
     WHERE id = $2
     RETURNING tenant_id`,
    [lastMessage, chatId]
  );
  if (rows[0]?.tenant_id) invalidateTenantChatCounts(rows[0].tenant_id);
}

async function flagChatForHuman(chatId, reason) {
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET ai_enabled = FALSE, needs_human = TRUE, handoff_reason = $2, updated_at = now()
     WHERE id = $1
     RETURNING tenant_id`,
    [chatId, reason]
  );
  if (rows[0]?.tenant_id) invalidateTenantChatCounts(rows[0].tenant_id);
}

async function setChatAiEnabled(tenantId, chatId, enabled) {
  await query(
    `UPDATE whatsapp_chats
     SET ai_enabled = $1,
         needs_human = CASE WHEN $1::boolean THEN FALSE ELSE needs_human END,
         handoff_reason = CASE WHEN $1::boolean THEN NULL ELSE handoff_reason END,
         updated_at = now()
     WHERE id = $2 AND tenant_id = $3`,
    [Boolean(enabled), chatId, tenantId]
  );
  invalidateTenantChatCounts(tenantId);
}

async function clearUnread(tenantId, chatId) {
  await query(
    `UPDATE whatsapp_chats SET unread_count = 0, updated_at = now() WHERE id = $1 AND tenant_id = $2`,
    [chatId, tenantId]
  );
  invalidateTenantChatCounts(tenantId);
}

async function setChatUnread(tenantId, chatId, unreadCount = 1) {
  const safeCount = Math.max(0, Math.min(Number.parseInt(unreadCount, 10) || 0, 99));
  const { rows } = await query(
    `UPDATE whatsapp_chats SET unread_count = $3, updated_at = now() WHERE id = $1 AND tenant_id = $2 RETURNING *`,
    [chatId, tenantId, safeCount]
  );
  if (rows[0]) invalidateTenantChatCounts(tenantId);
  return rows[0] || null;
}

async function setChatPinned(tenantId, chatId, pinned = true) {
  const flag = Boolean(pinned);
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET is_pinned = $3,
         pinned_at = CASE WHEN $3 THEN now() ELSE NULL END,
         updated_at = now()
     WHERE id = $1 AND tenant_id = $2
     RETURNING *`,
    [chatId, tenantId, flag]
  );
  if (rows[0]) invalidateTenantChatCounts(tenantId);
  return rows[0] || null;
}

/**
 * Chat list for the inbox, enriched with the linked lead and booking.
 *
 * Read-only, deliberately. This used to merge duplicate chats first - moving
 * their messages and DELETING the losing rows - on every single call. The
 * inbox polls it every three seconds per open tab, so an agent reading a chat
 * could have that very row deleted underneath them: the next poll asked for
 * messages by an id that no longer existed and the thread went blank, then
 * came back when they reopened it from the list. Which row won was decided by
 * `last_message_timestamp DESC`, so it flipped as new messages arrived and the
 * thread emptied again and again.
 *
 * Worse, `whatsapp_messages.chat_id` cascades on delete, and the move and the
 * delete were two separate statements. Any message that arrived in the losing
 * chat between them was cascade-deleted for good.
 *
 * Merging duplicates is a migration, and it runs once at boot in
 * ensureSchema(), inside a transaction.
 */
const { shouldScopeToSelf } = require('../config/permissions');

const CHAT_LIST_FROM_SQL = `
  FROM whatsapp_chats c
  LEFT JOIN whatsapp_saved_contacts sc ON sc.tenant_id = c.tenant_id AND sc.phone_key = c.phone_key
  LEFT JOIN whatsapp_non_leads nl ON nl.tenant_id = c.tenant_id AND nl.phone_key = c.phone_key
  LEFT JOIN leads l ON l.id = c.lead_id AND l.deleted = FALSE
  LEFT JOIN lead_transfers lt ON lt.tenant_id = c.tenant_id AND lt.lead_uuid = l.id AND lt.status = 'pending'
  LEFT JOIN LATERAL (
    SELECT m.direction AS last_message_direction
      FROM whatsapp_messages m
     WHERE m.tenant_id = c.tenant_id AND m.chat_id = c.id AND m.deleted_at IS NULL
     ORDER BY m.message_timestamp DESC, m.seq DESC
     LIMIT 1
  ) lm ON TRUE
  LEFT JOIN LATERAL (
    SELECT b1.*
      FROM bookings b1
     WHERE b1.tenant_id = c.tenant_id
       AND b1.deleted = FALSE
       AND (
         b1.id = c.booking_id
         OR (l.converted_booking_id IS NOT NULL AND l.converted_booking_id <> '' AND b1.booking_id = l.converted_booking_id)
         OR (c.phone_key IS NOT NULL AND length(c.phone_key) >= 7 AND RIGHT(regexp_replace(b1.phone, '[^0-9]', '', 'g'), 10) = c.phone_key)
       )
     ORDER BY
       (b1.id = c.booking_id) DESC NULLS LAST,
       (l.converted_booking_id IS NOT NULL AND b1.booking_id = l.converted_booking_id) DESC,
       b1.booking_timestamp DESC
     LIMIT 1
  ) b ON TRUE
  -- The next *open* follow-up for this person. leads.next_follow_up_date is
  -- not cleared when a task is marked done, so it would keep saying
  -- "overdue" after the agent had already called.
  LEFT JOIN LATERAL (
    SELECT f.id, f.next_follow_up_date, f.note, f.activity_type,
           CASE
             WHEN f.booking_id IS NOT NULL THEN 'booking'
             WHEN f.lead_id IS NOT NULL THEN 'lead'
             ELSE 'chat'
           END AS source_type
      FROM follow_up_logs f
     WHERE f.tenant_id = c.tenant_id AND f.status = 'pending' AND f.next_follow_up_date IS NOT NULL
       AND (f.lead_id = c.lead_id OR f.booking_id = COALESCE(c.booking_id, b.id) OR f.chat_id = c.id)
     ORDER BY f.next_follow_up_date ASC, f.created_at DESC
     LIMIT 1
  ) nf ON TRUE
`;

const OWNER_EXPR = `COALESCE(NULLIF(TRIM(l.assigned_to), ''), NULLIF(TRIM(c.assigned_to), ''))`;
const IS_OPEN_STAGE_EXPR = `(nl.phone_key IS NULL AND COALESCE(l.stage, '') NOT IN ('Won', 'Lost', 'Future Plan'))`;
const TRIP_EXPR = `COALESCE(NULLIF(TRIM(l.interest), ''), NULLIF(TRIM(b.trip), ''))`;
const DEP_RAW_EXPR = `COALESCE(NULLIF(TRIM(l.departure_date), ''), NULLIF(TRIM(b.departure), ''))`;
const DEP_ISO_EXPR = `(CASE WHEN ${DEP_RAW_EXPR} ~ '^\\d{4}-\\d{2}-\\d{2}' THEN LEFT(${DEP_RAW_EXPR}, 10) ELSE NULL END)`;
const TODAY_IST_EXPR = `to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')`;
const IN7_IST_EXPR = `to_char(((now() AT TIME ZONE 'Asia/Kolkata')::date + 7), 'YYYY-MM-DD')`;

const FILTER_PREDICATES = {
  waiting: `(lm.last_message_direction = 'inbound' AND COALESCE(c.opted_out, FALSE) = FALSE)`,
  unread: `(COALESCE(c.unread_count, 0) > 0 OR COALESCE(c.needs_human, FALSE) = TRUE)`,
  needs_human: `(COALESCE(c.needs_human, FALSE) = TRUE)`,
  due: `(nf.next_follow_up_date IS NOT NULL AND (nf.next_follow_up_date AT TIME ZONE 'Asia/Kolkata')::date <= (now() AT TIME ZONE 'Asia/Kolkata')::date)`,
  hot: `(l.priority = 'Hot')`,
  unassigned: `(${OWNER_EXPR} IS NULL)`,
  noTrip: `(${IS_OPEN_STAGE_EXPR} AND ${TRIP_EXPR} IS NULL)`,
  noDate: `(${IS_OPEN_STAGE_EXPR} AND ${DEP_ISO_EXPR} IS NULL)`,
  soon: `(${IS_OPEN_STAGE_EXPR} AND ${DEP_ISO_EXPR} IS NOT NULL AND ${DEP_ISO_EXPR} >= ${TODAY_IST_EXPR} AND ${DEP_ISO_EXPR} <= ${IN7_IST_EXPR})`,
  past: `(${IS_OPEN_STAGE_EXPR} AND ${DEP_ISO_EXPR} IS NOT NULL AND ${DEP_ISO_EXPR} < ${TODAY_IST_EXPR})`,
};

function buildChatBaseWhere(tenantId, search, user) {
  const params = [tenantId];
  const clauses = [
    `c.tenant_id = $1`,
    `(COALESCE(c.last_message, '') <> '' OR EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m.chat_id = c.id AND m.tenant_id = c.tenant_id LIMIT 1))`,
  ];

  let scopeKey = 'all';
  if (user && shouldScopeToSelf(user, 'whatsapp')) {
    const scopeName = String(user.name || user.email || '').trim();
    scopeKey = `self:${scopeName.toLowerCase()}`;
    params.push(`%${escapeLike(scopeName)}%`);
    const pIdx = params.length;
    clauses.push(`(
      l.assigned_to ILIKE $${pIdx} ESCAPE '\\'
      OR b.team_member ILIKE $${pIdx} ESCAPE '\\'
      OR c.assigned_to ILIKE $${pIdx} ESCAPE '\\'
    )`);
  }

  const cleanSearch = search && String(search).trim() ? String(search).trim() : '';
  if (cleanSearch) {
    params.push(`%${escapeLike(cleanSearch)}%`);
    const sIdx = params.length;
    const digits = cleanSearch.replace(/\D/g, '');
    let phoneClause = '';
    if (digits.length >= 4) {
      params.push(`%${digits}%`);
      const pdIdx = params.length;
      phoneClause = ` OR regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') LIKE $${pdIdx}`;
    }
    clauses.push(`(c.customer_name ILIKE $${sIdx} ESCAPE '\\' OR c.push_name ILIKE $${sIdx} ESCAPE '\\' OR sc.name ILIKE $${sIdx} ESCAPE '\\' OR l.customer_name ILIKE $${sIdx} ESCAPE '\\' OR b.customer_name ILIKE $${sIdx} ESCAPE '\\' OR c.phone ILIKE $${sIdx} ESCAPE '\\' OR c.last_message ILIKE $${sIdx} ESCAPE '\\'${phoneClause})`);
  }

  return { params, clauses, scopeKey, cleanSearch };
}

async function listChats(
  tenantId,
  search,
  user = null,
  {
    limit = 100,
    offset = 0,
    filter = 'all',
    focusNoTrip = false,
    focusNoDate = false,
    focusSoon = false,
    focusPast = false,
    agentFilter = '',
  } = {}
) {
  const { params, clauses } = buildChatBaseWhere(tenantId, search, user);

  const normalizedFilter = String(filter || 'all').trim();
  if (normalizedFilter === 'mine') {
    const me = String(user?.name || '').trim();
    if (!me) {
      clauses.push('FALSE');
    } else {
      params.push(me);
      clauses.push(`(${OWNER_EXPR} = $${params.length})`);
    }
  } else if (normalizedFilter !== 'all' && FILTER_PREDICATES[normalizedFilter]) {
    clauses.push(FILTER_PREDICATES[normalizedFilter]);
  }

  const cleanAgent = String(agentFilter || '').trim();
  if (cleanAgent === '__unassigned__') {
    clauses.push(`(${OWNER_EXPR} IS NULL AND nl.phone_key IS NULL)`);
  } else if (cleanAgent) {
    params.push(cleanAgent);
    clauses.push(`(${OWNER_EXPR} = $${params.length})`);
  }

  if (focusSoon) clauses.push(FILTER_PREDICATES.soon);
  if (focusPast) clauses.push(FILTER_PREDICATES.past);
  if (focusNoTrip && focusNoDate) {
    clauses.push(`(${FILTER_PREDICATES.noTrip} OR ${FILTER_PREDICATES.noDate})`);
  } else if (focusNoTrip) {
    clauses.push(FILTER_PREDICATES.noTrip);
  } else if (focusNoDate) {
    clauses.push(FILTER_PREDICATES.noDate);
  }

  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 100, 1), 250);
  const safeOffset = Math.max(Number.parseInt(offset, 10) || 0, 0);
  params.push(safeLimit, safeOffset);
  const limitIdx = params.length - 1;
  const offsetIdx = params.length;

  const orderBy = focusSoon || focusPast
    ? `${DEP_ISO_EXPR} ASC NULLS LAST, c.last_message_timestamp DESC`
    : `COALESCE(c.is_pinned, FALSE) DESC, c.pinned_at DESC NULLS LAST, c.last_message_timestamp DESC`;

  const sql = `
    SELECT c.*,
           sc.name AS saved_contact_name,
           (nl.phone_key IS NOT NULL) AS is_non_lead,
           l.lead_id AS formatted_lead_id, l.customer_name AS lead_name,
           l.stage AS lead_stage, l.interest AS lead_interest,
           l.departure_date AS lead_departure_date, l.travelers AS lead_travelers,
           l.converted_booking_id AS lead_converted_booking_id,
           ${OWNER_EXPR} AS lead_assigned_to, l.priority AS lead_priority,
           nf.id AS next_follow_up_id,
           nf.next_follow_up_date AS lead_next_follow_up_date,
           nf.note AS next_follow_up_note, nf.activity_type AS next_follow_up_type,
           nf.source_type AS next_follow_up_source_type,
           b.id AS booking_uuid, b.booking_id AS formatted_booking_id, b.customer_name AS booking_name,
           b.trip AS booking_trip, b.departure AS booking_departure, b.members AS booking_members,
           b.travel_status AS booking_travel_status, b.payment_status AS booking_payment_status,
           b.pickup AS booking_pickup,
           lm.last_message_direction,
           lt.id AS pending_transfer_id,
           lt.from_user_name AS pending_transfer_from_name,
           lt.to_user_name AS pending_transfer_to_name,
           lt.reason AS pending_transfer_reason,
           lt.declined_by_target AS pending_transfer_declined_by_target
    ${CHAT_LIST_FROM_SQL}
    WHERE ${clauses.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT $${limitIdx} OFFSET $${offsetIdx}
  `;

  const { rows } = await query(sql, params);
  return rows;
}

async function getChatCounts(tenantId, search = '', user = null) {
  const { params, clauses, scopeKey, cleanSearch } = buildChatBaseWhere(tenantId, search, user);
  const me = String(user?.name || '').trim();

  if (!cleanSearch) {
    const cached = getCachedCounts(tenantId, scopeKey, me);
    if (cached) return cached;
  }

  let mineExpr = 'FALSE';
  if (me) {
    params.push(me);
    mineExpr = `(${OWNER_EXPR} = $${params.length})`;
  }

  const sql = `
    SELECT
      COUNT(*)::int AS "all",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.waiting})::int AS "waiting",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.unread})::int AS "unread",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.needs_human})::int AS "needs_human",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.due})::int AS "due",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.hot})::int AS "hot",
      COUNT(*) FILTER (WHERE ${mineExpr})::int AS "mine",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.unassigned})::int AS "unassigned",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.noTrip})::int AS "noTrip",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.noDate})::int AS "noDate",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.soon})::int AS "soon",
      COUNT(*) FILTER (WHERE ${FILTER_PREDICATES.past})::int AS "past"
    ${CHAT_LIST_FROM_SQL}
    WHERE ${clauses.join(' AND ')}
  `;

  const { rows } = await query(sql, params);
  const counts = rows[0] || {
    all: 0,
    waiting: 0,
    unread: 0,
    needs_human: 0,
    due: 0,
    hot: 0,
    mine: 0,
    unassigned: 0,
    noTrip: 0,
    noDate: 0,
    soon: 0,
    past: 0,
  };

  if (!cleanSearch) {
    setCachedCounts(tenantId, scopeKey, me, counts);
  }
  return counts;
}

async function assignChat(tenantId, chatId, assignedTo) {
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET assigned_to = $1, updated_at = now()
     WHERE id = $2 AND tenant_id = $3
     RETURNING *`,
    [assignedTo || null, chatId, tenantId]
  );
  if (!rows[0]) return null;

  let leadId = rows[0].lead_id;
  if (!leadId && rows[0].phone) {
    leadId = await findLeadIdByPhone(tenantId, rows[0].phone);
    if (leadId) {
      await query(
        `UPDATE whatsapp_chats SET lead_id = $1 WHERE id = $2 AND tenant_id = $3`,
        [leadId, chatId, tenantId]
      );
      rows[0].lead_id = leadId;
    }
  }

  if (leadId) {
    await query(
      `UPDATE leads SET assigned_to = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3`,
      [assignedTo || null, leadId, tenantId]
    );
  }
  invalidateTenantChatCounts(tenantId);
  return rows[0];
}

/** Deletes a chat and its cascaded messages while keeping linked leads/bookings intact. */
async function deleteChat(tenantId, chatId) {
  const followUpRepository = require('./followUpRepository');
  await followUpRepository.cancelPendingFollowUpsForEntity(tenantId, { chatId }).catch(() => {});
  const { rows } = await query(
    `DELETE FROM whatsapp_chats WHERE tenant_id = $1 AND id = $2 RETURNING id`,
    [tenantId, chatId]
  );
  if (rows[0]) invalidateTenantChatCounts(tenantId);
  return rows[0] || null;
}

async function insertChatFollowUp(tenantId, chatId, { note, activityType = 'call', nextFollowUpDate = null, createdBy = '', markDone = false }) {
  if (nextFollowUpDate) {
    const followUpRepository = require('./followUpRepository');
    await followUpRepository.supersedePendingScheduledFollowUps(tenantId, { chatId });
  }
  const isDone = Boolean(markDone && !nextFollowUpDate);
  const { rows } = await query(
    `INSERT INTO follow_up_logs (tenant_id, chat_id, note, activity_type, next_follow_up_date, created_by, status, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [tenantId, chatId, note, activityType, nextFollowUpDate || null, createdBy, isDone ? 'done' : 'pending', isDone ? new Date().toISOString() : null]
  );
  invalidateTenantChatCounts(tenantId);
  return rows[0];
}

async function listChatFollowUps(tenantId, chatId) {
  const { rows } = await query(
    `SELECT * FROM follow_up_logs
     WHERE tenant_id = $1 AND chat_id = $2
     ORDER BY created_at DESC`,
    [tenantId, chatId]
  );
  return rows;
}

/** The single chat behind an open thread, with its CRM context. */
async function getChatWithContext(tenantId, chatId) {
  const { rows } = await query(
    `SELECT c.*,
            sc.name AS saved_contact_name,
            (nl.phone_key IS NOT NULL) AS is_non_lead,
            l.id AS lead_uuid, l.lead_id AS formatted_lead_id, l.customer_name AS lead_name,
            l.stage AS lead_stage, l.interest AS lead_interest, l.notes AS lead_notes,
            l.converted_booking_id AS lead_converted_booking_id,
            COALESCE(NULLIF(TRIM(l.assigned_to), ''), NULLIF(TRIM(c.assigned_to), '')) AS lead_assigned_to, l.priority AS lead_priority,
            l.source AS lead_source, l.created_at AS lead_created_at,
            l.travelers AS lead_travelers, l.departure_date AS lead_departure_date,
            -- The phone as the lead stores it. Customers are keyed on the exact
            -- string, and a chat's number is normalised to 91XXXXXXXXXX, so
            -- anything created from the chat must use this to land on the same
            -- customer as the lead and its bookings.
            l.phone AS lead_phone,
            nf.id AS next_follow_up_id,
            nf.next_follow_up_date AS lead_next_follow_up_date,
            nf.note AS next_follow_up_note, nf.activity_type AS next_follow_up_type,
            nf.source_type AS next_follow_up_source_type,
            b.id AS booking_uuid, b.booking_id AS formatted_booking_id, b.customer_name AS booking_name,
            b.trip AS booking_trip,
            b.total_amount, b.paid, b.remaining, b.travel_status, b.payment_status,
            b.departure AS booking_departure, b.members AS booking_members,
            b.hotel_id AS booking_hotel_id, b.hotel_confirmation_no AS booking_hotel_confirmation_no,
            b.vehicle_type AS booking_vehicle_type, b.driver_name AS booking_driver_name,
            b.driver_phone AS booking_driver_phone, b.vehicle_number AS booking_vehicle_number,
            b.transports AS booking_transports, b.hotels_stay AS booking_hotels_stay,
            b.pickup AS booking_pickup,
            lt.id AS pending_transfer_id,
            lt.from_user_name AS pending_transfer_from_name,
            lt.to_user_name AS pending_transfer_to_name,
            lt.reason AS pending_transfer_reason,
            lt.declined_by_target AS pending_transfer_declined_by_target
     FROM whatsapp_chats c
     LEFT JOIN whatsapp_saved_contacts sc ON sc.tenant_id = c.tenant_id AND sc.phone_key = c.phone_key
     LEFT JOIN whatsapp_non_leads nl ON nl.tenant_id = c.tenant_id AND nl.phone_key = c.phone_key
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN lead_transfers lt ON lt.tenant_id = c.tenant_id AND lt.lead_uuid = l.id AND lt.status = 'pending'
     LEFT JOIN LATERAL (
       SELECT b1.*
         FROM bookings b1
        WHERE b1.tenant_id = c.tenant_id
          AND b1.deleted = FALSE
          AND (
            b1.id = c.booking_id
            OR (l.converted_booking_id IS NOT NULL AND l.converted_booking_id <> '' AND b1.booking_id = l.converted_booking_id)
            OR (c.phone_key IS NOT NULL AND length(c.phone_key) >= 7 AND RIGHT(regexp_replace(b1.phone, '[^0-9]', '', 'g'), 10) = c.phone_key)
          )
        ORDER BY
          (b1.id = c.booking_id) DESC NULLS LAST,
          (l.converted_booking_id IS NOT NULL AND b1.booking_id = l.converted_booking_id) DESC,
          b1.booking_timestamp DESC
        LIMIT 1
     ) b ON TRUE
     -- The next *open* follow-up for this person. leads.next_follow_up_date is
     -- not cleared when a task is marked done, so it would keep saying
     -- "overdue" after the agent had already called.
     LEFT JOIN LATERAL (
       SELECT f.id, f.next_follow_up_date, f.note, f.activity_type,
              CASE
                WHEN f.booking_id IS NOT NULL THEN 'booking'
                WHEN f.lead_id IS NOT NULL THEN 'lead'
                ELSE 'chat'
              END AS source_type
         FROM follow_up_logs f
        WHERE f.tenant_id = c.tenant_id AND f.status = 'pending' AND f.next_follow_up_date IS NOT NULL
          AND (f.lead_id = c.lead_id OR f.booking_id = COALESCE(c.booking_id, b.id) OR f.chat_id = c.id)
        ORDER BY f.next_follow_up_date ASC, f.created_at DESC
        LIMIT 1
     ) nf ON TRUE
     WHERE c.id = $1 AND c.tenant_id = $2`,
    [chatId, tenantId]
  );
  return rows[0] || null;
}

/* ------------------------------------------------------------------ *
 * Messages
 * ------------------------------------------------------------------ */

async function insertMessage(
  tenantId,
  {
    chatId,
    messageId,
    direction,
    sender,
    messageText,
    status,
    messageType = 'text',
    mediaUrl = null,
    mediaFilename = null,
    sentAt = null,
    userId = null,
    replyToMessageId = null,
    quotedSender = null,
    quotedText = null,
    isForwarded = false,
    messageSecret = null,
  }
) {
  const safeMessageId = (messageId && String(messageId).trim())
    ? String(messageId).trim()
    : `${direction || 'msg'}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const cleanMediaFilename = mediaFilename ? String(mediaFilename).trim().slice(0, 255) : null;
  const cleanSecret = messageSecret ? String(messageSecret).trim() : null;

  // When WhatsApp sent it, not when we read it. This was hardcoded to now(),
  // which is wrong for the case offline sync exists to handle: messages that
  // queued while the server was down all arrive at once on reconnect, and
  // stamping them with the moment of reconnection put a 9pm message below an
  // 11pm one. Threads are ordered by this column.
  const timestamp = Number(sentAt) > 0 ? new Date(Number(sentAt) * 1000) : null;

  const { rows, rowCount } = await query(
    `INSERT INTO whatsapp_messages
       (tenant_id, chat_id, message_id, direction, sender, message_text, status, message_type, media_url, media_filename, message_timestamp, user_id,
        reply_to_message_id, quoted_sender, quoted_text, is_forwarded, message_secret)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::timestamptz, now()), $12, $13, $14, $15, $16, $17)
     ON CONFLICT (tenant_id, message_id) DO NOTHING
     RETURNING *`,
    [
      tenantId,
      chatId,
      safeMessageId,
      direction,
      sender,
      messageText,
      status,
      messageType,
      mediaUrl,
      cleanMediaFilename,
      timestamp,
      userId,
      replyToMessageId || null,
      quotedSender || null,
      quotedText || null,
      Boolean(isForwarded),
      cleanSecret,
    ]
  );
  // rowCount 0 means this id is already stored - the echo of a message this
  // server sent, which WhatsApp also delivers back over the socket.
  if (rowCount > 0) invalidateTenantChatCounts(tenantId);
  return { inserted: rowCount > 0, id: rows[0]?.id || null, message: rows[0] || null };
}

async function findMessageByRef(tenantId, chatId, refId) {
  if (!refId) return null;
  const { rows } = await query(
    `SELECT * FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2 AND (id::text = $3 OR message_id = $3)
     LIMIT 1`,
    [tenantId, chatId, String(refId)]
  );
  return rows[0] || null;
}

async function findMessagesByIds(tenantId, messageIds = []) {
  const clean = (Array.isArray(messageIds) ? messageIds : []).map(String).filter(Boolean);
  if (clean.length === 0) return [];
  const { rows } = await query(
    `SELECT * FROM whatsapp_messages
     WHERE tenant_id = $1 AND id::text = ANY($2::text[]) AND deleted_at IS NULL
     ORDER BY message_timestamp ASC, seq ASC`,
    [tenantId, clean]
  );
  return rows;
}

async function findChatMessagesByIds(tenantId, chatId, messageIds = []) {
  const clean = (Array.isArray(messageIds) ? messageIds : []).map(String).filter(Boolean);
  if (clean.length === 0) return [];
  const { rows } = await query(
    `SELECT * FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2 AND id::text = ANY($3::text[]) AND deleted_at IS NULL
     ORDER BY message_timestamp ASC, seq ASC`,
    [tenantId, chatId, clean]
  );
  return rows;
}

async function syncChatLastMessageIfLatest(tenantId, chatId, targetDbIds = [], previewText = '') {
  const clean = (Array.isArray(targetDbIds) ? targetDbIds : [targetDbIds]).map(String).filter(Boolean);
  if (!chatId || clean.length === 0) return false;
  const { rows } = await query(
    `SELECT id FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2
     ORDER BY message_timestamp DESC, seq DESC
     LIMIT 1`,
    [tenantId, chatId]
  );
  if (!rows[0] || !clean.includes(String(rows[0].id))) return false;
  await query(
    `UPDATE whatsapp_chats SET last_message = $1, updated_at = now() WHERE tenant_id = $2 AND id = $3`,
    [String(previewText || '').slice(0, 500), tenantId, chatId]
  );
  return true;
}

async function softDeleteMessages(tenantId, chatId, messageIds = []) {
  const clean = (Array.isArray(messageIds) ? messageIds : []).map(String).filter(Boolean);
  if (clean.length === 0) return 0;
  const { rows } = await query(
    `UPDATE whatsapp_messages
     SET deleted_at = now(), message_text = '', media_url = NULL, media_filename = NULL
     WHERE tenant_id = $1 AND chat_id = $2 AND id::text = ANY($3::text[]) AND deleted_at IS NULL
     RETURNING id`,
    [tenantId, chatId, clean]
  );
  if (rows.length > 0) {
    await syncChatLastMessageIfLatest(tenantId, chatId, rows.map((r) => r.id), '🚫 Message deleted');
    invalidateTenantChatCounts(tenantId);
  }
  return rows.length;
}

async function softDeleteByWhatsAppMessageId(tenantId, whatsappMessageId) {
  if (!whatsappMessageId) return null;
  const { rows } = await query(
    `UPDATE whatsapp_messages
     SET deleted_at = COALESCE(deleted_at, now()),
         message_text = '',
         media_url = NULL,
         media_filename = NULL
     WHERE tenant_id = $1 AND message_id = $2 AND deleted_at IS NULL
     RETURNING id, chat_id, message_id, direction, deleted_at`,
    [tenantId, String(whatsappMessageId)]
  );
  const row = rows[0] || null;
  if (row) {
    await syncChatLastMessageIfLatest(tenantId, row.chat_id, [row.id], '🚫 Message deleted');
    invalidateTenantChatCounts(tenantId);
  }
  return row;
}

async function applyMessageEditRow(tenantId, whereClause, params, newText) {
  const cleanText = String(newText ?? '');
  const { rows } = await query(
    `UPDATE whatsapp_messages
     SET message_text = $1, edited_at = now()
     WHERE ${whereClause} AND deleted_at IS NULL
     RETURNING id, chat_id, message_id, direction, message_type, message_text, edited_at, message_timestamp`,
    [cleanText, ...params]
  );
  const row = rows[0] || null;
  if (row) {
    const preview = cleanText.trim() || (row.message_type && row.message_type !== 'text' ? `[${row.message_type}]` : '');
    if (preview) {
      await syncChatLastMessageIfLatest(tenantId, row.chat_id, [row.id], preview);
    }
  }
  return row;
}

async function updateMessageTextByWhatsAppId(tenantId, whatsappMessageId, newText) {
  if (!whatsappMessageId) return null;
  return applyMessageEditRow(tenantId, 'tenant_id = $2 AND message_id = $3', [tenantId, String(whatsappMessageId)], newText);
}

async function editMessageById(tenantId, chatId, dbMessageId, newText) {
  if (!dbMessageId) return null;
  return applyMessageEditRow(
    tenantId,
    'tenant_id = $2 AND chat_id = $3 AND id::text = $4',
    [tenantId, chatId, String(dbMessageId)],
    newText
  );
}

/**
 * One page of a thread: the newest `limit` messages, or the `limit` messages
 * just before `beforeId` when the agent scrolls up. Returned oldest-first.
 *
 * This used to be `ORDER BY ... ASC LIMIT 300`, which is the *oldest* 300 -
 * once a chat passed 300 messages its newest ones never showed at all.
 */
async function listMessages(tenantId, chatId, { limit = 50, beforeId = null } = {}) {
  // One chat, one thread. A previous version also pulled in messages from any
  // other chat sharing the last ten digits, which made the thread disagree
  // with the chat list beside it and hid the fact that duplicates existed at
  // all. Duplicates are merged once at boot instead, and findChatByPhone()
  // already matches on the ten-digit suffix so new ones are not created.
  //
  // One extra row is fetched to learn whether an older page exists.
  const { rows } = await query(
    `SELECT m.*, u.name AS agent_name
       FROM whatsapp_messages m
       LEFT JOIN users u ON u.id = m.user_id
      WHERE m.chat_id = $1 AND m.tenant_id = $2
        AND ($4::uuid IS NULL OR (m.message_timestamp, m.seq) < (
              SELECT c.message_timestamp, c.seq FROM whatsapp_messages c
               WHERE c.id = $4 AND c.tenant_id = $2))
      -- seq breaks ties. WhatsApp timestamps are whole seconds, so a burst of
      -- messages shares one, and ordering by the timestamp alone leaves those
      -- in an order Postgres may change between two identical queries - which
      -- the inbox runs every few seconds.
      ORDER BY m.message_timestamp DESC, m.seq DESC
      LIMIT $3`,
    [chatId, tenantId, limit + 1, beforeId]
  );
  const hasMore = rows.length > limit;
  return { messages: rows.slice(0, limit).reverse(), hasMore };
}

/**
 * Records that this customer asked to stop being messaged.
 *
 * Honouring "STOP" is not politeness. A customer who cannot make the messages
 * end blocks and reports the number instead, and block rate is the strongest
 * single signal behind a WhatsApp ban. Switching the AI off at the same time
 * means nothing automated can answer them again by accident.
 */
async function clearWelcomeMessageClaim(tenantId, chatId) {
  await query(
    `UPDATE whatsapp_chats SET welcome_sent_at = NULL WHERE tenant_id = $1 AND id = $2`,
    [tenantId, chatId]
  );
}

/**
 * Atomically claims the one-time default greeting slot for a brand-new inbound
 * conversation that has never received an outbound reply yet.
 */
async function claimWelcomeMessageSlot(tenantId, chatId) {
  const { rows } = await query(
    `UPDATE whatsapp_chats
        SET welcome_sent_at = now(), updated_at = now()
      WHERE tenant_id = $1
        AND id = $2
        AND welcome_sent_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM whatsapp_messages m
           WHERE m.chat_id = whatsapp_chats.id
             AND m.tenant_id = $1
             AND m.direction = 'outbound'
        )
      RETURNING id`,
    [tenantId, chatId]
  );
  return rows.length > 0;
}

async function setChatOptedOut(tenantId, chatId, optedOut) {
  await query(
    `UPDATE whatsapp_chats
        SET opted_out = $3,
            opted_out_at = CASE WHEN $3 THEN now() ELSE NULL END,
            ai_enabled = CASE WHEN $3 THEN FALSE ELSE ai_enabled END,
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, chatId, optedOut]
  );
  invalidateTenantChatCounts(tenantId);
}

async function getLastMessage(tenantId, chatId) {
  const { rows } = await query(
    `SELECT direction, sender, message_text FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2 AND direction <> 'internal' AND deleted_at IS NULL
     ORDER BY message_timestamp DESC LIMIT 1`,
    [tenantId, chatId]
  );
  return rows[0] || null;
}

async function getLastInboundMessage(tenantId, chatId) {
  const { rows } = await query(
    `SELECT message_text FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2 AND direction = 'inbound' AND deleted_at IS NULL
     ORDER BY message_timestamp DESC LIMIT 1`,
    [tenantId, chatId]
  );
  return rows[0]?.message_text || '';
}

async function getMessageTextByMessageId(tenantId, messageId) {
  if (!messageId) return null;
  const { rows } = await query(
    `SELECT message_text FROM whatsapp_messages WHERE tenant_id = $1 AND message_id = $2 LIMIT 1`,
    [tenantId, String(messageId)]
  );
  return rows[0]?.message_text || null;
}

async function getMessageMetaByWhatsAppId(tenantId, messageId) {
  if (!messageId) return null;
  const { rows } = await query(
    `SELECT m.id, m.chat_id, m.direction, m.message_text, m.message_secret, c.jid AS chat_jid, c.phone AS chat_phone
     FROM whatsapp_messages m
     JOIN whatsapp_chats c ON c.id = m.chat_id
     WHERE m.tenant_id = $1 AND m.message_id = $2
     LIMIT 1`,
    [tenantId, String(messageId)]
  );
  return rows[0] || null;
}

async function saveMessageSecret(tenantId, messageId, messageSecret) {
  if (!messageId || !messageSecret) return false;
  const { rowCount } = await query(
    `UPDATE whatsapp_messages
     SET message_secret = $1
     WHERE tenant_id = $2 AND message_id = $3 AND message_secret IS NULL`,
    [String(messageSecret).trim(), tenantId, String(messageId)]
  );
  return rowCount > 0;
}

/** Recent turns for AI context, oldest first. */
async function getRecentHistory(tenantId, phone, limit = 10) {
  const { rows } = await query(
    `SELECT direction, sender, message_text, message_timestamp
     FROM whatsapp_messages
     WHERE tenant_id = $1
       AND direction <> 'internal'
       AND deleted_at IS NULL
       AND chat_id = (
         SELECT id FROM whatsapp_chats WHERE tenant_id = $1 AND phone = $2 LIMIT 1
       )
     ORDER BY message_timestamp DESC
     LIMIT $3`,
    [tenantId, phone, limit]
  );
  return rows.reverse();
}

/**
 * Advances a message's delivery state, never rewinds it.
 *
 * Baileys emits `messages.update` out of order, so a read receipt can land
 * before the delivery one. A plain `SET status` therefore turned a blue tick
 * back into a single tick. Scoped to the tenant too: message ids come from
 * WhatsApp, not from us, and nothing should be able to touch another tenant's
 * rows by guessing one.
 */
const STATUS_RANK = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

async function updateMessageStatus(tenantId, messageId, status) {
  if (!(status in STATUS_RANK)) return;

  await query(
    `UPDATE whatsapp_messages
        SET status = $1
      WHERE message_id = $2
        AND tenant_id = $3
        AND COALESCE(
              CASE status
                WHEN 'pending' THEN 0 WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2
                WHEN 'read' THEN 3 WHEN 'failed' THEN 4
              END, -1) < $4`,
    [status, messageId, tenantId, STATUS_RANK[status]]
  );
}

/* ------------------------------------------------------------------ *
 * Lead linking
 * ------------------------------------------------------------------ */

/** Suffix and digit-normalized match, since the stored number and WhatsApp may disagree on the country code. */
async function findLeadIdByPhone(tenantId, phone) {
  const rawDigits = String(phone || '').replace(/\D+/g, '');
  const last10 = rawDigits.slice(-10);
  const { rows } = await query(
    `SELECT id FROM leads
     WHERE tenant_id = $1
       AND deleted = FALSE
       AND (
         phone = $2
         OR phone LIKE '%' || $2
         OR $2 LIKE '%' || phone
         OR ($3 <> '' AND regexp_replace(phone, '\\D', '', 'g') LIKE '%' || $3)
       )
     ORDER BY created_at DESC
     LIMIT 1`,
    [tenantId, phone, last10]
  );
  return rows[0]?.id || null;
}

/**
 * Resolves the latest non-deleted Lead & Booking profile for a phone number so
 * outbound/draft chats carry the real CRM customer name and context immediately.
 */
async function findCustomerProfileByPhone(tenantId, phone) {
  const rawDigits = String(phone || '').replace(/\D+/g, '');
  const last10 = rawDigits.slice(-10);

  const { rows: leadRows } = await query(
    `SELECT id, lead_id, customer_name, stage, interest, notes, converted_booking_id,
            assigned_to, priority, source, created_at, phone, travelers, departure_date
     FROM leads
     WHERE tenant_id = $1
       AND deleted = FALSE
       AND (
         phone = $2
         OR phone LIKE '%' || $2
         OR $2 LIKE '%' || phone
         OR ($3 <> '' AND length($3) >= 7 AND RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $3)
       )
     ORDER BY created_at DESC
     LIMIT 1`,
    [tenantId, phone, last10]
  );
  const lead = leadRows[0] || null;

  const { rows: bookingRows } = await query(
    `SELECT id, booking_id, customer_name, trip, total_amount, paid, remaining,
            travel_status, payment_status, departure, members, team_member,
            hotel_id, hotel_confirmation_no, vehicle_type, driver_name,
            driver_phone, vehicle_number, transports, hotels_stay, pickup
     FROM bookings
     WHERE tenant_id = $1
       AND deleted = FALSE
       AND (
         ($3::text IS NOT NULL AND $3::text <> '' AND booking_id = $3)
         OR ($2 <> '' AND length($2) >= 7 AND RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $2)
       )
     ORDER BY ($3::text IS NOT NULL AND booking_id = $3) DESC, booking_timestamp DESC
     LIMIT 1`,
    [tenantId, last10, lead?.converted_booking_id || null]
  );
  const booking = bookingRows[0] || null;

  const customerName = String(lead?.customer_name || booking?.customer_name || '').trim();
  return {
    lead,
    booking,
    leadId: lead?.id || null,
    bookingId: booking?.id || null,
    assignedTo: String(lead?.assigned_to || booking?.team_member || '').trim(),
    customerName,
  };
}

/** Fills missing customer_name / lead_id / booking_id / assigned_to on an existing chat from CRM without overwriting known values. */
async function fillMissingChatProfile(tenantId, chatId, { customerName, leadId, bookingId = null, assignedTo = '' }) {
  if (!chatId || (!customerName && !leadId && !bookingId && !assignedTo)) return null;
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET customer_name = COALESCE(NULLIF(NULLIF(customer_name, ''), 'WhatsApp Contact'), NULLIF($3, ''), customer_name),
         lead_id = COALESCE(lead_id, $4),
         booking_id = COALESCE(booking_id, $5),
         assigned_to = COALESCE(NULLIF(assigned_to, ''), NULLIF($6, ''), assigned_to),
         updated_at = now()
     WHERE id = $1 AND tenant_id = $2
     RETURNING *`,
    [chatId, tenantId, customerName || '', leadId || null, bookingId || null, assignedTo || '']
  );
  if (rows[0]) invalidateTenantChatCounts(tenantId);
  return rows[0] || null;
}

/**
 * Resolves either an active conversation (`existingChatId`) or a transient
 * in-memory `draftChat` carrying full Lead/Booking CRM context so opening a
 * first-time WhatsApp chat never creates an empty ghost row before a message is sent.
 */
async function getDraftChatContext(tenantId, phone, { transport = 'web', aiEnabled = false } = {}) {
  const existing = await findChatByPhone(tenantId, phone);
  if (existing) {
    const hasLastMessage = Boolean(existing.last_message && String(existing.last_message).trim());
    let hasMessages = hasLastMessage;
    if (!hasMessages) {
      const { rows } = await query(
        `SELECT 1 FROM whatsapp_messages WHERE chat_id = $1 AND tenant_id = $2 LIMIT 1`,
        [existing.id, tenantId]
      );
      hasMessages = rows.length > 0;
    }
    if (hasMessages) {
      return { existingChatId: existing.id, draftChat: null };
    }
  }

  const profile = await findCustomerProfileByPhone(tenantId, phone);
  let nextFollowUp = null;
  if (profile.lead?.id || profile.booking?.id) {
    const { rows: fuRows } = await query(
      `SELECT id, next_follow_up_date, note, activity_type,
              CASE WHEN booking_id IS NOT NULL THEN 'booking' WHEN lead_id IS NOT NULL THEN 'lead' ELSE 'chat' END AS source_type
       FROM follow_up_logs
       WHERE tenant_id = $1 AND status = 'pending' AND next_follow_up_date IS NOT NULL
         AND (lead_id = $2 OR booking_id = $3)
       ORDER BY next_follow_up_date ASC, created_at DESC
       LIMIT 1`,
      [tenantId, profile.lead?.id || null, profile.booking?.id || null]
    );
    nextFollowUp = fuRows[0] || null;
  }

  const draftChat = {
    id: null,
    isDraft: true,
    tenant_id: tenantId,
    phone,
    jid: `${phone}@s.whatsapp.net`,
    customer_name: profile.customerName || '',
    lead_name: profile.lead?.customer_name || null,
    booking_name: profile.booking?.customer_name || null,
    lead_id: profile.lead?.id || null,
    lead_uuid: profile.lead?.id || null,
    formatted_lead_id: profile.lead?.lead_id || null,
    lead_stage: profile.lead?.stage || null,
    lead_interest: profile.lead?.interest || null,
    lead_notes: profile.lead?.notes || null,
    lead_converted_booking_id: profile.lead?.converted_booking_id || null,
    lead_assigned_to: profile.lead?.assigned_to || null,
    assigned_to: profile.lead?.assigned_to || null,
    lead_priority: profile.lead?.priority || null,
    lead_source: profile.lead?.source || null,
    lead_created_at: profile.lead?.created_at || null,
    lead_travelers: profile.lead?.travelers || null,
    lead_departure_date: profile.lead?.departure_date || null,
    lead_phone: profile.lead?.phone || null,
    next_follow_up_id: nextFollowUp?.id || null,
    lead_next_follow_up_date: nextFollowUp?.next_follow_up_date || null,
    next_follow_up_note: nextFollowUp?.note || null,
    next_follow_up_type: nextFollowUp?.activity_type || null,
    next_follow_up_source_type: nextFollowUp?.source_type || null,
    booking_id: profile.booking?.id || null,
    booking_uuid: profile.booking?.id || null,
    formatted_booking_id: profile.booking?.booking_id || null,
    booking_trip: profile.booking?.trip || null,
    total_amount: profile.booking?.total_amount ?? null,
    paid: profile.booking?.paid ?? null,
    remaining: profile.booking?.remaining ?? null,
    travel_status: profile.booking?.travel_status || null,
    payment_status: profile.booking?.payment_status || null,
    booking_departure: profile.booking?.departure || null,
    booking_members: profile.booking?.members || null,
    booking_hotel_id: profile.booking?.hotel_id || null,
    booking_hotel_confirmation_no: profile.booking?.hotel_confirmation_no || null,
    booking_vehicle_type: profile.booking?.vehicle_type || null,
    booking_driver_name: profile.booking?.driver_name || null,
    booking_driver_phone: profile.booking?.driver_phone || null,
    booking_vehicle_number: profile.booking?.vehicle_number || null,
    booking_transports: profile.booking?.transports || null,
    booking_hotels_stay: profile.booking?.hotels_stay || null,
    booking_pickup: profile.booking?.pickup || null,
    ai_enabled: aiEnabled,
    needs_human: false,
    transport,
    last_inbound_at: null,
  };

  return { existingChatId: null, draftChat };
}

async function setChatLeadId(tenantId, chatId, leadUuid) {
  const { rows } = await query(
    `UPDATE whatsapp_chats SET lead_id = $1, updated_at = now() WHERE tenant_id = $2 AND id = $3 RETURNING *`,
    [leadUuid, tenantId, chatId]
  );
  if (rows[0]) invalidateTenantChatCounts(tenantId);
  return rows[0] || null;
}

async function createLeadFromWhatsapp(tenantId, {
  customerName, phone, assignedTo = null,
  source = 'WhatsApp Inbound', interest = '', notes = 'Auto-created from WhatsApp chat',
}) {
  const formattedPhone = canonicalPhone(phone);
  for (let attempt = 0; attempt < 5; attempt++) {
    const seq = await query(`SELECT nextval('leads_seq') AS num`);
    const leadCode = `LEAD-${seq.rows[0].num}`;

    try {
      const { rows } = await query(
        `INSERT INTO leads (tenant_id, lead_id, customer_name, phone, assigned_to, source, interest, stage, notes, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'New', $8, now(), now())
         RETURNING id`,
        [tenantId, leadCode, customerName, formattedPhone, assignedTo || null, source, interest, notes]
      );
      const createdId = rows[0]?.id || null;
      if (createdId) invalidateTenantChatCounts(tenantId);
      if (!assignedTo && createdId) {
        Promise.resolve()
          .then(() => {
            const websocketService = require('../services/websocketService');
            const leadTransferService = require('../services/leadTransferService');
            websocketService.broadcastToTenant(tenantId, {
              type: 'LEAD_CREATED',
              leadId: createdId,
              leadCode,
            });
            return leadTransferService.broadcastPoolUpdated(tenantId);
          })
          .catch(() => {});
      }
      return { id: createdId, leadCode };
    } catch (err) {
      if (err.code === '23505') {
        await query(`
          SELECT setval('leads_seq', (
            SELECT COALESCE(MAX(regexp_replace(lead_id, '[^0-9]', '', 'g')::bigint), 1000)
            FROM leads WHERE lead_id ~ '^LEAD-[0-9]+$'
          ) + 1)
        `);
        continue;
      }
      throw err;
    }
  }
}

/* ------------------------------------------------------------------ *
 * Quick replies
 * ------------------------------------------------------------------ */

/**
 * Canned replies for the composer's "/" picker.
 *
 * Read from whatsapp_templates, which is what the Settings screen writes to.
 * A separate whatsapp_quick_replies table briefly existed for this and meant
 * a shortcut saved in Settings never appeared in the chat - two stores for
 * one idea. Settings owns creating and editing them; this is read-only.
 *
 * Only type = 'text' entries qualify: 'template' rows are Meta-approved
 * WABA templates, which cannot be sent as free text.
 */
async function listQuickReplies(tenantId) {
  const { rows } = await query(
    `SELECT id, name, body FROM whatsapp_templates
     WHERE tenant_id = $1 AND type = 'text'
     ORDER BY name ASC`,
    [tenantId]
  );

  // The Settings form lets people type the shortcut with or without the
  // leading slash, so it is normalised here rather than at every call site.
  return rows.map((r) => ({
    id: r.id,
    shortcut: String(r.name || '').replace(/^\//, '').toLowerCase(),
    message: r.body,
  }));
}

module.exports = {
  claimWelcomeMessageSlot,
  clearWelcomeMessageClaim,
  setChatOptedOut,
  getSession,
  getAutopilotDefault,
  getIgnoreSavedContacts,
  setIgnoreSavedContacts,
  upsertSavedContacts,
  removeSavedContact,
  isSavedContact,
  countSavedContacts,
  getSavedContactName,
  saveQrCode,
  markConnected,
  markLoggedOut,
  setSessionStatus,
  setAutopilotDefault,
  listResumableTenantIds,
  findChatByPhone,
  findChatById,
  createChat,
  recordInboundOnChat,
  countChatsByAiState,
  listWaitingAiChatIds,
  setAiEnabledForAllChats,
  recordAiReplyOnChat,
  recordHumanReplyOnChat,
  flagChatForHuman,
  setChatAiEnabled,
  clearUnread,
  setChatUnread,
  setChatPinned,
  listChats,
  getChatCounts,
  getChatWithContext,
  insertMessage,
  findMessageByRef,
  findMessagesByIds,
  findChatMessagesByIds,
  softDeleteMessages,
  softDeleteByWhatsAppMessageId,
  updateMessageTextByWhatsAppId,
  editMessageById,
  listMessages,
  getLastMessage,
  getLastInboundMessage,
  getMessageTextByMessageId,
  getMessageMetaByWhatsAppId,
  saveMessageSecret,
  getRecentHistory,
  updateMessageStatus,
  findLeadIdByPhone,
  findCustomerProfileByPhone,
  fillMissingChatProfile,
  getDraftChatContext,
  setChatLeadId,
  createLeadFromWhatsapp,
  listQuickReplies,
  assignChat,
  deleteChat,
  insertChatFollowUp,
  listChatFollowUps,
};
