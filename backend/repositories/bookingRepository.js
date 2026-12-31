const { query } = require('../config/db');
const { appendDepartureDateFilter } = require('../utils/departureFilterSql');
const { escapeLike, buildTokenPredicate, buildAssignedPredicate, canonicalPhone, phoneLast10 } = require('../utils/sqlSearch');

async function getBookingById(tenantId, bookingId) {
  const { rows } = await query(
    `SELECT b.*, tb.name AS batch_name, tb.batch_id AS batch_custom_id,
            tb.trip_name AS batch_trip_name, tb.departure_date AS batch_departure_date
     FROM bookings b
     LEFT JOIN tour_batches tb ON b.batch_id = tb.id AND tb.deleted = FALSE
     WHERE b.tenant_id = $1 AND b.booking_id = $2`,
    [tenantId, bookingId]
  );
  return rows[0];
}

async function listBookings(tenantId, includeDeleted = false) {
  const sql = includeDeleted
    ? `SELECT * FROM bookings WHERE tenant_id = $1 ORDER BY booking_timestamp DESC`
    : `SELECT * FROM bookings WHERE tenant_id = $1 AND deleted = FALSE ORDER BY booking_timestamp DESC`;
  const { rows } = await query(sql, [tenantId]);
  return rows;
}

/**
 * The dashboard's headline numbers, computed by Postgres in one pass instead
 * of pulling every booking into Node to sum/count in a loop. Mirrors
 * dashboardStats' old JS exactly: totalBookings counts everything (Cancelled
 * included), the money fields exclude Cancelled, todaysBookings/revenue30Days
 * compare against the first 10 characters of booking_timestamp (a TEXT
 * column storing an ISO string, not a real timestamp) the same way the JS
 * version did with `.slice(0, 10)`.
 */
async function getDashboardCounts(tenantId, { teamMember = null, today, thirtyDaysAgo, sixtyDaysAgo } = {}) {
  const values = [tenantId, today, thirtyDaysAgo, sixtyDaysAgo];
  let teamClause = '';
  if (teamMember) {
    values.push(teamMember);
    teamClause = `AND team_member = $${values.length}`;
  }

  const { rows } = await query(
    `SELECT
       COUNT(*) AS total_bookings,
       COUNT(*) FILTER (WHERE travel_status = 'Booked' AND departure >= $2) AS upcoming_trips,
       COUNT(*) FILTER (WHERE travel_status = 'Completed') AS completed_trips,
       COUNT(*) FILTER (WHERE travel_status = 'Cancelled') AS cancelled_trips,
       COUNT(*) FILTER (WHERE LEFT(booking_timestamp, 10) = $2) AS todays_bookings,
       COALESCE(SUM(total_amount) FILTER (WHERE travel_status != 'Cancelled'), 0) AS total_revenue,
       COALESCE(SUM(paid) FILTER (WHERE travel_status != 'Cancelled'), 0) AS total_paid,
       COALESCE(SUM(GREATEST(COALESCE(remaining, total_amount - paid, 0), 0)) FILTER (WHERE travel_status != 'Cancelled'), 0) AS pending_balance,
       COUNT(*) FILTER (WHERE travel_status != 'Cancelled' AND COALESCE(remaining, total_amount - paid, 0) > 0) AS unpaid_bookings_count,
       COALESCE(SUM(vendor_hotel_cost + vendor_flight_cost + vendor_transport_cost + vendor_other_cost)
         FILTER (WHERE travel_status != 'Cancelled'), 0) AS total_cost,
       COALESCE(SUM(net_profit) FILTER (WHERE travel_status != 'Cancelled'), 0) AS total_profit,
       COALESCE(SUM(total_amount) FILTER (
         WHERE travel_status != 'Cancelled' AND LEFT(booking_timestamp, 10) >= $3
       ), 0) AS revenue_30_days,
       COALESCE(SUM(total_amount) FILTER (
         WHERE travel_status != 'Cancelled' AND LEFT(booking_timestamp, 10) >= $4
           AND LEFT(booking_timestamp, 10) < $3
       ), 0) AS revenue_prev_30_days
     FROM bookings
     WHERE tenant_id = $1 AND deleted = FALSE ${teamClause}`,
    values
  );
  return rows[0];
}

/** Most recent N bookings, sorted in SQL rather than sorting the whole table
 * in JS just to throw all but ten rows away. */
async function listRecentBookings(tenantId, { teamMember = null, limit = 10 } = {}) {
  const values = [tenantId];
  let teamClause = '';
  if (teamMember) {
    values.push(teamMember);
    teamClause = `AND team_member = $${values.length}`;
  }
  values.push(limit);

  const { rows } = await query(
    `SELECT * FROM bookings
      WHERE tenant_id = $1 AND deleted = FALSE ${teamClause}
      ORDER BY booking_timestamp DESC
      LIMIT $${values.length}`,
    values
  );
  return rows;
}

/**
 * Candidate rows for the "upcoming departures" panel: not-cancelled bookings
 * departing today or later. Bounded by `limit` rather than unbounded so a
 * tenant with years of history doesn't have every past booking pulled in -
 * bookingService still does the batch-collapsing and final top-10 slice in
 * JS, since that logic depends on tour_batches data this query doesn't have.
 */
async function listUpcomingBookingCandidates(tenantId, { teamMember = null, today, limit = 200 } = {}) {
  const values = [tenantId, today];
  let teamClause = '';
  if (teamMember) {
    values.push(teamMember);
    teamClause = `AND team_member = $${values.length}`;
  }
  values.push(limit);

  const { rows } = await query(
    `SELECT * FROM bookings
      WHERE tenant_id = $1 AND deleted = FALSE AND travel_status != 'Cancelled' AND departure >= $2 ${teamClause}
      ORDER BY departure ASC
      LIMIT $${values.length}`,
    values
  );
  return rows;
}

/** Whether any booking already exists for this phone - used to guard
 * auto-creating a duplicate lead from an inbound WhatsApp message. */
async function existsByPhone(tenantId, phone) {
  const canonical = canonicalPhone(phone);
  const last10 = phoneLast10(phone);
  if (!canonical) return false;
  const { rows } = await query(
    `SELECT id FROM bookings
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

async function getBookingBySourceQuotation(tenantId, quotationId) {
  const { rows } = await query(
    `SELECT * FROM bookings WHERE tenant_id = $1 AND source_quotation_id = $2`,
    [tenantId, quotationId]
  );
  return rows[0];
}

/** How many active bookings still reference this itinerary - guards Quotation delete. */
async function countBySourceQuotation(tenantId, quotationId) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS count FROM bookings WHERE tenant_id = $1 AND source_quotation_id = $2 AND deleted = FALSE`,
    [tenantId, quotationId]
  );
  return rows[0]?.count || 0;
}

// Still-open bookings for a customer - used to warn when a Lead-convert or
// Quotation-accept is about to create a booking for someone who already has
// an unresolved one, since those two paths don't otherwise know about each
// other. "Open" means anything not yet at a terminal state - Lead-convert
// creates bookings as 'New' (not 'Booked'), so this can't be a single exact
// status match; it has to exclude the terminal ones instead.
async function getActiveBookingsByCustomer(tenantId, customerId) {
  if (!customerId) return [];
  const { rows } = await query(
    `SELECT * FROM bookings WHERE tenant_id = $1 AND customer_id = $2 AND deleted = FALSE AND travel_status NOT IN ('Completed', 'Cancelled', 'Refunded')`,
    [tenantId, customerId]
  );
  return rows;
}

function normalizeTransports(data) {
  let list = Array.isArray(data.transports) ? data.transports.map((t) => ({ ...t })) : [];
  if (list.length === 0 && (data.vehicleType || data.driverName || data.vehicleNumber || data.pickupLocation || data.pickupTime)) {
    list = [{
      vehicleType: data.vehicleType || '',
      vehicleNumber: data.vehicleNumber || '',
      driverName: data.driverName || '',
      driverPhone: data.driverPhone || '',
      pickupTime: data.pickupTime || '',
      pickupLocation: data.pickupLocation || data.pickup || '',
      dropLocation: data.dropLocation || '',
      voucherNotes: data.voucherNotes || '',
    }];
  } else if (list.length > 0) {
    if (data.vehicleType !== undefined) list[0].vehicleType = data.vehicleType;
    if (data.vehicleNumber !== undefined) list[0].vehicleNumber = data.vehicleNumber;
    if (data.driverName !== undefined) list[0].driverName = data.driverName;
    if (data.driverPhone !== undefined) list[0].driverPhone = data.driverPhone;
    if (data.pickupTime !== undefined) list[0].pickupTime = data.pickupTime;
    if (data.pickupLocation !== undefined) list[0].pickupLocation = data.pickupLocation;
    if (data.dropLocation !== undefined) list[0].dropLocation = data.dropLocation;
    if (data.voucherNotes !== undefined) list[0].voucherNotes = data.voucherNotes;
  }
  return list;
}

function normalizeHotelsStay(data) {
  let list = Array.isArray(data.hotelsStay) ? data.hotelsStay.map((h) => ({ ...h })) : [];
  if (list.length === 0 && data.hotelId) {
    list = [{
      hotelId: data.hotelId,
      roomCategory: data.roomCategory || '',
      roomUnit: data.roomUnit || '',
      roomsCount: Math.max(1, Number.parseInt(data.roomsCount || 1, 10) || 1),
      mealPlan: data.mealPlan || 'CP',
      hotelCheckIn: data.hotelCheckIn || null,
      hotelCheckOut: data.hotelCheckOut || null,
      hotelBookingStatus: data.hotelBookingStatus || 'Pending',
      hotelConfirmationNo: data.hotelConfirmationNo || '',
      customRoomRate: data.customRoomRate ?? null,
    }];
  } else if (list.length > 0) {
    if (data.hotelId !== undefined) list[0].hotelId = data.hotelId;
    if (data.roomCategory !== undefined) list[0].roomCategory = data.roomCategory;
    if (data.roomUnit !== undefined) list[0].roomUnit = data.roomUnit;
    if (data.roomsCount !== undefined) list[0].roomsCount = Math.max(1, Number.parseInt(data.roomsCount || 1, 10) || 1);
    if (data.mealPlan !== undefined) list[0].mealPlan = data.mealPlan;
    if (data.hotelCheckIn !== undefined) list[0].hotelCheckIn = data.hotelCheckIn;
    if (data.hotelCheckOut !== undefined) list[0].hotelCheckOut = data.hotelCheckOut;
    if (data.hotelBookingStatus !== undefined) list[0].hotelBookingStatus = data.hotelBookingStatus;
    if (data.hotelConfirmationNo !== undefined) list[0].hotelConfirmationNo = data.hotelConfirmationNo;
    if (data.customRoomRate !== undefined) list[0].customRoomRate = data.customRoomRate;
  }
  return list;
}

async function insertBooking(tenantId, bookingId, data, now, paid, totalAmount, remaining, travelStatus, paymentStatus, createdBy, customerId) {
  const hotelCost = Number(data.vendorHotelCost || 0);
  const flightCost = Number(data.vendorFlightCost || 0);
  const transportCost = Number(data.vendorTransportCost || 0);
  const otherCost = Number(data.vendorOtherCost || 0);
  const totalCost = hotelCost + flightCost + transportCost + otherCost;
  const netProfit = totalAmount - totalCost;
  const sourceQuotationId = data.sourceQuotationId || null;

  const transports = normalizeTransports(data);
  const hotelsStay = normalizeHotelsStay(data);
  const primaryTransport = transports[0] || {};
  const primaryHotel = hotelsStay[0] || {};

  const vehicleType = data.vehicleType || primaryTransport.vehicleType || '';
  const driverName = data.driverName || primaryTransport.driverName || '';
  const driverPhone = data.driverPhone || primaryTransport.driverPhone || '';
  const vehicleNumber = data.vehicleNumber || primaryTransport.vehicleNumber || '';
  const pickupTime = data.pickupTime || primaryTransport.pickupTime || '';
  const pickupLocation = data.pickupLocation || primaryTransport.pickupLocation || data.pickup || '';
  const dropLocation = data.dropLocation || primaryTransport.dropLocation || '';
  const voucherNotes = data.voucherNotes || primaryTransport.voucherNotes || '';

  const hotelId = data.hotelId || primaryHotel.hotelId || null;
  const roomCategory = data.roomCategory || primaryHotel.roomCategory || '';
  const hotelBookingStatus = data.hotelBookingStatus || primaryHotel.hotelBookingStatus || 'Pending';
  const hotelConfirmationNo = data.hotelConfirmationNo || primaryHotel.hotelConfirmationNo || '';
  const mealPlan = data.mealPlan || primaryHotel.mealPlan || 'CP';
  const hotelCheckIn = data.hotelCheckIn || primaryHotel.hotelCheckIn || null;
  const hotelCheckOut = data.hotelCheckOut || primaryHotel.hotelCheckOut || null;

  const { rows } = await query(
    `INSERT INTO bookings (
       tenant_id, booking_id, customer_name, email, phone, emergency_contact, trip, departure,
       pickup, members, price_per_person, total_amount, paid, remaining, team_member,
       travel_status, payment_status, booking_timestamp, notes, created_by, updated_at, deleted,
       vendor_hotel_cost, vendor_flight_cost, vendor_transport_cost, vendor_other_cost, net_profit,
       source_quotation_id, customer_id, hotel_id, room_category, hotel_booking_status, hotel_confirmation_no,
       batch_id, cost_template_id, sharing_type,
       meal_plan, hotel_check_in, hotel_check_out, vehicle_type, driver_name, driver_phone,
       vehicle_number, pickup_time, pickup_location, drop_location, voucher_notes,
       transports, hotels_stay, boys_count, girls_count,
       booking_type, b2b_partner_name, b2b_partner_phone, guest_collect_amount, guest_collected_amount
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,FALSE,
       $22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,
       $36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,
       $47,$48,$49,$50,
       $51,$52,$53,$54,$55
     )
     RETURNING *`,
    [
      tenantId, bookingId, data.customerName, data.email || '', data.phone, data.emergencyContact || '',
      // An Enquiry may not have a trip or date yet (bookingValidators only
      // require them from Booked on), but both columns are NOT NULL - so every
      // early-stage booking without them was refused by the database.
      data.trip || '', data.departure || '', data.pickup || '', Number(data.members || 0), Number(data.pricePerPerson || 0),
      totalAmount, paid, remaining, data.teamMember || '', travelStatus, paymentStatus, now,
      data.notes || '', createdBy || '', now,
      hotelCost, flightCost, transportCost, otherCost, netProfit,
      sourceQuotationId, customerId || null,
      hotelId, roomCategory, hotelBookingStatus, hotelConfirmationNo,
      data.batchId || null, data.costTemplateId || null, data.sharingType || 'Double',
      mealPlan, hotelCheckIn, hotelCheckOut,
      vehicleType, driverName, driverPhone,
      vehicleNumber, pickupTime, pickupLocation,
      dropLocation, voucherNotes,
      JSON.stringify(transports), JSON.stringify(hotelsStay),
      Math.max(0, Number.parseInt(data.boysCount, 10) || 0),
      Math.max(0, Number.parseInt(data.girlsCount, 10) || 0),
      data.bookingType === 'b2b' ? 'b2b' : 'own',
      data.bookingType === 'b2b' ? String(data.b2bPartnerName || '').trim() : '',
      data.bookingType === 'b2b' ? String(data.b2bPartnerPhone || '').trim() : '',
      data.bookingType === 'b2b' ? Math.max(0, Number(data.guestCollectAmount || 0)) : 0,
      data.bookingType === 'b2b' ? Math.max(0, Number(data.guestCollectedAmount || 0)) : 0
    ]
  );
  return rows[0];
}

async function updateBooking(tenantId, bookingId, merged, totalAmount, remaining, updatedAt, customerId) {
  const hotelCost = Number(merged.vendorHotelCost || 0);
  const flightCost = Number(merged.vendorFlightCost || 0);
  const transportCost = Number(merged.vendorTransportCost || 0);
  const otherCost = Number(merged.vendorOtherCost || 0);
  const totalCost = hotelCost + flightCost + transportCost + otherCost;
  const netProfit = totalAmount - totalCost;

  const transports = normalizeTransports(merged);
  const hotelsStay = normalizeHotelsStay(merged);
  const primaryTransport = transports[0] || {};
  const primaryHotel = hotelsStay[0] || {};

  const vehicleType = merged.vehicleType !== undefined ? merged.vehicleType : (primaryTransport.vehicleType || '');
  const driverName = merged.driverName !== undefined ? merged.driverName : (primaryTransport.driverName || '');
  const driverPhone = merged.driverPhone !== undefined ? merged.driverPhone : (primaryTransport.driverPhone || '');
  const vehicleNumber = merged.vehicleNumber !== undefined ? merged.vehicleNumber : (primaryTransport.vehicleNumber || '');
  const pickupTime = merged.pickupTime !== undefined ? merged.pickupTime : (primaryTransport.pickupTime || '');
  const pickupLocation = merged.pickupLocation !== undefined ? merged.pickupLocation : (primaryTransport.pickupLocation || merged.pickup || '');
  const dropLocation = merged.dropLocation !== undefined ? merged.dropLocation : (primaryTransport.dropLocation || '');
  const voucherNotes = merged.voucherNotes !== undefined ? merged.voucherNotes : (primaryTransport.voucherNotes || '');

  const hotelId = merged.hotelId !== undefined ? merged.hotelId : (primaryHotel.hotelId || null);
  const roomCategory = merged.roomCategory !== undefined ? merged.roomCategory : (primaryHotel.roomCategory || '');
  const hotelBookingStatus = merged.hotelBookingStatus !== undefined ? merged.hotelBookingStatus : (primaryHotel.hotelBookingStatus || 'Pending');
  const hotelConfirmationNo = merged.hotelConfirmationNo !== undefined ? merged.hotelConfirmationNo : (primaryHotel.hotelConfirmationNo || '');
  const mealPlan = merged.mealPlan !== undefined ? merged.mealPlan : (primaryHotel.mealPlan || 'CP');
  const hotelCheckIn = merged.hotelCheckIn !== undefined ? merged.hotelCheckIn : (primaryHotel.hotelCheckIn || null);
  const hotelCheckOut = merged.hotelCheckOut !== undefined ? merged.hotelCheckOut : (primaryHotel.hotelCheckOut || null);

  const { rows } = await query(
    `UPDATE bookings SET
       customer_name = $1, email = $2, phone = $3, emergency_contact = $4, trip = $5, departure = $6,
       pickup = $7, members = $8, price_per_person = $9, total_amount = $10, paid = $11, remaining = $12,
       team_member = $13, travel_status = $14, payment_status = $15, notes = $16, updated_at = $17, deleted = $18,
       vendor_hotel_cost = $19, vendor_flight_cost = $20, vendor_transport_cost = $21, vendor_other_cost = $22, net_profit = $23,
       customer_id = COALESCE($26, customer_id),
       hotel_id = $27, room_category = $28, hotel_booking_status = $29, hotel_confirmation_no = $30,
       batch_id = $31, cost_template_id = $32, sharing_type = $33, refunded_amount = $34,
       meal_plan = $35, hotel_check_in = $36, hotel_check_out = $37, vehicle_type = $38,
       driver_name = $39, driver_phone = $40, vehicle_number = $41, pickup_time = $42,
       pickup_location = $43, drop_location = $44, voucher_notes = $45,
       transports = $46, hotels_stay = $47, source_quotation_id = $48,
       boys_count = $49, girls_count = $50,
       booking_type = $51, b2b_partner_name = $52, b2b_partner_phone = $53,
       guest_collect_amount = $54, guest_collected_amount = $55
     WHERE tenant_id = $24 AND booking_id = $25
     RETURNING *`,
    [
      merged.customerName, merged.email || '', merged.phone, merged.emergencyContact || '', merged.trip, merged.departure,
      merged.pickup || '', Number(merged.members || 0), Number(merged.pricePerPerson || 0), totalAmount,
      Number(merged.paid || 0), remaining, merged.teamMember || '', merged.travelStatus, merged.paymentStatus,
      merged.notes || '', updatedAt, !!merged.deleted,
      hotelCost, flightCost, transportCost, otherCost, netProfit,
      tenantId, bookingId, customerId || null,
      hotelId, roomCategory, hotelBookingStatus, hotelConfirmationNo,
      merged.batchId || null, merged.costTemplateId || null, merged.sharingType || 'Double', Number(merged.refundedAmount || 0),
      mealPlan, hotelCheckIn, hotelCheckOut,
      vehicleType, driverName, driverPhone,
      vehicleNumber, pickupTime, pickupLocation,
      dropLocation, voucherNotes,
      JSON.stringify(transports), JSON.stringify(hotelsStay), merged.sourceQuotationId || null,
      Math.max(0, Number.parseInt(merged.boysCount, 10) || 0),
      Math.max(0, Number.parseInt(merged.girlsCount, 10) || 0),
      merged.bookingType === 'b2b' ? 'b2b' : 'own',
      merged.bookingType === 'b2b' ? String(merged.b2bPartnerName || '').trim() : '',
      merged.bookingType === 'b2b' ? String(merged.b2bPartnerPhone || '').trim() : '',
      merged.bookingType === 'b2b' ? Math.max(0, Number(merged.guestCollectAmount || 0)) : 0,
      merged.bookingType === 'b2b' ? Math.max(0, Number(merged.guestCollectedAmount || 0)) : 0
    ]
  );
  return rows[0];
}

function buildBookingFilterClause(params) {
  const {
    tenantId,
    search = '',
    status = '',
    paymentStatus = '',
    trip = '',
    teamMember = '',
    bookingType = '',
    b2bPartnerName = '',
    departureDate = '',
    departureFrom = '',
    departureTo = '',
    createdFrom = '',
    createdTo = '',
    includeDeleted = false,
  } = params;

  const values = [tenantId];
  let paramIndex = 2;

  const whereClauses = ['b.tenant_id = $1'];

  if (!includeDeleted) {
    whereClauses.push('b.deleted = FALSE');
  }

  if (bookingType === 'b2b') {
    whereClauses.push(`COALESCE(b.booking_type, 'own') = 'b2b'`);
  } else if (bookingType === 'own') {
    whereClauses.push(`COALESCE(b.booking_type, 'own') <> 'b2b'`);
  }

  if (b2bPartnerName && String(b2bPartnerName).trim()) {
    whereClauses.push(`LOWER(COALESCE(b.b2b_partner_name, '')) ILIKE $${paramIndex++} ESCAPE '\\'`);
    values.push(`%${escapeLike(String(b2bPartnerName).trim().toLowerCase())}%`);
  }

  if (status) {
    if (Array.isArray(status) && status.length > 0) {
      whereClauses.push(`b.travel_status = ANY($${paramIndex++}::text[])`);
      values.push(status);
    } else if (typeof status === 'string' && status.includes(',')) {
      const arr = status.split(',').map((s) => s.trim()).filter(Boolean);
      whereClauses.push(`b.travel_status = ANY($${paramIndex++}::text[])`);
      values.push(arr);
    } else {
      whereClauses.push(`b.travel_status = $${paramIndex++}`);
      values.push(status);
    }
  }

  if (paymentStatus) {
    const normalizedPayment = String(paymentStatus).trim().toLowerCase();
    if (normalizedPayment === 'unpaid') {
      whereClauses.push(`b.travel_status != 'Cancelled' AND COALESCE(b.remaining, b.total_amount - b.paid, 0) > 0`);
    } else {
      whereClauses.push(`LOWER(COALESCE(b.payment_status, '')) = $${paramIndex++}`);
      values.push(normalizedPayment);
    }
  }

  if (trip) {
    whereClauses.push(`b.trip ILIKE $${paramIndex++} ESCAPE '\\'`);
    values.push(`%${escapeLike(trip)}%`);
  }

  const teamPredicate = buildAssignedPredicate({
    columnExpr: 'b.team_member',
    value: teamMember,
    values,
    nextParamIndex: () => paramIndex++,
  });
  if (teamPredicate) {
    whereClauses.push(teamPredicate);
  }

  const prevDepLen = values.length;
  appendDepartureDateFilter({
    columnExpr: 'b.departure',
    whereClauses,
    values,
    departureDate,
    departureFrom,
    departureTo,
  });
  paramIndex += values.length - prevDepLen;

  if (createdFrom) {
    whereClauses.push(`b.booking_timestamp::date >= $${paramIndex++}::date`);
    values.push(createdFrom);
  }

  if (createdTo) {
    whereClauses.push(`b.booking_timestamp::date <= $${paramIndex++}::date`);
    values.push(createdTo);
  }

  if (search && search.trim()) {
    const tokens = search.trim().split(/\s+/).filter(Boolean);
    const searchTarget = "CONCAT_WS(' ', b.customer_name, b.booking_id, b.email, b.phone, b.trip, b.team_member, b.travel_status, b.b2b_partner_name, b.notes)";
    const searchConditions = tokens.map((token) =>
      buildTokenPredicate({
        token,
        searchTarget,
        phoneExpr: 'b.phone',
        values,
        nextParamIndex: () => paramIndex++,
      })
    );
    whereClauses.push(`(${searchConditions.join(' AND ')})`);
  }

  return { whereSql: whereClauses.join(' AND '), values, nextParamIndex: paramIndex };
}

function bookingOrderSql(sort) {
  if (sort === 'oldest') return 'ORDER BY b.booking_timestamp ASC';
  if (sort === 'departure_asc') return 'ORDER BY b.departure ASC';
  return 'ORDER BY b.booking_timestamp DESC';
}

async function listBookingsPaged(params) {
  const { page = 1, limit = 10, sort = 'newest' } = params;
  const { whereSql, values, nextParamIndex } = buildBookingFilterClause(params);
  let paramIndex = nextParamIndex;
  const orderSql = bookingOrderSql(sort);

  // Exact total matching count query
  const countRes = await query(`SELECT COUNT(*)::int as count FROM bookings b WHERE ${whereSql}`, values);
  const totalCount = countRes.rows[0]?.count || 0;

  // Pagination calculation
  const offset = Math.max((page - 1) * limit, 0);

  values.push(Number(limit));
  const limitIndex = paramIndex++;
  values.push(Number(offset));
  const offsetIndex = paramIndex++;

  const selectSql = `
    SELECT b.*, tb.name AS batch_name, tb.batch_id AS batch_custom_id,
           tb.trip_name AS batch_trip_name, tb.departure_date AS batch_departure_date
    FROM bookings b
    LEFT JOIN tour_batches tb ON b.batch_id = tb.id AND tb.deleted = FALSE
    WHERE ${whereSql} 
    ${orderSql} 
    LIMIT $${limitIndex} OFFSET $${offsetIndex}
  `;

  const { rows } = await query(selectSql, values);

  return {
    bookings: rows,
    totalCount,
  };
}

/**
 * Returns every non-deleted booking matching active filters without pagination limits
 * for CSV export.
 */
async function listBookingsForExport(params) {
  const { sort = 'newest' } = params;
  const { whereSql, values } = buildBookingFilterClause(params);
  const orderSql = bookingOrderSql(sort);

  const { rows } = await query(
    `SELECT b.*, tb.name AS batch_name, tb.batch_id AS batch_custom_id
     FROM bookings b
     LEFT JOIN tour_batches tb ON b.batch_id = tb.id
     WHERE ${whereSql}
     ${orderSql}`,
    values
  );
  return rows;
}

async function listFollowUps(tenantId, bookingIdText) {
  const { rows } = await query(
    `SELECT f.* 
     FROM follow_up_logs f
     JOIN bookings b ON f.booking_id = b.id
     WHERE f.tenant_id = $1 AND b.booking_id = $2
     ORDER BY f.created_at DESC`,
    [tenantId, bookingIdText]
  );
  return rows;
}

async function insertFollowUp(tenantId, bookingIdText, note, activityType, nextFollowUpDate, createdBy, { markDone = false } = {}) {
  const { rows: bRows } = await query(
    `SELECT id FROM bookings WHERE tenant_id = $1 AND booking_id = $2`,
    [tenantId, bookingIdText]
  );
  if (bRows.length === 0) {
    // 404, not a bare Error: the tenant filter above is what makes this
    // "not found" for another tenant's id, and a bare Error surfaced as a 500.
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }
  const bookingUuid = bRows[0].id;

  if (nextFollowUpDate) {
    const followUpRepository = require('./followUpRepository');
    await followUpRepository.supersedePendingScheduledFollowUps(tenantId, { bookingUuid });
  }

  const isDone = Boolean(markDone && !nextFollowUpDate);
  const { rows: fRows } = await query(
    `INSERT INTO follow_up_logs (tenant_id, booking_id, note, activity_type, next_follow_up_date, created_by, status, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [tenantId, bookingUuid, note, activityType, nextFollowUpDate || null, createdBy || '', isDone ? 'done' : 'pending', isDone ? new Date().toISOString() : null]
  );

  if (nextFollowUpDate) {
    await query(
      `UPDATE bookings SET next_follow_up_date = $1 WHERE id = $2`,
      [nextFollowUpDate, bookingUuid]
    );
  }

  return fRows[0];
}

async function listPayments(tenantId, bookingIdText) {
  const { rows } = await query(
    `SELECT p.*
     FROM booking_payments p
     JOIN bookings b ON p.booking_id = b.id
     WHERE p.tenant_id = $1 AND b.booking_id = $2
     ORDER BY p.paid_on DESC, p.created_at DESC`,
    [tenantId, bookingIdText]
  );
  return rows;
}

/**
 * Runs `fn` inside one transaction on one connection.
 *
 * The payment functions below read a booking's running total, change it and
 * write it back. Done as separate statements on the pool, two payments
 * recorded at the same moment both read the old total and the later write
 * erased the earlier one - the ledger showed two rows and the booking counted
 * one. The row lock (SELECT ... FOR UPDATE) makes the second wait for the
 * first, and the transaction keeps the ledger row and the total together.
 */
async function inTransaction(fn) {
  const { pool } = require('../config/db');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function totalsAfter(totalAmount, paid) {
  const remaining = Math.max(Number(totalAmount || 0) - paid, 0);
  const paymentStatus = remaining <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
  return { remaining, paymentStatus };
}

/**
 * Logs one payment and rolls it straight into the booking's running totals
 * - the alternative (log the row, then a separate request recomputes
 * paid/remaining) leaves a window where the two disagree if that second
 * call never happens.
 */
async function insertPayment(tenantId, bookingIdText, { amount, method, reference, paidOn, notes, createdBy }) {
  return inTransaction(async (client) => {
    const { rows: bRows } = await client.query(
      `SELECT id, total_amount, paid FROM bookings WHERE tenant_id = $1 AND booking_id = $2 FOR UPDATE`,
      [tenantId, bookingIdText]
    );
    if (bRows.length === 0) {
      return null;
    }
    const booking = bRows[0];
    const totalAmt = Number(booking.total_amount || 0);
    const currentPaid = Number(booking.paid || 0);
    const newPaid = currentPaid + Number(amount);
    if (newPaid > totalAmt) {
      const remainingAllowed = Math.max(totalAmt - currentPaid, 0);
      const err = new Error(
        remainingAllowed > 0
          ? `Payment of ₹${Number(amount).toLocaleString('en-IN')} exceeds remaining balance of ₹${remainingAllowed.toLocaleString('en-IN')}.`
          : 'This booking is already fully paid.'
      );
      err.status = 400;
      throw err;
    }
    const { remaining: newRemaining, paymentStatus } = totalsAfter(booking.total_amount, newPaid);

    const { rows: pRows } = await client.query(
      `INSERT INTO booking_payments (tenant_id, booking_id, amount, method, reference, paid_on, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [tenantId, booking.id, amount, method || 'Cash', reference || '', paidOn, notes || '', createdBy || '']
    );

    await client.query(
      `UPDATE bookings SET paid = $1, remaining = $2, payment_status = $3 WHERE id = $4`,
      [newPaid, newRemaining, paymentStatus, booking.id]
    );

    return { payment: pRows[0], paid: newPaid, remaining: newRemaining, paymentStatus };
  });
}

async function deletePayment(tenantId, bookingIdText, paymentId) {
  return inTransaction(async (client) => {
    const { rows: bRows } = await client.query(
      `SELECT id, total_amount, paid FROM bookings WHERE tenant_id = $1 AND booking_id = $2 FOR UPDATE`,
      [tenantId, bookingIdText]
    );
    if (bRows.length === 0) {
      // 404, not a bare Error: the tenant filter above is what makes this
      // "not found" for another tenant's id, and a bare Error surfaced as a 500.
      const err = new Error('Booking not found.');
      err.status = 404;
      throw err;
    }
    const booking = bRows[0];

    const { rows: delRows } = await client.query(
      `DELETE FROM booking_payments WHERE tenant_id = $1 AND booking_id = $2 AND id = $3 RETURNING amount`,
      [tenantId, booking.id, paymentId]
    );
    if (delRows.length === 0) {
      return null;
    }

    const newPaid = Math.max(Number(booking.paid || 0) - Number(delRows[0].amount), 0);
    const { remaining: newRemaining, paymentStatus } = totalsAfter(booking.total_amount, newPaid);

    await client.query(
      `UPDATE bookings SET paid = $1, remaining = $2, payment_status = $3 WHERE id = $4`,
      [newPaid, newRemaining, paymentStatus, booking.id]
    );

    return { paid: newPaid, remaining: newRemaining, paymentStatus };
  });
}

/*
 * `departure` is free TEXT. DATE(departure) threw on the first row holding
 * something like "15 Oct", and that one row failed the whole run for every
 * tenant. Comparing the leading YYYY-MM-DD skips such rows instead.
 *
 * "Today" is India's date: at 8:30 AM IST the database's UTC date is the same,
 * but the job must not depend on when it happens to run.
 */
const DEPARTS_IN_DAYS = `
  b.departure ~ '^\\d{4}-\\d{2}-\\d{2}'
  AND LEFT(b.departure, 10) = to_char((now() AT TIME ZONE 'Asia/Kolkata')::date + $1::int, 'YYYY-MM-DD')`;

/*
 * Only for the automated job: tenants who switched reminders on, and only
 * 'Booked' trips - telling a customer "your trip is tomorrow" while the booking
 * is still being confirmed is a promise the agency has not made yet.
 */
async function getUpcomingDepartures(daysAhead) {
  const { rows } = await query(
    `SELECT b.*, t.company_name, t.id as tenant_uuid_id
     FROM bookings b
     JOIN tenants t ON b.tenant_id = t.id
     JOIN settings s ON s.tenant_id = b.tenant_id AND s.auto_reminders_enabled = TRUE
     WHERE b.deleted = FALSE
       AND b.travel_status = 'Booked'
       AND COALESCE(b.booking_type, 'own') <> 'b2b'
       AND ${DEPARTS_IN_DAYS}`,
    [daysAhead]
  );
  return rows;
}

async function getPendingPaymentBookings(daysAhead) {
  const { rows } = await query(
    `SELECT b.*, t.company_name, t.id as tenant_uuid_id
     FROM bookings b
     JOIN tenants t ON b.tenant_id = t.id
     JOIN settings s ON s.tenant_id = b.tenant_id AND s.auto_reminders_enabled = TRUE
     WHERE b.deleted = FALSE
       AND b.travel_status = 'Booked'
       AND COALESCE(b.booking_type, 'own') <> 'b2b'
       AND b.payment_status != 'Paid'
       AND b.remaining > 0
       AND ${DEPARTS_IN_DAYS}`,
    [daysAhead]
  );
  return rows;
}

/**
 * Reserves the right to send a reminder, before anything is sent.
 *
 * Check-then-send let two runs (a restart, a second instance, a double click)
 * both see "not sent yet" and both message the customer. The check and the
 * reservation are one UPDATE here, so only one caller gets a row back.
 * `force` skips the same-day check for a deliberate manual resend.
 *
 * @returns {Promise<boolean>} true if this caller should send
 */
async function claimReminder(tenantId, bookingId, record, { force = false } = {}) {
  const { rowCount } = await query(
    `UPDATE bookings
     SET reminders_sent = COALESCE(reminders_sent, '[]'::jsonb) || $3::jsonb
     WHERE tenant_id = $1 AND booking_id = $2
       AND ($6::boolean OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(COALESCE(reminders_sent, '[]'::jsonb)) e
         WHERE e->>'type' = $4 AND e->>'sentDate' = $5 AND e->>'status' IN ('sending', 'sent')
       ))`,
    [tenantId, bookingId, JSON.stringify([record]), record.type, record.sentDate, force]
  );
  return rowCount > 0;
}

/** Replaces a claimed entry with its outcome. A 'failed' entry frees the slot for a retry. */
async function finishReminder(tenantId, bookingId, claimId, record) {
  await query(
    `UPDATE bookings
     SET reminders_sent = (
       SELECT COALESCE(jsonb_agg(CASE WHEN e->>'claimId' = $3 THEN $4::jsonb ELSE e END ORDER BY ord), '[]'::jsonb)
       FROM jsonb_array_elements(COALESCE(reminders_sent, '[]'::jsonb)) WITH ORDINALITY AS t(e, ord)
     )
     WHERE tenant_id = $1 AND booking_id = $2`,
    [tenantId, bookingId, claimId, JSON.stringify(record)]
  );
}

/**
 * Transitions confirmed ('Booked') bookings whose departure date has passed
 * (< today YYYY-MM-DD in IST) to 'Completed'. Never alters Confirming,
 * Cancelled, or Refunded bookings.
 */
async function autoCompletePastBookings({ tenantId = null, today = null } = {}) {
  const todayStr = today || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const nowIso = new Date().toISOString();
  const params = [todayStr, nowIso];
  let tenantClause = '';
  if (tenantId) {
    params.push(tenantId);
    tenantClause = `AND tenant_id = $3`;
  }
  const { rows } = await query(
    `UPDATE bookings
     SET travel_status = 'Completed',
         updated_at = $2
     WHERE deleted = FALSE
       AND travel_status = 'Booked'
       AND departure ~ '^\\d{4}-\\d{2}-\\d{2}'
       AND LEFT(departure, 10) < $1
       ${tenantClause}
     RETURNING id, tenant_id, booking_id`,
    params
  );
  return rows;
}

module.exports = {
  getBookingById,
  listBookings,
  getDashboardCounts,
  listRecentBookings,
  listUpcomingBookingCandidates,
  insertBooking,
  updateBooking,
  listBookingsPaged,
  listBookingsForExport,
  listFollowUps,
  insertFollowUp,
  getBookingBySourceQuotation,
  countBySourceQuotation,
  getActiveBookingsByCustomer,
  getUpcomingDepartures,
  existsByPhone,
  listPayments,
  insertPayment,
  deletePayment,
  getPendingPaymentBookings,
  claimReminder,
  finishReminder,
  autoCompletePastBookings,
};
