const { query } = require('../config/db');

/**
 * Get all active chats for a tenant.
 */
async function getChats(tenantId) {
  const { rows } = await query(
    `SELECT * FROM whatsapp_chats 
     WHERE tenant_id = $1 
     ORDER BY last_message_timestamp DESC`,
    [tenantId]
  );
  return rows;
}

/**
 * Get all messages for a specific chat ID.
 */
async function getChatMessages(tenantId, chatId) {
  const { rows } = await query(
    `SELECT * FROM whatsapp_messages 
     WHERE tenant_id = $1 AND chat_id = $2 
     ORDER BY message_timestamp ASC`,
    [tenantId, chatId]
  );
  return rows;
}

/**
 * Mark all messages in a chat as read by resetting unread_count.
 */
async function resetUnreadCount(tenantId, chatId) {
  const { rows } = await query(
    `UPDATE whatsapp_chats 
     SET unread_count = 0, updated_at = now() 
     WHERE tenant_id = $1 AND id = $2 
     RETURNING *`,
    [tenantId, chatId]
  );
  return rows[0];
}

/** Exact phone match - used by the legacy /start-chat and /chats/:id/send
 * endpoints, which key on the raw normalized phone rather than the
 * phone_key fuzzy-match findChatByPhone in whatsappWebRepository uses. */
async function findChatByPhone(tenantId, phone) {
  const { rows } = await query(
    `SELECT * FROM whatsapp_chats WHERE tenant_id = $1 AND phone = $2`,
    [tenantId, phone]
  );
  return rows[0] || null;
}

async function findChatById(tenantId, chatId) {
  const { rows } = await query(
    `SELECT * FROM whatsapp_chats WHERE tenant_id = $1 AND id = $2`,
    [tenantId, chatId]
  );
  return rows[0] || null;
}

/** A bare, human-handled chat row for a number nobody has messaged yet -
 * created so the CRM inbox has something to show before the first real
 * message exists. */
async function createBareChat(tenantId, { phone, customerName }) {
  const { rows } = await query(
    `INSERT INTO whatsapp_chats (tenant_id, phone, customer_name, last_message, last_message_timestamp, unread_count, ai_enabled)
     VALUES ($1, $2, $3, $4, now(), 0, FALSE)
     RETURNING *`,
    [tenantId, phone, customerName, 'Chat initiated']
  );
  return rows[0];
}

async function setChatAiEnabled(tenantId, chatId, enabled) {
  const { rows } = await query(
    `UPDATE whatsapp_chats SET ai_enabled = $1, updated_at = now() WHERE tenant_id = $2 AND id = $3 RETURNING *`,
    [enabled, tenantId, chatId]
  );
  return rows[0] || null;
}

/** Links a chat to the lead it spawned. The Cloud API webhook path creates
 * the lead a step after the chat row already exists, unlike the Baileys/QR
 * path which sets this at chat-creation time - this is that missing second
 * step, kept separate so it only ever adds the link, never clears one an
 * agent (or the other transport) already set. */
async function setChatLeadId(tenantId, chatId, leadUuid) {
  const { rows } = await query(
    `UPDATE whatsapp_chats SET lead_id = $1, updated_at = now() WHERE tenant_id = $2 AND id = $3 AND lead_id IS NULL RETURNING *`,
    [leadUuid, tenantId, chatId]
  );
  return rows[0] || null;
}

/** Suffix match, same convention as bookingRepository.existsByPhone - a chat's
 * phone and a booking's phone don't always agree on a country-code prefix.
 * Only ever claims an unlinked chat, same "never overwrite" rule as
 * setChatLeadId - a repeat customer's newest booking doesn't bump an older
 * one already showing in their thread. */
async function linkBookingToChatByPhone(tenantId, phone, bookingUuid) {
  const digits = String(phone || '').replace(/\D+/g, '');
  const phoneKey = digits.length > 10 ? digits.slice(-10) : digits;
  await query(
    `UPDATE whatsapp_chats c
     SET booking_id = $1, updated_at = now()
     WHERE c.tenant_id = $2
       AND (
         c.booking_id IS NULL
         OR NOT EXISTS (
           SELECT 1 FROM bookings b WHERE b.id = c.booking_id AND b.deleted = FALSE
         )
       )
       AND (
         c.phone = $3
         OR c.phone LIKE $4
         OR $3 LIKE '%' || c.phone
         OR ($5 <> '' AND length($5) >= 7 AND c.phone_key = $5)
       )`,
    [bookingUuid, tenantId, phone, `%${phone}`, phoneKey]
  );
}

/** Same shape as setChatAiEnabled but also clears an active human-handoff
 * flag - used by the /management endpoint, which lets an agent explicitly
 * pick 'ai' or 'human' rather than just toggling. */
async function setChatManagement(tenantId, chatId, enableAi) {
  const { rows } = await query(
    `UPDATE whatsapp_chats
     SET ai_enabled = $1, needs_human = FALSE, handoff_reason = NULL, updated_at = now()
     WHERE tenant_id = $2 AND id = $3
     RETURNING *`,
    [enableAi, tenantId, chatId]
  );
  return rows[0] || null;
}

/** Cheap early-exit before any media download or AI work starts, ahead of
 * saveMessage's own internal dedup (which still runs - this only saves the
 * wasted work of a redelivered webhook message, it isn't the only guard). */
async function messageExistsByMessageId(tenantId, messageId) {
  const { rows } = await query(
    `SELECT id FROM whatsapp_messages WHERE message_id = $1 AND tenant_id = $2 LIMIT 1`,
    [messageId, tenantId]
  );
  return rows.length > 0;
}

/** Whether a newer inbound message than `afterMessageRowId` has already
 * landed on this chat - the AI auto-reply debounce's "only the last message
 * in a burst replies" check. */
async function findNewerInboundMessage(tenantId, chatId, afterMessageRowId) {
  const { rows } = await query(
    `SELECT id, message_text FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2 AND direction = 'inbound' AND id > $3
     ORDER BY id DESC LIMIT 1`,
    [tenantId, chatId, afterMessageRowId]
  );
  return rows[0] || null;
}

/** The last few inbound messages on a chat, oldest first - combines a burst
 * of messages the customer sent in quick succession into one AI prompt. */
async function listRecentInboundMessages(tenantId, chatId, limit = 3) {
  const { rows } = await query(
    `SELECT message_text FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id = $2 AND direction = 'inbound'
     ORDER BY id DESC LIMIT $3`,
    [tenantId, chatId, limit]
  );
  return rows.map((r) => r.message_text).reverse();
}

function normalizePhone(phone = '') {
  // Instagram conversations are keyed as "IG_<handle>" in this same column.
  // Stripping non-digits from those left an empty string, so every Instagram
  // chat for a tenant collapsed into one row keyed on '' - different people's
  // DMs landing in a single thread. Handles pass through untouched.
  if (String(phone).startsWith('IG_')) return String(phone).trim();

  let clean = phone.replace(/\D/g, '');
  // Remove leading zeros
  clean = clean.replace(/^0+/, '');
  // Prepend country code 91 if it is a 10 digit number
  if (clean.length === 10) {
    clean = '91' + clean;
  }
  return clean;
}

/**
 * Save an incoming or outgoing message.
 * Handles creating or updating the chat header in a single database transaction/block.
 */
async function saveMessage(tenantId, phone, direction, text, customerName = '', incrementUnread = 0, messageId = null, status = 'sent', timestamp = null, messageType = 'text', mediaUrl = null, aiEnabled = false, sender = direction === 'inbound' ? 'customer' : 'agent') {
  const cleanPhone = normalizePhone(phone);

  // Meta delivers webhooks at least once, so the same message id genuinely
  // arrives more than once. Bail out before touching anything: re-running the
  // body would bump unread_count a second time and, now that message_id is
  // unique, the insert would throw and the caller would log a false failure.
  if (messageId) {
    const existing = await query(
      `SELECT m.*, c.id AS chat_pk FROM whatsapp_messages m
       JOIN whatsapp_chats c ON c.id = m.chat_id
       WHERE m.tenant_id = $1 AND m.message_id = $2`,
      [tenantId, messageId]
    );
    if (existing.rows.length) {
      const chatRow = await query(`SELECT * FROM whatsapp_chats WHERE id = $1`, [existing.rows[0].chat_pk]);
      return { chat: chatRow.rows[0], message: existing.rows[0], duplicate: true };
    }
  }
  
  // The chat header, found or created in one statement.
  //
  // This path and the WhatsApp Web path write to the same whatsapp_chats table
  // but normalise phone numbers differently - this one forces a 91 prefix,
  // Baileys stores whatever WhatsApp sends - so the same person can arrive as
  // "919812345678" here and "9812345678" there. A lookup on `phone = $2` did
  // not see the other spelling, so it fell through to a plain INSERT, which
  // now violates the unique index on (tenant_id, phone_key) and threw. The
  // webhook swallows exceptions, so the customer's message just vanished.
  //
  // Conflicting on phone_key - the last ten digits - makes both paths land on
  // the same row whichever spelling arrives first.
  const msgTimestamp = timestamp ? new Date(parseInt(timestamp) * 1000) : new Date();

  const existingChat = await query(
    `SELECT * FROM whatsapp_chats
      WHERE tenant_id = $1
        AND phone_key = CASE
              WHEN length(regexp_replace($2, '[^0-9]', '', 'g')) >= 10
                THEN right(regexp_replace($2, '[^0-9]', '', 'g'), 10)
              ELSE lower($2)
            END`,
    [tenantId, cleanPhone]
  );

  const nameToUse = customerName || existingChat.rows[0]?.customer_name || cleanPhone;

  // A message that genuinely arrived from Meta proves this chat is a Cloud
  // API conversation, so replies must go back the same way. The mirror of
  // recordInboundOnChat's `transport = 'web'`. Only inbound counts - our own
  // outbound saves say nothing about where the customer is.
  const isInbound = direction === 'inbound';

  const upsert = await query(
    `INSERT INTO whatsapp_chats
       (tenant_id, phone, customer_name, last_message, last_message_timestamp, unread_count, ai_enabled, transport, last_inbound_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $8::boolean THEN 'cloud_api' ELSE 'web' END,
             CASE WHEN $8::boolean THEN now() END)
     ON CONFLICT (tenant_id, phone_key) DO UPDATE SET
       last_message = EXCLUDED.last_message,
       last_message_timestamp = EXCLUDED.last_message_timestamp,
       unread_count = whatsapp_chats.unread_count + EXCLUDED.unread_count,
       customer_name = COALESCE(NULLIF(whatsapp_chats.customer_name, ''), EXCLUDED.customer_name),
       transport = CASE WHEN $8::boolean THEN 'cloud_api' ELSE whatsapp_chats.transport END,
       last_inbound_at = CASE WHEN $8::boolean THEN now() ELSE whatsapp_chats.last_inbound_at END,
       updated_at = now()
     RETURNING *`,
    [tenantId, cleanPhone, nameToUse, text, msgTimestamp, incrementUnread, aiEnabled, isInbound]
  );
  const chat = upsert.rows[0];

  // Not every caller has a provider message id - an AI handoff notice and some
  // internal sends have none, and message_id is NOT NULL with a unique index
  // on it. Those inserts used to fail and get swallowed by the caller's
  // try/catch, so the message silently never appeared. A synthetic id keeps
  // the row valid and stays unique.
  const storedMessageId =
    messageId || `local_${direction}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  // Insert the message
  const msgRes = await query(
    `INSERT INTO whatsapp_messages (tenant_id, chat_id, direction, message_text, message_id, status, message_timestamp, message_type, media_url, sender)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [tenantId, chat.id, direction, text, storedMessageId, status, msgTimestamp, messageType, mediaUrl, sender]
  );

  return { chat, message: msgRes.rows[0] };
}

/**
 * How far along a message is. Higher wins.
 *
 * Meta delivers status webhooks out of order - "read" routinely arrives before
 * "delivered" - and each one used to overwrite whatever was stored, so a
 * message the customer had already read could drop back to "delivered" and the
 * tick in the UI went backwards. `failed` ranks highest because it is terminal
 * information the agent must not lose.
 */
const STATUS_RANK = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/**
 * Update message delivery/read status by Meta's message ID.
 *
 * Scoped to the tenant. It used to match on message_id alone, so a status
 * event - which arrives on an unauthenticated webhook - could update a row
 * belonging to any tenant on the platform.
 *
 * A status that is not an advance is ignored, and an unknown status is
 * rejected outright rather than stored.
 */
async function updateMessageStatus(tenantId, messageId, status) {
  if (!(status in STATUS_RANK)) return null;

  const { rows } = await query(
    `UPDATE whatsapp_messages
        SET status = $1
      WHERE message_id = $2
        AND tenant_id = $3
        AND COALESCE(
              CASE status
                WHEN 'pending' THEN 0 WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2
                WHEN 'read' THEN 3 WHEN 'failed' THEN 4
              END, -1) < $4
      RETURNING *`,
    [status, messageId, tenantId, STATUS_RANK[status]]
  );

  // No row means either the message is not ours, or it is already at or past
  // this status. Callers treat both as "nothing to do".
  return rows[0] || null;
}

module.exports = {
  getChats,
  getChatMessages,
  resetUnreadCount,
  saveMessage,
  updateMessageStatus,
  findChatByPhone,
  findChatById,
  createBareChat,
  setChatAiEnabled,
  setChatManagement,
  setChatLeadId,
  linkBookingToChatByPhone,
  messageExistsByMessageId,
  findNewerInboundMessage,
  listRecentInboundMessages,
};
