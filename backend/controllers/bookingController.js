const bookingService = require('../services/bookingService');
const b2bPartnerService = require('../services/b2bPartnerService');
const { withoutProtectedFields } = require('../utils/protectedFields');
const { pageParams } = require('../utils/pagination');
const auditService = require('../services/auditService');
const settingsService = require('../services/settingsService');
const invoiceService = require('../services/invoiceService');
const logger = require('../utils/logger').child({ module: 'bookingController' });
const { shouldScopeToSelf } = require('../config/permissions');

function extractBookingFilterQuery(req) {
  const {
    status, paymentStatus, trip, bookingType, b2bPartnerName,
    departureDate, departureFrom, departureTo, createdFrom, createdTo, search, sort,
  } = req.query;
  const teamMember = shouldScopeToSelf(req.user, 'bookings') ? req.user.name : req.query.teamMember;
  return {
    status, paymentStatus, trip, bookingType, b2bPartnerName, teamMember,
    departureDate, departureFrom, departureTo, createdFrom, createdTo, search, sort,
  };
}

async function list(req, res, next) {
  try {
    const { page, limit } = pageParams(req.query);
    const filterParams = extractBookingFilterQuery(req);

    const result = await bookingService.listBookingsPaged(req.user.tenantId, {
      page,
      limit,
      ...filterParams,
    });

    res.json({
      bookings: result.bookings,
      pagination: {
        totalCount: result.totalCount,
        totalPages: Math.ceil(result.totalCount / limit),
        currentPage: page,
        limit,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (shouldScopeToSelf(req.user, 'bookings') && booking.teamMember !== req.user.name) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    res.json({ booking });
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const booking = await bookingService.createBooking(req.user.tenantId, req.body, req.user.email);
    await auditService.logAction(req, 'CREATE_LEAD', { bookingId: booking.bookingId, customerName: booking.customerName, trip: booking.trip });

    // Auto invoice sharing - Settings > Invoice > "Auto-send Invoice via
    // Email" / "via WhatsApp", each independently toggleable. A failure here
    // must never fail the booking-creation response - the booking already
    // exists either way.
    const settings = await settingsService.getSettings(req.user.tenantId);
    if (settings && (settings.autoSendInvoiceEmail || settings.autoSendInvoiceWhatsapp)) {
      try {
        const result = await invoiceService.sendInvoiceForBooking(req.user.tenantId, booking, settings, {
          userId: req.user.userId || req.user.id,
          channels: { email: !!settings.autoSendInvoiceEmail, whatsapp: !!settings.autoSendInvoiceWhatsapp },
        });
        logger.info(
          { bookingId: booking.bookingId, emailSent: result.emailSent, whatsappSent: result.whatsappSent },
          '[Auto-Invoice] Invoice auto-send attempted'
        );
        await auditService.logAction(req, 'AUTO_SEND_INVOICE', {
          bookingId: booking.bookingId,
          email: booking.email,
          emailSent: result.emailSent,
          whatsappSent: result.whatsappSent,
        });
      } catch (err) {
        logger.error({ err, bookingId: booking.bookingId }, '[Auto-Invoice] Failed to auto-send invoice');
      }
    }

    res.status(201).json({ booking });
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    // `paid` moves only through the payments ledger (POST/DELETE
    // /:id/payments), which records who took what and when. Accepted here it
    // let anyone with bookings.update mark a booking paid with no payment
    // behind it. The edit form already locks the field and sends back the
    // value it last read, so ignoring it changes nothing for the UI.
    // total/remaining are derived from members, price and paid.
    const updates = withoutProtectedFields(req.body, [
      'bookingId', 'booking_id', 'customerId', 'customer_id',
      'paid', 'remaining', 'totalAmount', 'total_amount',
    ]);
    const booking = await bookingService.updateBooking(req.user.tenantId, req.params.id, updates, req.user.name || req.user.email);
    await auditService.logAction(req, 'UPDATE_LEAD', { bookingId: req.params.id, updates: Object.keys(req.body) });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    await bookingService.softDeleteBooking(req.user.tenantId, req.params.id, req.user.name || req.user.email);
    await auditService.logAction(req, 'DELETE_LEAD', { bookingId: req.params.id });
    res.json({ message: 'Booking deleted.' });
  } catch (err) {
    next(err);
  }
}

const { buildCsv } = require('../utils/csv');

const BOOKING_CSV_COLUMNS = [
  { key: 'bookingId', header: 'Booking ID', value: (b) => b.bookingId },
  { key: 'customerName', header: 'Customer', value: (b) => b.customerName },
  { key: 'email', header: 'Email', value: (b) => b.email },
  { key: 'phone', header: 'Phone', value: (b) => b.phone },
  { key: 'trip', header: 'Trip', value: (b) => b.trip },
  { key: 'departure', header: 'Departure', value: (b) => b.departure },
  { key: 'members', header: 'Members', value: (b) => b.members },
  { key: 'boysCount', header: 'Boys', value: (b) => Number(b.boysCount || 0) },
  { key: 'girlsCount', header: 'Girls', value: (b) => Number(b.girlsCount || 0) },
  { key: 'pricePerPerson', header: 'Per Price', value: (b) => b.pricePerPerson },
  { key: 'totalAmount', header: 'Total Amount', value: (b) => b.totalAmount },
  { key: 'paid', header: 'Paid', value: (b) => b.paid },
  { key: 'remaining', header: 'Remaining', value: (b) => b.remaining },
  { key: 'travelStatus', header: 'Travel Status', value: (b) => b.travelStatus },
  { key: 'paymentStatus', header: 'Payment Status', value: (b) => b.paymentStatus },
  { key: 'teamMember', header: 'Assigned', value: (b) => b.teamMember || '' },
  { key: 'bookingType', header: 'Booking Type', value: (b) => (b.bookingType === 'b2b' ? 'B2B' : 'Own') },
  { key: 'b2bPartnerName', header: 'B2B Partner', value: (b) => b.b2bPartnerName || '' },
  { key: 'guestCollectAmount', header: 'Guest Collect', value: (b) => Number(b.guestCollectAmount || 0) },
  { key: 'guestCollectedAmount', header: 'Guest Collected', value: (b) => Number(b.guestCollectedAmount || 0) },
  { key: 'pickup', header: 'Pickup', value: (b) => b.pickup || b.pickupLocation || '' },
  { key: 'sharingType', header: 'Sharing', value: (b) => b.sharingType || 'Double' },
  { key: 'emergencyContact', header: 'Emergency Contact', value: (b) => b.emergencyContact || '' },
  { key: 'notes', header: 'Notes', value: (b) => b.notes || '' },
  {
    key: 'bookingTimestamp',
    header: 'Booked On',
    value: (b) => (b.bookingTimestamp ? new Date(b.bookingTimestamp).toISOString().slice(0, 10) : ''),
  },
];

const DEFAULT_CSV_KEYS = [
  'bookingId', 'customerName', 'email', 'phone', 'trip', 'departure', 'members',
  'totalAmount', 'paid', 'remaining', 'travelStatus', 'paymentStatus',
];

const CSV_COL_MAP = new Map(BOOKING_CSV_COLUMNS.map((c) => [c.key, c]));

function resolveCsvColumns(rawFields) {
  if (rawFields === undefined || rawFields === null || rawFields === '') {
    return DEFAULT_CSV_KEYS.map((k) => CSV_COL_MAP.get(k));
  }
  const list = Array.isArray(rawFields)
    ? rawFields
    : String(rawFields).split(',');
  const seen = new Set();
  const cols = [];
  for (const item of list) {
    const key = String(item).trim();
    if (!key || seen.has(key)) continue;
    const col = CSV_COL_MAP.get(key);
    if (col) {
      seen.add(key);
      cols.push(col);
    }
  }
  return cols;
}

async function exportCSV(req, res, next) {
  try {
    const columns = resolveCsvColumns(req.query.fields);
    if (columns.length === 0) {
      return res.status(400).json({ message: 'Select at least one valid field to export.' });
    }
    const filterParams = extractBookingFilterQuery(req);
    const bookings = await bookingService.listBookingsForExport(req.user.tenantId, filterParams);
    const headers = columns.map((c) => c.header);
    const rows = bookings.map((b) => columns.map((c) => c.value(b)));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bookings.csv"');
    res.send(buildCsv(headers, rows));
  } catch (err) {
    next(err);
  }
}

async function listFollowUps(req, res, next) {
  try {
    // A list for another tenant's (or a deleted) record used to come back as
    // an empty 200, indistinguishable from a real record with no history.
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    const logs = await bookingService.getFollowUps(req.user.tenantId, req.params.id);
    res.json({ followUps: logs });
  } catch (err) {
    next(err);
  }
}

async function createFollowUp(req, res, next) {
  try {
    const { note, activityType, nextFollowUpDate, markDone } = req.body;
    if (!note) {
      return res.status(400).json({ message: 'Note content is required.' });
    }
    const log = await bookingService.addFollowUp(req.user.tenantId, req.params.id, {
      note,
      activityType: activityType || 'note',
      nextFollowUpDate,
      createdBy: req.user.name,
      markDone: Boolean(markDone),
    });
    
    await auditService.logAction(req, 'CREATE_FOLLOW_UP_LOG', { bookingId: req.params.id, activityType });
    res.status(201).json({ followUp: log });
  } catch (err) {
    next(err);
  }
}

async function listPayments(req, res, next) {
  try {
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (shouldScopeToSelf(req.user, 'bookings') && booking.teamMember !== req.user.name) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    const payments = await bookingService.getPayments(req.user.tenantId, req.params.id);
    res.json({ payments });
  } catch (err) {
    next(err);
  }
}

async function addPayment(req, res, next) {
  try {
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (shouldScopeToSelf(req.user, 'bookings') && booking.teamMember !== req.user.name) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    const { amount, method, reference, paidOn, notes } = req.body;
    const result = await bookingService.addPayment(req.user.tenantId, req.params.id, {
      amount,
      method,
      reference,
      paidOn,
      notes,
      createdBy: req.user.name || req.user.email,
    });

    await auditService.logAction(req, 'ADD_BOOKING_PAYMENT', { bookingId: req.params.id, amount, method });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function removePayment(req, res, next) {
  try {
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (shouldScopeToSelf(req.user, 'bookings') && booking.teamMember !== req.user.name) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    const result = await bookingService.removePayment(req.user.tenantId, req.params.id, req.params.paymentId);
    await auditService.logAction(req, 'DELETE_BOOKING_PAYMENT', { bookingId: req.params.id, paymentId: req.params.paymentId });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function getVoucherPdf(req, res, next) {
  try {
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (shouldScopeToSelf(req.user, 'bookings') && booking.teamMember !== req.user.name) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    const type = (req.query.type === 'cab' || req.query.type === 'transport') ? 'cab' : 'hotel';
    const { buffer, filename } = await bookingService.generateVoucherPdf(req.user.tenantId, req.params.id, type);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

async function sendVoucher(req, res, next) {
  try {
    const booking = await bookingService.getBookingById(req.user.tenantId, req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found.' });
    if (shouldScopeToSelf(req.user, 'bookings') && booking.teamMember !== req.user.name) {
      return res.status(404).json({ message: 'Booking not found.' });
    }

    const { type, customNotes } = req.body;
    const voucherType = (type === 'cab' || type === 'transport') ? 'cab' : 'hotel';

    const result = await bookingService.sendVoucherToWhatsApp(req.user.tenantId, req.params.id, {
      type: voucherType,
      customNotes,
      userId: req.user.userId || req.user.id,
    });

    await auditService.logAction(req, 'SEND_BOOKING_VOUCHER', {
      bookingId: req.params.id,
      type: voucherType,
      phone: result.phone,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function sendReminder(req, res, next) {
  try {
    const { type, daysAhead = 1, channel = 'both', customNotes = '' } = req.body;
    const reminderService = require('../services/reminderService');

    let result;
    if (type === 'payment' || type === 'payment_due') {
      result = await reminderService.sendPaymentReminder(req.user.tenantId, req.params.id, {
        channel,
        customNotes,
        force: true, // Manual action from UI is always forced
        userId: req.user.userId || req.user.id,
      });
    } else {
      result = await reminderService.sendDepartureReminder(req.user.tenantId, req.params.id, {
        daysAhead: Number(daysAhead) || 1,
        channel,
        customNotes,
        force: true, // Manual action from UI is always forced
        userId: req.user.userId || req.user.id,
      });
    }

    await auditService.logAction(req, 'SEND_BOOKING_REMINDER', {
      bookingId: req.params.id,
      type: type || 'departure',
      channel,
      success: result.success,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function listB2bPartners(req, res, next) {
  try {
    const partners = await b2bPartnerService.listPartners(req.user.tenantId);
    res.json({ partners });
  } catch (err) {
    next(err);
  }
}

async function getB2bPartnerDetail(req, res, next) {
  try {
    const detail = await b2bPartnerService.getPartnerDetail(req.user.tenantId, req.params.partnerName);
    res.json(detail);
  } catch (err) {
    next(err);
  }
}

async function recordB2bSettlement(req, res, next) {
  try {
    const { partnerName, direction, amount, method, reference, settledOn, notes } = req.body || {};
    const settlement = await b2bPartnerService.recordSettlement(req.user.tenantId, {
      partnerName,
      direction,
      amount,
      method,
      reference,
      settledOn,
      notes,
      createdBy: req.user.name || req.user.email,
    });
    await auditService.logAction(req, 'RECORD_B2B_SETTLEMENT', { partnerName, direction, amount });
    res.status(201).json({ settlement });
  } catch (err) {
    next(err);
  }
}

async function removeB2bSettlement(req, res, next) {
  try {
    await b2bPartnerService.removeSettlement(req.user.tenantId, req.params.settlementId);
    await auditService.logAction(req, 'DELETE_B2B_SETTLEMENT', { settlementId: req.params.settlementId });
    res.json({ message: 'Settlement entry removed.' });
  } catch (err) {
    next(err);
  }
}

async function updateGuestCollection(req, res, next) {
  try {
    const booking = await b2bPartnerService.updateGuestCollection(
      req.user.tenantId,
      req.params.id,
      req.body?.amount
    );
    await auditService.logAction(req, 'UPDATE_B2B_GUEST_COLLECTION', {
      bookingId: req.params.id,
      amount: booking.guestCollectedAmount,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  list,
  getOne,
  create,
  update,
  remove,
  exportCSV,
  listFollowUps,
  createFollowUp,
  listPayments,
  addPayment,
  removePayment,
  getVoucherPdf,
  sendVoucher,
  sendReminder,
  listB2bPartners,
  getB2bPartnerDetail,
  recordB2bSettlement,
  removeB2bSettlement,
  updateGuestCollection,
};
