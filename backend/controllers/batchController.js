const batchService = require('../services/batchService');
const { withoutProtectedFields } = require('../utils/protectedFields');
const auditService = require('../services/auditService');
const { buildCsv } = require('../utils/csv');

async function list(req, res, next) {
  try {
    const batches = await batchService.listBatches(req.user.tenantId);
    res.json({ batches });
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const detail = await batchService.getBatchDetail(req.user.tenantId, req.params.id);
    if (!detail) return res.status(404).json({ message: 'Tour batch not found.' });
    res.json(detail);
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const batch = await batchService.createBatch(req.user.tenantId, req.body, req.user.name || req.user.email);
    await auditService.logAction(req, 'CREATE_TOUR_BATCH', { batchId: batch.batchId, name: batch.name });
    res.status(201).json({ batch });
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const updates = withoutProtectedFields(req.body, ['batchId', 'batch_id']);
    const batch = await batchService.updateBatch(req.user.tenantId, req.params.id, updates);
    await auditService.logAction(req, 'UPDATE_TOUR_BATCH', { batchId: req.params.id, updates: Object.keys(req.body) });
    res.json({ batch });
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    await batchService.softDeleteBatch(req.user.tenantId, req.params.id);
    await auditService.logAction(req, 'DELETE_TOUR_BATCH', { batchId: req.params.id });
    res.json({ message: 'Tour batch deleted.' });
  } catch (err) {
    next(err);
  }
}

async function candidates(req, res, next) {
  try {
    const data = await batchService.getBatchCandidates(req.user.tenantId, req.params.id, {
      search: req.query.search || '',
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
}

async function link(req, res, next) {
  try {
    const { bookingId, force, syncTrip } = req.body;
    if (!bookingId) return res.status(400).json({ message: 'bookingId is required.' });
    const booking = await batchService.linkBooking(req.user.tenantId, req.params.id, bookingId, {
      force: !!force,
      syncTrip: !!syncTrip,
    });
    await auditService.logAction(req, 'LINK_BOOKING_TO_BATCH', { batchId: req.params.id, bookingId, overCapacity: !!force });
    res.json({ booking });
  } catch (err) {
    if (err.code === 'BATCH_CAPACITY_EXCEEDED' || err.code === 'BATCH_TRIP_MISMATCH' || err.code === 'ALREADY_LINKED_TO_BATCH') {
      return res.status(err.code === 'BATCH_TRIP_MISMATCH' ? 400 : 409).json({
        message: err.message,
        code: err.code,
        remainingSeats: err.remainingSeats,
        requestedSeats: err.requestedSeats,
      });
    }
    next(err);
  }
}

async function unlink(req, res, next) {
  try {
    const { bookingId } = req.body;
    if (!bookingId) return res.status(400).json({ message: 'bookingId is required.' });
    // The batch in the URL was never looked at, so a request naming any
    // batch id - even another tenant's - unlinked the record anyway.
    const batch = await batchService.getBatchByBatchId(req.user.tenantId, req.params.id);
    if (!batch) return res.status(404).json({ message: 'Tour batch not found.' });
    const booking = await batchService.unlinkBooking(req.user.tenantId, bookingId);
    await auditService.logAction(req, 'UNLINK_BOOKING_FROM_BATCH', { batchId: req.params.id, bookingId });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
}

async function linkLead(req, res, next) {
  try {
    const { leadId } = req.body;
    if (!leadId) return res.status(400).json({ message: 'leadId is required.' });
    const lead = await batchService.linkLead(req.user.tenantId, req.params.id, leadId);
    await auditService.logAction(req, 'LINK_LEAD_TO_BATCH', { batchId: req.params.id, leadId });
    res.json({ lead });
  } catch (err) {
    if (err.code === 'ALREADY_LINKED_TO_BATCH') {
      return res.status(409).json({
        message: err.message,
        code: err.code,
      });
    }
    next(err);
  }
}

async function unlinkLead(req, res, next) {
  try {
    const { leadId } = req.body;
    if (!leadId) return res.status(400).json({ message: 'leadId is required.' });
    // The batch in the URL was never looked at, so a request naming any
    // batch id - even another tenant's - unlinked the record anyway.
    const batch = await batchService.getBatchByBatchId(req.user.tenantId, req.params.id);
    if (!batch) return res.status(404).json({ message: 'Tour batch not found.' });
    const lead = await batchService.unlinkLead(req.user.tenantId, leadId);
    await auditService.logAction(req, 'UNLINK_LEAD_FROM_BATCH', { batchId: req.params.id, leadId });
    res.json({ lead });
  } catch (err) {
    next(err);
  }
}

async function exportRosterCsv(req, res, next) {
  try {
    const detail = await batchService.getBatchDetail(req.user.tenantId, req.params.id);
    if (!detail) return res.status(404).json({ message: 'Tour batch not found.' });

    const { batch, bookings = [] } = detail;
    const headers = [
      'Booking ID', 'Type', 'B2B Partner', 'Customer Name', 'Phone', 'Departure Date',
      'Members', 'Boys', 'Girls', 'Travel Status', 'Payment Status',
      'Total Amount', 'Paid', 'Pending', 'Guest Collect', 'Guest Collected',
      'Pickup Location', 'Pickup Time',
      'Room Category', 'Vehicle Type', 'Driver Name', 'Driver Phone', 'Notes',
    ];
    const rows = bookings.map((b) => [
      b.bookingId,
      b.bookingType === 'b2b' ? 'B2B' : 'Own',
      b.b2bPartnerName || '',
      b.customerName,
      b.phone,
      b.departure || '',
      Number(b.members || 0),
      Number(b.boysCount || 0),
      Number(b.girlsCount || 0),
      b.travelStatus,
      b.paymentStatus,
      Number(b.totalAmount || 0),
      Number(b.paid || 0),
      Number(b.remaining || 0),
      Number(b.guestCollectAmount || 0),
      Number(b.guestCollectedAmount || 0),
      b.pickupLocation || b.pickup || '',
      b.pickupTime || '',
      b.roomCategory || '',
      b.vehicleType || '',
      b.driverName || '',
      b.driverPhone || '',
      b.notes || '',
    ]);

    const safeDate = String(batch.departureDate || '').slice(0, 10) || 'batch';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="roster-${batch.batchId}-${safeDate}.csv"`);
    res.send(buildCsv(headers, rows, { bom: true }));
  } catch (err) {
    next(err);
  }
}

async function broadcast(req, res, next) {
  try {
    const { audience = 'roster', templateId } = req.body || {};
    const outcome = await batchService.broadcastBatch(req.user.tenantId, req.params.id, {
      audience,
      templateId,
      userId: req.user.userId,
      sentBy: req.user.name || req.user.email,
    });
    await auditService.logAction(req, 'BROADCAST_BATCH', { batchId: req.params.id, audience, count: outcome.totalCount });
    res.status(202).json(outcome);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  list, getOne, candidates, exportRosterCsv, broadcast,
  create, update, remove, link, unlink, linkLead, unlinkLead,
};
