const batchRepository = require('../repositories/batchRepository');
const bookingRepository = require('../repositories/bookingRepository');
const { BATCH_STATUSES, rowToBatch } = require('../models/batchSchema');
const { rowToBooking } = require('../models/bookingSchema');
const { rowToLead } = require('../models/leadSchema');

async function getBatchByBatchId(tenantId, batchId) {
  const row = await batchRepository.getBatchByBatchId(tenantId, batchId);
  return rowToBatch(row);
}

async function listBatches(tenantId) {
  const rows = await batchRepository.listBatches(tenantId);
  return rows.map(rowToBatch);
}

async function createBatch(tenantId, data, createdBy) {
  if (data.status && !BATCH_STATUSES.includes(data.status)) {
    const err = new Error('Invalid batch status.');
    err.status = 400;
    throw err;
  }

  const seq = await batchRepository.nextBatchSeq();
  const batchId = `TB-${seq}`;

  const row = await batchRepository.insertBatch(tenantId, batchId, data, createdBy);
  return rowToBatch(row);
}

async function updateBatch(tenantId, batchId, updates) {
  const existing = await getBatchByBatchId(tenantId, batchId);
  if (!existing) {
    const err = new Error('Tour batch not found.');
    err.status = 404;
    throw err;
  }

  if (updates.status && !BATCH_STATUSES.includes(updates.status)) {
    const err = new Error('Invalid batch status.');
    err.status = 400;
    throw err;
  }

  const merged = { ...existing, ...updates };
  const row = await batchRepository.updateBatch(tenantId, batchId, merged);
  return rowToBatch(row);
}

async function softDeleteBatch(tenantId, batchId) {
  return updateBatch(tenantId, batchId, { deleted: true });
}

async function getBatchDetail(tenantId, batchId) {
  const batch = await getBatchByBatchId(tenantId, batchId);
  if (!batch) return null;

  const [bookingRows, leadRows, suggestedBookingRows, suggestedLeadRows] = await Promise.all([
    batchRepository.listBookingsForBatch(tenantId, batch.id),
    batchRepository.listLeadsForBatch(tenantId, batch.id),
    batchRepository.listCandidateBookingsForBatch(tenantId, batch.id, {
      departureDate: batch.departureDate,
      tripName: batch.tripName,
    }),
    batchRepository.listCandidateLeadsForBatch(tenantId, batch.id, {
      departureDate: batch.departureDate,
      tripName: batch.tripName,
    }),
  ]);
  const bookings = bookingRows.map(rowToBooking);
  const leads = leadRows.map(rowToLead);

  const activeBookings = bookings.filter((b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded');
  const { batchExpenses, directByBooking } = await batchRepository.getBatchExpenseTotals(
    tenantId,
    batch.id,
    activeBookings.map((b) => b.id)
  );

  const totalRevenue = activeBookings.reduce((sum, b) => sum + Number(b.totalAmount || 0), 0);
  const directBookingCosts = activeBookings.reduce((sum, b) => {
    const ledgerCost = directByBooking[String(b.id)] || 0;
    if (ledgerCost > 0) return sum + ledgerCost;
    return (
      sum +
      Number(b.vendorHotelCost || 0) +
      Number(b.vendorFlightCost || 0) +
      Number(b.vendorTransportCost || 0) +
      Number(b.vendorOtherCost || 0)
    );
  }, 0);
  const totalCost = directBookingCosts + batchExpenses;
  const netProfit = totalRevenue - totalCost;
  const totalPaid = bookings.reduce((sum, b) => sum + (b.paid || 0), 0);
  const totalPending = bookings.reduce((sum, b) => sum + (b.remaining || 0), 0);
  const pipelineLeadsCount = leads.length;
  const pipelineSeats = leads.reduce((sum, l) => sum + Math.max(1, Number(l.travelers || 1)), 0);

  return {
    batch,
    bookings,
    leads,
    suggestedBookings: suggestedBookingRows.map(rowToBooking),
    suggestedLeads: suggestedLeadRows.map(rowToLead),
    summary: {
      totalCapacity: batch.totalCapacity,
      confirmedSeats: batch.confirmedSeats,
      confirmedBoys: batch.confirmedBoys,
      confirmedGirls: batch.confirmedGirls,
      remainingSeats: Math.max(batch.totalCapacity - batch.confirmedSeats, 0),
      pipelineLeadsCount,
      pipelineSeats,
      totalRevenue,
      totalCost,
      batchExpenses,
      netProfit,
      totalPaid,
      totalPending,
    },
  };
}

async function broadcastBatch(tenantId, batchId, { audience = 'roster', templateId, userId, sentBy } = {}) {
  const batch = await getBatchByBatchId(tenantId, batchId);
  if (!batch) {
    const err = new Error('Tour batch not found.');
    err.status = 404;
    throw err;
  }

  const broadcastService = require('./broadcastService');
  if (audience === 'pipeline') {
    const leadRows = await batchRepository.listLeadsForBatch(tenantId, batch.id);
    return broadcastService.broadcastToLeads(tenantId, {
      leadIds: leadRows.map((l) => l.lead_id),
      templateId,
      userId,
      sentBy,
    });
  }

  const bookingRows = await batchRepository.listBookingsForBatch(tenantId, batch.id);
  const active = bookingRows.filter((b) => b.travel_status !== 'Cancelled' && b.travel_status !== 'Refunded');
  return broadcastService.enqueueRecipientRows(tenantId, {
    rawRecipients: active.map((b) => ({
      leadId: null,
      leadCode: b.booking_id,
      customerName: b.customer_name || '',
      phone: b.phone || '',
    })),
    templateId,
    userId,
    sentBy,
    emptyError: 'No confirmed bookings in this batch have a valid phone number.',
  });
}

async function getBatchCandidates(tenantId, batchId, { search = '' } = {}) {
  const batch = await getBatchByBatchId(tenantId, batchId);
  if (!batch) {
    const err = new Error('Tour batch not found.');
    err.status = 404;
    throw err;
  }
  const [bookingRows, leadRows] = await Promise.all([
    batchRepository.listCandidateBookingsForBatch(tenantId, batch.id, {
      departureDate: batch.departureDate,
      tripName: batch.tripName,
      search,
    }),
    batchRepository.listCandidateLeadsForBatch(tenantId, batch.id, {
      departureDate: batch.departureDate,
      tripName: batch.tripName,
      search,
    }),
  ]);
  return {
    bookings: bookingRows.map(rowToBooking),
    leads: leadRows.map(rowToLead),
  };
}

async function linkBooking(tenantId, batchId, bookingIdText, { force = false, syncTrip = false } = {}) {
  const batch = await getBatchByBatchId(tenantId, batchId);
  if (!batch) {
    const err = new Error('Tour batch not found.');
    err.status = 404;
    throw err;
  }

  const bookingRow = await bookingRepository.getBookingById(tenantId, bookingIdText);
  if (!bookingRow) {
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }

  // A batch is one fixed departure with one shared itinerary - a booking for
  // a different trip or date can't be counted toward its seat capacity unless
  // date matches and agent explicitly syncs trip (`syncTrip: true`).
  const sameTrip = bookingRow.trip === batch.tripName;
  const sameDate = (bookingRow.departure || '').slice(0, 10) === (batch.departureDate || '').slice(0, 10);
  if (!sameDate || (!sameTrip && !syncTrip)) {
    const err = new Error(`This booking's trip/departure date doesn't match the batch's itinerary (${batch.tripName}, ${batch.departureDate}).`);
    err.status = 400;
    if (sameDate && !sameTrip) {
      err.code = 'BATCH_TRIP_MISMATCH';
    }
    throw err;
  }

  // A soft warning, not a hard block: an agency would rather overbook a seat
  // than turn a customer away, so this only stops the link long enough for
  // the agent to see the numbers and decide - `force` is how they confirm.
  const incomingMembers = Number(bookingRow.members || 0);
  const remainingSeats = Math.max(batch.totalCapacity - batch.confirmedSeats, 0);
  if (!force && incomingMembers > remainingSeats) {
    const err = new Error(
      `This batch has ${remainingSeats} seat(s) left and this booking needs ${incomingMembers}. ` +
        `Link it anyway if the agency is accepting the overbook.`
    );
    err.status = 409;
    err.code = 'BATCH_CAPACITY_EXCEEDED';
    err.remainingSeats = remainingSeats;
    err.requestedSeats = incomingMembers;
    throw err;
  }

  const row = await batchRepository.assignBookingToBatch(
    tenantId,
    bookingIdText,
    batch.id,
    (!sameTrip && syncTrip) ? batch.tripName : null
  );
  return rowToBooking(row);
}

async function unlinkBooking(tenantId, bookingIdText) {
  const row = await batchRepository.unassignBookingFromBatch(tenantId, bookingIdText);
  if (!row) {
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }
  return rowToBooking(row);
}

async function linkLead(tenantId, batchId, leadIdText) {
  const batch = await getBatchByBatchId(tenantId, batchId);
  if (!batch) {
    const err = new Error('Tour batch not found.');
    err.status = 404;
    throw err;
  }
  const row = await batchRepository.assignLeadToBatch(tenantId, leadIdText, batch.id, {
    tripName: batch.tripName,
    departureDate: (batch.departureDate || '').slice(0, 10),
  });
  if (!row) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }
  return rowToLead(row);
}

async function unlinkLead(tenantId, leadIdText) {
  const row = await batchRepository.unassignLeadFromBatch(tenantId, leadIdText);
  if (!row) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }
  return rowToLead(row);
}

module.exports = {
  listBatches,
  getBatchByBatchId,
  createBatch,
  updateBatch,
  softDeleteBatch,
  getBatchDetail,
  getBatchCandidates,
  broadcastBatch,
  linkBooking,
  unlinkBooking,
  linkLead,
  unlinkLead,
};
