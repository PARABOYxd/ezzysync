const { query } = require('../config/db');
const { escapeLike } = require('../utils/sqlSearch');

// Seats/bookings currently counted against a batch's capacity - excludes
// soft-deleted and terminal-cancelled bookings, same convention as
// bookingRepository.getActiveBookingsByCustomer.
const CAPACITY_SUBQUERY = `
  (SELECT COALESCE(SUM(b.members), 0) FROM bookings b
    WHERE b.batch_id = tb.id AND b.deleted = FALSE AND b.travel_status NOT IN ('Cancelled', 'Refunded')) AS confirmed_seats,
  (SELECT COALESCE(SUM(b.boys_count), 0)::int FROM bookings b
    WHERE b.batch_id = tb.id AND b.deleted = FALSE AND b.travel_status NOT IN ('Cancelled', 'Refunded')) AS confirmed_boys,
  (SELECT COALESCE(SUM(b.girls_count), 0)::int FROM bookings b
    WHERE b.batch_id = tb.id AND b.deleted = FALSE AND b.travel_status NOT IN ('Cancelled', 'Refunded')) AS confirmed_girls,
  (SELECT COUNT(*) FROM bookings b
    WHERE b.batch_id = tb.id AND b.deleted = FALSE) AS linked_bookings_count,
  (SELECT COUNT(*)::int FROM leads l
    WHERE l.batch_id = tb.id AND l.deleted = FALSE AND l.stage NOT IN ('Won', 'Lost')) AS pipeline_leads_count,
  (SELECT COALESCE(SUM(GREATEST(COALESCE(l.travelers, 1), 1)), 0)::int FROM leads l
    WHERE l.batch_id = tb.id AND l.deleted = FALSE AND l.stage NOT IN ('Won', 'Lost')) AS pipeline_seats
`;

async function insertBatch(tenantId, batchId, data, createdBy) {
  const depStart = String(data.departureDate || '').slice(0, 10);
  const boardEnd = String(data.boardingEndDate || '').slice(0, 10);
  const cleanBoardEnd = boardEnd && boardEnd > depStart ? boardEnd : '';
  const { rows } = await query(
    `INSERT INTO tour_batches (
       tenant_id, batch_id, name, trip_name, departure_date, boarding_end_date, total_capacity,
       price_per_person, itinerary_days, status, notes, created_by, source_quotation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      tenantId, batchId, data.name, data.tripName, data.departureDate, cleanBoardEnd,
      Number(data.totalCapacity || 0), Number(data.pricePerPerson || 0),
      JSON.stringify(data.itineraryDays || []), data.status || 'Planning',
      data.notes || '', createdBy || '', data.sourceQuotationId || null
    ]
  );
  return rows[0];
}

async function listBatches(tenantId, includeDeleted = false) {
  const sql = `
    SELECT tb.*, ${CAPACITY_SUBQUERY}
    FROM tour_batches tb
    WHERE tb.tenant_id = $1 ${includeDeleted ? '' : 'AND tb.deleted = FALSE'}
    ORDER BY tb.departure_date ASC
  `;
  const { rows } = await query(sql, [tenantId]);
  return rows;
}

async function getBatchByBatchId(tenantId, batchId) {
  const { rows } = await query(
    `SELECT tb.*, ${CAPACITY_SUBQUERY} FROM tour_batches tb WHERE tb.tenant_id = $1 AND tb.batch_id = $2`,
    [tenantId, batchId]
  );
  return rows[0];
}

async function updateBatch(tenantId, batchId, merged) {
  const depStart = String(merged.departureDate || '').slice(0, 10);
  const boardEnd = String(merged.boardingEndDate || '').slice(0, 10);
  const cleanBoardEnd = boardEnd && boardEnd > depStart ? boardEnd : '';
  const { rows } = await query(
    `UPDATE tour_batches SET
       name = $1, trip_name = $2, departure_date = $3, boarding_end_date = $13, total_capacity = $4,
       price_per_person = $5, itinerary_days = $6, status = $7, notes = $8,
       deleted = $9, source_quotation_id = $12, updated_at = now()
     WHERE tenant_id = $10 AND batch_id = $11
     RETURNING *`,
    [
      merged.name, merged.tripName, merged.departureDate, Number(merged.totalCapacity || 0),
      Number(merged.pricePerPerson || 0), JSON.stringify(merged.itineraryDays || []),
      merged.status || 'Planning', merged.notes || '', !!merged.deleted,
      tenantId, batchId, merged.sourceQuotationId || null, cleanBoardEnd
    ]
  );
  return rows[0];
}

async function listBookingsForBatch(tenantId, batchUuid) {
  const { rows } = await query(
    `SELECT * FROM bookings WHERE tenant_id = $1 AND batch_id = $2 AND deleted = FALSE ORDER BY booking_timestamp DESC`,
    [tenantId, batchUuid]
  );
  return rows;
}

async function assignBookingToBatch(tenantId, bookingIdText, batchUuid, syncTripName = null) {
  const { rows } = await query(
    `UPDATE bookings
     SET batch_id = $1,
         trip = COALESCE($4, trip),
         updated_at = now()
     WHERE tenant_id = $2 AND booking_id = $3
     RETURNING *`,
    [batchUuid, tenantId, bookingIdText, syncTripName || null]
  );
  return rows[0];
}

async function unassignBookingFromBatch(tenantId, bookingIdText) {
  const { rows } = await query(
    `UPDATE bookings SET batch_id = NULL WHERE tenant_id = $1 AND booking_id = $2 RETURNING *`,
    [tenantId, bookingIdText]
  );
  return rows[0];
}

/** How many active batches still import this itinerary - guards Quotation delete. */
async function countBySourceQuotation(tenantId, quotationId) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS count FROM tour_batches WHERE tenant_id = $1 AND source_quotation_id = $2 AND deleted = FALSE`,
    [tenantId, quotationId]
  );
  return rows[0]?.count || 0;
}

async function listLeadsForBatch(tenantId, batchUuid) {
  const { rows } = await query(
    `SELECT * FROM leads
     WHERE tenant_id = $1 AND batch_id = $2 AND deleted = FALSE AND stage NOT IN ('Won', 'Lost')
     ORDER BY created_at DESC`,
    [tenantId, batchUuid]
  );
  return rows;
}

async function listCandidateBookingsForBatch(tenantId, batchUuid, { departureDate = '', boardingEndDate = '', tripName = '', search = '', limit = 50 } = {}) {
  const startYmd = String(departureDate || '').slice(0, 10);
  const rawEndYmd = String(boardingEndDate || '').slice(0, 10);
  const endYmd = rawEndYmd && rawEndYmd >= startYmd ? rawEndYmd : startYmd;
  const cleanTrip = String(tripName || '').trim().toLowerCase();
  const q = String(search || '').trim();
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);
  if (!startYmd || !cleanTrip) return [];

  const values = [tenantId, startYmd, endYmd, cleanTrip];
  let searchSql = '';
  if (q) {
    values.push(`%${escapeLike(q)}%`);
    searchSql = `AND (
      customer_name ILIKE $5 ESCAPE '\\'
      OR phone ILIKE $5 ESCAPE '\\'
      OR booking_id ILIKE $5 ESCAPE '\\'
    )`;
  }
  values.push(safeLimit);

  // Strict unlinked check: a booking already assigned to any active batch
  // never shows up in another batch's link dropdown.
  const { rows } = await query(
    `SELECT * FROM bookings b
     WHERE b.tenant_id = $1
       AND b.deleted = FALSE
       AND b.travel_status NOT IN ('Cancelled', 'Refunded')
       AND (
         b.batch_id IS NULL
         OR NOT EXISTS (
           SELECT 1 FROM tour_batches tb2
           WHERE tb2.id = b.batch_id AND tb2.deleted = FALSE
         )
       )
       AND LEFT(COALESCE(b.departure, ''), 10) >= $2
       AND LEFT(COALESCE(b.departure, ''), 10) <= $3
       AND LOWER(TRIM(COALESCE(b.trip, ''))) = $4
       ${searchSql}
     ORDER BY b.departure ASC, b.booking_timestamp DESC
     LIMIT $${values.length}`,
    values
  );
  return rows;
}

async function listCandidateLeadsForBatch(tenantId, batchUuid, { departureDate = '', boardingEndDate = '', tripName = '', search = '', limit = 50 } = {}) {
  const startYmd = String(departureDate || '').slice(0, 10);
  const rawEndYmd = String(boardingEndDate || '').slice(0, 10);
  const endYmd = rawEndYmd && rawEndYmd >= startYmd ? rawEndYmd : startYmd;
  const cleanTrip = String(tripName || '').trim().toLowerCase();
  const q = String(search || '').trim();
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 100);
  if (!startYmd || !cleanTrip) return [];

  const values = [tenantId, startYmd, endYmd, cleanTrip];
  let searchSql = '';
  if (q) {
    values.push(`%${escapeLike(q)}%`);
    searchSql = `AND (
      customer_name ILIKE $5 ESCAPE '\\'
      OR phone ILIKE $5 ESCAPE '\\'
      OR lead_id ILIKE $5 ESCAPE '\\'
    )`;
  }
  values.push(safeLimit);

  const { rows } = await query(
    `SELECT * FROM leads l
     WHERE l.tenant_id = $1
       AND l.deleted = FALSE
       AND l.stage NOT IN ('Won', 'Lost')
       AND (
         l.batch_id IS NULL
         OR NOT EXISTS (
           SELECT 1 FROM tour_batches tb2
           WHERE tb2.id = l.batch_id AND tb2.deleted = FALSE
         )
       )
       AND LEFT(COALESCE(l.departure_date, ''), 10) >= $2
       AND LEFT(COALESCE(l.departure_date, ''), 10) <= $3
       AND LOWER(TRIM(COALESCE(l.interest, ''))) = $4
       ${searchSql}
     ORDER BY l.departure_date ASC, l.created_at DESC
     LIMIT $${values.length}`,
    values
  );
  return rows;
}

async function assignLeadToBatch(tenantId, leadIdText, batchUuid, { tripName = null, departureDate = null } = {}) {
  const { rows } = await query(
    `UPDATE leads
     SET batch_id = $1,
         interest = COALESCE(NULLIF($4, ''), interest),
         departure_date = COALESCE(NULLIF($5, ''), departure_date),
         updated_at = now()
     WHERE tenant_id = $2 AND lead_id = $3
     RETURNING *`,
    [batchUuid, tenantId, leadIdText, tripName || '', departureDate || '']
  );
  return rows[0];
}

async function unassignLeadFromBatch(tenantId, leadIdText) {
  const { rows } = await query(
    `UPDATE leads SET batch_id = NULL WHERE tenant_id = $1 AND lead_id = $2 RETURNING *`,
    [tenantId, leadIdText]
  );
  return rows[0];
}

async function getBatchExpenseTotals(tenantId, batchUuid, bookingUuids = []) {
  const { rows: batchRows } = await query(
    `SELECT COALESCE(SUM(amount), 0)::numeric AS total
     FROM expenses
     WHERE tenant_id = $1 AND link_type = 'batch' AND batch_id = $2`,
    [tenantId, batchUuid]
  );
  const batchExpenses = Number(batchRows[0]?.total || 0);

  const directByBooking = {};
  const cleanBookingIds = (Array.isArray(bookingUuids) ? bookingUuids : []).filter(Boolean);
  if (cleanBookingIds.length > 0) {
    const { rows: bkRows } = await query(
      `SELECT booking_id, COALESCE(SUM(amount), 0)::numeric AS total
       FROM expenses
       WHERE tenant_id = $1 AND link_type = 'booking' AND booking_id = ANY($2::uuid[])
       GROUP BY booking_id`,
      [tenantId, cleanBookingIds]
    );
    for (const r of bkRows) {
      directByBooking[String(r.booking_id)] = Number(r.total || 0);
    }
  }
  return { batchExpenses, directByBooking };
}

async function clearDeletedBatchLinks(tenantId, batchUuid) {
  await Promise.all([
    query(`UPDATE bookings SET batch_id = NULL, updated_at = now() WHERE tenant_id = $1 AND batch_id = $2`, [tenantId, batchUuid]),
    query(`UPDATE leads SET batch_id = NULL, updated_at = now() WHERE tenant_id = $1 AND batch_id = $2`, [tenantId, batchUuid]),
  ]);
}

async function nextBatchSeq() {
  const { rows } = await query(`SELECT nextval('tour_batches_seq') AS seq`);
  return rows[0].seq;
}

module.exports = {
  nextBatchSeq,
  insertBatch,
  listBatches,
  getBatchByBatchId,
  updateBatch,
  listBookingsForBatch,
  assignBookingToBatch,
  unassignBookingFromBatch,
  listLeadsForBatch,
  listCandidateBookingsForBatch,
  listCandidateLeadsForBatch,
  assignLeadToBatch,
  unassignLeadFromBatch,
  clearDeletedBatchLinks,
  countBySourceQuotation,
  getBatchExpenseTotals,
};
