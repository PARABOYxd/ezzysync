const leadRepository = require('../repositories/leadRepository');
const bookingRepository = require('../repositories/bookingRepository');
const { rowToLead } = require('../models/leadSchema');
const { rowToBooking } = require('../models/bookingSchema');

const LEAD_FIELDS = [
  'leadId', 'customerName', 'email', 'phone', 'interest', 'stage', 'assignedTo',
  'nextFollowUpDate', 'departureDate', 'travelers', 'createdAt', 'updatedAt',
];
const BOOKING_FIELDS = [
  'bookingId', 'customerName', 'email', 'phone', 'trip', 'travelStatus', 'teamMember',
  'nextFollowUpDate', 'departure', 'members', 'createdAt', 'updatedAt',
];

const pick = (source, fields) => Object.fromEntries(fields.map((f) => [f, source[f]]));

/**
 * Everyone who still needs a follow-up scheduled. The page used to build this
 * from the newest 100 leads and 100 bookings, so older customers silently
 * dropped out of the queue.
 */
async function getUnscheduled(tenantId, {
  search = '', trip = '', departureFrom = '', departureTo = '',
  leadOwner = '', bookingOwner = '', includeLeads = true, includeBookings = true, limit = 5000,
} = {}) {
  const [leadRows, bookingPage] = await Promise.all([
    includeLeads
      ? leadRepository.listLeadsWithoutFollowUp({
        tenantId, search, tripName: trip, departureFrom, departureTo, assignedTo: leadOwner || '', limit,
      })
      : [],
    includeBookings
      ? bookingRepository.listBookingsPaged({
        tenantId, search, trip, departureFrom, departureTo, teamMember: bookingOwner || '', status: 'Confirming', limit,
      })
      : { bookings: [] },
  ]);

  return {
    // Tells the page that the list was cut, so it can say so.
    truncated: leadRows.length >= limit || bookingPage.bookings.length >= limit,
    leads: leadRows.map((row) => pick(rowToLead(row), LEAD_FIELDS)),
    bookings: bookingPage.bookings.map((row) => pick(rowToBooking(row), BOOKING_FIELDS)),
  };
}

module.exports = { getUnscheduled };
