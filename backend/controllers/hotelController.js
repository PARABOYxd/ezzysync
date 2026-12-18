const hotelRepository = require('../repositories/hotelRepository');
const hotelService = require('../services/hotelService');
const auditService = require('../services/auditService');

async function createHotel(req, res, next) {
  try {
    const hotel = await hotelRepository.createHotel(req.user.tenantId, req.body);
    await auditService.logAction(req, 'CREATE_HOTEL', {
      hotelId: hotel.id,
      name: hotel.name,
      propertyType: hotel.property_type,
    });
    res.status(201).json({ hotel });
  } catch (err) {
    next(err);
  }
}

async function listHotels(req, res, next) {
  try {
    const { search, propertyType = '' } = req.query;
    const hotels = await hotelRepository.listHotels(req.user.tenantId, search, { propertyType });
    res.json({ hotels });
  } catch (err) {
    next(err);
  }
}

async function getHotelById(req, res, next) {
  try {
    const details = await hotelService.listHotelWorkspaceDetails(req.user.tenantId, req.params.id, {
      from: req.query.from || null,
      to: req.query.to || null,
    });
    if (!details) return res.status(404).json({ message: 'Hotel not found.' });
    res.json(details);
  } catch (err) {
    next(err);
  }
}

async function updateHotel(req, res, next) {
  try {
    const hotel = await hotelRepository.updateHotel(req.user.tenantId, req.params.id, req.body);
    if (!hotel) return res.status(404).json({ message: 'Hotel not found.' });
    await auditService.logAction(req, 'UPDATE_HOTEL', { hotelId: req.params.id, name: hotel.name });
    res.json({ hotel });
  } catch (err) {
    next(err);
  }
}

async function deleteHotel(req, res, next) {
  try {
    const hotel = await hotelRepository.deleteHotel(req.user.tenantId, req.params.id);
    if (!hotel) return res.status(404).json({ message: 'Hotel not found.' });
    await auditService.logAction(req, 'DELETE_HOTEL', { hotelId: req.params.id, name: hotel.name });
    res.json({ message: 'Hotel deleted successfully.', hotel });
  } catch (err) {
    next(err);
  }
}

async function checkAvailability(req, res, next) {
  try {
    const { roomType = '', checkIn, checkOut, roomsCount = 1, excludeBookingId = null, excludeAllocationId = null } = req.query;
    if (!roomType.trim() || !checkIn || !checkOut) {
      return res.status(400).json({ message: 'roomType, checkIn, and checkOut are required.' });
    }
    const availability = await hotelService.checkAvailability(req.user.tenantId, {
      hotelId: req.params.id,
      roomType,
      checkIn,
      checkOut,
      roomsCount,
      excludeBookingId,
      excludeAllocationId,
    });
    res.json({ availability });
  } catch (err) {
    next(err);
  }
}

async function listSeasonalRates(req, res, next) {
  try {
    const hotel = await hotelRepository.getHotelById(req.user.tenantId, req.params.id);
    if (!hotel) return res.status(404).json({ message: 'Hotel not found.' });
    const rates = await hotelRepository.listSeasonalRates(req.user.tenantId, req.params.id);
    res.json({ rates });
  } catch (err) {
    next(err);
  }
}

async function saveSeasonalRate(req, res, next) {
  try {
    const hotel = await hotelRepository.getHotelById(req.user.tenantId, req.params.id);
    if (!hotel) return res.status(404).json({ message: 'Hotel not found.' });
    const rate = await hotelRepository.upsertSeasonalRate(req.user.tenantId, req.params.id, req.body);
    if (!rate) return res.status(404).json({ message: 'Seasonal rate not found.' });
    await auditService.logAction(req, 'SAVE_HOTEL_SEASONAL_RATE', {
      hotelId: req.params.id,
      seasonName: rate.season_name,
    });
    res.status(req.body.id ? 200 : 201).json({ rate });
  } catch (err) {
    next(err);
  }
}

async function deleteSeasonalRate(req, res, next) {
  try {
    const deleted = await hotelRepository.deleteSeasonalRate(req.user.tenantId, req.params.id, req.params.rateId);
    if (!deleted) return res.status(404).json({ message: 'Seasonal rate not found.' });
    await auditService.logAction(req, 'DELETE_HOTEL_SEASONAL_RATE', {
      hotelId: req.params.id,
      rateId: req.params.rateId,
    });
    res.json({ message: 'Seasonal rate removed.', rate: deleted });
  } catch (err) {
    next(err);
  }
}

async function listAllocations(req, res, next) {
  try {
    const hotel = await hotelRepository.getHotelById(req.user.tenantId, req.params.id);
    if (!hotel) return res.status(404).json({ message: 'Hotel not found.' });
    const allocations = await hotelRepository.listAllocations(req.user.tenantId, req.params.id, {
      from: req.query.from || null,
      to: req.query.to || null,
    });
    res.json({ allocations });
  } catch (err) {
    next(err);
  }
}

async function createAllocation(req, res, next) {
  try {
    const allocation = await hotelService.createManualAllocation(
      req.user.tenantId,
      req.params.id,
      req.body,
      req.user.name || req.user.email
    );
    await auditService.logAction(req, 'CREATE_HOTEL_ALLOCATION', {
      hotelId: req.params.id,
      allocationId: allocation.id,
      sourceType: allocation.source_type,
      roomType: allocation.room_type,
    });
    res.status(201).json({ allocation });
  } catch (err) {
    next(err);
  }
}

async function updateAllocation(req, res, next) {
  try {
    const allocation = await hotelService.updateManualAllocation(
      req.user.tenantId,
      req.params.id,
      req.params.allocId,
      req.body
    );
    await auditService.logAction(req, 'UPDATE_HOTEL_ALLOCATION', {
      hotelId: req.params.id,
      allocationId: req.params.allocId,
    });
    res.json({ allocation });
  } catch (err) {
    next(err);
  }
}

async function deleteAllocation(req, res, next) {
  try {
    const deleted = await hotelService.deleteManualAllocation(
      req.user.tenantId,
      req.params.id,
      req.params.allocId
    );
    if (!deleted) return res.status(404).json({ message: 'Room allocation not found.' });
    await auditService.logAction(req, 'DELETE_HOTEL_ALLOCATION', {
      hotelId: req.params.id,
      allocationId: req.params.allocId,
    });
    res.json({ message: 'Room allocation removed.', allocation: deleted });
  } catch (err) {
    next(err);
  }
}

async function getAnalytics(req, res, next) {
  try {
    const analytics = await hotelService.getPropertyAnalytics(req.user.tenantId, req.params.id, {
      from: req.query.from || null,
      to: req.query.to || null,
    });
    if (!analytics) return res.status(404).json({ message: 'Hotel not found.' });
    res.json({ analytics });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createHotel,
  listHotels,
  getHotelById,
  updateHotel,
  deleteHotel,
  checkAvailability,
  listSeasonalRates,
  saveSeasonalRate,
  deleteSeasonalRate,
  listAllocations,
  createAllocation,
  updateAllocation,
  deleteAllocation,
  getAnalytics,
};
