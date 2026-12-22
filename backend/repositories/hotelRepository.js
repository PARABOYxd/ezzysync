const { query, pool } = require('../config/db');
const { buildTokenPredicate } = require('../utils/sqlSearch');

function normalizeUnitLabels(raw, totalRooms = 1) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw.map((x) => String(x || '').trim()).filter(Boolean);
  } else if (typeof raw === 'string') {
    list = raw.split(',').map((x) => x.trim()).filter(Boolean);
  }
  const unique = [...new Set(list)];
  return unique.slice(0, Math.max(unique.length, Number(totalRooms || 1), 100));
}

function normalizeImageUrls(raw, max = 20) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((u) => String(u || '').trim()).filter(Boolean))].slice(0, max);
}

function normalizeRoomsAndRates(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r, idx) => {
      if (!r || typeof r !== 'object') return null;
      const roomType = String(r.roomType || '').trim();
      if (!roomType) return null;
      const totalRooms = Math.max(1, Number.parseInt(r.totalRooms ?? r.inventory ?? 1, 10) || 1);
      const capacity = Math.max(1, Number.parseInt(r.capacity ?? 2, 10) || 2);
      const unitLabels = normalizeUnitLabels(r.unitLabels, totalRooms);
      const costPrice = Math.max(0, Number(r.costPrice || 0) || 0);
      const sellingPrice = Math.max(0, Number(r.sellingPrice || 0) || 0);
      const imageUrls = normalizeImageUrls(r.imageUrls || (r.imageUrl ? [r.imageUrl] : []));
      return {
        id: String(r.id || `rm_${idx + 1}_${roomType.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`),
        roomType,
        capacity,
        totalRooms,
        unitLabels,
        costPrice,
        sellingPrice,
        imageUrls,
      };
    })
    .filter(Boolean);
}

function normalizePropertyType(val) {
  return String(val || '').toLowerCase() === 'own' ? 'own' : 'vendor';
}

async function createHotel(tenantId, {
  name, city, rating, address, contactPerson, contactPhone,
  roomsAndRates, contacts, propertyType = 'vendor', description = '',
  galleryImages = [],
}) {
  const normalizedRooms = normalizeRoomsAndRates(roomsAndRates);
  const normalizedGallery = normalizeImageUrls(galleryImages, 20);
  const { rows } = await query(
    `INSERT INTO hotels (
      tenant_id, name, city, rating, address, contact_person, contact_phone,
      rooms_and_rates, contacts, property_type, description, gallery_images
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb) RETURNING *`,
    [
      tenantId,
      name,
      city,
      rating || '3 Star',
      address || '',
      contactPerson || '',
      contactPhone || '',
      JSON.stringify(normalizedRooms),
      JSON.stringify(contacts || []),
      normalizePropertyType(propertyType),
      String(description || '').trim(),
      JSON.stringify(normalizedGallery),
    ]
  );
  return rows[0];
}

async function listHotels(tenantId, search = '', { propertyType = '' } = {}) {
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  let text = `
    SELECT h.*,
      (SELECT COUNT(*)::int FROM hotel_seasonal_rates sr WHERE sr.tenant_id = h.tenant_id AND sr.hotel_id = h.id) AS seasonal_rates_count,
      (SELECT COALESCE(SUM(a.rooms_count), 0)::int
       FROM hotel_room_allocations a
       WHERE a.tenant_id = h.tenant_id
         AND a.hotel_id = h.id
         AND a.status NOT IN ('Cancelled', 'Checked-Out')
         AND a.check_in <= $2::date
         AND a.check_out > $2::date) AS occupied_today_rooms
    FROM hotels h
    WHERE h.tenant_id = $1`;
  const params = [tenantId, todayIst];
  let paramIndex = 3;

  if (propertyType === 'own' || propertyType === 'vendor') {
    text += ` AND h.property_type = $${paramIndex++}`;
    params.push(propertyType);
  }

  if (search && search.trim()) {
    const tokens = search.trim().split(/\s+/).filter(Boolean);
    const searchTarget = "CONCAT_WS(' ', h.name, h.city, h.address, h.rating, h.contact_person, h.contact_phone)";
    const searchConditions = tokens.map((token) =>
      buildTokenPredicate({
        token,
        searchTarget,
        phoneExpr: 'h.contact_phone',
        values: params,
        nextParamIndex: () => paramIndex++,
      })
    );
    text += ` AND (${searchConditions.join(' AND ')})`;
  }

  text += " ORDER BY (h.property_type = 'own') DESC, h.name ASC";
  const { rows } = await query(text, params);
  return rows;
}

async function getHotelById(tenantId, id) {
  const { rows } = await query(
    'SELECT * FROM hotels WHERE tenant_id = $1 AND id = $2',
    [tenantId, id]
  );
  return rows[0];
}

async function updateHotel(tenantId, id, {
  name, city, rating, address, contactPerson, contactPhone,
  roomsAndRates, contacts, propertyType, description,
  galleryImages,
}) {
  const normalizedRooms = normalizeRoomsAndRates(roomsAndRates);
  const normalizedGalleryJson =
    galleryImages !== undefined ? JSON.stringify(normalizeImageUrls(galleryImages, 20)) : null;
  const { rows } = await query(
    `UPDATE hotels
     SET name = $3,
         city = $4,
         rating = $5,
         address = $6,
         contact_person = $7,
         contact_phone = $8,
         rooms_and_rates = $9,
         contacts = $10,
         property_type = COALESCE($11, property_type),
         description = COALESCE($12, description),
         gallery_images = COALESCE($13::jsonb, gallery_images),
         updated_at = now()
     WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [
      tenantId,
      id,
      name,
      city,
      rating,
      address || '',
      contactPerson || '',
      contactPhone || '',
      JSON.stringify(normalizedRooms),
      JSON.stringify(contacts || []),
      propertyType !== undefined ? normalizePropertyType(propertyType) : null,
      description !== undefined ? String(description || '').trim() : null,
      normalizedGalleryJson,
    ]
  );
  return rows[0];
}

async function deleteHotel(tenantId, id) {
  const { rows } = await query(
    'DELETE FROM hotels WHERE tenant_id = $1 AND id = $2 RETURNING *',
    [tenantId, id]
  );
  return rows[0];
}

async function getHotelsByIds(tenantId, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const { rows } = await query(
    'SELECT * FROM hotels WHERE tenant_id = $1 AND id::text = ANY($2::text[])',
    [tenantId, ids.map(String)]
  );
  return rows;
}

/* ------------------------------------------------------------------ *
 * Seasonal Rates
 * ------------------------------------------------------------------ */

async function listSeasonalRates(tenantId, hotelId) {
  const { rows } = await query(
    `SELECT * FROM hotel_seasonal_rates
     WHERE tenant_id = $1 AND hotel_id = $2
     ORDER BY start_date ASC, room_type ASC`,
    [tenantId, hotelId]
  );
  return rows;
}

async function upsertSeasonalRate(tenantId, hotelId, {
  id = null,
  roomType = '',
  seasonName,
  startDate,
  endDate,
  adjustmentType = 'fixed',
  sellingPrice = null,
  costPrice = null,
  percentDelta = 0,
}) {
  const adj = adjustmentType === 'percent' ? 'percent' : 'fixed';
  const cleanRoomType = String(roomType || '').trim();
  const cleanName = String(seasonName || '').trim();
  const sell = sellingPrice !== null && sellingPrice !== '' && sellingPrice !== undefined ? Number(sellingPrice) : null;
  const cost = costPrice !== null && costPrice !== '' && costPrice !== undefined ? Number(costPrice) : null;
  const pct = Number(percentDelta || 0) || 0;

  if (id) {
    const { rows } = await query(
      `UPDATE hotel_seasonal_rates
       SET room_type = $4,
           season_name = $5,
           start_date = $6::date,
           end_date = $7::date,
           adjustment_type = $8,
           selling_price = $9,
           cost_price = $10,
           percent_delta = $11,
           updated_at = now()
       WHERE tenant_id = $1 AND hotel_id = $2 AND id = $3
       RETURNING *`,
      [tenantId, hotelId, id, cleanRoomType, cleanName, startDate, endDate, adj, sell, cost, pct]
    );
    return rows[0] || null;
  }

  const { rows } = await query(
    `INSERT INTO hotel_seasonal_rates (
       tenant_id, hotel_id, room_type, season_name, start_date, end_date,
       adjustment_type, selling_price, cost_price, percent_delta
     ) VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, $10)
     RETURNING *`,
    [tenantId, hotelId, cleanRoomType, cleanName, startDate, endDate, adj, sell, cost, pct]
  );
  return rows[0];
}

async function deleteSeasonalRate(tenantId, hotelId, rateId) {
  const { rows } = await query(
    `DELETE FROM hotel_seasonal_rates
     WHERE tenant_id = $1 AND hotel_id = $2 AND id = $3
     RETURNING *`,
    [tenantId, hotelId, rateId]
  );
  return rows[0] || null;
}

/* ------------------------------------------------------------------ *
 * Room Allocations
 * ------------------------------------------------------------------ */

async function listOverlappingAllocations(tenantId, hotelId, checkIn, checkOut, {
  excludeBookingId = null,
  excludeAllocationId = null,
} = {}) {
  const params = [tenantId, hotelId, checkIn, checkOut];
  let extra = '';
  if (excludeBookingId) {
    params.push(excludeBookingId);
    extra += ` AND (booking_id IS NULL OR booking_id::text <> $${params.length})`;
  }
  if (excludeAllocationId) {
    params.push(excludeAllocationId);
    extra += ` AND id::text <> $${params.length}`;
  }
  const { rows } = await query(
    `SELECT * FROM hotel_room_allocations
     WHERE tenant_id = $1
       AND hotel_id = $2
       AND status <> 'Cancelled'
       AND check_in < $4::date
       AND check_out > $3::date
       ${extra}
     ORDER BY check_in ASC`,
    params
  );
  return rows;
}

async function listAllocations(tenantId, hotelId, { from = null, to = null } = {}) {
  const params = [tenantId, hotelId];
  let extra = '';
  if (from) {
    params.push(from);
    extra += ` AND a.check_out > $${params.length}::date`;
  }
  if (to) {
    params.push(to);
    extra += ` AND a.check_in < $${params.length}::date`;
  }
  const { rows } = await query(
    `SELECT a.*, b.booking_id AS formatted_booking_id, b.travel_status AS booking_travel_status
     FROM hotel_room_allocations a
     LEFT JOIN bookings b ON a.booking_id = b.id
     WHERE a.tenant_id = $1
       AND a.hotel_id = $2
       AND a.status <> 'Cancelled'
       ${extra}
     ORDER BY a.check_in ASC, a.room_type ASC`,
    params
  );
  return rows;
}

async function replaceBookingAllocations(tenantId, bookingUuid, stays) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: prevRows } = await client.query(
      `SELECT stay_index, hotel_id, room_type, check_in::text, check_out::text, room_unit
       FROM hotel_room_allocations
       WHERE tenant_id = $1 AND booking_id = $2 AND source_type = 'crm_booking'`,
      [tenantId, bookingUuid]
    );
    const prevByIndex = new Map(prevRows.map((r) => [Number(r.stay_index), r]));

    await client.query(
      `DELETE FROM hotel_room_allocations
       WHERE tenant_id = $1 AND booking_id = $2 AND source_type = 'crm_booking'`,
      [tenantId, bookingUuid]
    );

    const inserted = [];
    for (const s of stays) {
      const prev = prevByIndex.get(Number(s.stayIndex));
      let preservedUnit = s.roomUnit || '';
      if (
        !preservedUnit &&
        prev &&
        String(prev.hotel_id) === String(s.hotelId) &&
        prev.room_type === s.roomType &&
        prev.check_in === s.checkIn &&
        prev.check_out === s.checkOut
      ) {
        preservedUnit = prev.room_unit || '';
      }

      const { rows } = await client.query(
        `INSERT INTO hotel_room_allocations (
           tenant_id, hotel_id, booking_id, lead_id, stay_index, room_type, room_unit, rooms_count,
           source_type, guest_name, guest_phone, check_in, check_out,
           rack_rate_per_night, custom_rate_per_night, cost_per_night,
           total_revenue, total_cost, net_profit,
           confirmation_no, meal_plan, notes, status, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8,
           'crm_booking', $9, $10, $11::date, $12::date,
           $13, $14, $15,
           $16, $17, $18,
           $19, $20, $21, $22, $23
         ) RETURNING *`,
        [
          tenantId,
          s.hotelId,
          bookingUuid,
          s.leadId || null,
          s.stayIndex,
          s.roomType,
          preservedUnit,
          s.roomsCount,
          s.guestName || '',
          s.guestPhone || '',
          s.checkIn,
          s.checkOut,
          s.rackRatePerNight,
          s.customRatePerNight,
          s.costPerNight,
          s.totalRevenue,
          s.totalCost,
          s.netProfit,
          s.confirmationNo || '',
          s.mealPlan || 'CP',
          s.notes || '',
          s.status || 'Confirmed',
          s.createdBy || 'System',
        ]
      );
      inserted.push(rows[0]);
    }

    await client.query('COMMIT');
    return inserted;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function deleteBookingAllocations(tenantId, bookingUuid) {
  const { rowCount } = await query(
    `DELETE FROM hotel_room_allocations
     WHERE tenant_id = $1 AND booking_id = $2 AND source_type = 'crm_booking'`,
    [tenantId, bookingUuid]
  );
  return rowCount;
}

async function deleteLeadHoldAllocations(tenantId, leadUuid) {
  if (!leadUuid) return 0;
  const { rowCount } = await query(
    `DELETE FROM hotel_room_allocations
     WHERE tenant_id = $1 AND lead_id = $2 AND source_type = 'crm_lead_hold'`,
    [tenantId, leadUuid]
  );
  return rowCount;
}

async function getAllocationById(tenantId, hotelId, allocId) {
  const { rows } = await query(
    `SELECT * FROM hotel_room_allocations
     WHERE tenant_id = $1 AND hotel_id = $2 AND id = $3`,
    [tenantId, hotelId, allocId]
  );
  return rows[0] || null;
}

async function createAllocation(tenantId, hotelId, data) {
  const { rows } = await query(
    `INSERT INTO hotel_room_allocations (
       tenant_id, hotel_id, booking_id, lead_id, stay_index,
       room_type, room_unit, rooms_count, source_type,
       guest_name, guest_phone, external_vendor_name,
       check_in, check_out,
       rack_rate_per_night, custom_rate_per_night, cost_per_night,
       total_revenue, total_cost, net_profit,
       amount_paid, payment_status, confirmation_no, meal_plan, notes, status, created_by
     ) VALUES (
       $1, $2, $3, $4, 0,
       $5, $6, $7, $8,
       $9, $10, $11,
       $12::date, $13::date,
       $14, $15, $16,
       $17, $18, $19,
       $20, $21, $22, $23, $24, $25, $26
     ) RETURNING *`,
    [
      tenantId,
      hotelId,
      data.bookingId || null,
      data.leadId || null,
      data.roomType,
      data.roomUnit || '',
      data.roomsCount || 1,
      data.sourceType || 'direct_walkin',
      data.guestName || '',
      data.guestPhone || '',
      data.externalVendorName || '',
      data.checkIn,
      data.checkOut,
      Number(data.rackRatePerNight || 0),
      Number(data.customRatePerNight || 0),
      Number(data.costPerNight || 0),
      Number(data.totalRevenue || 0),
      Number(data.totalCost || 0),
      Number(data.netProfit || 0),
      Number(data.amountPaid || 0),
      data.paymentStatus || 'Pending',
      data.confirmationNo || '',
      data.mealPlan || 'CP',
      data.notes || '',
      data.status || 'Confirmed',
      data.createdBy || 'System',
    ]
  );
  return rows[0];
}

async function updateAllocation(tenantId, hotelId, allocId, merged) {
  const { rows } = await query(
    `UPDATE hotel_room_allocations
     SET room_type = $4,
         room_unit = $5,
         rooms_count = $6,
         source_type = $7,
         guest_name = $8,
         guest_phone = $9,
         external_vendor_name = $10,
         lead_id = $11,
         check_in = $12::date,
         check_out = $13::date,
         rack_rate_per_night = $14,
         custom_rate_per_night = $15,
         cost_per_night = $16,
         total_revenue = $17,
         total_cost = $18,
         net_profit = $19,
         amount_paid = $20,
         payment_status = $21,
         confirmation_no = $22,
         meal_plan = $23,
         notes = $24,
         status = $25,
         updated_at = now()
     WHERE tenant_id = $1 AND hotel_id = $2 AND id = $3
     RETURNING *`,
    [
      tenantId,
      hotelId,
      allocId,
      merged.roomType,
      merged.roomUnit || '',
      merged.roomsCount || 1,
      merged.sourceType,
      merged.guestName || '',
      merged.guestPhone || '',
      merged.externalVendorName || '',
      merged.leadId || null,
      merged.checkIn,
      merged.checkOut,
      Number(merged.rackRatePerNight || 0),
      Number(merged.customRatePerNight || 0),
      Number(merged.costPerNight || 0),
      Number(merged.totalRevenue || 0),
      Number(merged.totalCost || 0),
      Number(merged.netProfit || 0),
      Number(merged.amountPaid || 0),
      merged.paymentStatus || 'Pending',
      merged.confirmationNo || '',
      merged.mealPlan || 'CP',
      merged.notes || '',
      merged.status || 'Confirmed',
    ]
  );
  return rows[0] || null;
}

async function deleteAllocation(tenantId, hotelId, allocId) {
  const { rows } = await query(
    `DELETE FROM hotel_room_allocations
     WHERE tenant_id = $1 AND hotel_id = $2 AND id = $3
     RETURNING *`,
    [tenantId, hotelId, allocId]
  );
  return rows[0] || null;
}

module.exports = {
  normalizeRoomsAndRates,
  normalizePropertyType,
  createHotel,
  listHotels,
  getHotelById,
  getHotelsByIds,
  updateHotel,
  deleteHotel,
  listSeasonalRates,
  upsertSeasonalRate,
  deleteSeasonalRate,
  listOverlappingAllocations,
  listAllocations,
  replaceBookingAllocations,
  deleteBookingAllocations,
  deleteLeadHoldAllocations,
  getAllocationById,
  createAllocation,
  updateAllocation,
  deleteAllocation,
};
