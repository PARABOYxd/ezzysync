const { query } = require('../config/db');

async function createBroadcastLog(
  tenantId,
  { templateId, templateName, sentBy, requestedCount, sentCount, failedCount = 0, status = 'completed', userId = null }
) {
  const { rows } = await query(
    `INSERT INTO broadcast_logs (tenant_id, template_id, template_name, sent_by, requested_count, sent_count, failed_count, status, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      tenantId,
      templateId || null,
      templateName || '',
      sentBy || '',
      requestedCount || 0,
      sentCount || 0,
      failedCount || 0,
      status || 'completed',
      userId || null,
    ]
  );
  return rows[0];
}

/** One INSERT for the whole batch rather than one per recipient - a
 * broadcast can be up to MAX_RECIPIENTS (200) rows. */
async function insertRecipients(tenantId, broadcastId, recipients) {
  if (!recipients.length) return;

  const cols = ['broadcast_id', 'tenant_id', 'lead_id', 'lead_code', 'customer_name', 'phone', 'chat_id', 'message_id', 'sent', 'status', 'error'];
  const flatValues = [];
  const rows = recipients.map((r, i) => {
    const status = r.status || (r.sent ? 'sent' : 'failed');
    const rowValues = [
      broadcastId,
      tenantId,
      r.leadId || null,
      r.leadCode || '',
      r.customerName || '',
      r.phone || '',
      r.chatId || null,
      r.messageId || null,
      Boolean(r.sent),
      status,
      r.error || null,
    ];
    flatValues.push(...rowValues);
    const base = i * cols.length;
    return `(${cols.map((_, j) => `$${base + j + 1}`).join(', ')})`;
  }).join(', ');

  await query(
    `INSERT INTO broadcast_recipients (${cols.join(', ')}) VALUES ${rows}`,
    flatValues
  );
}

async function getBroadcastLog(tenantId, broadcastId) {
  const { rows } = await query(
    `SELECT * FROM broadcast_logs WHERE tenant_id = $1 AND id = $2`,
    [tenantId, broadcastId]
  );
  return rows[0] || null;
}

async function updateBroadcastStatus(tenantId, broadcastId, { status, sentCount, failedCount } = {}) {
  const sets = ['updated_at = now()'];
  const params = [tenantId, broadcastId];
  if (status !== undefined) {
    params.push(status);
    sets.push(`status = $${params.length}`);
  }
  if (sentCount !== undefined) {
    params.push(sentCount);
    sets.push(`sent_count = $${params.length}`);
  }
  if (failedCount !== undefined) {
    params.push(failedCount);
    sets.push(`failed_count = $${params.length}`);
  }
  const { rows } = await query(
    `UPDATE broadcast_logs SET ${sets.join(', ')} WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    params
  );
  return rows[0] || null;
}

async function listPendingRecipients(broadcastId) {
  const { rows } = await query(
    `SELECT br.*,
            COALESCE(NULLIF(l.interest, ''), bk.trip) AS lead_interest,
            COALESCE(NULLIF(l.assigned_to, ''), bk.team_member) AS lead_assigned_to,
            l.lead_id AS lead_code_ref,
            COALESCE(l.travelers, bk.members) AS lead_travelers,
            COALESCE(NULLIF(l.departure_date, ''), bk.departure) AS lead_departure_date
     FROM broadcast_recipients br
     LEFT JOIN leads l ON l.id = br.lead_id
     LEFT JOIN bookings bk ON br.lead_id IS NULL AND br.lead_code = bk.booking_id AND bk.tenant_id = br.tenant_id
     WHERE br.broadcast_id = $1 AND br.status = 'pending'
     ORDER BY br.created_at ASC, br.id ASC`,
    [broadcastId]
  );
  return rows;
}

async function updateRecipientResult(recipientId, { status, sent, chatId = null, messageId = null, error = null }) {
  await query(
    `UPDATE broadcast_recipients
     SET status = $2,
         sent = $3,
         chat_id = COALESCE($4, chat_id),
         message_id = COALESCE($5, message_id),
         error = $6,
         updated_at = now()
     WHERE id = $1`,
    [recipientId, status, Boolean(sent), chatId, messageId, error]
  );
}

async function syncBroadcastCounts(broadcastId) {
  const { rows } = await query(
    `UPDATE broadcast_logs bl
     SET sent_count = counts.sent_cnt,
         failed_count = counts.failed_cnt,
         updated_at = now()
     FROM (
       SELECT
         COUNT(*) FILTER (WHERE status = 'sent' OR (status IS NULL AND sent = TRUE))::int AS sent_cnt,
         COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_cnt
       FROM broadcast_recipients
       WHERE broadcast_id = $1
     ) counts
     WHERE bl.id = $1
     RETURNING bl.*`,
    [broadcastId]
  );
  return rows[0] || null;
}

async function cancelBroadcast(tenantId, broadcastId) {
  const { rows } = await query(
    `UPDATE broadcast_logs
     SET status = 'cancelled', updated_at = now()
     WHERE tenant_id = $1 AND id = $2 AND status IN ('queued', 'running')
     RETURNING *`,
    [tenantId, broadcastId]
  );
  if (!rows[0]) return null;

  await query(
    `UPDATE broadcast_recipients
     SET status = 'cancelled', updated_at = now()
     WHERE broadcast_id = $1 AND status = 'pending'`,
    [broadcastId]
  );
  return syncBroadcastCounts(broadcastId);
}

async function listActiveBroadcasts() {
  const { rows } = await query(
    `SELECT * FROM broadcast_logs WHERE status IN ('queued', 'running') ORDER BY created_at ASC`
  );
  return rows;
}

async function listBroadcasts(tenantId, limit = 30) {
  const { rows } = await query(
    `SELECT * FROM broadcast_logs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [tenantId, limit]
  );
  return rows;
}

/** Per-recipient delivery/reply status, computed by joining back to the
 * ordinary message thread rather than tracked separately - a broadcast
 * message becomes a normal outbound message the instant it is sent, so its
 * status updates (delivered/read) and any reply already flow through the
 * existing webhook/status pipeline. */
async function getBroadcastDetail(tenantId, broadcastId) {
  const { rows: logRows } = await query(
    `SELECT * FROM broadcast_logs WHERE tenant_id = $1 AND id = $2`,
    [tenantId, broadcastId]
  );
  const log = logRows[0];
  if (!log) return null;

  const { rows: recipients } = await query(
    `SELECT
       br.id, br.customer_name, br.phone, br.sent, br.status, br.error, br.chat_id,
       m.status AS delivery_status,
       EXISTS (
         SELECT 1 FROM whatsapp_messages rm
         WHERE rm.chat_id = br.chat_id AND rm.direction = 'inbound' AND rm.message_timestamp > br.created_at
       ) AS replied
     FROM broadcast_recipients br
     LEFT JOIN whatsapp_messages m ON m.message_id = br.message_id AND br.message_id IS NOT NULL
     WHERE br.broadcast_id = $1 AND br.tenant_id = $2
     ORDER BY br.created_at`,
    [broadcastId, tenantId]
  );

  return { log, recipients };
}

module.exports = {
  createBroadcastLog,
  insertRecipients,
  getBroadcastLog,
  updateBroadcastStatus,
  listPendingRecipients,
  updateRecipientResult,
  syncBroadcastCounts,
  cancelBroadcast,
  listActiveBroadcasts,
  listBroadcasts,
  getBroadcastDetail,
};
