const { query } = require('../config/db');
const { rowToBooking } = require('../models/bookingSchema');

function normalizePartnerKey(name = '') {
  return String(name || '').trim().toLowerCase();
}

async function listPartnerSummaries(tenantId) {
  const [{ rows: bookingAggs }, { rows: settleAggs }] = await Promise.all([
    query(
      `SELECT
         LOWER(TRIM(b2b_partner_name)) AS partner_key,
         MAX(TRIM(b2b_partner_name)) AS partner_name,
         MAX(NULLIF(TRIM(b2b_partner_phone), '')) AS partner_phone,
         COUNT(*) FILTER (WHERE travel_status NOT IN ('Cancelled', 'Refunded'))::int AS bookings_count,
         COALESCE(SUM(members) FILTER (WHERE travel_status NOT IN ('Cancelled', 'Refunded')), 0)::int AS total_seats,
         COALESCE(SUM(total_amount) FILTER (WHERE travel_status NOT IN ('Cancelled', 'Refunded')), 0)::numeric AS total_b2b_billed,
         COALESCE(SUM(paid) FILTER (WHERE travel_status <> 'Refunded'), 0)::numeric AS booking_paid_direct,
         COALESCE(SUM(guest_collect_amount) FILTER (WHERE travel_status NOT IN ('Cancelled', 'Refunded')), 0)::numeric AS guest_collect_expected,
         COALESCE(SUM(guest_collected_amount) FILTER (WHERE travel_status <> 'Refunded'), 0)::numeric AS guest_cash_collected
       FROM bookings
       WHERE tenant_id = $1
         AND deleted = FALSE
         AND COALESCE(booking_type, 'own') = 'b2b'
         AND TRIM(COALESCE(b2b_partner_name, '')) <> ''
       GROUP BY LOWER(TRIM(b2b_partner_name))
       HAVING
         COUNT(*) FILTER (WHERE travel_status NOT IN ('Cancelled', 'Refunded')) > 0
         OR COALESCE(SUM(guest_collected_amount) FILTER (WHERE travel_status <> 'Refunded'), 0) > 0
         OR COALESCE(SUM(paid) FILTER (WHERE travel_status <> 'Refunded'), 0) > 0
       ORDER BY MAX(booking_timestamp) DESC`,
      [tenantId]
    ),
    query(
      `SELECT
         partner_key,
         MAX(partner_name) AS partner_name,
         COALESCE(SUM(amount) FILTER (WHERE direction = 'received'), 0)::numeric AS received_from_partner,
         COALESCE(SUM(amount) FILTER (WHERE direction = 'paid_to_partner'), 0)::numeric AS paid_to_partner
       FROM b2b_partner_settlements
       WHERE tenant_id = $1
       GROUP BY partner_key`,
      [tenantId]
    ),
  ]);

  const settleMap = new Map(settleAggs.map((s) => [s.partner_key, s]));
  const partners = [];
  const seenKeys = new Set();

  for (const row of bookingAggs) {
    seenKeys.add(row.partner_key);
    const s = settleMap.get(row.partner_key);
    const totalB2bBilled = Number(row.total_b2b_billed || 0);
    const bookingPaidDirect = Number(row.booking_paid_direct || 0);
    const guestCollectExpected = Number(row.guest_collect_expected || 0);
    const guestCashCollected = Number(row.guest_cash_collected || 0);
    const receivedSettlements = Number(s?.received_from_partner || 0);
    const paidToPartner = Number(s?.paid_to_partner || 0);

    // Positive = partner still owes agency; Negative = agency collected excess guest cash and owes partner.
    const netBalance = totalB2bBilled - guestCashCollected - bookingPaidDirect - receivedSettlements + paidToPartner;

    partners.push({
      partnerKey: row.partner_key,
      partnerName: row.partner_name,
      partnerPhone: row.partner_phone || '',
      bookingsCount: row.bookings_count,
      totalSeats: row.total_seats,
      totalB2bBilled,
      guestCollectExpected,
      guestCashCollected,
      directPaidToAgency: bookingPaidDirect + receivedSettlements,
      paidToPartner,
      netBalance,
    });
  }

  // Union any partner that only has settlements (e.g. after all bookings were cancelled/refunded)
  for (const s of settleAggs) {
    if (seenKeys.has(s.partner_key)) continue;
    const receivedSettlements = Number(s.received_from_partner || 0);
    const paidToPartner = Number(s.paid_to_partner || 0);
    const netBalance = -receivedSettlements + paidToPartner;
    partners.push({
      partnerKey: s.partner_key,
      partnerName: s.partner_name || s.partner_key,
      partnerPhone: '',
      bookingsCount: 0,
      totalSeats: 0,
      totalB2bBilled: 0,
      guestCollectExpected: 0,
      guestCashCollected: 0,
      directPaidToAgency: receivedSettlements,
      paidToPartner,
      netBalance,
    });
  }

  return partners;
}

async function getPartnerDetail(tenantId, partnerName) {
  const key = normalizePartnerKey(partnerName);
  if (!key) return null;

  const [{ rows: bookingRows }, { rows: settlementRows }] = await Promise.all([
    query(
      `SELECT b.*, tb.name AS batch_name, tb.batch_id AS batch_custom_id
       FROM bookings b
       LEFT JOIN tour_batches tb ON b.batch_id = tb.id
       WHERE b.tenant_id = $1
         AND b.deleted = FALSE
         AND COALESCE(b.booking_type, 'own') = 'b2b'
         AND LOWER(TRIM(COALESCE(b.b2b_partner_name, ''))) = $2
       ORDER BY b.departure ASC, b.booking_timestamp DESC`,
      [tenantId, key]
    ),
    query(
      `SELECT * FROM b2b_partner_settlements
       WHERE tenant_id = $1 AND partner_key = $2
       ORDER BY settled_on DESC, created_at DESC`,
      [tenantId, key]
    ),
  ]);

  return {
    partnerKey: key,
    partnerName: bookingRows[0]?.b2b_partner_name || settlementRows[0]?.partner_name || partnerName,
    partnerPhone: bookingRows.find((r) => r.b2b_partner_phone)?.b2b_partner_phone || '',
    bookings: bookingRows.map(rowToBooking),
    settlements: settlementRows.map((s) => ({
      id: s.id,
      partnerName: s.partner_name,
      direction: s.direction,
      amount: Number(s.amount || 0),
      method: s.method || 'Bank Transfer',
      reference: s.reference || '',
      settledOn: s.settled_on,
      notes: s.notes || '',
      createdBy: s.created_by || '',
      createdAt: s.created_at,
    })),
  };
}

async function insertSettlement(tenantId, { partnerName, direction = 'received', amount, method, reference, settledOn, notes, createdBy }) {
  const cleanName = String(partnerName || '').trim();
  const key = normalizePartnerKey(cleanName);
  const { rows } = await query(
    `INSERT INTO b2b_partner_settlements (
       tenant_id, partner_key, partner_name, direction, amount, method, reference, settled_on, notes, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      tenantId,
      key,
      cleanName,
      direction === 'paid_to_partner' ? 'paid_to_partner' : 'received',
      Number(amount),
      method || 'Bank Transfer',
      reference || '',
      settledOn || new Date().toISOString().slice(0, 10),
      notes || '',
      createdBy || '',
    ]
  );
  return rows[0];
}

async function deleteSettlement(tenantId, settlementId) {
  const { rowCount } = await query(
    `DELETE FROM b2b_partner_settlements WHERE tenant_id = $1 AND id = $2`,
    [tenantId, settlementId]
  );
  return rowCount > 0;
}

async function updateGuestCollectedAmount(tenantId, bookingIdText, amount) {
  const { rows } = await query(
    `UPDATE bookings
     SET guest_collected_amount = $3,
         updated_at = now()
     WHERE tenant_id = $1 AND booking_id = $2 AND deleted = FALSE AND COALESCE(booking_type, 'own') = 'b2b'
     RETURNING *`,
    [tenantId, bookingIdText, Math.max(0, Number(amount || 0))]
  );
  return rows[0] ? rowToBooking(rows[0]) : null;
}

module.exports = {
  normalizePartnerKey,
  listPartnerSummaries,
  getPartnerDetail,
  insertSettlement,
  deleteSettlement,
  updateGuestCollectedAmount,
};
