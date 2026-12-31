const { query } = require('../config/db');
const { appendDepartureDateFilter } = require('../utils/departureFilterSql');
const { escapeLike, buildTokenPredicate, buildAssignedPredicate, canonicalPhone, phoneLast10 } = require('../utils/sqlSearch');

const PENDING_TRANSFER_COLS = `
  lt.id AS pending_transfer_id,
  lt.from_user_name AS pending_transfer_from_name,
  lt.to_user_name AS pending_transfer_to_name,
  lt.reason AS pending_transfer_reason,
  lt.declined_by_target AS pending_transfer_declined_by_target,
  lt.decline_reason AS pending_transfer_decline_reason,
  lt.declined_by_names AS pending_transfer_declined_by_names,
  lt.created_at AS pending_transfer_created_at
`.trim();

// Deleted leads are soft-deleted, so without the filter a "deleted" lead kept
// opening from its own URL, and could still be edited, converted, claimed or
// broadcast to. Nothing restores a deleted lead, so nothing needs to see one.
async function getLeadById(tenantId, leadId) {
  const { rows } = await query(
    `SELECT l.*, ${PENDING_TRANSFER_COLS}
     FROM (
       SELECT * FROM leads WHERE tenant_id = $1 AND lead_id = $2 AND deleted IS NOT TRUE
     ) l
     LEFT JOIN lead_transfers lt
       ON lt.tenant_id = l.tenant_id AND lt.lead_uuid = l.id AND lt.status = 'pending'`,
    [tenantId, leadId]
  );
  return rows[0];
}

async function insertLead(tenantId, leadId, data, now, createdBy, customerId) {
  const { rows } = await query(
    `INSERT INTO leads (
       tenant_id, lead_id, customer_id, customer_name, email, phone, interest, source, stage,
       assigned_to, notes, next_follow_up_date, created_by, created_at, updated_at, deleted,
       departure_date, travelers, budget, custom_fields, lead_sheet_id, source_record_id, batch_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,FALSE,$16,$17,$18,$19::jsonb,$20,$21,$22)
     RETURNING *`,
    [
      tenantId, leadId, customerId || null, data.customerName, data.email || '', data.phone,
      data.interest || '', data.source || 'Manual', data.stage || 'New',
      data.assignedTo || '', data.notes || '', data.nextFollowUpDate || null,
      createdBy || '', now, now,
      data.departureDate || '', data.travelers ? Number(data.travelers) : null,
      data.budget || '', JSON.stringify(data.customFields || {}),
      data.leadSheetId || null, data.sourceRecordId || '',
      data.batchId ? String(data.batchId).trim() : null,
    ]
  );
  return rows[0];
}

async function updateLead(tenantId, leadId, merged, updatedAt, customerId) {
  const { rows } = await query(
    `UPDATE leads SET
       customer_name = $1, email = $2, phone = $3, interest = $4, source = $5, stage = $6,
       assigned_to = $7, notes = $8, next_follow_up_date = $9, updated_at = $10, deleted = $11,
       converted_booking_id = $12, customer_id = COALESCE($13, customer_id),
       departure_date = $14, travelers = $15, budget = $16, custom_fields = $17::jsonb,
       batch_id = $18
     WHERE tenant_id = $19 AND lead_id = $20
     RETURNING *`,
    [
      merged.customerName, merged.email || '', merged.phone, merged.interest || '', merged.source || 'Manual',
      merged.stage || 'New', merged.assignedTo || '', merged.notes || '', merged.nextFollowUpDate || null,
      updatedAt, !!merged.deleted, merged.convertedBookingId || null, customerId,
      merged.departureDate || '', merged.travelers ? Number(merged.travelers) : null,
      merged.budget || '', JSON.stringify(merged.customFields || {}),
      merged.batchId ? String(merged.batchId).trim() : null,
      tenantId, leadId,
    ]
  );
  return rows[0];
}

function istDepartureWindowBounds(windowKey) {
  const key = String(windowKey || '').trim().toLowerCase();
  if (!key) return null;
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const iso = (d) => d.toISOString().slice(0, 10);
  const addDays = (d, n) => {
    const copy = new Date(d.getTime());
    copy.setUTCDate(copy.getUTCDate() + n);
    return copy;
  };
  if (key === 'next_7_days') {
    return { from: iso(istNow), to: iso(addDays(istNow, 7)) };
  }
  if (key === 'this_weekend') {
    const dow = istNow.getUTCDay();
    if (dow === 0) return { from: iso(istNow), to: iso(istNow) };
    if (dow === 6) return { from: iso(istNow), to: iso(addDays(istNow, 1)) };
    if (dow === 5) return { from: iso(istNow), to: iso(addDays(istNow, 2)) };
    return { from: iso(addDays(istNow, 5 - dow)), to: iso(addDays(istNow, 7 - dow)) };
  }
  return null;
}

function leadOrderSql(sort) {
  if (sort === 'oldest') return 'ORDER BY created_at ASC, id ASC';
  if (sort === 'departure_asc') {
    return `ORDER BY
      CASE
        WHEN departure_date ~ '^\\d{4}-\\d{2}-\\d{2}' AND LEFT(departure_date, 10) >= to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') THEN 0
        WHEN departure_date ~ '^\\d{4}-\\d{2}-\\d{2}' THEN 1
        ELSE 2
      END ASC,
      NULLIF(LEFT(departure_date, 10), '') ASC NULLS LAST,
      created_at DESC,
      id DESC`;
  }
  return 'ORDER BY created_at DESC, id DESC';
}

function buildLeadFilterClause({
  tenantId, search = '', stage = '', stages = '', priority = '', assignedTo = '', includeDeleted = false,
  createdFrom = '', createdTo = '', departureDate = '', departureFrom = '', departureTo = '', tripName = '',
  missingTrip = false, missingDate = false, departureWindow = '',
}) {
  const values = [tenantId];
  let paramIndex = 2;
  const whereClauses = ['tenant_id = $1'];

  if (!includeDeleted) whereClauses.push('deleted = FALSE');

  const stageFilter = stage || stages;
  if (stageFilter) {
    if (Array.isArray(stageFilter) && stageFilter.length > 0) {
      whereClauses.push(`stage = ANY($${paramIndex++}::text[])`);
      values.push(stageFilter);
    } else if (typeof stageFilter === 'string' && stageFilter.includes(',')) {
      const arr = stageFilter.split(',').map((s) => s.trim()).filter(Boolean);
      whereClauses.push(`stage = ANY($${paramIndex++}::text[])`);
      values.push(arr);
    } else {
      whereClauses.push(`stage = $${paramIndex++}`);
      values.push(stageFilter);
    }
  }

  const depWin = String(departureWindow || '').trim().toLowerCase();
  const win = istDepartureWindowBounds(depWin);
  const isPastWin = depWin === 'past';
  if ((win || isPastWin) && !stageFilter) {
    whereClauses.push("stage NOT IN ('Won', 'Lost', 'Future Plan')");
  }

  if (isPastWin) {
    whereClauses.push(
      "departure_date ~ '^\\d{4}-\\d{2}-\\d{2}' AND LEFT(departure_date, 10) < to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')"
    );
  }

  const prevLen = values.length;
  appendDepartureDateFilter({
    columnExpr: 'departure_date',
    whereClauses,
    values,
    departureDate,
    departureFrom: departureFrom || win?.from || '',
    departureTo: departureTo || win?.to || '',
  });
  paramIndex += values.length - prevLen;

  const isTrue = (v) => v === true || v === 'true' || v === '1';
  const wantMissingTrip = isTrue(missingTrip);
  const wantMissingDate = isTrue(missingDate);
  if (wantMissingTrip && wantMissingDate) {
    whereClauses.push(
      "(COALESCE(TRIM(interest), '') = '' OR NOT (COALESCE(departure_date, '') ~ '^\\d{4}-\\d{2}-\\d{2}'))"
    );
  } else if (wantMissingTrip) {
    whereClauses.push("COALESCE(TRIM(interest), '') = ''");
  } else if (wantMissingDate) {
    whereClauses.push("NOT (COALESCE(departure_date, '') ~ '^\\d{4}-\\d{2}-\\d{2}')");
  }

  if (tripName && tripName.trim()) {
    whereClauses.push(`interest ILIKE $${paramIndex++} ESCAPE '\\'`);
    values.push(`%${escapeLike(tripName.trim())}%`);
  }
  if (priority) {
    whereClauses.push(`priority = $${paramIndex++}`);
    values.push(priority);
  }
  const assignedPredicate = buildAssignedPredicate({
    columnExpr: 'assigned_to',
    value: assignedTo,
    values,
    nextParamIndex: () => paramIndex++,
  });
  if (assignedPredicate) {
    whereClauses.push(assignedPredicate);
  }
  if (createdFrom) {
    whereClauses.push(`created_at::date >= $${paramIndex++}::date`);
    values.push(createdFrom);
  }
  if (createdTo) {
    whereClauses.push(`created_at::date <= $${paramIndex++}::date`);
    values.push(createdTo);
  }
  if (search && search.trim()) {
    const tokens = search.trim().split(/\s+/).filter(Boolean);
    const searchTarget = "CONCAT_WS(' ', customer_name, lead_id, email, phone, interest, notes, assigned_to)";
    const searchConditions = tokens.map((token) =>
      buildTokenPredicate({
        token,
        searchTarget,
        phoneExpr: 'phone',
        values,
        nextParamIndex: () => paramIndex++,
      })
    );
    whereClauses.push(`(${searchConditions.join(' AND ')})`);
  }

  return { whereSql: whereClauses.join(' AND '), values, paramIndex };
}

async function listLeadsPaged(params) {
  const { page = 1, limit = 10, sort = 'newest' } = params;
  const { whereSql, values, paramIndex: nextIdx } = buildLeadFilterClause(params);
  let paramIndex = nextIdx;
  const orderSql = leadOrderSql(sort);

  const countRes = await query(`SELECT COUNT(*)::int as count FROM leads WHERE ${whereSql}`, values);
  const totalCount = countRes.rows[0]?.count || 0;

  const offset = Math.max((page - 1) * limit, 0);
  values.push(Number(limit));
  const limitIndex = paramIndex++;
  values.push(Number(offset));
  const offsetIndex = paramIndex++;

  const { rows } = await query(
    `SELECT l.*, ${PENDING_TRANSFER_COLS}
     FROM (
       SELECT * FROM leads WHERE ${whereSql} ${orderSql} LIMIT $${limitIndex} OFFSET $${offsetIndex}
     ) l
     LEFT JOIN lead_transfers lt
       ON lt.tenant_id = l.tenant_id AND lt.lead_uuid = l.id AND lt.status = 'pending'`,
    values
  );

  return { leads: rows, totalCount };
}

/**
 * Returns every non-deleted lead matching active filters without pagination limits
 * for CSV export.
 */
async function listLeadsForExport(params) {
  const { sort = 'newest' } = params;
  const { whereSql, values } = buildLeadFilterClause(params);
  const orderSql = leadOrderSql(sort);

  const { rows } = await query(
    `SELECT * FROM leads WHERE ${whereSql} ${orderSql}`,
    values
  );
  return rows;
}

/**
 * Returns unique-phone broadcast candidates matching active lead filters
 * (preserving order, skipping invalid/duplicate phones, never skipping opted_out).
 */
async function listBroadcastCandidates(tenantId, params = {}, { cap = 200 } = {}) {
  const safeCap = Math.min(Math.max(1, Number.parseInt(cap, 10) || 200), 200);
  const { whereSql, values } = buildLeadFilterClause({ ...params, tenantId });
  const orderSql = leadOrderSql(params.sort);

  const { rows } = await query(
    `SELECT lead_id, customer_name, phone, interest, assigned_to
     FROM leads
     WHERE ${whereSql}
     ${orderSql}
     LIMIT 5000`,
    values
  );

  const seenPhones = new Set();
  const uniqueLeads = [];
  let duplicatesRemoved = 0;
  let missingPhoneSkipped = 0;

  for (const r of rows) {
    const digits = String(r.phone || '').replace(/\D/g, '');
    if (digits.length < 7) {
      missingPhoneSkipped += 1;
      continue;
    }
    const phoneKey = digits.length >= 10 ? digits.slice(-10) : digits;
    if (seenPhones.has(phoneKey)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenPhones.add(phoneKey);
    uniqueLeads.push({
      leadId: r.lead_id,
      customerName: r.customer_name || '',
      phone: r.phone || '',
      interest: r.interest || '',
      assignedTo: r.assigned_to || '',
    });
  }

  return {
    leads: uniqueLeads.slice(0, safeCap),
    totalMatched: rows.length,
    uniquePhoneCount: uniqueLeads.length,
    duplicatesRemoved,
    missingPhoneSkipped,
    capped: uniqueLeads.length > safeCap,
  };
}

/** All non-deleted leads grouped by stage, for the Kanban pipeline (Phase 3). */
async function listLeadsForPipeline(tenantId, assignedTo) {
  let queryStr = `SELECT * FROM leads WHERE tenant_id = $1 AND deleted = FALSE`;
  const params = [tenantId];
  let paramIndex = 2;
  const assignedPredicate = buildAssignedPredicate({
    columnExpr: 'assigned_to',
    value: assignedTo,
    values: params,
    nextParamIndex: () => paramIndex++,
  });
  if (assignedPredicate) {
    queryStr += ` AND ${assignedPredicate}`;
  }
  queryStr += ` ORDER BY created_at DESC`;
  const { rows } = await query(
    `SELECT l.*, ${PENDING_TRANSFER_COLS}
     FROM (${queryStr}) l
     LEFT JOIN lead_transfers lt
       ON lt.tenant_id = l.tenant_id AND lt.lead_uuid = l.id AND lt.status = 'pending'
     ORDER BY l.created_at DESC`,
    params
  );
  return rows;
}

/**
 * The newest `limit` cards of every stage (or of `stage` alone), plus how many
 * leads each stage really has. There is no page number on purpose: cards move
 * between stages while the board is open, and an offset would then skip some.
 */
async function listPipelinePage({ tenantId, assignedTo = '', search = '', stage = '', limit = 50 }) {
  const { whereSql, values, paramIndex } = buildLeadFilterClause({ tenantId, assignedTo, search, stage });

  const [countRes, leadRes] = await Promise.all([
    query(`SELECT COALESCE(stage, 'New') AS stage, COUNT(*)::int AS count FROM leads WHERE ${whereSql} GROUP BY 1`, values),
    query(
      `SELECT l.*, ${PENDING_TRANSFER_COLS}
       FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY COALESCE(stage, 'New') ORDER BY created_at DESC, id DESC) AS stage_rank
         FROM leads WHERE ${whereSql}
       ) l
       LEFT JOIN lead_transfers lt
         ON lt.tenant_id = l.tenant_id AND lt.lead_uuid = l.id AND lt.status = 'pending'
       WHERE l.stage_rank <= $${paramIndex}
       ORDER BY l.created_at DESC, l.id DESC`,
      [...values, limit]
    ),
  ]);

  return { leads: leadRes.rows, counts: Object.fromEntries(countRes.rows.map((r) => [r.stage, r.count])) };
}

/**
 * Open leads nobody has scheduled a follow-up for, longest-untouched first.
 * Selects only what the Follow-ups page shows, because it needs all of them.
 * A future date is excluded with a day to spare: the page applies the exact
 * cut-off in the viewer's own time zone.
 */
async function listLeadsWithoutFollowUp(params) {
  const { limit = 5000 } = params;
  const { whereSql, values, paramIndex } = buildLeadFilterClause(params);
  const { rows } = await query(
    `SELECT lead_id, customer_name, email, phone, interest, stage, assigned_to, next_follow_up_date,
            departure_date, travelers, created_at, updated_at
     FROM leads
     WHERE ${whereSql}
       AND COALESCE(stage, 'New') NOT IN ('Won', 'Lost')
       AND (next_follow_up_date IS NULL OR next_follow_up_date < now() + INTERVAL '2 days')
     ORDER BY COALESCE(updated_at, created_at) ASC, id ASC
     LIMIT $${paramIndex}`,
    [...values, limit]
  );
  return rows;
}

/**
 * Reopens the lead behind a booking that was just deleted: drops the dead
 * booking id, moves Won back to Negotiating, and notes it on the timeline.
 * One statement, so a lead is never released without its note.
 */
async function releaseLeadsOfDeletedBooking(tenantId, bookingId, actor = '') {
  const { rows } = await query(
    `WITH released AS (
       UPDATE leads
          SET converted_booking_id = NULL,
              stage = CASE WHEN stage = 'Won' THEN 'Negotiating' ELSE stage END,
              updated_at = now()
        WHERE tenant_id = $1 AND converted_booking_id = $2 AND deleted IS NOT TRUE
       RETURNING id, tenant_id, lead_id
     ), logged AS (
       INSERT INTO follow_up_logs (tenant_id, lead_id, note, activity_type, created_by, status, completed_at)
       SELECT tenant_id, id, $3, 'note', $4, 'done', now() FROM released
     )
     SELECT id, lead_id FROM released`,
    [tenantId, bookingId, `Booking #${bookingId} was deleted. Lead is open again.`, actor || 'System']
  );
  return rows;
}

async function updateStage(tenantId, leadId, stage) {
  const { rows } = await query(
    `UPDATE leads SET stage = $1, updated_at = now() WHERE tenant_id = $2 AND lead_id = $3 RETURNING *`,
    [stage, tenantId, leadId]
  );
  return rows[0];
}

async function listFollowUps(tenantId, leadIdText) {
  const { rows } = await query(
    `SELECT f.*
     FROM follow_up_logs f
     JOIN leads l ON f.lead_id = l.id
     WHERE f.tenant_id = $1 AND l.lead_id = $2
     ORDER BY f.created_at DESC`,
    [tenantId, leadIdText]
  );
  return rows;
}

async function insertFollowUp(tenantId, leadIdText, note, activityType, nextFollowUpDate, createdBy, { markDone = false } = {}) {
  const { rows: lRows } = await query(
    `SELECT id FROM leads WHERE tenant_id = $1 AND lead_id = $2 AND deleted IS NOT TRUE`,
    [tenantId, leadIdText]
  );
  if (lRows.length === 0) {
    // 404, not a bare Error: the tenant filter above is what makes this
    // "not found" for another tenant's id, and a bare Error surfaced as a 500.
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }
  const leadUuid = lRows[0].id;

  if (nextFollowUpDate) {
    const followUpRepository = require('./followUpRepository');
    await followUpRepository.supersedePendingScheduledFollowUps(tenantId, { leadUuid });
  }

  const isDone = Boolean(markDone && !nextFollowUpDate);
  const { rows: fRows } = await query(
    `INSERT INTO follow_up_logs (tenant_id, lead_id, note, activity_type, next_follow_up_date, created_by, status, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [tenantId, leadUuid, note, activityType, nextFollowUpDate || null, createdBy || '', isDone ? 'done' : 'pending', isDone ? new Date().toISOString() : null]
  );

  if (nextFollowUpDate) {
    await query(`UPDATE leads SET next_follow_up_date = $1 WHERE id = $2`, [nextFollowUpDate, leadUuid]);
  }

  return fRows[0];
}

const POOL_SQL = `FROM leads WHERE tenant_id = $1 AND (assigned_to = '' OR assigned_to IS NULL) AND deleted = FALSE`;

/**
 * One page of unassigned leads, newest first. `before` is the lead_id of the
 * last lead already shown. It is a position rather than a page number because
 * teammates claim leads while the list is open: with an offset, every claim
 * would shift the rest up and the next page would skip a lead. The cursor
 * lead still marks its place after being claimed itself.
 */
async function listPool(tenantId, { limit = 200, before = '' } = {}) {
  const values = [tenantId, limit];
  let cursorSql = '';
  if (before) {
    values.push(before);
    cursorSql = 'AND (created_at, id) < (SELECT created_at, id FROM leads WHERE tenant_id = $1 AND lead_id = $3)';
  }
  const { rows } = await query(
    `SELECT * ${POOL_SQL} ${cursorSql} ORDER BY created_at DESC, id DESC LIMIT $2`,
    values
  );
  return rows;
}

async function countPool(tenantId) {
  const { rows } = await query(`SELECT COUNT(*)::int AS count ${POOL_SQL}`, [tenantId]);
  return rows[0]?.count || 0;
}

async function claimLead(tenantId, leadIdText, username) {
  const { rows } = await query(
    `UPDATE leads
     SET assigned_to = $1, updated_at = now()
     WHERE tenant_id = $2 AND lead_id = $3 AND (assigned_to = '' OR assigned_to IS NULL)
     RETURNING *`,
    [username, tenantId, leadIdText]
  );
  return rows[0]; // returns undefined if someone else already claimed it
}

/** Lead counts grouped by assignee, for the team-performance section of the
 * billing analytics report. startDate/endDate filter on created_at and are
 * both optional. */
async function countLeadsByAssignee(tenantId, { startDate, endDate } = {}) {
  let sql = `SELECT assigned_to, COUNT(*) as lead_count FROM leads WHERE tenant_id = $1 AND deleted = FALSE`;
  const params = [tenantId];
  let paramIndex = 2;
  if (startDate) {
    sql += ` AND created_at >= $${paramIndex++}`;
    params.push(startDate);
  }
  if (endDate) {
    // Inclusive of the whole end day - `<= '2026-09-30'` stopped at midnight.
    sql += ` AND created_at < ($${paramIndex++}::date + INTERVAL '1 day')`;
    params.push(endDate);
  }
  sql += ` GROUP BY assigned_to`;
  const { rows } = await query(sql, params);
  return rows;
}

async function nextLeadSeq() {
  const { rows } = await query(`SELECT nextval('leads_seq') AS seq`);
  return rows[0].seq;
}

async function getLeadByInstagramSenderId(tenantId, igSenderId) {
  const { rows } = await query(
    `SELECT id FROM leads WHERE tenant_id=$1 AND instagram_sender_id=$2 LIMIT 1`,
    [tenantId, igSenderId]
  );
  return rows[0];
}

async function insertInstagramLead(tenantId, leadId, customerName, phone, notes, igSenderId) {
  await query(
    `INSERT INTO leads (tenant_id, lead_id, customer_name, phone, source, stage, notes, instagram_sender_id, created_at, updated_at)
     VALUES ($1,$2,$3,$4,'Instagram DM','New',$5,$6,NOW(),NOW())`,
    [tenantId, leadId, customerName, phone, notes, igSenderId]
  );
  Promise.resolve()
    .then(() => require('../services/leadTransferService').broadcastPoolUpdated(tenantId))
    .catch(() => {});
}

/** Whether any (non-deleted) lead already exists for this phone - used to
 * guard auto-creating a duplicate lead from an inbound WhatsApp message. */
async function existsByPhone(tenantId, phone) {
  const canonical = canonicalPhone(phone);
  const last10 = phoneLast10(phone);
  if (!canonical) return false;
  const { rows } = await query(
    `SELECT lead_id FROM leads
     WHERE tenant_id = $1 AND deleted = FALSE
       AND (
         phone = $2
         OR ($3 <> '' AND length($3) >= 7 AND RIGHT(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $3)
       )
     LIMIT 1`,
    [tenantId, canonical, last10]
  );
  return rows.length > 0;
}

/** An open enquiry (not Won/Lost) for the same number, compared on canonical
 * +91XXXXXXXXXX phone as well as last 10 digits so "+91 98765 43210" and
 * "9876543210" are recognised as one person. */
async function findActiveByPhone(tenantId, phone) {
  const canonical = canonicalPhone(phone);
  const last10 = phoneLast10(phone);
  if (!canonical || last10.length < 7) return null;
  const { rows } = await query(
    `SELECT * FROM leads
     WHERE tenant_id = $1 AND deleted = FALSE AND stage NOT IN ('Won', 'Lost')
       AND (
         phone = $2
         OR ($3 <> '' AND RIGHT(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $3)
       )
     ORDER BY created_at DESC LIMIT 1`,
    [tenantId, canonical, last10]
  );
  return rows[0] || null;
}

/** The most recently active lead for this phone, full row - used to fill in
 * details an AI conversation confidently extracted. Same match rule as
 * existsByPhone, so it finds the same record that guard already found. */
async function findByPhone(tenantId, phone) {
  const canonical = canonicalPhone(phone);
  const last10 = phoneLast10(phone);
  if (!canonical) return null;
  const { rows } = await query(
    `SELECT * FROM leads
     WHERE tenant_id = $1
       AND deleted = FALSE
       AND (
         phone = $2
         OR phone = $4
         OR ($3 <> '' AND length($3) >= 7 AND RIGHT(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $3)
       )
     ORDER BY created_at DESC
     LIMIT 1`,
    [tenantId, canonical, last10, String(phone || '').trim()]
  );
  return rows[0] || null;
}

/**
 * Takes one of the customer's AI auto-fill runs. False when all are used; one
 * statement, so two messages arriving together can never both take the last.
 */
async function claimAutoFillRun(tenantId, leadId, maxRuns) {
  const { rowCount } = await query(
    `UPDATE leads SET ai_autofill_count = ai_autofill_count + 1
      WHERE tenant_id = $1 AND id = $2 AND ai_autofill_count < $3`,
    [tenantId, leadId, maxRuns]
  );
  return rowCount === 1;
}

/** Hands a run back when the model was never actually called. */
async function releaseAutoFillRun(tenantId, leadId) {
  await query(
    `UPDATE leads SET ai_autofill_count = GREATEST(ai_autofill_count - 1, 0)
      WHERE tenant_id = $1 AND id = $2`,
    [tenantId, leadId]
  );
}

/**
 * Recomputes every active lead's Hot/Warm/Cold priority across all tenants
 * in one statement - run periodically by a cron job rather than derived on
 * every read, since nothing in this codebase caches a derived value.
 *
 * Hot: departing within the next 7 days.
 * Warm: departing 8-30 days out, OR no known/past departure but the lead has
 *   had some update (stage change, AI auto-fill, edit) in the last 2 days.
 * Cold: everything else - including every Won/Lost lead, which this
 *   deliberately leaves untouched rather than recomputing (a closed lead's
 *   priority no longer means anything operationally).
 *
 * `departure_date` is stored as free text, not a real DATE column, so the
 * regex guards every cast - a garbage value falls through to the Cold/Warm
 * branches instead of throwing and failing the whole batch.
 */
async function recomputeAllPriorities() {
  const { rowCount } = await query(`
    UPDATE leads
    SET priority = CASE
      WHEN stage = 'Future Plan'
        THEN 'Cold'
      WHEN departure_date ~ '^\\d{4}-\\d{2}-\\d{2}$'
        AND departure_date::date >= CURRENT_DATE
        AND departure_date::date <= CURRENT_DATE + INTERVAL '7 days'
        THEN 'Hot'
      WHEN departure_date ~ '^\\d{4}-\\d{2}-\\d{2}$'
        AND departure_date::date > CURRENT_DATE + INTERVAL '7 days'
        AND departure_date::date <= CURRENT_DATE + INTERVAL '30 days'
        THEN 'Warm'
      WHEN NOT (departure_date ~ '^\\d{4}-\\d{2}-\\d{2}$' AND departure_date::date >= CURRENT_DATE)
        AND updated_at >= NOW() - INTERVAL '2 days'
        THEN 'Warm'
      ELSE 'Cold'
    END
    WHERE deleted = FALSE AND stage NOT IN ('Won', 'Lost')
  `);
  return rowCount;
}

/**
 * Every phone already on file, reduced to the last 10 digits.
 *
 * The spreadsheet import needs to recognise a customer it already has, and
 * one query beats asking per row - a 2000-row file would otherwise be 2000
 * round trips. Deleted leads count: re-importing someone the agency
 * deliberately removed would quietly undo that.
 */
async function listPhoneKeys(tenantId) {
  const { rows } = await query(
    `SELECT RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) AS key
     FROM leads
     WHERE tenant_id = $1 AND phone IS NOT NULL AND phone <> ''`,
    [tenantId]
  );
  return rows.map((r) => r.key).filter(Boolean);
}

/**
 * Phones of everyone who already has a booking, last 10 digits.
 *
 * A customer who has travelled with the agency before is not a new enquiry
 * when the same number turns up in a form sheet, so the live sheet sync
 * checks this as well as the leads.
 */
async function listBookingPhoneKeys(tenantId) {
  const { rows } = await query(
    `SELECT DISTINCT RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) AS key
     FROM bookings
     WHERE tenant_id = $1 AND deleted = FALSE AND phone IS NOT NULL AND phone <> ''`,
    [tenantId]
  );
  return rows.map((r) => r.key).filter(Boolean);
}

/**
 * Inserts a batch of imported leads in one statement.
 *
 * `created_at` is per-lead rather than now(): an enquiry from last year
 * should not surface as today's newest lead. Rows whose lead_id somehow
 * collides are ignored instead of failing the whole batch.
 */
async function bulkInsertLeads(tenantId, leads, createdBy) {
  if (leads.length === 0) return [];

  const values = [tenantId, createdBy || ''];
  const placeholders = leads.map((lead) => {
    // created_at is reused for updated_at, so the row's own enquiry date is
    // the only timestamp the imported lead carries.
    const cells = [
      lead.leadId, lead.customerId || null, lead.customerName, lead.email || '', lead.phone,
      lead.interest || '', lead.source || 'Excel Import', lead.stage || 'New', lead.assignedTo || '',
      lead.notes || '', lead.createdAt || new Date().toISOString(), lead.departureDate || '',
      lead.travelers !== null && lead.travelers !== undefined ? Number(lead.travelers) : null,
      lead.budget || '', JSON.stringify(lead.customFields || {}),
      lead.leadSheetId || null, lead.sourceRecordId || '',
    ];
    const first = values.length + 1;
    values.push(...cells);
    const p = (offset) => `$${first + offset}`;
    return `($1,${p(0)},${p(1)},${p(2)},${p(3)},${p(4)},${p(5)},${p(6)},${p(7)},${p(8)},${p(9)},$2,`
      + `${p(10)}::timestamptz,${p(10)}::timestamptz,FALSE,${p(11)},${p(12)},${p(13)},${p(14)}::jsonb,${p(15)},${p(16)})`;
  });

  const { rows } = await query(
    `INSERT INTO leads (
       tenant_id, lead_id, customer_id, customer_name, email, phone, interest, source, stage,
       assigned_to, notes, created_by, created_at, updated_at, deleted, departure_date, travelers,
       budget, custom_fields, lead_sheet_id, source_record_id
     ) VALUES ${placeholders.join(',')}
     ON CONFLICT (tenant_id, lead_id) DO NOTHING
     RETURNING *`,
    values
  );
  return rows;
}

/**
 * Existing active leads indexed by normalized 10-digit phone key so duplicate
 * handling ('update') can update existing records instead of duplicating them.
 */
async function listActiveByPhoneKey(tenantId) {
  const { rows } = await query(
    `SELECT *, RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) AS phone_key
     FROM leads
     WHERE tenant_id = $1 AND deleted = FALSE AND phone IS NOT NULL AND phone <> ''
     ORDER BY created_at DESC`,
    [tenantId]
  );
  const byKey = new Map();
  for (const r of rows) {
    if (r.phone_key && !byKey.has(r.phone_key)) byKey.set(r.phone_key, r);
  }
  return byKey;
}

/** Existing leads from a specific sheet keyed by source_record_id. */
async function listBySheetId(tenantId, sheetId) {
  const { rows } = await query(
    `SELECT * FROM leads
     WHERE tenant_id = $1 AND lead_sheet_id = $2 AND deleted = FALSE AND source_record_id <> ''`,
    [tenantId, sheetId]
  );
  const byRecord = new Map();
  for (const r of rows) {
    byRecord.set(r.source_record_id, r);
  }
  return byRecord;
}

/** Updates non-empty lead details in-place when duplicateAction === 'update'. */
async function updateImportedLead(tenantId, id, patch) {
  const { rows } = await query(
    `UPDATE leads SET
       customer_name = COALESCE(NULLIF($3, ''), customer_name),
       email = COALESCE(NULLIF($4, ''), email),
       interest = COALESCE(NULLIF($5, ''), interest),
       departure_date = COALESCE(NULLIF($6, ''), departure_date),
       travelers = COALESCE($7, travelers),
       budget = COALESCE(NULLIF($8, ''), budget),
       custom_fields = CASE
         WHEN $9::jsonb = '{}'::jsonb THEN custom_fields
         ELSE COALESCE(custom_fields, '{}'::jsonb) || $9::jsonb
       END,
       notes = CASE
         WHEN $10 = '' THEN notes
         WHEN notes = '' THEN $10
         WHEN POSITION($10 IN notes) > 0 THEN notes
         ELSE LEFT(notes || E'\n' || $10, 2000)
       END,
       lead_sheet_id = COALESCE($11, lead_sheet_id),
       source_record_id = COALESCE(NULLIF($12, ''), source_record_id),
       updated_at = now()
     WHERE tenant_id = $1 AND id = $2
     RETURNING *`,
    [
      tenantId,
      id,
      patch.customerName === 'Imported Lead' ? '' : (patch.customerName || ''),
      patch.email || '',
      patch.interest || '',
      patch.departureDate || '',
      patch.travelers !== null && patch.travelers !== undefined ? Number(patch.travelers) : null,
      patch.budget || '',
      JSON.stringify(patch.customFields || {}),
      patch.notes || '',
      patch.leadSheetId || null,
      patch.sourceRecordId || '',
    ]
  );
  return rows[0] || null;
}

/** One timeline entry per imported lead, so an imported lead has a history like any other. */
async function bulkInsertFollowUps(tenantId, entries) {
  if (entries.length === 0) return;

  const placeholders = entries
    .map((_, i) => `($1, $${i * 3 + 2}, $${i * 3 + 3}, 'note', $${i * 3 + 4})`)
    .join(',');

  await query(
    `INSERT INTO follow_up_logs (tenant_id, lead_id, note, activity_type, created_by)
     VALUES ${placeholders}`,
    [tenantId, ...entries.flatMap((e) => [e.leadUuid, e.note, e.createdBy || ''])]
  );
}

function nonLeadPhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  if (digits.length >= 7) return digits;
  return String(phone || '').trim().toLowerCase();
}

async function isNonLeadPhone(tenantId, phone) {
  const key = nonLeadPhoneKey(phone);
  if (!key) return false;
  const { rows } = await query(
    `SELECT 1 FROM whatsapp_non_leads WHERE tenant_id = $1 AND phone_key = $2 LIMIT 1`,
    [tenantId, key]
  );
  return rows.length > 0;
}

async function getNonLeadByPhone(tenantId, phone) {
  const key = nonLeadPhoneKey(phone);
  if (!key) return null;
  const { rows } = await query(
    `SELECT * FROM whatsapp_non_leads WHERE tenant_id = $1 AND phone_key = $2 LIMIT 1`,
    [tenantId, key]
  );
  return rows[0] || null;
}

async function removeNonLeadByPhone(tenantId, phone) {
  const key = nonLeadPhoneKey(phone);
  if (!key) return;
  await query(
    `DELETE FROM whatsapp_non_leads WHERE tenant_id = $1 AND phone_key = $2`,
    [tenantId, key]
  );
}

async function markLeadNotALead(tenantId, leadRow, markedBy = '') {
  const { rows } = await query(
    `UPDATE leads
        SET deleted = TRUE,
            not_a_lead = TRUE,
            not_a_lead_at = now(),
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2
      RETURNING *`,
    [tenantId, leadRow.id]
  );
  const key = nonLeadPhoneKey(leadRow.phone);
  if (key) {
    await query(
      `INSERT INTO whatsapp_non_leads (tenant_id, phone_key, phone, customer_name, lead_id, marked_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tenant_id, phone_key) DO UPDATE SET
         phone = EXCLUDED.phone,
         customer_name = COALESCE(NULLIF(EXCLUDED.customer_name, ''), whatsapp_non_leads.customer_name),
         lead_id = COALESCE(EXCLUDED.lead_id, whatsapp_non_leads.lead_id),
         marked_by = EXCLUDED.marked_by,
         created_at = now()`,
      [tenantId, key, leadRow.phone || '', leadRow.customer_name || '', leadRow.id, markedBy || '']
    );
  }
  return rows[0] || null;
}

async function listNotALeads(tenantId) {
  const { rows } = await query(
    `SELECT l.*, COALESCE(nl.marked_by, '') AS marked_by
       FROM leads l
       LEFT JOIN whatsapp_non_leads nl ON nl.tenant_id = l.tenant_id AND nl.lead_id = l.id
      WHERE l.tenant_id = $1 AND l.not_a_lead = TRUE
      ORDER BY l.not_a_lead_at DESC NULLS LAST, l.updated_at DESC`,
    [tenantId]
  );
  return rows;
}

async function restoreNotALead(tenantId, leadId) {
  const { rows } = await query(
    `UPDATE leads
        SET deleted = FALSE,
            not_a_lead = FALSE,
            not_a_lead_at = NULL,
            updated_at = now()
      WHERE tenant_id = $1 AND lead_id = $2 AND not_a_lead = TRUE
      RETURNING *`,
    [tenantId, leadId]
  );
  const restored = rows[0] || null;
  if (!restored) return null;

  const key = nonLeadPhoneKey(restored.phone);
  if (key) {
    await query(
      `DELETE FROM whatsapp_non_leads WHERE tenant_id = $1 AND (lead_id = $2 OR phone_key = $3)`,
      [tenantId, restored.id, key]
    );
    await query(
      `UPDATE whatsapp_chats
          SET lead_id = $1, updated_at = now()
        WHERE tenant_id = $2 AND phone_key = $3 AND lead_id IS NULL`,
      [restored.id, tenantId, key]
    );
  } else {
    await query(
      `DELETE FROM whatsapp_non_leads WHERE tenant_id = $1 AND lead_id = $2`,
      [tenantId, restored.id]
    );
  }
  return restored;
}

/**
 * Aggregates lead-to-booking conversion metrics for the Dashboard:
 * overall summary, per-trip conversion breakdown, and per-source conversion breakdown.
 */
async function getDashboardLeadConversion(tenantId, { teamMember = null } = {}) {
  const values = [tenantId];
  let idx = 2;
  const assignedPredicate = buildAssignedPredicate({
    columnExpr: 'l.assigned_to',
    value: teamMember,
    values,
    nextParamIndex: () => idx++,
  });
  const teamClause = assignedPredicate ? `AND ${assignedPredicate}` : '';
  const wonExpr = "(l.stage = 'Won' OR NULLIF(TRIM(l.converted_booking_id), '') IS NOT NULL)";

  const [summaryRes, byTripRes, bySourceRes] = await Promise.all([
    query(
      `SELECT
         COUNT(*)::int AS total_leads,
         COUNT(*) FILTER (WHERE ${wonExpr})::int AS won_leads,
         COUNT(*) FILTER (WHERE l.stage = 'Lost')::int AS lost_leads
       FROM leads l
       WHERE l.tenant_id = $1 AND l.deleted = FALSE ${teamClause}`,
      values
    ),
    query(
      `SELECT
         LOWER(TRIM(COALESCE(NULLIF(TRIM(tb.trip_name), ''), NULLIF(TRIM(l.interest), ''), 'Unspecified'))) AS trip_key,
         MIN(COALESCE(NULLIF(TRIM(tb.trip_name), ''), NULLIF(TRIM(l.interest), ''), 'Unspecified')) AS trip_label,
         COUNT(*)::int AS total_leads,
         COUNT(*) FILTER (WHERE ${wonExpr})::int AS won_leads,
         COUNT(*) FILTER (WHERE l.stage = 'Lost')::int AS lost_leads
       FROM leads l
       LEFT JOIN tour_batches tb ON tb.id = l.batch_id AND tb.deleted = FALSE
       WHERE l.tenant_id = $1 AND l.deleted = FALSE ${teamClause}
       GROUP BY trip_key
       ORDER BY CASE WHEN trip_key = 'unspecified' THEN 1 ELSE 0 END, total_leads DESC, won_leads DESC
       LIMIT 12`,
      values
    ),
    query(
      `SELECT
         COALESCE(NULLIF(TRIM(l.source), ''), 'Manual') AS source_label,
         COUNT(*)::int AS total_leads,
         COUNT(*) FILTER (WHERE ${wonExpr})::int AS won_leads,
         COUNT(*) FILTER (WHERE l.stage = 'Lost')::int AS lost_leads
       FROM leads l
       WHERE l.tenant_id = $1 AND l.deleted = FALSE ${teamClause}
       GROUP BY source_label
       ORDER BY total_leads DESC, won_leads DESC
       LIMIT 12`,
      values
    ),
  ]);

  const toPct = (won, total) => (total > 0 ? Math.round((won / total) * 1000) / 10 : 0);
  const sRow = summaryRes.rows[0] || { total_leads: 0, won_leads: 0, lost_leads: 0 };
  const totalLeads = Number(sRow.total_leads || 0);
  const wonLeads = Number(sRow.won_leads || 0);
  const lostLeads = Number(sRow.lost_leads || 0);

  return {
    summary: {
      totalLeads,
      wonLeads,
      lostLeads,
      activeLeads: Math.max(0, totalLeads - wonLeads - lostLeads),
      conversionPct: toPct(wonLeads, totalLeads),
    },
    byTrip: byTripRes.rows.map((r) => {
      const total = Number(r.total_leads || 0);
      const won = Number(r.won_leads || 0);
      const lost = Number(r.lost_leads || 0);
      return {
        trip: r.trip_label || 'Unspecified',
        totalLeads: total,
        wonLeads: won,
        lostLeads: lost,
        activeLeads: Math.max(0, total - won - lost),
        conversionPct: toPct(won, total),
      };
    }),
    bySource: bySourceRes.rows.map((r) => {
      const total = Number(r.total_leads || 0);
      const won = Number(r.won_leads || 0);
      const lost = Number(r.lost_leads || 0);
      return {
        source: r.source_label || 'Manual',
        totalLeads: total,
        wonLeads: won,
        lostLeads: lost,
        activeLeads: Math.max(0, total - won - lost),
        conversionPct: toPct(won, total),
      };
    }),
  };
}

module.exports = {
  countLeadsByAssignee,
  getDashboardLeadConversion,
  listPhoneKeys,
  listBookingPhoneKeys,
  listActiveByPhoneKey,
  listBySheetId,
  bulkInsertLeads,
  updateImportedLead,
  bulkInsertFollowUps,
  nextLeadSeq,
  getLeadByInstagramSenderId,
  insertInstagramLead,
  getLeadById,
  insertLead,
  updateLead,
  listLeadsPaged,
  listLeadsForExport,
  listBroadcastCandidates,
  listLeadsForPipeline,
  listPipelinePage,
  listLeadsWithoutFollowUp,
  releaseLeadsOfDeletedBooking,
  updateStage,
  listFollowUps,
  insertFollowUp,
  listPool,
  countPool,
  claimLead,
  existsByPhone,
  findActiveByPhone,
  findByPhone,
  claimAutoFillRun,
  releaseAutoFillRun,
  recomputeAllPriorities,
  isNonLeadPhone,
  getNonLeadByPhone,
  removeNonLeadByPhone,
  markLeadNotALead,
  listNotALeads,
  restoreNotALead,
};
