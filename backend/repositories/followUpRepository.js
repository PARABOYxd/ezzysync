const { query } = require('../config/db');
const { appendDepartureDateFilter } = require('../utils/departureFilterSql');
const { escapeLike, buildTokenPredicate, buildAssignedPredicate } = require('../utils/sqlSearch');

const FOLLOW_UP_DEPARTURE_EXPR = "COALESCE(NULLIF(l.departure_date, ''), NULLIF(b.departure, ''))";
const FOLLOW_UP_OWNER_EXPR = [
  'CASE',
  "WHEN f.booking_id IS NOT NULL THEN NULLIF(TRIM(b.team_member), '')",
  "WHEN f.lead_id IS NOT NULL THEN NULLIF(TRIM(l.assigned_to), '')",
  "ELSE NULLIF(TRIM(c.assigned_to), '')",
  'END',
].join(' ');
const ACTIVE_FOLLOW_UP_ENTITY_SQL = [
  '(f.booking_id IS NULL OR (b.id IS NOT NULL AND b.deleted IS NOT TRUE))',
  '(f.lead_id IS NULL OR (l.id IS NOT NULL AND l.deleted IS NOT TRUE))',
  'NOT (f.lead_id IS NULL AND f.booking_id IS NULL AND c.id IS NULL)',
].join(' AND ');

function appendSharedFollowUpFilters({
  whereClauses,
  values,
  assignedTo,
  search,
  trip,
  departureDate,
  departureFrom,
  departureTo,
}) {
  const assignedPredicate = buildAssignedPredicate({
    columnExpr: FOLLOW_UP_OWNER_EXPR,
    value: assignedTo,
    values,
    nextParamIndex: () => values.length + 1,
  });
  if (assignedPredicate) {
    whereClauses.push(assignedPredicate);
  }

  if (trip && trip.trim()) {
    values.push(`%${escapeLike(trip.trim())}%`);
    whereClauses.push(`COALESCE(l.interest, b.trip, '') ILIKE $${values.length} ESCAPE '\\'`);
  }

  appendDepartureDateFilter({
    columnExpr: FOLLOW_UP_DEPARTURE_EXPR,
    whereClauses,
    values,
    departureDate,
    departureFrom,
    departureTo,
  });

  if (search && search.trim()) {
    const tokens = search.trim().split(/\s+/).filter(Boolean);
    const searchTarget = "CONCAT_WS(' ', COALESCE(b.customer_name, l.customer_name, c.customer_name), COALESCE(b.phone, l.phone, c.phone), COALESCE(b.email, l.email), COALESCE(b.team_member, l.assigned_to, c.assigned_to), f.note)";
    const phoneExpr = "COALESCE(b.phone, l.phone, c.phone)";
    const searchConditions = tokens.map((token) =>
      buildTokenPredicate({
        token,
        searchTarget,
        phoneExpr,
        values,
        nextParamIndex: () => values.length + 1,
      })
    );
    whereClauses.push(`(${searchConditions.join(' AND ')})`);
  }
}

/**
 * Cross-cutting follow-up/task queries spanning both bookings and leads
 * (a follow_up_logs row belongs to exactly one of the two - see
 * bookingRepository.listFollowUps/insertFollowUp and leadRepository's
 * equivalents for the per-entity timeline views this doesn't replace).
 * Used for the task list, notification bell, and the daily email digest.
 */
async function listDueFollowUps(
  tenantId,
  { overdue, dueToday, assignedTo, limit = 200, search, trip = '', departureDate = '', departureFrom = '', departureTo = '' } = {}
) {
  const values = [tenantId];
  const whereClauses = [
    'f.tenant_id = $1',
    "f.status = 'pending'",
    'f.next_follow_up_date IS NOT NULL',
    ACTIVE_FOLLOW_UP_ENTITY_SQL,
  ];

  if (overdue && dueToday) {
    whereClauses.push(`f.next_follow_up_date < (CURRENT_DATE + INTERVAL '1 day')`);
  } else if (overdue) {
    whereClauses.push('f.next_follow_up_date < CURRENT_DATE');
  } else if (dueToday) {
    whereClauses.push('f.next_follow_up_date >= CURRENT_DATE');
    whereClauses.push(`f.next_follow_up_date < (CURRENT_DATE + INTERVAL '1 day')`);
  }

  appendSharedFollowUpFilters({
    whereClauses,
    values,
    assignedTo,
    search,
    trip,
    departureDate,
    departureFrom,
    departureTo,
  });

  values.push(limit);
  const limitIndex = values.length;

  const { rows } = await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (
         CASE
           WHEN f.booking_id IS NOT NULL THEN CONCAT('booking:', f.booking_id)
           WHEN f.lead_id IS NOT NULL THEN CONCAT('lead:', f.lead_id)
           ELSE CONCAT('chat:', f.chat_id)
         END
       )
         f.id, f.note, f.activity_type, f.next_follow_up_date, f.created_by, f.created_at, f.status,
         f.lead_id as lead_uuid, f.booking_id as booking_uuid, f.chat_id,
         CASE
           WHEN f.booking_id IS NOT NULL THEN 'booking'
           WHEN f.lead_id IS NOT NULL THEN 'lead'
           ELSE 'chat'
         END as source_type,
         COALESCE(b.booking_id, l.lead_id, CONCAT('CHAT-', SUBSTRING(c.id::text, 1, 8))) as source_id,
         COALESCE(b.customer_name, l.customer_name, c.customer_name, 'WhatsApp Contact') as customer_name,
         COALESCE(b.phone, l.phone, c.phone) as customer_phone,
         COALESCE(b.email, l.email) as customer_email,
         ${FOLLOW_UP_OWNER_EXPR} as assigned_to,
         COALESCE(l.interest, b.trip) as interest,
         ${FOLLOW_UP_DEPARTURE_EXPR} as departure_date,
         COALESCE(l.travelers, b.members) as travelers,
         COALESCE(l.stage, b.travel_status, 'WhatsApp Chat') as source_status
       FROM follow_up_logs f
       LEFT JOIN bookings b ON f.booking_id = b.id
       LEFT JOIN leads l ON f.lead_id = l.id
       LEFT JOIN whatsapp_chats c ON f.chat_id = c.id
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY
         CASE
           WHEN f.booking_id IS NOT NULL THEN CONCAT('booking:', f.booking_id)
           WHEN f.lead_id IS NOT NULL THEN CONCAT('lead:', f.lead_id)
           ELSE CONCAT('chat:', f.chat_id)
         END,
         f.created_at DESC,
         f.id DESC
     ) latest_per_entity
     ORDER BY latest_per_entity.next_follow_up_date ASC
     LIMIT $${limitIndex}`,
    values
  );
  return rows;
}

/**
 * Ensures at most one active scheduled follow-up (status = 'pending' with next_follow_up_date)
 * exists per booking / lead / chat before creating or rescheduling one.
 */
async function supersedePendingScheduledFollowUps(
  tenantId,
  { leadUuid = null, bookingUuid = null, chatId = null, excludeId = null } = {}
) {
  const entityFilters = [];
  const params = [tenantId];

  if (bookingUuid) {
    params.push(bookingUuid);
    entityFilters.push(`booking_id = $${params.length}`);
  }
  if (leadUuid) {
    params.push(leadUuid);
    entityFilters.push(`(lead_id = $${params.length} AND booking_id IS NULL)`);
  }
  if (chatId) {
    params.push(chatId);
    entityFilters.push(`(chat_id = $${params.length} AND lead_id IS NULL AND booking_id IS NULL)`);
  }
  if (entityFilters.length === 0) return 0;

  let excludeClause = '';
  if (excludeId) {
    params.push(excludeId);
    excludeClause = ` AND id <> $${params.length}`;
  }

  const { rowCount } = await query(
    `UPDATE follow_up_logs
     SET status = 'rescheduled'
     WHERE tenant_id = $1
       AND status = 'pending'
       AND next_follow_up_date IS NOT NULL
       AND (${entityFilters.join(' OR ')})${excludeClause}`,
    params
  );
  return rowCount || 0;
}

/**
 * Reschedules an existing scheduled follow-up in-place instead of creating a duplicate pending row,
 * and keeps the parent lead/booking's next_follow_up_date synced.
 */
async function rescheduleFollowUp(tenantId, id, { nextFollowUpDate, note = '', activityType = '' } = {}) {
  const { rows: existingRows } = await query(
    `SELECT * FROM follow_up_logs WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id]
  );
  const existing = existingRows[0];
  if (!existing) return null;

  await supersedePendingScheduledFollowUps(tenantId, {
    leadUuid: existing.lead_id,
    bookingUuid: existing.booking_id,
    chatId: existing.chat_id,
    excludeId: id,
  });

  const cleanNote = typeof note === 'string' ? note.trim() : '';
  const cleanType = typeof activityType === 'string' ? activityType.trim() : '';

  const { rows } = await query(
    `UPDATE follow_up_logs
     SET status = 'pending',
         next_follow_up_date = $3,
         completed_at = NULL,
         note = CASE WHEN $4 <> '' THEN $4 ELSE note END,
         activity_type = CASE WHEN $5 <> '' THEN $5 ELSE activity_type END
     WHERE tenant_id = $1 AND id = $2
     RETURNING *`,
    [tenantId, id, nextFollowUpDate, cleanNote, cleanType]
  );

  const updated = rows[0];
  if (updated?.lead_id) {
    await query(`UPDATE leads SET next_follow_up_date = $1 WHERE id = $2`, [nextFollowUpDate, updated.lead_id]);
  }
  if (updated?.booking_id) {
    await query(`UPDATE bookings SET next_follow_up_date = $1 WHERE id = $2`, [nextFollowUpDate, updated.booking_id]);
  }
  return updated;
}

/** Completed follow-up activity (status = 'done'), for the Follow-ups page's "All" tab. */
async function listCompletedFollowUps(
  tenantId,
  { assignedTo, limit = 200, search, trip = '', departureDate = '', departureFrom = '', departureTo = '', completedSince = '' } = {}
) {
  const values = [tenantId];
  const whereClauses = ['f.tenant_id = $1', "f.status = 'done'", ACTIVE_FOLLOW_UP_ENTITY_SQL];

  if (completedSince) {
    const parsed = new Date(completedSince);
    if (Number.isFinite(parsed.getTime())) {
      values.push(parsed.toISOString());
      whereClauses.push(`COALESCE(f.completed_at, f.created_at) >= $${values.length}`);
    }
  }

  appendSharedFollowUpFilters({
    whereClauses,
    values,
    assignedTo,
    search,
    trip,
    departureDate,
    departureFrom,
    departureTo,
  });

  values.push(limit);
  const limitIndex = values.length;

  const { rows } = await query(
    `SELECT
       f.id, f.note, f.activity_type, f.next_follow_up_date, f.created_by, f.created_at, COALESCE(f.completed_at, f.created_at) AS completed_at, f.status,
       f.lead_id as lead_uuid, f.booking_id as booking_uuid, f.chat_id,
       CASE
         WHEN f.booking_id IS NOT NULL THEN 'booking'
         WHEN f.lead_id IS NOT NULL THEN 'lead'
         ELSE 'chat'
       END as source_type,
       COALESCE(b.booking_id, l.lead_id, CONCAT('CHAT-', SUBSTRING(c.id::text, 1, 8))) as source_id,
       COALESCE(b.customer_name, l.customer_name, c.customer_name, 'WhatsApp Contact') as customer_name,
       COALESCE(b.phone, l.phone, c.phone) as customer_phone,
       COALESCE(b.email, l.email) as customer_email,
       ${FOLLOW_UP_OWNER_EXPR} as assigned_to,
       COALESCE(l.interest, b.trip) as interest,
       ${FOLLOW_UP_DEPARTURE_EXPR} as departure_date,
       COALESCE(l.travelers, b.members) as travelers,
       COALESCE(l.stage, b.travel_status, 'WhatsApp Chat') as source_status
     FROM follow_up_logs f
     LEFT JOIN bookings b ON f.booking_id = b.id
     LEFT JOIN leads l ON f.lead_id = l.id
     LEFT JOIN whatsapp_chats c ON f.chat_id = c.id
     WHERE ${whereClauses.join(' AND ')}
     ORDER BY COALESCE(f.completed_at, f.created_at) DESC
     LIMIT $${limitIndex}`,
    values
  );
  return rows;
}

async function markDone(tenantId, id, outcomeNote) {
  let queryText = `UPDATE follow_up_logs SET status = 'done', completed_at = now() WHERE tenant_id = $1 AND id = $2 RETURNING *`;
  const params = [tenantId, id];
  if (outcomeNote) {
    queryText = `UPDATE follow_up_logs SET status = 'done', completed_at = now(), note = CONCAT(note, E'\n\nOutcome Summary:\n', $3::text) WHERE tenant_id = $1 AND id = $2 RETURNING *`;
    params.push(outcomeNote);
  }
  const { rows } = await query(queryText, params);
  return rows[0];
}

async function cancelPendingFollowUpsForEntity(
  tenantId,
  { leadUuid = null, bookingUuid = null, chatId = null } = {}
) {
  const filters = [];
  const params = [tenantId];

  if (bookingUuid) {
    params.push(bookingUuid);
    filters.push(`booking_id = $${params.length}`);
  }
  if (leadUuid) {
    params.push(leadUuid);
    filters.push(`lead_id = $${params.length}`);
  }
  if (chatId) {
    params.push(chatId);
    filters.push(`(chat_id = $${params.length} AND lead_id IS NULL AND booking_id IS NULL)`);
  }
  if (filters.length === 0) return 0;

  const { rowCount } = await query(
    `UPDATE follow_up_logs
     SET status = 'cancelled'
     WHERE tenant_id = $1
       AND status = 'pending'
       AND (${filters.join(' OR ')})`,
    params
  );
  return rowCount || 0;
}

/** All tenants with at least one pending due-today/overdue follow-up, for the daily digest cron. */
async function listTenantsWithDueFollowUps() {
  const { rows } = await query(
    `SELECT DISTINCT f.tenant_id
     FROM follow_up_logs f
     LEFT JOIN bookings b ON f.booking_id = b.id
     LEFT JOIN leads l ON f.lead_id = l.id
     LEFT JOIN whatsapp_chats c ON f.chat_id = c.id
     WHERE f.status = 'pending'
       AND f.next_follow_up_date IS NOT NULL
       AND f.next_follow_up_date < (CURRENT_DATE + INTERVAL '1 day')
       AND ${ACTIVE_FOLLOW_UP_ENTITY_SQL}`
  );
  return rows.map((r) => r.tenant_id);
}

module.exports = {
  listDueFollowUps,
  listCompletedFollowUps,
  markDone,
  rescheduleFollowUp,
  supersedePendingScheduledFollowUps,
  cancelPendingFollowUpsForEntity,
  listTenantsWithDueFollowUps,
};
