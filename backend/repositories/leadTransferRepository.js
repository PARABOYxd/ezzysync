const { pool, query } = require('../config/db');

/**
 * Active, unrestricted users in the tenant that any agent can select as a
 * handover target (returns only id & name, never admin metadata).
 */
async function listActiveCandidates(tenantId) {
  const { rows } = await query(
    `SELECT id, name
     FROM users
     WHERE tenant_id = $1
       AND COALESCE(is_restricted, FALSE) = FALSE
       AND COALESCE(TRIM(name), '') <> ''
     ORDER BY name ASC`,
    [tenantId]
  );
  return rows;
}

async function findActiveUserInTenant(tenantId, { userId = null, name = null } = {}) {
  if (userId) {
    const { rows } = await query(
      `SELECT id, name, COALESCE(is_restricted, FALSE) AS is_restricted
       FROM users
       WHERE tenant_id = $1 AND id = $2
       LIMIT 1`,
      [tenantId, userId]
    );
    return rows[0] || null;
  }
  if (name && String(name).trim()) {
    const { rows } = await query(
      `SELECT id, name, COALESCE(is_restricted, FALSE) AS is_restricted
       FROM users
       WHERE tenant_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2))
       LIMIT 1`,
      [tenantId, String(name)]
    );
    return rows[0] || null;
  }
  return null;
}

async function getPendingByLeadUuid(tenantId, leadUuid) {
  const { rows } = await query(
    `SELECT *
     FROM lead_transfers
     WHERE tenant_id = $1 AND lead_uuid = $2 AND status = 'pending'
     LIMIT 1`,
    [tenantId, leadUuid]
  );
  return rows[0] || null;
}

// Shared by the list and the count, so the badge can never disagree with the drawer.
const PENDING_TRANSFERS_SQL = `
     FROM lead_transfers lt
     JOIN leads l ON l.id = lt.lead_uuid AND l.tenant_id = lt.tenant_id
     WHERE lt.tenant_id = $1
       AND lt.status = 'pending'
       AND l.deleted IS NOT TRUE
       AND COALESCE(l.stage, 'New') NOT IN ('Won', 'Lost')
       AND l.converted_booking_id IS NULL`;

async function countPendingTransfers(tenantId) {
  const { rows } = await query(`SELECT COUNT(*)::int AS count ${PENDING_TRANSFERS_SQL}`, [tenantId]);
  return rows[0]?.count || 0;
}

async function listPendingTransfers(tenantId) {
  const { rows } = await query(
    `SELECT lt.*,
            l.customer_name,
            l.phone,
            l.interest,
            l.departure_date,
            l.travelers,
            l.stage,
            l.priority,
            l.assigned_to AS current_assigned_to,
            l.created_at AS lead_created_at
     ${PENDING_TRANSFERS_SQL}
     ORDER BY lt.created_at DESC`,
    [tenantId]
  );
  return rows;
}

async function createTransfer({
  tenantId,
  leadUuid,
  leadId,
  fromUserId,
  fromUserName,
  toUserId,
  toUserName,
  reason,
}) {
  const { rows } = await query(
    `INSERT INTO lead_transfers (
       tenant_id, lead_uuid, lead_id,
       from_user_id, from_user_name,
       to_user_id, to_user_name,
       reason, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
     RETURNING *`,
    [
      tenantId,
      leadUuid,
      leadId,
      fromUserId || null,
      fromUserName || '',
      toUserId || null,
      toUserName || '',
      reason,
    ]
  );
  return rows[0];
}

/**
 * Atomically resolves a pending transfer request as accepted, updates the
 * lead owner + linked WhatsApp chat, and appends a permanent Lead Timeline log.
 */
async function acceptTransfer({ tenantId, leadIdText, actorUserId, actorName }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: leadRows } = await client.query(
      `SELECT *
       FROM leads
       WHERE tenant_id = $1 AND lead_id = $2 AND deleted IS NOT TRUE
       FOR UPDATE`,
      [tenantId, leadIdText]
    );
    const lead = leadRows[0];
    if (!lead) {
      const err = new Error('Lead not found.');
      err.status = 404;
      throw err;
    }

    if (lead.converted_booking_id || ['Won', 'Lost'].includes(lead.stage)) {
      const err = new Error('This lead is already closed or converted to a booking.');
      err.status = 400;
      throw err;
    }

    const { rows: pendingRows } = await client.query(
      `SELECT *
       FROM lead_transfers
       WHERE tenant_id = $1 AND lead_uuid = $2 AND status = 'pending'
       FOR UPDATE`,
      [tenantId, lead.id]
    );
    const transfer = pendingRows[0];
    if (!transfer) {
      const err = new Error('This transfer request is no longer pending — someone else may have already accepted or cancelled it.');
      err.status = 409;
      throw err;
    }

    if (
      (transfer.from_user_id && actorUserId && String(transfer.from_user_id) === String(actorUserId)) ||
      (transfer.from_user_name && actorName && transfer.from_user_name.trim().toLowerCase() === actorName.trim().toLowerCase())
    ) {
      const err = new Error('You cannot accept your own transfer request. Use Cancel instead.');
      err.status = 400;
      throw err;
    }

    const { rows: resolvedRows } = await client.query(
      `UPDATE lead_transfers
       SET status = 'accepted',
           accepted_by_user_id = $3,
           accepted_by_name = $4,
           resolved_by_name = $4,
           resolved_at = now()
       WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
       RETURNING *`,
      [transfer.id, tenantId, actorUserId || null, actorName]
    );
    const resolved = resolvedRows[0];

    const { rows: updatedLeadRows } = await client.query(
      `UPDATE leads
       SET assigned_to = $3, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING *`,
      [lead.id, tenantId, actorName]
    );

    await client.query(
      `UPDATE whatsapp_chats
       SET assigned_to = $3, updated_at = now()
       WHERE tenant_id = $1 AND lead_id = $2`,
      [tenantId, lead.id, actorName]
    );

    const fromName = transfer.from_user_name || lead.assigned_to || 'Unassigned';
    const intendedName = transfer.to_user_name ? transfer.to_user_name.trim() : '';
    const acceptedExactTarget = intendedName && intendedName.toLowerCase() === actorName.trim().toLowerCase();

    const timelineSummary = !intendedName
      ? `Lead transferred from *${fromName}* to *${actorName}* (picked from Pool). Reason: ${transfer.reason}`
      : acceptedExactTarget
      ? `Lead transferred from *${fromName}* to *${actorName}* (accepted). Reason: ${transfer.reason}`
      : `Transfer requested by *${fromName}* for *${intendedName}*, accepted by *${actorName}*. Reason: ${transfer.reason}`;

    await client.query(
      `INSERT INTO follow_up_logs (tenant_id, lead_id, note, activity_type, next_follow_up_date, created_by)
       VALUES ($1, $2, $3, 'note', NULL, $4)`,
      [tenantId, lead.id, timelineSummary, actorName]
    );

    await client.query('COMMIT');
    return {
      transfer: resolved,
      lead: updatedLeadRows[0],
      previousAssignee: fromName,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function recordTargetDecline({ tenantId, transferId, actorName, declineReason = '' }) {
  const { rows } = await query(
    `UPDATE lead_transfers
     SET declined_by_target = TRUE,
         decline_reason = $3,
         declined_at = now(),
         declined_by_names = CASE
           WHEN $4 = ANY(declined_by_names) THEN declined_by_names
           ELSE array_append(declined_by_names, $4)
         END
     WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
     RETURNING *`,
    [transferId, tenantId, declineReason || null, actorName]
  );
  return rows[0] || null;
}

async function resolvePendingByLeadUuid(
  tenantId,
  leadUuid,
  { status = 'cancelled', resolvedByName = '', resolutionNote = '' } = {}
) {
  const { rows } = await query(
    `UPDATE lead_transfers
     SET status = $3,
         resolved_by_name = $4,
         resolution_note = $5,
         resolved_at = now()
     WHERE tenant_id = $1 AND lead_uuid = $2 AND status = 'pending'
     RETURNING *`,
    [tenantId, leadUuid, status, resolvedByName || '', resolutionNote || null]
  );
  return rows[0] || null;
}

module.exports = {
  listActiveCandidates,
  findActiveUserInTenant,
  getPendingByLeadUuid,
  listPendingTransfers,
  countPendingTransfers,
  createTransfer,
  acceptTransfer,
  recordTargetDecline,
  resolvePendingByLeadUuid,
};
