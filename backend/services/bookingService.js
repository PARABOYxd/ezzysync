const { v4: uuidv4 } = require('uuid');
const bookingRepository = require('../repositories/bookingRepository');
const batchRepository = require('../repositories/batchRepository');
const expenseRepository = require('../repositories/expenseRepository');
const leadRepository = require('../repositories/leadRepository');
const customerService = require('./customerService');
const { rowToBooking, rowToPayment } = require('../models/bookingSchema');
const { rowToBatch } = require('../models/batchSchema');
const { query } = require('../config/db');
const settingsService = require('./settingsService');
const whatsappRepository = require('../repositories/whatsappRepository');
const voucherPdfService = require('./voucherPdfService');
const r2Service = require('./r2Service');
// Required where it is used, not here. whatsappSendService -> whatsappWebService
// -> aiService -> this file is a require cycle: when the cron jobs load
// whatsappSendService first, this module received its half-built exports
// ({}), and every booking confirmation and trip reminder failed with
// "findOrStartChat is not a function" - logged as a warning, never sent.
const whatsappSendService = () => require('./whatsappSendService');
const emailService = require('./emailService');
const { cleanPhoneValue } = require('../utils/sqlSearch');
const logger = require('../utils/logger').child({ module: 'bookingService' });

const lastAutoCompletedIstDateByTenant = new Map();

function istTodayStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

async function ensurePastBookingsCompleted(tenantId) {
  if (!tenantId) return 0;
  const todayIst = istTodayStr();
  if (lastAutoCompletedIstDateByTenant.get(tenantId) === todayIst) return 0;
  lastAutoCompletedIstDateByTenant.set(tenantId, todayIst);
  try {
    const completed = await bookingRepository.autoCompletePastBookings({ tenantId, today: todayIst });
    return completed.length;
  } catch (err) {
    lastAutoCompletedIstDateByTenant.delete(tenantId);
    logger.warn({ err, tenantId }, 'Failed to auto-complete past bookings');
    return 0;
  }
}

async function autoCompletePastBookings({ tenantId = null, today = null } = {}) {
  const todayStr = today || istTodayStr();
  const completed = await bookingRepository.autoCompletePastBookings({ tenantId, today: todayStr });
  if (tenantId) lastAutoCompletedIstDateByTenant.set(tenantId, todayStr);
  return completed;
}

function computeAmounts({ members, pricePerPerson, paid }) {
  const totalAmount = Number(members || 0) * Number(pricePerPerson || 0);
  const remaining = Math.max(totalAmount - Number(paid || 0), 0);
  return { totalAmount, remaining };
}

async function assertDepartureFitsBatchWindow(tenantId, batchUuid, departureStr) {
  if (!batchUuid) return;
  const dep = String(departureStr || '').slice(0, 10);
  if (!dep) return;
  const { rows } = await query(
    `SELECT id, name, departure_date, boarding_end_date
     FROM tour_batches
     WHERE tenant_id = $1 AND id = $2 AND deleted = FALSE
     LIMIT 1`,
    [tenantId, batchUuid]
  );
  const b = rows[0];
  if (!b) return;
  const start = String(b.departure_date || '').slice(0, 10);
  const rawEnd = String(b.boarding_end_date || '').slice(0, 10);
  const end = rawEnd && rawEnd >= start ? rawEnd : start;
  if (start && (dep < start || dep > end)) {
    const err = new Error(
      `Departure date (${dep}) must be within the linked batch boarding window (${end > start ? `${start} to ${end}` : start}).`
    );
    err.status = 400;
    throw err;
  }
}

async function listBookings(tenantId, { includeDeleted = false } = {}) {
  await ensurePastBookingsCompleted(tenantId);
  const rows = await bookingRepository.listBookings(tenantId, includeDeleted);
  return rows.map(rowToBooking);
}

async function getBookingById(tenantId, bookingId) {
  const row = await bookingRepository.getBookingById(tenantId, bookingId);
  return rowToBooking(row);
}

/**
 * Keeps linked Lead and WhatsApp chat context in sync when a booking is created
 * directly (Add Booking) or updated (Edit Booking). Never overwrites a chat's
 * existing active booking link or an unrelated already-converted lead.
 */
async function syncBookingWithLeadAndChat(tenantId, bookingObj, { isCreate = false, linkedLeadId = null, updates = {} } = {}) {
  // B2B partner bookings carry a guest phone on behalf of another agency; never
  // hijack or auto-convert our direct B2C leads / WhatsApp threads for them.
  if (bookingObj?.bookingType === 'b2b') return;
  const { query } = require('../config/db');
  const now = new Date().toISOString();

  if (bookingObj.phone) {
    await whatsappRepository.linkBookingToChatByPhone(tenantId, bookingObj.phone, bookingObj.id);
  }

  let matchedLeadRows = [];
  if (isCreate) {
    const digits = String(bookingObj.phone || '').replace(/\D+/g, '');
    const last10 = digits.length > 10 ? digits.slice(-10) : digits;
    const { rows: candidates } = await query(
      `SELECT l.id
       FROM leads l
       LEFT JOIN whatsapp_chats c ON c.tenant_id = $1 AND c.lead_id = l.id AND c.booking_id = $2
       WHERE l.tenant_id = $1
         AND l.deleted IS NOT TRUE
         AND (l.converted_booking_id IS NULL OR l.converted_booking_id = '' OR l.converted_booking_id = $3)
         AND l.stage <> 'Lost'
         AND (
           c.id IS NOT NULL
           OR ($4 <> '' AND l.phone = $4)
           OR ($5 <> '' AND length($5) >= 7 AND RIGHT(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10) = $5)
         )
       ORDER BY (c.id IS NOT NULL) DESC, l.created_at DESC
       LIMIT 1`,
      [tenantId, bookingObj.id, bookingObj.bookingId, bookingObj.phone || '', last10]
    );
    if (candidates.length > 0) {
      const targetLeadId = candidates[0].id;
      const isWon = ['Booked', 'Completed'].includes(bookingObj.travelStatus);
      const { rows: synced } = await query(
        `UPDATE leads
         SET customer_name = COALESCE(NULLIF($3, ''), customer_name),
             email = COALESCE(NULLIF($4, ''), email),
             phone = COALESCE(NULLIF($5, ''), phone),
             interest = COALESCE(NULLIF($6, ''), interest),
             departure_date = COALESCE(NULLIF($7, ''), departure_date),
             travelers = CASE WHEN $8 > 0 THEN $8 ELSE travelers END,
             assigned_to = COALESCE(NULLIF($9, ''), assigned_to),
             stage = CASE WHEN $10 THEN 'Won' ELSE stage END,
             converted_booking_id = CASE WHEN $10 THEN COALESCE(NULLIF(converted_booking_id, ''), $11) ELSE converted_booking_id END,
             batch_id = COALESCE($12, batch_id),
             updated_at = $13
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, lead_id`,
        [
          tenantId,
          targetLeadId,
          (bookingObj.customerName || '').trim(),
          (bookingObj.email || '').trim(),
          (bookingObj.phone || '').trim(),
          (bookingObj.trip || '').trim(),
          (bookingObj.departure || '').trim(),
          Number(bookingObj.members || 0),
          (bookingObj.teamMember || '').trim(),
          isWon,
          bookingObj.bookingId,
          bookingObj.batchId || null,
          now,
        ]
      );
      matchedLeadRows = synced;
    }
  } else {
    const syncTeamMember = updates.teamMember !== undefined;
    const isWon = ['Booked', 'Completed'].includes(bookingObj.travelStatus);
    const { rows: synced } = await query(
      `UPDATE leads
       SET customer_name = $3,
           email = $4,
           phone = $5,
           interest = $6,
           departure_date = $7,
           travelers = $8,
           assigned_to = CASE WHEN $9 THEN $10 ELSE assigned_to END,
           stage = CASE WHEN $11 AND stage <> 'Won' THEN 'Won' ELSE stage END,
           converted_booking_id = CASE WHEN $11 THEN COALESCE(NULLIF(converted_booking_id, ''), $2) ELSE converted_booking_id END,
           updated_at = $12
       WHERE tenant_id = $1 AND deleted IS NOT TRUE AND (converted_booking_id = $2 OR id = $13)
       RETURNING id, lead_id`,
      [
        tenantId,
        bookingObj.bookingId,
        bookingObj.customerName,
        bookingObj.email,
        bookingObj.phone,
        bookingObj.trip,
        bookingObj.departure,
        Number(bookingObj.members || 1),
        syncTeamMember,
        bookingObj.teamMember || '',
        isWon,
        now,
        linkedLeadId || null,
      ]
    );
    matchedLeadRows = synced;
  }

  const chatName = (bookingObj.customerName || '').trim();
  const teamMember = (bookingObj.teamMember || '').trim();
  const syncTeamOnChat = isCreate ? Boolean(teamMember) : (updates.teamMember !== undefined);
  const linkedLeadUuid = matchedLeadRows[0]?.id || linkedLeadId || null;

  await query(
    `UPDATE whatsapp_chats
     SET customer_name = CASE
           WHEN $3 <> '' THEN ${isCreate ? "COALESCE(NULLIF(NULLIF(customer_name, ''), 'WhatsApp Contact'), $3)" : '$3'}
           ELSE customer_name
         END,
         assigned_to = CASE
           WHEN $4 THEN $5
           ELSE assigned_to
         END,
         lead_id = COALESCE(lead_id, $6),
         updated_at = now()
     WHERE tenant_id = $1 AND booking_id = $2`,
    [tenantId, bookingObj.id, chatName, syncTeamOnChat, teamMember, linkedLeadUuid]
  );

  const websocketService = require('./websocketService');
  websocketService.broadcastToTenant(tenantId, {
    type: 'WHATSAPP_CHATS_UPDATED',
    bookingId: bookingObj.id,
  });
  for (const l of matchedLeadRows || []) {
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_UPDATED',
      leadId: l.id,
      leadCode: l.lead_id,
    });
  }
}

async function createBooking(tenantId, data, createdBy) {
  if (data.phone !== undefined) {
    data = { ...data, phone: cleanPhoneValue(data.phone) };
  }
  const { totalAmount, remaining } = computeAmounts(data);
  const bookingId = `BK-${Date.now()}-${uuidv4().slice(0, 4).toUpperCase()}`;
  const now = new Date().toISOString();
  const paid = Number(data.paid || 0);
  // Also reached from lead conversion, which has no request validator.
  if (!Number.isFinite(paid) || paid < 0) {
    const err = new Error('Amount paid must be a number of 0 or more.');
    err.status = 400;
    throw err;
  }
  if (paid > totalAmount) {
    const err = new Error(`Amount paid (₹${paid.toLocaleString('en-IN')}) cannot exceed total booking amount (₹${totalAmount.toLocaleString('en-IN')}).`);
    err.status = 400;
    throw err;
  }
  const travelStatus = data.travelStatus || 'Confirming';
  const paymentStatus = data.paymentStatus || (remaining <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending');

  const hotelService = require('./hotelService');
  await hotelService.validateBookingHotels(tenantId, { ...data, travelStatus });
  if (data.batchId) {
    await assertDepartureFitsBatchWindow(tenantId, data.batchId, data.departure);
  }

  const customerId = await customerService.upsertFromContact(tenantId, {
    name: data.customerName, email: data.email, phone: data.phone,
  });

  const row = await bookingRepository.insertBooking(
    tenantId, bookingId, data, now, paid, totalAmount, remaining, travelStatus, paymentStatus, createdBy, customerId
  );

  const bookingObj = rowToBooking(row);

  // Best-effort: links this booking into any existing WhatsApp thread with
  // this phone number and syncs the linked Lead + chat owner/stage/details
  // so WhatsApp Live Chat never stays blank/New/Unassigned after Add Booking.
  try {
    await syncBookingWithLeadAndChat(tenantId, bookingObj, { isCreate: true });
  } catch (err) {
    logger.warn({ err, tenantId, bookingId }, 'Failed to link/sync booking with lead and WhatsApp chat');
  }

  // Log initial creation details in follow-up history
  await bookingRepository.insertFollowUp(
    tenantId,
    bookingId,
    `Lead created. Travel Status set to *${travelStatus}*, Payment Status set to *${paymentStatus}*.` + (data.notes ? `\nNote: ${data.notes}` : ''),
    'note',
    null,
    createdBy || 'System'
  );
  try {
    const hotelService = require('./hotelService');
    await hotelService.syncAllocationsFromBooking(tenantId, bookingObj, createdBy);
  } catch (allocErr) {
    logger.warn({ err: allocErr, bookingId: bookingObj.bookingId }, 'Failed to sync hotel room allocations on booking create');
  }
  if (bookingObj.travelStatus === 'Booked') {
    if (bookingObj.departure && bookingObj.departure.slice(0, 10) < istTodayStr()) {
      lastAutoCompletedIstDateByTenant.delete(tenantId);
    }
    await autoGenerateExpensesFromTemplate(tenantId, bookingObj, createdBy);
    if (data.sendConfirmation === true) {
      try {
        await sendBookingConfirmation(tenantId, bookingObj);
      } catch (err) {
        logger.error({ err, bookingId: bookingObj.bookingId }, '[Booking Confirmation] Unexpected failure on create');
      }
    }
  }
  return bookingObj;
}

async function updateBooking(tenantId, bookingId, updates, updatedByUser) {
  const existing = await getBookingById(tenantId, bookingId);
  if (!existing) {
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }

  if (updates.travelStatus && ['Completed'].includes(updates.travelStatus)) {
    if (existing.travelStatus !== 'Booked' && existing.travelStatus !== updates.travelStatus) {
      const err = new Error(`Cannot mark status as ${updates.travelStatus} unless the previous status was Booked.`);
      err.status = 400;
      throw err;
    }
  }

  // The refund amount is money that actually left the business, so it can
  // never exceed what the customer actually paid in - the UI enforces this
  // as a field max, which is only ever a hint, not a guarantee.
  if (updates.refundedAmount !== undefined) {
    const paidAmount = updates.paid !== undefined ? Number(updates.paid) : existing.paid;
    if (Number(updates.refundedAmount) > paidAmount) {
      const err = new Error(`Cannot refund more than the ₹${paidAmount} collected on this booking.`);
      err.status = 400;
      throw err;
    }
  }

  if (updates.phone !== undefined) {
    updates = { ...updates, phone: cleanPhoneValue(updates.phone) };
  }
  if (updates.bookingType !== undefined && updates.bookingType !== 'b2b') {
    updates = {
      ...updates,
      bookingType: 'own',
      b2bPartnerName: '',
      b2bPartnerPhone: '',
      guestCollectAmount: 0,
      guestCollectedAmount: 0,
    };
  }
  const merged = { ...existing, ...updates };
  if (merged.batchId && (updates.batchId !== undefined || updates.departure !== undefined)) {
    await assertDepartureFitsBatchWindow(tenantId, merged.batchId, merged.departure);
  }
  const { totalAmount, remaining } = computeAmounts(merged);
  if ((updates.members !== undefined || updates.pricePerPerson !== undefined) && Number(merged.paid || 0) > totalAmount) {
    const err = new Error(`Total booking amount (₹${totalAmount.toLocaleString('en-IN')}) cannot be less than already collected ₹${Number(merged.paid || 0).toLocaleString('en-IN')}.`);
    err.status = 400;
    throw err;
  }

  const hotelFieldsChanged = (
    updates.hotelsStay !== undefined ||
    updates.hotelId !== undefined ||
    updates.roomCategory !== undefined ||
    updates.roomUnit !== undefined ||
    updates.roomsCount !== undefined ||
    updates.hotelCheckIn !== undefined ||
    updates.hotelCheckOut !== undefined ||
    updates.hotelBookingStatus !== undefined ||
    (updates.travelStatus !== undefined && ['Cancelled', 'Refunded'].includes(existing.travelStatus))
  );
  if (hotelFieldsChanged) {
    const hotelService = require('./hotelService');
    await hotelService.validateBookingHotels(tenantId, merged, { excludeBookingId: existing.id });
  }

  const updatedAt = new Date().toISOString();

  const contactChanged = updates.phone !== undefined || updates.email !== undefined || updates.customerName !== undefined;
  const customerId = contactChanged
    ? await customerService.upsertFromContact(tenantId, { name: merged.customerName, email: merged.email, phone: merged.phone })
    : null;

  const row = await bookingRepository.updateBooking(
    tenantId, bookingId, merged, totalAmount, remaining, updatedAt, customerId
  );

  // Determine what changed to auto-log in history
  const statusChanged = updates.travelStatus && updates.travelStatus !== existing.travelStatus;
  const paymentChanged = updates.paymentStatus && updates.paymentStatus !== existing.paymentStatus;
  const notesChanged = updates.notes !== undefined && updates.notes !== existing.notes;
  const deletedChanged = updates.deleted !== undefined && updates.deleted !== existing.deleted;

  if (statusChanged || paymentChanged || notesChanged || deletedChanged) {
    let logMsg = '';
    let activityType = 'note';

    if (deletedChanged && updates.deleted) {
      logMsg += `Lead deleted/archived.\n`;
      let releasedLeads = [];
      try {
        const leadRepository = require('../repositories/leadRepository');
        releasedLeads = await leadRepository.releaseLeadsOfDeletedBooking(tenantId, existing.bookingId, updatedByUser);
      } catch (err) {
        logger.error({ err, bookingId: existing.bookingId }, 'Failed to release the lead of a deleted booking');
      }
      try {
        const { query } = require('../config/db');
        await query(
          `UPDATE whatsapp_chats SET booking_id = NULL, updated_at = now() WHERE tenant_id = $1 AND booking_id = $2`,
          [tenantId, existing.id]
        );
        const websocketService = require('./websocketService');
        websocketService.broadcastToTenant(tenantId, {
          type: 'WHATSAPP_CHATS_UPDATED',
          bookingId: existing.id,
        });
        for (const l of releasedLeads) {
          websocketService.broadcastToTenant(tenantId, { type: 'LEAD_UPDATED', leadId: l.id, leadCode: l.lead_id });
        }
      } catch (e) {}
    } else {
      if (statusChanged) {
        logMsg += `Travel Status changed from *${existing.travelStatus}* to *${updates.travelStatus}*.\n`;
        activityType = 'meeting'; // 'meeting' represents milestone changes
      }
      if (paymentChanged) {
        logMsg += `Payment Status changed from *${existing.paymentStatus}* to *${updates.paymentStatus}*.\n`;
      }
      if (notesChanged) {
        logMsg += `Note updated: ${updates.notes || '(cleared)'}\n`;
      }
    }

    if (logMsg.trim()) {
      await bookingRepository.insertFollowUp(
        tenantId,
        bookingId,
        logMsg.trim(),
        activityType,
        null,
        updatedByUser || 'System'
      );
    }
  }

  const updatedBooking = rowToBooking(row);
  try {
    const hotelService = require('./hotelService');
    await hotelService.syncAllocationsFromBooking(tenantId, updatedBooking, updatedByUser);
  } catch (allocErr) {
    logger.warn({ err: allocErr, bookingId: updatedBooking.bookingId }, 'Failed to sync hotel room allocations on booking update');
  }
  if (updatedBooking.travelStatus === 'Booked') {
    if (updatedBooking.departure && updatedBooking.departure.slice(0, 10) < istTodayStr()) {
      lastAutoCompletedIstDateByTenant.delete(tenantId);
    }
    await autoGenerateExpensesFromTemplate(tenantId, updatedBooking, updatedByUser);
  }
  // Keep linked leads and WhatsApp chat context in sync when booking details
  // change. Never for a deleted booking: that would tie its lead to it again.
  if (!updatedBooking.deleted && (
    updates.members !== undefined ||
    updates.departure !== undefined ||
    updates.trip !== undefined ||
    updates.customerName !== undefined ||
    updates.email !== undefined ||
    updates.phone !== undefined ||
    updates.teamMember !== undefined ||
    updates.travelStatus !== undefined ||
    updates.batchId !== undefined
  )) {
    try {
      await syncBookingWithLeadAndChat(tenantId, updatedBooking, {
        isCreate: false,
        linkedLeadId: row.lead_id || null,
        updates,
      });
    } catch (syncErr) {
      logger.warn({ err: syncErr, bookingId: updatedBooking.bookingId }, 'Failed to sync linked lead/chat on booking update');
    }
  }
  // Only on the transition into Booked when the agent explicitly opted in -
  // prevents accidental WhatsApp/email dispatches when saving manual deals.
  if (statusChanged && updatedBooking.travelStatus === 'Booked' && updates.sendConfirmation === true) {
    try {
      await sendBookingConfirmation(tenantId, updatedBooking);
    } catch (err) {
      logger.error({ err, bookingId: updatedBooking.bookingId }, '[Booking Confirmation] Unexpected failure on update');
    }
  }
  return updatedBooking;
}

async function softDeleteBooking(tenantId, bookingId, updatedByUser) {
  const existing = await getBookingById(tenantId, bookingId);
  const result = await updateBooking(tenantId, bookingId, { deleted: true }, updatedByUser);
  try {
    if (existing?.id) {
      const followUpRepository = require('../repositories/followUpRepository');
      await followUpRepository.cancelPendingFollowUpsForEntity(tenantId, { bookingUuid: existing.id });
    }
  } catch (e) {}
  return result;
}

async function dashboardStats(tenantId, teamMemberName = null) {
  await ensurePastBookingsCompleted(tenantId);
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const thirtyDaysAgoStr = thirtyDaysAgo.toISOString().slice(0, 10);
  const sixtyDaysAgo = new Date();
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
  const sixtyDaysAgoStr = sixtyDaysAgo.toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  // The headline numbers used to come from pulling every booking into Node
  // and summing/counting them in a loop - fine at a few hundred rows, a full
  // table scan into application memory on every dashboard load once a tenant
  // has thousands. Postgres does the same arithmetic in one pass instead.
  const [counts, leadConversion, recentBookingRows, upcomingBookingRows] = await Promise.all([
    bookingRepository.getDashboardCounts(tenantId, {
      teamMember: teamMemberName,
      today,
      thirtyDaysAgo: thirtyDaysAgoStr,
      sixtyDaysAgo: sixtyDaysAgoStr,
    }),
    leadRepository.getDashboardLeadConversion(tenantId, { teamMember: teamMemberName }),
    bookingRepository.listRecentBookings(tenantId, { teamMember: teamMemberName, limit: 10 }),
    bookingRepository.listUpcomingBookingCandidates(tenantId, { teamMember: teamMemberName, today, limit: 200 }),
  ]);

  const revenue30Days = Number(counts.revenue_30_days);
  const revenuePrev30Days = Number(counts.revenue_prev_30_days);
  const stats = {
    totalBookings: Number(counts.total_bookings),
    upcomingTrips: Number(counts.upcoming_trips),
    completedTrips: Number(counts.completed_trips),
    cancelledTrips: Number(counts.cancelled_trips),
    todaysBookings: Number(counts.todays_bookings),
    totalRevenue: Number(counts.total_revenue),
    revenue30Days,
    revenuePrev30Days,
    // null when there is nothing to compare against - "+100%" against zero
    // (what the card used to hardcode) says nothing true.
    revenue30DaysChangePct: revenuePrev30Days > 0
      ? Math.round(((revenue30Days - revenuePrev30Days) / revenuePrev30Days) * 100)
      : null,
    totalPaid: Number(counts.total_paid),
    pendingBalance: Number(counts.pending_balance || 0),
    unpaidBookingsCount: Number(counts.unpaid_bookings_count || 0),
    totalCost: Number(counts.total_cost),
    totalProfit: Number(counts.total_profit),
  };

  const recentBookings = recentBookingRows.map(rowToBooking);

  // Only candidates for the panel below (not-cancelled, today or later) -
  // not every booking the tenant has ever made. The batch-collapsing logic
  // still runs in JS since it needs tour_batches data this query doesn't have,
  // but it now runs over at most `limit` rows instead of the tenant's entire
  // history.
  const upcomingBookings = upcomingBookingRows.map(rowToBooking);

  // Bookings linked to a Group Tour batch collapse into a single "batch"
  // entry showing its total seat count, instead of one dashboard row per
  // traveler - individual (non-batch) bookings stay as their own rows.
  let upcomingDepartures;
  if (upcomingBookings.some((b) => b.batchId)) {
    const batches = (await batchRepository.listBatches(tenantId)).map(rowToBatch);
    const batchById = new Map(batches.map((b) => [b.id, b]));
    const batchFinancials = new Map();
    for (const b of upcomingBookings) {
      if (!b.batchId) continue;
      const acc = batchFinancials.get(b.batchId) || { totalAmount: 0, paid: 0, remaining: 0, unpaidBookingsCount: 0 };
      const rem = Math.max(0, Number(b.remaining ?? (Number(b.totalAmount || 0) - Number(b.paid || 0))));
      acc.totalAmount += Number(b.totalAmount || 0);
      acc.paid += Number(b.paid || 0);
      acc.remaining += rem;
      if (rem > 0) acc.unpaidBookingsCount += 1;
      batchFinancials.set(b.batchId, acc);
    }
    const seenBatchIds = new Set();
    const entries = [];

    for (const b of upcomingBookings) {
      const batch = b.batchId ? batchById.get(b.batchId) : null;
      if (!batch) {
        entries.push({ type: 'single', departure: b.departure, booking: b });
        continue;
      }
      if (seenBatchIds.has(batch.id)) continue;
      seenBatchIds.add(batch.id);
      const fin = batchFinancials.get(batch.id) || { totalAmount: 0, paid: 0, remaining: 0, unpaidBookingsCount: 0 };
      entries.push({
        type: 'batch',
        departure: batch.departureDate,
        batch: {
          batchId: batch.batchId,
          name: batch.name,
          tripName: batch.tripName,
          confirmedSeats: batch.confirmedSeats,
          totalCapacity: batch.totalCapacity,
          totalAmount: fin.totalAmount,
          paid: fin.paid,
          remaining: fin.remaining,
          unpaidBookingsCount: fin.unpaidBookingsCount,
        },
      });
    }

    upcomingDepartures = entries
      .sort((a, b) => a.departure.localeCompare(b.departure))
      .slice(0, 10);
  } else {
    upcomingDepartures = upcomingBookings
      .slice(0, 10)
      .map((b) => ({ type: 'single', departure: b.departure, booking: b }));
  }

  return { stats, recentBookings, upcomingDepartures, leadConversion };
}

async function listBookingsPaged(tenantId, params) {
  await ensurePastBookingsCompleted(tenantId);
  const result = await bookingRepository.listBookingsPaged({ ...params, tenantId });
  return {
    bookings: result.bookings.map(rowToBooking),
    totalCount: result.totalCount,
  };
}

async function listBookingsForExport(tenantId, params = {}) {
  await ensurePastBookingsCompleted(tenantId);
  const rows = await bookingRepository.listBookingsForExport({ ...params, tenantId });
  return rows.map(rowToBooking);
}

async function getFollowUps(tenantId, bookingIdText) {
  return bookingRepository.listFollowUps(tenantId, bookingIdText);
}

async function addFollowUp(tenantId, bookingIdText, { note, activityType, nextFollowUpDate, createdBy, markDone = false }) {
  return bookingRepository.insertFollowUp(tenantId, bookingIdText, note, activityType, nextFollowUpDate, createdBy, { markDone });
}

async function getPayments(tenantId, bookingIdText) {
  const rows = await bookingRepository.listPayments(tenantId, bookingIdText);
  return rows.map(rowToPayment);
}

async function addPayment(tenantId, bookingIdText, { amount, method, reference, paidOn, notes, createdBy }) {
  if (!(Number(amount) > 0)) {
    const err = new Error('Payment amount must be greater than zero.');
    err.status = 400;
    throw err;
  }
  const result = await bookingRepository.insertPayment(tenantId, bookingIdText, {
    amount: Number(amount),
    method,
    reference,
    paidOn: paidOn || new Date().toISOString().split('T')[0],
    notes,
    createdBy,
  });
  if (!result) {
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }
  return {
    payment: rowToPayment(result.payment),
    paid: result.paid,
    remaining: result.remaining,
    paymentStatus: result.paymentStatus,
  };
}

async function removePayment(tenantId, bookingIdText, paymentId) {
  const result = await bookingRepository.deletePayment(tenantId, bookingIdText, paymentId);
  if (!result) {
    const err = new Error('Payment not found.');
    err.status = 404;
    throw err;
  }
  return result;
}

async function getBookingBySourceQuotation(tenantId, quotationId) {
  const row = await bookingRepository.getBookingBySourceQuotation(tenantId, quotationId);
  return rowToBooking(row);
}

async function getActiveBookingsByCustomer(tenantId, customerId) {
  const rows = await bookingRepository.getActiveBookingsByCustomer(tenantId, customerId);
  return rows.map(rowToBooking);
}

function toDay(value) {
  return new Date(value).toISOString().slice(0, 10);
}

async function billingAnalytics(tenantId, teamMemberName = null, startDate = null, endDate = null) {
  let allBookings = await listBookings(tenantId, { includeDeleted: false });
  if (teamMemberName) {
    allBookings = allBookings.filter((b) => (b.teamMember || '') === teamMemberName);
  }
  // Bookings have no created_at column - booking_timestamp is the creation
  // time. Filtering on the non-existent createdAt made every date range
  // return nothing. Compared as YYYY-MM-DD strings, the same way the dashboard
  // counts do, so the end date is inclusive of the whole day.
  const startDay = startDate ? toDay(startDate) : null;
  const endDay = endDate ? toDay(endDate) : null;
  if (startDay || endDay) {
    allBookings = allBookings.filter((b) => {
      const day = (b.bookingTimestamp || '').slice(0, 10);
      if (!day) return false;
      if (startDay && day < startDay) return false;
      if (endDay && day > endDay) return false;
      return true;
    });
  }
  
  // 1. Fetch all expenses for calculations
  const expenses = await expenseRepository.listExpenseRowsByTenant(tenantId);

  // Group batch expenses
  const batchExpensesTotal = {};
  expenses.forEach(e => {
    if (e.link_type === 'batch' && e.batch_id) {
      batchExpensesTotal[e.batch_id] = (batchExpensesTotal[e.batch_id] || 0) + Number(e.amount);
    }
  });

  // Calculate travelers in each batch
  const batchTravelersCount = {};
  allBookings.forEach(b => {
    if (b.batchId && b.travelStatus !== 'Cancelled') {
      batchTravelersCount[b.batchId] = (batchTravelersCount[b.batchId] || 0) + (b.members || 0);
    }
  });

  // Group booking expenses (total + category breakdown for cost-source analytics)
  const directBookingExpenses = {};
  const directBookingBreakdown = {};
  expenses.forEach(e => {
    if (e.link_type === 'booking' && e.booking_id) {
      const amt = Number(e.amount || 0);
      directBookingExpenses[e.booking_id] = (directBookingExpenses[e.booking_id] || 0) + amt;
      if (!directBookingBreakdown[e.booking_id]) {
        directBookingBreakdown[e.booking_id] = { hotel: 0, flight: 0, transport: 0, other: 0 };
      }
      const cat = String(e.category || '').toLowerCase();
      if (cat.includes('hotel') || cat.includes('stay') || cat.includes('resort')) {
        directBookingBreakdown[e.booking_id].hotel += amt;
      } else if (cat.includes('flight') || cat.includes('air')) {
        directBookingBreakdown[e.booking_id].flight += amt;
      } else if (cat.includes('transport') || cat.includes('cab') || cat.includes('bus') || cat.includes('taxi')) {
        directBookingBreakdown[e.booking_id].transport += amt;
      } else {
        directBookingBreakdown[e.booking_id].other += amt;
      }
    }
  });

  // Also get leads to count leads worked on per team member
  const leadCountRows = await leadRepository.countLeadsByAssignee(tenantId, { startDate, endDate });

  const teamLeads = {};
  for (const row of leadCountRows) {
    if (row.assigned_to) {
      teamLeads[row.assigned_to] = Number(row.lead_count);
    }
  }

  const tripStats = {};
  const monthlyStats = {};
  const teamStats = {};

  for (const b of allBookings) {
    // Only count confirmed/completed bookings for revenue
    if (b.travelStatus === 'Cancelled') {
      continue;
    }

    const revenue = b.totalAmount || 0;
    
    // Calculate dynamic vendor cost from expenses ledger
    let vendorCost = directBookingExpenses[b.id] || 0;
    if (vendorCost === 0) {
      vendorCost = Number(b.vendorHotelCost || 0) + Number(b.vendorFlightCost || 0) + Number(b.vendorTransportCost || 0) + Number(b.vendorOtherCost || 0);
    }
    if (b.batchId && batchExpensesTotal[b.batchId]) {
      const totalTravelers = batchTravelersCount[b.batchId] || 0;
      if (totalTravelers > 0) {
        const costPerTraveler = batchExpensesTotal[b.batchId] / totalTravelers;
        vendorCost += costPerTraveler * (b.members || 0);
      }
    }

    const profit = revenue - vendorCost;
    
    // Trip Wise
    const trip = b.trip || 'Uncategorized';
    if (!tripStats[trip]) tripStats[trip] = { trip, count: 0, members: 0, revenue: 0, vendorCost: 0, profit: 0 };
    tripStats[trip].count++;
    tripStats[trip].members += b.members;
    tripStats[trip].revenue += revenue;
    tripStats[trip].vendorCost += vendorCost;
    tripStats[trip].profit += profit;

    // Month Wise (By departure)
    const month = (b.departure || '').substring(0, 7) || 'Unknown';
    if (!monthlyStats[month]) monthlyStats[month] = { month, count: 0, revenue: 0, vendorCost: 0, profit: 0 };
    monthlyStats[month].count++;
    monthlyStats[month].revenue += revenue;
    monthlyStats[month].vendorCost += vendorCost;
    monthlyStats[month].profit += profit;

    // Team Wise
    const teamMember = b.teamMember || 'Unassigned';
    if (!teamStats[teamMember]) teamStats[teamMember] = { teamMember, leads: 0, bookingsClosed: 0, revenue: 0, profit: 0 };
    if (b.travelStatus === 'Booked' || b.travelStatus === 'Completed') {
      teamStats[teamMember].bookingsClosed++;
    }
    teamStats[teamMember].revenue += revenue;
    teamStats[teamMember].profit += profit;
  }

  // Merge leads count into teamStats
  for (const member of Object.keys(teamLeads)) {
    if (!teamStats[member]) {
      teamStats[member] = { teamMember: member, leads: 0, bookingsClosed: 0, revenue: 0, profit: 0 };
    }
    teamStats[member].leads = teamLeads[member];
  }

  const rawBookings = allBookings
    .filter(b => b.travelStatus !== 'Cancelled')
    .map(b => {
      const hasDirect = (directBookingExpenses[b.id] || 0) > 0;
      const bd = directBookingBreakdown[b.id];
      let vendorHotelCost = hasDirect ? Number(bd?.hotel || 0) : Number(b.vendorHotelCost || 0);
      let vendorFlightCost = hasDirect ? Number(bd?.flight || 0) : Number(b.vendorFlightCost || 0);
      let vendorTransportCost = hasDirect ? Number(bd?.transport || 0) : Number(b.vendorTransportCost || 0);
      let vendorOtherCost = hasDirect ? Number(bd?.other || 0) : Number(b.vendorOtherCost || 0);
      if (b.batchId && batchExpensesTotal[b.batchId]) {
        const totalTravelers = batchTravelersCount[b.batchId] || 0;
        if (totalTravelers > 0) {
          const costPerTraveler = batchExpensesTotal[b.batchId] / totalTravelers;
          vendorOtherCost += costPerTraveler * (b.members || 0);
        }
      }
      const vendorCost = vendorHotelCost + vendorFlightCost + vendorTransportCost + vendorOtherCost;
      return {
        bookingId: b.bookingId,
        // The page's Team Member filter matches on this - it was missing, so
        // picking any member (or a team member viewing their own) showed zero.
        teamMember: b.teamMember || '',
        bookedOn: (b.bookingTimestamp || '').slice(0, 10),
        trip: b.trip,
        departure: b.departure,
        members: b.members,
        totalAmount: Number(b.totalAmount || 0),
        paid: Number(b.paid || 0),
        remaining: Number(b.remaining || 0),
        vendorHotelCost,
        vendorFlightCost,
        vendorTransportCost,
        vendorOtherCost,
        vendorCost: Number(vendorCost),
        netProfit: Number(b.totalAmount || 0) - vendorCost,
        travelStatus: b.travelStatus
      };
    });

  return {
    tripWise: Object.values(tripStats).sort((a, b) => b.revenue - a.revenue),
    monthWise: Object.values(monthlyStats).sort((a, b) => a.month.localeCompare(b.month)),
    teamWise: Object.values(teamStats).sort((a, b) => b.revenue - a.revenue),
    bookings: rawBookings,
  };
}

async function autoGenerateExpensesFromTemplate(tenantId, booking, createdBy) {
  try {
    // Scoped to this one booking - this runs on every create/update that
    // lands as 'Booked', and listExpenses() would pull and JOIN the tenant's
    // entire expense ledger just to find the handful of rows that matter here.
    const bookingExpenses = await expenseRepository.listExpensesByBookingId(tenantId, booking.id);
    const hasManualExpenses = bookingExpenses.some((e) => e.vendor_name !== 'Default Template Vendor');
    
    // Protect manual custom expenses
    if (hasManualExpenses) return;

    // Delete existing template auto-generated expenses to support updates (pax changes, etc.)
    for (const e of bookingExpenses) {
      if (e.vendor_name === 'Default Template Vendor') {
        await expenseRepository.deleteExpense(tenantId, e.id);
      }
    }

    let template = null;
    if (booking.costTemplateId) {
      template = await expenseRepository.getTemplateById(tenantId, booking.costTemplateId);
    }
    if (!template && booking.trip) {
      template = await expenseRepository.getPreferredTemplateByTripName(tenantId, booking.trip);
    }
    if (!template) return;

    const pax = Number(booking.members || 1);
    const categories = [
      { name: 'Hotel', field: 'hotel_cost_per_pax', title: 'Hotel Cost (Template)' },
      { name: 'Flight', field: 'flight_cost_per_pax', title: 'Flight Cost (Template)' },
      { name: 'Transport', field: 'transport_cost_per_pax', title: 'Transport Cost (Template)' },
      { name: 'Other', field: 'other_cost_per_pax', title: 'Other Cost (Template)' }
    ];

    for (const cat of categories) {
      const perPaxAmount = Number(template[cat.field] || 0);
      if (perPaxAmount > 0) {
        await expenseRepository.createExpense(tenantId, {
          title: `${cat.title} - ${booking.trip}`,
          amount: perPaxAmount * pax,
          category: cat.name,
          link_type: 'booking',
          booking_id: booking.id,
          batch_id: null,
          vendor_name: 'Default Template Vendor',
          status: 'Pending',
          created_by: createdBy || 'System Automation'
        });
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[bookingService] Error auto-generating template expenses:', err.message);
  }
}

/**
 * Fires once a booking first reaches 'Booked' - on direct creation as Booked,
 * or on an update that transitions it there. Never called merely because a
 * booking happens to already be Booked, so editing an already-confirmed trip
 * doesn't re-send a confirmation. Both channels are attempted independently
 * and a failure on one (or both) never bubbles up to the caller - the booking
 * itself already succeeded either way.
 */
async function sendBookingConfirmation(tenantId, booking, { userId = null } = {}) {
  if (booking?.bookingType === 'b2b') {
    return { emailSent: false, emailError: null, whatsappSent: false, whatsappError: null, skipped: true };
  }
  const settings = await settingsService.getSettings(tenantId);
  const companyName = settings.companyName || 'EzzySync';
  const result = { emailSent: false, emailError: null, whatsappSent: false, whatsappError: null };

  if (booking.phone) {
    try {
      const chat = await whatsappSendService().findOrStartChat(tenantId, {
        phone: booking.phone,
        customerName: booking.customerName,
      });
      const messageText = `Hello *${booking.customerName}*! ✅\n\nYour booking for *${booking.trip}* is confirmed!\n\n📅 Departure: ${booking.departure || 'To be confirmed'}\n👥 Travelers: ${booking.members}\n💰 Total: ₹${booking.totalAmount}\n💳 Paid: ₹${booking.paid}\n\nWe're excited to have you travel with us — reach out here anytime.\n\n— ${companyName}`;
      await whatsappSendService().sendText(tenantId, { chat, userId, messageText });
      result.whatsappSent = true;
    } catch (err) {
      result.whatsappError = err.code === 'WHATSAPP_WINDOW_CLOSED'
        ? 'This customer has not messaged on WhatsApp in the last 24 hours, so Meta blocked the confirmation.'
        : err.message;
      logger.warn({ err, bookingId: booking.bookingId }, '[Booking Confirmation] Could not send via WhatsApp');
    }
  }

  if (booking.email) {
    const html = `
      <p>Hello ${booking.customerName},</p>
      <p>Your booking for <strong>${booking.trip}</strong> is confirmed!</p>
      <ul>
        <li>Departure: ${booking.departure || 'To be confirmed'}</li>
        <li>Travelers: ${booking.members}</li>
        <li>Total Amount: ₹${booking.totalAmount}</li>
        <li>Paid: ₹${booking.paid}</li>
      </ul>
      <p>We're excited to have you travel with us!</p>
    `;
    try {
      await emailService.sendMail({
        tenantId,
        to: booking.email,
        subject: `Booking Confirmed — ${booking.trip}`,
        html,
      });
      result.emailSent = true;
    } catch (err) {
      result.emailError = err.message;
      logger.warn({ err, bookingId: booking.bookingId }, '[Booking Confirmation] Could not send email');
    }
  }

  return result;
}

async function fetchHotelsForBooking(tenantId, booking) {
  const hotelIds = new Set();
  if (booking.hotelId) hotelIds.add(booking.hotelId);
  if (Array.isArray(booking.hotelsStay)) {
    booking.hotelsStay.forEach((h) => {
      if (h.hotelId) hotelIds.add(h.hotelId);
    });
  }

  const hotelsMap = {};
  if (hotelIds.size > 0) {
    const idsArray = Array.from(hotelIds);
    const placeholders = idsArray.map((_, i) => `$${i + 2}`).join(',');
    const hotelRes = await query(`SELECT * FROM hotels WHERE tenant_id = $1 AND id IN (${placeholders})`, [tenantId, ...idsArray]);
    hotelRes.rows.forEach((h) => {
      hotelsMap[h.id] = h;
    });
  }
  return hotelsMap;
}

async function generateVoucherPdf(tenantId, bookingId, type = 'hotel') {
  const booking = await getBookingById(tenantId, bookingId);
  if (!booking) {
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }

  const hotelsMap = await fetchHotelsForBooking(tenantId, booking);
  const primaryHotel = hotelsMap[booking.hotelId] || Object.values(hotelsMap)[0] || null;
  const settings = await settingsService.getSettings(tenantId);
  const buffer = await voucherPdfService.generateVoucherPDF({
    booking,
    hotel: primaryHotel,
    hotelsMap,
    settings,
    type,
  });

  const isHotel = type === 'hotel';
  const prefix = isHotel ? 'Hotel-Voucher' : 'Cab-Voucher';
  const filename = `${prefix}-${booking.bookingId}.pdf`;

  return { buffer, filename, booking };
}

async function sendVoucherToWhatsApp(tenantId, bookingId, { type = 'hotel', customNotes = '', userId = null } = {}) {
  const booking = await getBookingById(tenantId, bookingId);
  if (!booking) {
    const err = new Error('Booking not found.');
    err.status = 404;
    throw err;
  }

  const hotelsMap = await fetchHotelsForBooking(tenantId, booking);
  const primaryHotel = hotelsMap[booking.hotelId] || Object.values(hotelsMap)[0] || null;
  const settings = await settingsService.getSettings(tenantId);
  const pdfBuffer = await voucherPdfService.generateVoucherPDF({
    booking,
    hotel: primaryHotel,
    hotelsMap,
    settings,
    type,
  });

  const isHotel = type === 'hotel';
  const prefix = isHotel ? 'Hotel-Voucher' : 'Cab-Voucher';
  const fileName = `${prefix}-${booking.bookingId}.pdf`;
  const folder = `vouchers/${tenantId}/${isHotel ? 'hotels' : 'transports'}`;

  // Stored once, privately - it carries the customer's name, trip and driver
  // phone numbers. The send below reuses this file instead of uploading again.
  const storedRef = await r2Service.uploadPrivateFile(pdfBuffer, fileName, 'application/pdf', folder);

  // Opens the chat on whichever connection can deliver, with the number in
  // WhatsApp form (bookings usually hold a bare 10-digit number).
  const chat = await whatsappSendService().findOrStartChat(tenantId, {
    phone: booking.phone,
    customerName: booking.customerName,
  });

  let multiSummary = '';
  if (isHotel) {
    const stays = Array.isArray(booking.hotelsStay) && booking.hotelsStay.length > 0 ? booking.hotelsStay : [];
    if (stays.length > 1) {
      multiSummary = '\n\n🏨 *Confirmed Accommodation Stays:*\n' + stays.map((h, idx) => {
        const name = hotelsMap[h.hotelId]?.name || `Property #${idx + 1}`;
        const conf = h.hotelConfirmationNo ? ` (Ref: ${h.hotelConfirmationNo})` : '';
        return `${idx + 1}. *${name}*${conf}`;
      }).join('\n');
    }
  } else {
    const cabs = Array.isArray(booking.transports) && booking.transports.length > 0 ? booking.transports : [];
    if (cabs.length > 1) {
      multiSummary = '\n\n🚗 *Assigned Cabs & Chauffeurs:*\n' + cabs.map((t, idx) => {
        const v = t.vehicleType || 'Cab';
        const no = t.vehicleNumber ? ` (${t.vehicleNumber})` : '';
        const d = t.driverName ? ` - ${t.driverName}` : '';
        const p = t.driverPhone ? ` (+${t.driverPhone.replace(/[^0-9]/g, '')})` : '';
        return `${idx + 1}. *${v}*${no}${d}${p}`;
      }).join('\n');
    }
  }

  const voucherText = isHotel
    ? `Hello *${booking.customerName}*! 🏨\n\nYour confirmed *Hotel Reservation Voucher* for *${booking.trip}* is ready! Please find the official voucher PDF attached.${multiSummary}\n\n${customNotes ? `${customNotes}\n\n` : ''}Wish you a wonderful stay! ✈️\n— ${settings.companyName || 'EzzySync'}`
    : `Hello *${booking.customerName}*! 🚗\n\nYour *Transport & Chauffeur Voucher* for *${booking.trip}* is ready! Please find the vehicle & pickup details attached in the PDF.${multiSummary}\n\n${customNotes ? `${customNotes}\n\n` : ''}Have a safe and happy journey! 🌟\n— ${settings.companyName || 'EzzySync'}`;

  let whatsappResult = null;
  let sentToWhatsApp = false;
  let whatsappError = null;
  try {
    whatsappResult = await whatsappSendService().sendText(tenantId, {
      chat,
      userId,
      messageText: voucherText,
      mediaBuffer: pdfBuffer,
      fileName,
      mimeType: 'application/pdf',
      storedMediaRef: storedRef,
    });
    sentToWhatsApp = true;
  } catch (err) {
    // The generic window message says "pick a template below", which means
    // nothing on the booking screen.
    whatsappError = err.code === 'WHATSAPP_WINDOW_CLOSED'
      ? 'This customer has not messaged you on WhatsApp in the last 24 hours, so Meta blocks ' +
        'attachments. Open their chat, send a template to restart the conversation, and send ' +
        'the voucher again once they reply. Download the PDF to share it another way meanwhile.'
      : err.message;
    logger.warn({ err, tenantId, bookingId }, 'Voucher PDF generated but could not send via WhatsApp');
  }

  return {
    success: true,
    pdfUrl: r2Service.resolveMediaUrl(storedRef),
    fileName,
    sentToWhatsApp,
    whatsappError,
    voucherType: type,
    whatsappResult,
  };
}

module.exports = {
  listBookings,
  getBookingById,
  createBooking,
  updateBooking,
  softDeleteBooking,
  dashboardStats,
  computeAmounts,
  listBookingsPaged,
  listBookingsForExport,
  getFollowUps,
  addFollowUp,
  getPayments,
  addPayment,
  removePayment,
  getBookingBySourceQuotation,
  getActiveBookingsByCustomer,
  billingAnalytics,
  generateVoucherPdf,
  sendVoucherToWhatsApp,
  autoCompletePastBookings,
};
