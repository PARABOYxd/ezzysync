const hotelRepository = require('../repositories/hotelRepository');

const MAX_NIGHTS = 180;

function parseIsoDate(val) {
  const s = String(val || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) ? s : null;
}

function enumerateNights(checkIn, checkOut) {
  const inStr = parseIsoDate(checkIn);
  const outStr = parseIsoDate(checkOut);
  if (!inStr || !outStr || outStr <= inStr) return [];

  const nights = [];
  const cur = new Date(`${inStr}T00:00:00Z`);
  const end = new Date(`${outStr}T00:00:00Z`);
  while (cur < end && nights.length < MAX_NIGHTS) {
    nights.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return nights;
}

function findRoomDef(hotel, roomType) {
  const rooms = hotelRepository.normalizeRoomsAndRates(hotel?.rooms_and_rates || []);
  const target = String(roomType || '').trim().toLowerCase();
  return rooms.find((r) => r.roomType.toLowerCase() === target) || null;
}

function computeRateQuote(hotel, roomType, checkIn, checkOut, seasonalRates = []) {
  const room = findRoomDef(hotel, roomType);
  const baseSell = Number(room?.sellingPrice || 0);
  const baseCost = Number(room?.costPrice || 0);
  const nights = enumerateNights(checkIn, checkOut);
  if (nights.length === 0) {
    return {
      nights: 0,
      avgSellingRate: baseSell,
      avgCostRate: baseCost,
      totalRackRate: 0,
      totalCost: 0,
      matchedSeasons: [],
      nightlyBreakdown: [],
    };
  }

  const targetType = String(roomType || '').trim().toLowerCase();
  const matchedSeasonNames = new Set();
  const nightlyBreakdown = [];
  let totalSell = 0;
  let totalCost = 0;

  for (const night of nights) {
    const matching = (seasonalRates || []).filter((sr) => {
      const sDate = String(sr.start_date || '').slice(0, 10);
      const eDate = String(sr.end_date || '').slice(0, 10);
      if (!sDate || !eDate || night < sDate || night > eDate) return false;
      const srType = String(sr.room_type || '').trim().toLowerCase();
      return srType === '' || srType === '*' || srType === targetType;
    });

    // Prefer room-type-specific rules over wildcard rules when dates overlap
    const specific = matching.find((sr) => {
      const t = String(sr.room_type || '').trim();
      return t && t !== '*';
    });
    const rule = specific || matching[0] || null;

    let sell = baseSell;
    let cost = baseCost;
    if (rule) {
      matchedSeasonNames.add(rule.season_name);
      if (rule.adjustment_type === 'percent') {
        const factor = 1 + Number(rule.percent_delta || 0) / 100;
        sell = Math.max(0, Math.round(baseSell * factor));
        cost = rule.cost_price !== null && rule.cost_price !== undefined
          ? Math.max(0, Number(rule.cost_price))
          : baseCost;
      } else {
        sell = rule.selling_price !== null && rule.selling_price !== undefined
          ? Math.max(0, Number(rule.selling_price))
          : baseSell;
        cost = rule.cost_price !== null && rule.cost_price !== undefined
          ? Math.max(0, Number(rule.cost_price))
          : baseCost;
      }
    }

    totalSell += sell;
    totalCost += cost;
    nightlyBreakdown.push({
      date: night,
      sellingRate: sell,
      costRate: cost,
      seasonName: rule?.season_name || null,
    });
  }

  return {
    nights: nights.length,
    avgSellingRate: Math.round(totalSell / nights.length),
    avgCostRate: Math.round(totalCost / nights.length),
    totalRackRate: totalSell,
    totalCost,
    matchedSeasons: [...matchedSeasonNames],
    nightlyBreakdown,
  };
}

async function checkAvailability(tenantId, {
  hotelId,
  roomType,
  checkIn,
  checkOut,
  roomsCount = 1,
  excludeBookingId = null,
  excludeAllocationId = null,
}) {
  const hotel = await hotelRepository.getHotelById(tenantId, hotelId);
  if (!hotel) {
    const err = new Error('Hotel not found.');
    err.status = 404;
    throw err;
  }

  const inStr = parseIsoDate(checkIn);
  const outStr = parseIsoDate(checkOut);
  if (!inStr || !outStr || outStr <= inStr) {
    const err = new Error('Check-out date must be after check-in date.');
    err.status = 400;
    throw err;
  }

  const room = findRoomDef(hotel, roomType);
  const totalRooms = Math.max(1, Number(room?.totalRooms || 1));
  const unitLabels = Array.isArray(room?.unitLabels) ? room.unitLabels : [];
  const requestedRooms = Math.max(1, Number.parseInt(roomsCount, 10) || 1);

  const [seasonalRates, overlapping] = await Promise.all([
    hotelRepository.listSeasonalRates(tenantId, hotelId),
    hotelRepository.listOverlappingAllocations(tenantId, hotelId, inStr, outStr, {
      excludeBookingId,
      excludeAllocationId,
    }),
  ]);

  const targetLower = String(roomType || '').trim().toLowerCase();
  const sameCategoryAllocs = overlapping.filter(
    (a) => String(a.room_type || '').trim().toLowerCase() === targetLower
  );

  const nights = enumerateNights(inStr, outStr);
  let peakOccupied = 0;
  const occupiedUnits = new Set();

  for (const night of nights) {
    let dayCount = 0;
    for (const alloc of sameCategoryAllocs) {
      const aIn = String(alloc.check_in).slice(0, 10);
      const aOut = String(alloc.check_out).slice(0, 10);
      if (aIn <= night && aOut > night) {
        dayCount += Math.max(1, Number(alloc.rooms_count || 1));
        if (alloc.room_unit) occupiedUnits.add(alloc.room_unit);
      }
    }
    if (dayCount > peakOccupied) peakOccupied = dayCount;
  }

  const availableRooms = Math.max(0, totalRooms - peakOccupied);
  const availableUnits = unitLabels.filter((u) => !occupiedUnits.has(u));
  const rateQuote = computeRateQuote(hotel, roomType, inStr, outStr, seasonalRates);

  return {
    hotelId: hotel.id,
    hotelName: hotel.name,
    propertyType: hotel.property_type || 'vendor',
    roomType: room?.roomType || roomType,
    checkIn: inStr,
    checkOut: outStr,
    requestedRooms,
    totalRooms,
    occupiedRooms: peakOccupied,
    availableRooms,
    isAvailable: availableRooms >= requestedRooms,
    unitLabels,
    availableUnits,
    room: room || null,
    rateQuote,
  };
}

function extractBookingStays(data = {}) {
  let list = Array.isArray(data.hotelsStay) ? data.hotelsStay.map((h) => ({ ...h })) : [];
  if (list.length === 0 && data.hotelId) {
    list = [{
      hotelId: data.hotelId,
      roomCategory: data.roomCategory || '',
      roomUnit: data.roomUnit || '',
      roomsCount: Math.max(1, Number.parseInt(data.roomsCount || 1, 10) || 1),
      hotelCheckIn: data.hotelCheckIn || null,
      hotelCheckOut: data.hotelCheckOut || null,
      hotelBookingStatus: data.hotelBookingStatus || 'Pending',
    }];
  } else if (list.length > 0) {
    if (data.hotelId !== undefined) list[0].hotelId = data.hotelId;
    if (data.roomCategory !== undefined) list[0].roomCategory = data.roomCategory;
    if (data.roomUnit !== undefined) list[0].roomUnit = data.roomUnit;
    if (data.roomsCount !== undefined) list[0].roomsCount = Math.max(1, Number.parseInt(data.roomsCount || 1, 10) || 1);
    if (data.hotelCheckIn !== undefined) list[0].hotelCheckIn = data.hotelCheckIn;
    if (data.hotelCheckOut !== undefined) list[0].hotelCheckOut = data.hotelCheckOut;
    if (data.hotelBookingStatus !== undefined) list[0].hotelBookingStatus = data.hotelBookingStatus;
  }
  return list;
}

/**
 * Validates hotel stay dates and prevents overbooking Own Properties from CRM
 * bookings / lead conversions before writing the booking row.
 */
async function validateBookingHotels(tenantId, bookingData = {}, { excludeBookingId = null } = {}) {
  if (bookingData.deleted || ['Cancelled', 'Refunded'].includes(bookingData.travelStatus)) {
    return;
  }

  const stays = extractBookingStays(bookingData);

  for (let i = 0; i < stays.length; i++) {
    const s = stays[i];
    if (!s?.hotelId || s.hotelBookingStatus === 'Cancelled') continue;

    const rawIn = String(s.hotelCheckIn || '').trim();
    const rawOut = String(s.hotelCheckOut || '').trim();
    // Preserve compatibility with legacy API calls that link a hotel without dates;
    // whenever any check-in/out date is supplied, enforce a valid >= 1-night range.
    if (!rawIn && !rawOut) continue;

    const checkIn = parseIsoDate(rawIn);
    const checkOut = parseIsoDate(rawOut);
    if (!checkIn || !checkOut || checkOut <= checkIn) {
      const err = new Error(`Stay #${i + 1}: Hotel check-out date must be after check-in date (at least 1 night).`);
      err.status = 400;
      throw err;
    }

    const roomType = String(s.roomCategory || '').trim();
    if (!roomType) {
      const err = new Error(`Stay #${i + 1}: Please select a room category.`);
      err.status = 400;
      throw err;
    }

    const roomsCount = Math.max(1, Number.parseInt(s.roomsCount || 1, 10) || 1);
    const roomUnit = String(s.roomUnit || '').trim();

    let avail;
    try {
      avail = await checkAvailability(tenantId, {
        hotelId: s.hotelId,
        roomType,
        checkIn,
        checkOut,
        roomsCount,
        excludeBookingId,
      });
    } catch (err) {
      if (err.status === 404) continue;
      throw err;
    }

    if (avail.propertyType !== 'own') continue;

    if (!avail.isAvailable) {
      const err = new Error(
        `${avail.hotelName} (${avail.roomType}) has only ${avail.availableRooms} of ${avail.totalRooms} room(s) vacant from ${checkIn} to ${checkOut}.`
      );
      err.status = 409;
      throw err;
    }

    if (roomUnit && avail.unitLabels.length > 0 && !avail.availableUnits.includes(roomUnit)) {
      const err = new Error(
        `Room ${roomUnit} at ${avail.hotelName} is already occupied from ${checkIn} to ${checkOut}.`
      );
      err.status = 409;
      throw err;
    }
  }
}

/**
 * Mirrors a booking's `hotelsStay` entries into `hotel_room_allocations`.
 * Clears active allocations if the booking is soft-deleted or Cancelled/Refunded.
 */
async function syncAllocationsFromBooking(tenantId, bookingObj, actor = 'System') {
  if (!bookingObj?.id) return [];

  if (bookingObj.deleted || ['Cancelled', 'Refunded'].includes(bookingObj.travelStatus)) {
    await hotelRepository.deleteBookingAllocations(tenantId, bookingObj.id);
    return [];
  }

  const stays = Array.isArray(bookingObj.hotelsStay) ? bookingObj.hotelsStay : [];
  const validStays = stays
    .map((s, idx) => ({
      stayIndex: idx,
      hotelId: s?.hotelId || null,
      roomCategory: String(s?.roomCategory || '').trim(),
      roomUnit: String(s?.roomUnit || '').trim(),
      roomsCount: Math.max(1, Number.parseInt(s?.roomsCount || 1, 10) || 1),
      checkIn: parseIsoDate(s?.hotelCheckIn),
      checkOut: parseIsoDate(s?.hotelCheckOut),
      hotelBookingStatus: s?.hotelBookingStatus || 'Pending',
      confirmationNo: String(s?.hotelConfirmationNo || ''),
      mealPlan: String(s?.mealPlan || 'CP'),
      customRoomRate: s?.customRoomRate !== undefined && s?.customRoomRate !== '' && s?.customRoomRate !== null
        ? Number(s.customRoomRate)
        : null,
    }))
    .filter((s) => s.hotelId && s.roomCategory && s.checkIn && s.checkOut && s.checkOut > s.checkIn && s.hotelBookingStatus !== 'Cancelled');

  if (validStays.length === 0) {
    await hotelRepository.deleteBookingAllocations(tenantId, bookingObj.id);
    return [];
  }

  const hotelIds = [...new Set(validStays.map((s) => s.hotelId))];
  const hotels = await hotelRepository.getHotelsByIds(tenantId, hotelIds);
  const hotelMap = new Map(hotels.map((h) => [String(h.id), h]));
  const ratesMap = new Map();
  await Promise.all(
    hotels.map(async (h) => {
      const rates = await hotelRepository.listSeasonalRates(tenantId, h.id);
      ratesMap.set(String(h.id), rates);
    })
  );

  const allocPayloads = [];
  for (const s of validStays) {
    const hotel = hotelMap.get(String(s.hotelId));
    if (!hotel) continue;

    const rates = ratesMap.get(String(s.hotelId)) || [];
    const quote = computeRateQuote(hotel, s.roomCategory, s.checkIn, s.checkOut, rates);
    const nights = Math.max(1, quote.nights);
    const hasCustomRate = s.customRoomRate !== null && Number.isFinite(s.customRoomRate);
    const rackRatePerNight = quote.avgSellingRate;
    const customRatePerNight = hasCustomRate
      ? Math.max(0, s.customRoomRate)
      : rackRatePerNight;
    const costPerNight = quote.avgCostRate;
    // Use exact summed nightly totals when no per-night custom override was supplied so multi-season averages never drift by ₹1
    const totalRevenue = (hasCustomRate ? customRatePerNight * nights : quote.totalRackRate) * s.roomsCount;
    const totalCost = quote.totalCost * s.roomsCount;

    const allocStatus = s.hotelBookingStatus === 'Confirmed' || ['Booked', 'Completed'].includes(bookingObj.travelStatus)
      ? 'Confirmed'
      : 'Hold';

    allocPayloads.push({
      stayIndex: s.stayIndex,
      hotelId: hotel.id,
      leadId: bookingObj.leadId || null,
      roomType: s.roomCategory,
      roomUnit: s.roomUnit,
      roomsCount: s.roomsCount,
      guestName: bookingObj.customerName || '',
      guestPhone: bookingObj.phone || '',
      checkIn: s.checkIn,
      checkOut: s.checkOut,
      rackRatePerNight,
      customRatePerNight,
      costPerNight,
      totalRevenue,
      totalCost,
      netProfit: totalRevenue - totalCost,
      confirmationNo: s.confirmationNo,
      mealPlan: s.mealPlan,
      notes: '',
      status: allocStatus,
      createdBy: actor || 'System',
    });
  }

  return hotelRepository.replaceBookingAllocations(tenantId, bookingObj.id, allocPayloads);
}

async function listHotelWorkspaceDetails(tenantId, hotelId, { from = null, to = null } = {}) {
  const hotel = await hotelRepository.getHotelById(tenantId, hotelId);
  if (!hotel) return null;
  const [seasonalRates, allocations] = await Promise.all([
    hotelRepository.listSeasonalRates(tenantId, hotelId),
    hotelRepository.listAllocations(tenantId, hotelId, { from, to }),
  ]);
  return { hotel, seasonalRates, allocations };
}

const VALID_MANUAL_SOURCES = new Set(['vendor_b2b', 'direct_walkin', 'crm_lead_hold', 'blocked']);
const VALID_ALLOC_STATUSES = new Set(['Hold', 'Confirmed', 'Checked-In', 'Checked-Out', 'Cancelled']);

async function createManualAllocation(tenantId, hotelId, payload = {}, actor = 'System') {
  const sourceType = VALID_MANUAL_SOURCES.has(payload.sourceType) ? payload.sourceType : 'direct_walkin';
  const roomType = String(payload.roomType || '').trim();
  const checkIn = parseIsoDate(payload.checkIn);
  const checkOut = parseIsoDate(payload.checkOut);
  const roomsCount = Math.max(1, Number.parseInt(payload.roomsCount || 1, 10) || 1);
  const roomUnit = String(payload.roomUnit || '').trim();

  if (!roomType) {
    const err = new Error('Room category is required.');
    err.status = 400;
    throw err;
  }
  if (!checkIn || !checkOut || checkOut <= checkIn) {
    const err = new Error('Check-out date must be after check-in date.');
    err.status = 400;
    throw err;
  }

  const avail = await checkAvailability(tenantId, {
    hotelId,
    roomType,
    checkIn,
    checkOut,
    roomsCount,
  });

  if (avail.propertyType === 'own') {
    if (!avail.isAvailable) {
      const err = new Error(
        `Only ${avail.availableRooms} of ${avail.totalRooms} ${avail.roomType} room(s) available for ${checkIn} to ${checkOut}.`
      );
      err.status = 409;
      throw err;
    }
    if (roomUnit && avail.unitLabels.length > 0 && !avail.availableUnits.includes(roomUnit)) {
      const err = new Error(`Room ${roomUnit} is already occupied for ${checkIn} to ${checkOut}.`);
      err.status = 409;
      throw err;
    }
  }

  const nights = Math.max(1, avail.rateQuote.nights);
  const hasCustomRate = payload.customRatePerNight !== undefined && payload.customRatePerNight !== '' && payload.customRatePerNight !== null;
  const hasCustomCost = payload.costPerNight !== undefined && payload.costPerNight !== '' && payload.costPerNight !== null;
  const rackRatePerNight = sourceType === 'blocked' ? 0 : avail.rateQuote.avgSellingRate;
  const customRatePerNight = sourceType === 'blocked'
    ? 0
    : hasCustomRate
      ? Math.max(0, Number(payload.customRatePerNight) || 0)
      : rackRatePerNight;
  const costPerNight = sourceType === 'blocked'
    ? 0
    : hasCustomCost
      ? Math.max(0, Number(payload.costPerNight) || 0)
      : avail.rateQuote.avgCostRate;

  const totalRevenue = sourceType === 'blocked'
    ? 0
    : (hasCustomRate ? customRatePerNight * nights : avail.rateQuote.totalRackRate) * roomsCount;
  const totalCost = sourceType === 'blocked'
    ? 0
    : (hasCustomCost ? costPerNight * nights : avail.rateQuote.totalCost) * roomsCount;
  const netProfit = totalRevenue - totalCost;
  const amountPaid = Math.max(0, Number(payload.amountPaid || 0) || 0);
  const paymentStatus = sourceType === 'blocked'
    ? 'Paid'
    : payload.paymentStatus || (totalRevenue > 0 && amountPaid >= totalRevenue ? 'Paid' : amountPaid > 0 ? 'Partial' : 'Pending');

  const status = VALID_ALLOC_STATUSES.has(payload.status)
    ? payload.status
    : sourceType === 'crm_lead_hold'
      ? 'Hold'
      : 'Confirmed';

  return hotelRepository.createAllocation(tenantId, hotelId, {
    leadId: payload.leadId || null,
    roomType: avail.roomType,
    roomUnit,
    roomsCount,
    sourceType,
    guestName: String(payload.guestName || '').trim(),
    guestPhone: String(payload.guestPhone || '').trim(),
    externalVendorName: String(payload.externalVendorName || '').trim(),
    checkIn,
    checkOut,
    rackRatePerNight,
    customRatePerNight,
    costPerNight,
    totalRevenue,
    totalCost,
    netProfit,
    amountPaid,
    paymentStatus,
    confirmationNo: String(payload.confirmationNo || '').trim(),
    mealPlan: String(payload.mealPlan || 'CP'),
    notes: String(payload.notes || '').trim(),
    status,
    createdBy: actor || 'System',
  });
}

async function updateManualAllocation(tenantId, hotelId, allocId, updates = {}) {
  const existing = await hotelRepository.getAllocationById(tenantId, hotelId, allocId);
  if (!existing) {
    const err = new Error('Room allocation not found.');
    err.status = 404;
    throw err;
  }

  const nextRoomType = updates.roomType !== undefined ? String(updates.roomType || '').trim() : existing.room_type;
  const nextCheckIn = updates.checkIn !== undefined ? parseIsoDate(updates.checkIn) : String(existing.check_in).slice(0, 10);
  const nextCheckOut = updates.checkOut !== undefined ? parseIsoDate(updates.checkOut) : String(existing.check_out).slice(0, 10);
  const nextRoomsCount = updates.roomsCount !== undefined
    ? Math.max(1, Number.parseInt(updates.roomsCount, 10) || 1)
    : Math.max(1, Number(existing.rooms_count || 1));
  const nextRoomUnit = updates.roomUnit !== undefined ? String(updates.roomUnit || '').trim() : (existing.room_unit || '');
  const nextStatus = updates.status !== undefined && VALID_ALLOC_STATUSES.has(updates.status)
    ? updates.status
    : existing.status;

  if (!nextCheckIn || !nextCheckOut || nextCheckOut <= nextCheckIn) {
    const err = new Error('Check-out date must be after check-in date.');
    err.status = 400;
    throw err;
  }

  const avail = await checkAvailability(tenantId, {
    hotelId,
    roomType: nextRoomType,
    checkIn: nextCheckIn,
    checkOut: nextCheckOut,
    roomsCount: nextRoomsCount,
    excludeAllocationId: allocId,
  });

  if (nextStatus !== 'Cancelled' && avail.propertyType === 'own') {
    if (!avail.isAvailable) {
      const err = new Error(
        `Only ${avail.availableRooms} of ${avail.totalRooms} ${avail.roomType} room(s) available for ${nextCheckIn} to ${nextCheckOut}.`
      );
      err.status = 409;
      throw err;
    }
    if (nextRoomUnit && avail.unitLabels.length > 0 && !avail.availableUnits.includes(nextRoomUnit)) {
      const err = new Error(`Room ${nextRoomUnit} is already occupied for ${nextCheckIn} to ${nextCheckOut}.`);
      err.status = 409;
      throw err;
    }
  }

  const nextSourceType = updates.sourceType && VALID_MANUAL_SOURCES.has(updates.sourceType)
    ? updates.sourceType
    : existing.source_type;
  const nights = Math.max(1, avail.rateQuote.nights);
  const rackRatePerNight = nextSourceType === 'blocked' ? 0 : avail.rateQuote.avgSellingRate;
  const customRatePerNight = updates.customRatePerNight !== undefined
    ? Math.max(0, Number(updates.customRatePerNight || 0) || 0)
    : Number(existing.custom_rate_per_night || 0);
  const costPerNight = updates.costPerNight !== undefined
    ? Math.max(0, Number(updates.costPerNight || 0) || 0)
    : Number(existing.cost_per_night || 0);

  const totalRevenue = nextSourceType === 'blocked' ? 0 : customRatePerNight * nights * nextRoomsCount;
  const totalCost = nextSourceType === 'blocked' ? 0 : costPerNight * nights * nextRoomsCount;
  const netProfit = totalRevenue - totalCost;
  const amountPaid = updates.amountPaid !== undefined
    ? Math.max(0, Number(updates.amountPaid || 0) || 0)
    : Number(existing.amount_paid || 0);
  const paymentStatus = updates.paymentStatus
    || (nextSourceType === 'blocked' ? 'Paid' : totalRevenue > 0 && amountPaid >= totalRevenue ? 'Paid' : amountPaid > 0 ? 'Partial' : 'Pending');

  return hotelRepository.updateAllocation(tenantId, hotelId, allocId, {
    roomType: avail.roomType,
    roomUnit: nextRoomUnit,
    roomsCount: nextRoomsCount,
    sourceType: nextSourceType,
    guestName: updates.guestName !== undefined ? String(updates.guestName || '').trim() : existing.guest_name,
    guestPhone: updates.guestPhone !== undefined ? String(updates.guestPhone || '').trim() : existing.guest_phone,
    externalVendorName: updates.externalVendorName !== undefined ? String(updates.externalVendorName || '').trim() : existing.external_vendor_name,
    leadId: updates.leadId !== undefined ? (updates.leadId || null) : existing.lead_id,
    checkIn: nextCheckIn,
    checkOut: nextCheckOut,
    rackRatePerNight,
    customRatePerNight,
    costPerNight,
    totalRevenue,
    totalCost,
    netProfit,
    amountPaid,
    paymentStatus,
    confirmationNo: updates.confirmationNo !== undefined ? String(updates.confirmationNo || '').trim() : existing.confirmation_no,
    mealPlan: updates.mealPlan !== undefined ? String(updates.mealPlan || 'CP') : existing.meal_plan,
    notes: updates.notes !== undefined ? String(updates.notes || '').trim() : existing.notes,
    status: nextStatus,
  });
}

async function deleteManualAllocation(tenantId, hotelId, allocId) {
  return hotelRepository.deleteAllocation(tenantId, hotelId, allocId);
}

function addDaysIso(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function getPropertyAnalytics(tenantId, hotelId, { from = null, to = null } = {}) {
  const hotel = await hotelRepository.getHotelById(tenantId, hotelId);
  if (!hotel) return null;

  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const defaultFrom = `${todayIst.slice(0, 7)}-01`;
  const fromDate = parseIsoDate(from) || defaultFrom;
  const toInclusive = parseIsoDate(to) || addDaysIso(fromDate, 29);
  const effectiveTo = toInclusive >= fromDate ? toInclusive : fromDate;
  const windowEndExclusive = addDaysIso(effectiveTo, 1);

  const windowNights = enumerateNights(fromDate, windowEndExclusive);
  const daysInRange = Math.max(1, windowNights.length);

  const allocations = await hotelRepository.listAllocations(tenantId, hotelId, {
    from: fromDate,
    to: windowEndExclusive,
  });

  const roomDefs = hotelRepository.normalizeRoomsAndRates(hotel.rooms_and_rates || []);
  const totalRooms = roomDefs.reduce((s, r) => s + Math.max(1, Number(r.totalRooms || 1)), 0);
  const totalCapacityNights = totalRooms * daysInRange;

  const byRoomMap = new Map(
    roomDefs.map((r) => [
      r.roomType.toLowerCase(),
      {
        roomType: r.roomType,
        totalRooms: Math.max(1, Number(r.totalRooms || 1)),
        capacityNights: Math.max(1, Number(r.totalRooms || 1)) * daysInRange,
        occupiedNights: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      },
    ])
  );

  const bySourceMap = new Map([
    ['crm_booking', { sourceType: 'crm_booking', label: 'CRM Leads / Bookings', bookingsCount: 0, roomNights: 0, revenue: 0, cost: 0, profit: 0, collected: 0 }],
    ['vendor_b2b', { sourceType: 'vendor_b2b', label: 'External Vendor B2B', bookingsCount: 0, roomNights: 0, revenue: 0, cost: 0, profit: 0, collected: 0 }],
    ['direct_walkin', { sourceType: 'direct_walkin', label: 'Direct / Walk-in', bookingsCount: 0, roomNights: 0, revenue: 0, cost: 0, profit: 0, collected: 0 }],
    ['crm_lead_hold', { sourceType: 'crm_lead_hold', label: 'Lead Holds', bookingsCount: 0, roomNights: 0, revenue: 0, cost: 0, profit: 0, collected: 0 }],
  ]);

  let occupiedRoomNights = 0;
  let blockedRoomNights = 0;
  let totalRevenue = 0;
  let totalCost = 0;
  let collectedAmount = 0;

  for (const a of allocations) {
    const aIn = String(a.check_in).slice(0, 10);
    const aOut = String(a.check_out).slice(0, 10);
    const totalStayNights = Math.max(1, enumerateNights(aIn, aOut).length);
    const overlapStart = aIn > fromDate ? aIn : fromDate;
    const overlapEnd = aOut < windowEndExclusive ? aOut : windowEndExclusive;
    const overlapNights = enumerateNights(overlapStart, overlapEnd).length;
    if (overlapNights <= 0) continue;

    const roomsCount = Math.max(1, Number(a.rooms_count || 1));
    const roomNights = overlapNights * roomsCount;

    if (a.source_type === 'blocked') {
      blockedRoomNights += roomNights;
      continue;
    }

    const fraction = overlapNights / totalStayNights;
    const rev = Math.round(Number(a.total_revenue || 0) * fraction);
    const cost = Math.round(Number(a.total_cost || 0) * fraction);
    const paid = Math.round(Number(a.amount_paid || 0) * fraction);

    occupiedRoomNights += roomNights;
    totalRevenue += rev;
    totalCost += cost;
    collectedAmount += paid;

    const rKey = String(a.room_type || '').trim().toLowerCase();
    if (!byRoomMap.has(rKey)) {
      byRoomMap.set(rKey, {
        roomType: a.room_type,
        totalRooms: 1,
        capacityNights: daysInRange,
        occupiedNights: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      });
    }
    const rBucket = byRoomMap.get(rKey);
    rBucket.occupiedNights += roomNights;
    rBucket.revenue += rev;
    rBucket.cost += cost;
    rBucket.profit = rBucket.revenue - rBucket.cost;

    const sKey = bySourceMap.has(a.source_type) ? a.source_type : 'direct_walkin';
    const sBucket = bySourceMap.get(sKey);
    sBucket.bookingsCount += 1;
    sBucket.roomNights += roomNights;
    sBucket.revenue += rev;
    sBucket.cost += cost;
    sBucket.profit = sBucket.revenue - sBucket.cost;
    sBucket.collected += paid;
  }

  const netProfit = totalRevenue - totalCost;
  const availableCapacity = Math.max(0, totalCapacityNights - blockedRoomNights);
  const occupancyPct = availableCapacity > 0
    ? Math.min(100, Math.round((occupiedRoomNights / availableCapacity) * 1000) / 10)
    : 0;

  const byRoomType = [...byRoomMap.values()].map((r) => ({
    ...r,
    occupancyPct: r.capacityNights > 0 ? Math.min(100, Math.round((r.occupiedNights / r.capacityNights) * 1000) / 10) : 0,
    avgNightlyRate: r.occupiedNights > 0 ? Math.round(r.revenue / r.occupiedNights) : 0,
  }));

  return {
    hotelId: hotel.id,
    propertyType: hotel.property_type || 'vendor',
    from: fromDate,
    to: effectiveTo,
    summary: {
      daysInRange,
      totalRooms,
      totalCapacityNights,
      occupiedRoomNights,
      blockedRoomNights,
      occupancyPct,
      totalRevenue,
      totalCost,
      netProfit,
      collectedAmount,
      pendingAmount: Math.max(0, totalRevenue - collectedAmount),
    },
    bySource: [...bySourceMap.values()].filter((s) => s.bookingsCount > 0 || s.sourceType !== 'crm_lead_hold'),
    byRoomType,
  };
}

module.exports = {
  parseIsoDate,
  enumerateNights,
  computeRateQuote,
  checkAvailability,
  validateBookingHotels,
  syncAllocationsFromBooking,
  listHotelWorkspaceDetails,
  createManualAllocation,
  updateManualAllocation,
  deleteManualAllocation,
  getPropertyAnalytics,
};
