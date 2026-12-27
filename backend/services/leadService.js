const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/db');
const leadRepository = require('../repositories/leadRepository');
const bookingRepository = require('../repositories/bookingRepository');
const customerService = require('./customerService');
const bookingService = require('./bookingService');
const { MAX_AUTOFILLS_PER_LEAD } = require('../config/planCatalog');
const { rowToLead } = require('../models/leadSchema');
const { findLeadUpdateProblem } = require('../validators/leadValidators');
const { cleanPhoneValue, canonicalPhone } = require('../utils/sqlSearch');

function normalizePhone(phone = '') {
  return canonicalPhone(phone);
}

/**
 * A follow-up date from the client, as something Postgres will store and we
 * can read back. Postgres takes far more than dates here - 'infinity',
 * 'epoch', 'now' - and 'infinity' comes back as a value that crashes every
 * read of the row, so only real, finite dates get through.
 */
function parseOptionalDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const d = typeof value === 'string' || value instanceof Date ? new Date(value) : new Date(NaN);
  if (!Number.isFinite(d.getTime())) {
    const err = new Error(`${label} must be a valid date.`);
    err.status = 400;
    throw err;
  }
  return d.toISOString();
}

async function getLeadById(tenantId, leadId) {
  const row = await leadRepository.getLeadById(tenantId, leadId);
  return rowToLead(row);
}

async function assertLeadDateFitsBatchWindow(tenantId, batchUuid, departureStr) {
  if (!batchUuid) return;
  const dep = String(departureStr || '').slice(0, 10);
  if (!dep) return;
  const { rows } = await query(
    `SELECT id, departure_date, boarding_end_date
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

async function createLead(tenantId, data, createdBy) {
  const leadId = `LD-${Date.now()}-${uuidv4().slice(0, 4).toUpperCase()}`;
  const now = new Date().toISOString();

  if (data.batchId && data.departureDate) {
    await assertLeadDateFitsBatchWindow(tenantId, data.batchId, data.departureDate);
  }

  const customerName = data.customerName || 'New Inquiry';
  const cleanedPhone = data.phone !== undefined ? cleanPhoneValue(data.phone) : data.phone;
  data = { ...data, phone: cleanedPhone, nextFollowUpDate: parseOptionalDate(data.nextFollowUpDate, 'Next follow-up date') };

  // The form has always shown an "Active Enquiry Found" choice for this, but
  // nothing ever raised it, so the same customer piled up as parallel leads.
  if (data.phone && !data.bypassDuplicateCheck) {
    const existing = await leadRepository.findActiveByPhone(tenantId, data.phone);
    if (existing) {
      const err = new Error('An active enquiry already exists for this contact.');
      err.status = 409;
      err.details = {
        existingLead: {
          leadId: existing.lead_id,
          customerName: existing.customer_name,
          interest: existing.interest,
          stage: existing.stage,
        },
      };
      throw err;
    }
  }
  const customerId = await customerService.upsertFromContact(tenantId, {
    name: customerName, email: data.email, phone: data.phone,
  });

  const row = await leadRepository.insertLead(tenantId, leadId, { ...data, customerName }, now, createdBy, customerId);

  await leadRepository.insertFollowUp(
    tenantId, leadId,
    `Lead created via ${data.source || 'Manual'}.` + (data.notes ? `\nNote: ${data.notes}` : ''),
    'note', null, createdBy || 'System'
  );

  if (!row.assigned_to) {
    const leadTransferService = require('./leadTransferService');
    leadTransferService.broadcastPoolUpdated(tenantId).catch(() => {});
  }

  return rowToLead(row);
}

/**
 * Imports a batch of leads (from a parsed CSV), applying the same
 * phone-based dedup rule the WhatsApp auto-capture path uses: a row whose
 * phone already belongs to a lead or a booking is skipped, never turned into
 * a second record. Rows are processed one at a time rather than in bulk SQL
 * so each one gets the same validation and side effects (customer upsert,
 * follow-up log, pool notification) a normal single create would.
 *
 * Returns a summary rather than throwing on a bad row, so one malformed line
 * in a hundred-row file doesn't fail the whole import.
 */
async function bulkImportLeads(tenantId, rows, createdBy) {
  const result = { created: 0, skipped: 0, failed: 0, errors: [] };

  for (const [index, row] of rows.entries()) {
    const phone = normalizePhone(row.phone);
    if (!phone) {
      result.failed += 1;
      result.errors.push({ row: index + 1, reason: 'Missing or invalid phone number.' });
      continue;
    }

    try {
      const [leadExists, bookingExists] = await Promise.all([
        leadRepository.existsByPhone(tenantId, phone),
        bookingRepository.existsByPhone(tenantId, phone),
      ]);
      if (leadExists || bookingExists) {
        result.skipped += 1;
        continue;
      }

      await createLead(tenantId, {
        customerName: row.customerName || row.name || 'New Inquiry',
        phone,
        email: row.email || '',
        interest: row.interest || row.trip || '',
        source: 'Manual',
        stage: 'New',
        notes: 'Imported from bulk CSV upload.',
        bypassDuplicateCheck: true,
      }, createdBy);
      result.created += 1;
    } catch (err) {
      result.failed += 1;
      result.errors.push({ row: index + 1, reason: err.message });
    }
  }

  return result;
}

async function updateLead(tenantId, leadId, updates, updatedByUser, { validate = false } = {}) {
  const existing = await getLeadById(tenantId, leadId);
  if (!existing) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }

  // What a person typed is checked; the app's own updates are not.
  const problem = validate ? findLeadUpdateProblem(existing, updates) : null;
  if (problem) {
    const err = new Error(problem);
    err.status = 400;
    throw err;
  }

  if (updates.phone !== undefined) {
    updates = { ...updates, phone: cleanPhoneValue(updates.phone) };
  }
  if (updates.nextFollowUpDate !== undefined) {
    updates = { ...updates, nextFollowUpDate: parseOptionalDate(updates.nextFollowUpDate, 'Next follow-up date') };
  }
  if (updates.batchId !== undefined) {
    updates = { ...updates, batchId: updates.batchId ? String(updates.batchId).trim() : null };
  }
  const merged = { ...existing, ...updates };
  if (merged.batchId && merged.departureDate && (updates.batchId !== undefined || updates.departureDate !== undefined)) {
    await assertLeadDateFitsBatchWindow(tenantId, merged.batchId, merged.departureDate);
  }
  const updatedAt = new Date().toISOString();

  let linkedBookingSnapshot = null;
  if (
    existing.convertedBookingId &&
    !updates.deleted &&
    (
      updates.customerName !== undefined ||
      updates.email !== undefined ||
      updates.phone !== undefined ||
      updates.interest !== undefined ||
      updates.departureDate !== undefined ||
      updates.travelers !== undefined
    )
  ) {
    const { rows: bkRows } = await query(
      `SELECT booking_id, members, price_per_person, paid FROM bookings
       WHERE tenant_id = $1 AND booking_id = $2 AND deleted IS NOT TRUE
       LIMIT 1`,
      [tenantId, existing.convertedBookingId]
    );
    linkedBookingSnapshot = bkRows[0] || null;
    if (linkedBookingSnapshot && updates.travelers !== undefined) {
      const nextMembers = merged.travelers ? Math.max(1, Number(merged.travelers)) : Number(linkedBookingSnapshot.members || 1);
      const nextTotal = nextMembers * Number(linkedBookingSnapshot.price_per_person || 0);
      const paid = Number(linkedBookingSnapshot.paid || 0);
      if (paid > nextTotal) {
        const err = new Error(`Cannot reduce travelers to ${nextMembers}: booking total (₹${nextTotal.toLocaleString('en-IN')}) would be less than already paid ₹${paid.toLocaleString('en-IN')}.`);
        err.status = 400;
        throw err;
      }
    }
  }

  const contactChanged = updates.phone !== undefined || updates.email !== undefined || updates.customerName !== undefined;
  const customerId = contactChanged
    ? await customerService.upsertFromContact(tenantId, { name: merged.customerName, email: merged.email, phone: merged.phone })
    : null;

  const row = await leadRepository.updateLead(tenantId, leadId, merged, updatedAt, customerId);

  // Two-way sync: if this lead is already linked to a booking and core details
  // changed from the Leads screen or WhatsApp drawer, mirror them to the booking.
  if (linkedBookingSnapshot) {
    try {
      const bk = linkedBookingSnapshot;
      const nextMembers = merged.travelers ? Math.max(1, Number(merged.travelers)) : Number(bk.members || 1);
      const pricePerPerson = Number(bk.price_per_person || 0);
      const paid = Number(bk.paid || 0);
      const nextTotal = nextMembers * pricePerPerson;
      const nextRemaining = Math.max(nextTotal - paid, 0);
      const nextPaymentStatus = nextRemaining <= 0 && nextTotal > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
      await query(
        `UPDATE bookings
         SET customer_name = $3,
             email = $4,
             phone = $5,
             trip = $6,
             departure = $7,
             members = $8,
             total_amount = $9,
             remaining = $10,
             payment_status = $11,
             updated_at = $12
         WHERE tenant_id = $1 AND booking_id = $2 AND deleted IS NOT TRUE`,
        [
          tenantId,
          bk.booking_id,
          merged.customerName,
          merged.email || '',
          merged.phone,
          merged.interest || '',
          merged.departureDate || '',
          nextMembers,
          nextTotal,
          nextRemaining,
          nextPaymentStatus,
          updatedAt,
        ]
      );
      const websocketService = require('./websocketService');
      websocketService.broadcastToTenant(tenantId, {
        type: 'BOOKING_UPDATED',
        bookingId: bk.booking_id,
      });
    } catch (syncErr) {}
  }

  // Keep linked WhatsApp chats in sync whenever lead name, assignee, or
  // trip/stage details change from any page.
  if (existing.id) {
    try {
      const websocketService = require('./websocketService');
      if (updates.customerName !== undefined && updates.customerName.trim() && updates.customerName.trim() !== existing.customerName) {
        await query(
          `UPDATE whatsapp_chats SET customer_name = $1, updated_at = now() WHERE tenant_id = $2 AND lead_id = $3`,
          [updates.customerName.trim(), tenantId, existing.id]
        );
      }
      if (updates.assignedTo !== undefined && updates.assignedTo !== existing.assignedTo) {
        await query(
          `UPDATE whatsapp_chats SET assigned_to = $1, updated_at = now() WHERE tenant_id = $2 AND lead_id = $3`,
          [updates.assignedTo || null, tenantId, existing.id]
        );
        websocketService.broadcastToTenant(tenantId, {
          type: 'WHATSAPP_CHAT_ASSIGNED',
          leadId: existing.id,
          leadCode: leadId,
          customerName: merged.customerName,
          assignedTo: updates.assignedTo,
          previousAssignee: existing.assignedTo,
        });
      }
      websocketService.broadcastToTenant(tenantId, {
        type: 'WHATSAPP_CHATS_UPDATED',
        leadId: existing.id,
        leadCode: leadId,
      });
      websocketService.broadcastToTenant(tenantId, {
        type: 'LEAD_UPDATED',
        leadId: existing.id,
        leadCode: leadId,
      });
    } catch (e) {}
  }

  const stageChanged = updates.stage && updates.stage !== existing.stage;
  if (stageChanged) {
    await leadRepository.insertFollowUp(
      tenantId, leadId,
      `Stage changed from *${existing.stage}* to *${updates.stage}*.`,
      'meeting', null, updatedByUser || 'System'
    );
  }

  try {
    if (!updates.deleted && existing.id) {
      const assignedChanged = updates.assignedTo !== undefined && updates.assignedTo !== existing.assignedTo;
      const movedToClosedStage = stageChanged && ['Won', 'Lost'].includes(updates.stage);
      if (assignedChanged) {
        const leadTransferService = require('./leadTransferService');
        const resolved = await leadTransferService.resolvePendingOnLeadStateChange(tenantId, existing.id, leadId, {
          status: 'overridden',
          actorName: updatedByUser || 'Admin',
          note: `Reassigned directly to *${updates.assignedTo || 'Unassigned'}* by *${updatedByUser || 'Admin'}* — pending transfer cleared.`,
        });
        if (!resolved) {
          await leadTransferService.broadcastPoolUpdated(tenantId);
        }
      } else if (movedToClosedStage) {
        const leadTransferService = require('./leadTransferService');
        await leadTransferService.resolvePendingOnLeadStateChange(tenantId, existing.id, leadId, {
          status: 'cancelled',
          actorName: updatedByUser || 'System',
          note: `Pending transfer closed automatically because stage changed to *${updates.stage}*.`,
        });
      }
    }
  } catch (e) {}

  return rowToLead(row);
}

async function updateStage(tenantId, leadId, stage, updatedByUser) {
  return updateLead(tenantId, leadId, { stage }, updatedByUser, { validate: true });
}

async function softDeleteLead(tenantId, leadId, updatedByUser) {
  const existing = await getLeadById(tenantId, leadId);
  const result = await updateLead(tenantId, leadId, { deleted: true }, updatedByUser);
  try {
    if (existing?.id) {
      const followUpRepository = require('../repositories/followUpRepository');
      await followUpRepository.cancelPendingFollowUpsForEntity(tenantId, { leadUuid: existing.id });
      const leadTransferService = require('./leadTransferService');
      const resolvedTransfer = await leadTransferService.resolvePendingOnLeadStateChange(tenantId, existing.id, leadId, {
        status: 'cancelled',
        actorName: updatedByUser || 'System',
      });
      if (!resolvedTransfer && !existing.assignedTo) {
        await leadTransferService.broadcastPoolUpdated(tenantId);
      }
      await query(
        `UPDATE whatsapp_chats SET lead_id = NULL, updated_at = now() WHERE tenant_id = $1 AND lead_id = $2`,
        [tenantId, existing.id]
      );
      const websocketService = require('./websocketService');
      websocketService.broadcastToTenant(tenantId, {
        type: 'WHATSAPP_CHATS_UPDATED',
      });
    }
  } catch (e) {}
  return result;
}

async function markAsNotALead(tenantId, leadId, markedBy = '') {
  const existingRow = await leadRepository.getLeadById(tenantId, leadId);
  if (!existingRow) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }
  if (existingRow.converted_booking_id) {
    const err = new Error('This lead is already converted to a Booking and cannot be marked as Not a Lead.');
    err.status = 400;
    throw err;
  }

  const updated = await leadRepository.markLeadNotALead(tenantId, existingRow, markedBy);

  try {
    const followUpRepository = require('../repositories/followUpRepository');
    await followUpRepository.cancelPendingFollowUpsForEntity(tenantId, { leadUuid: existingRow.id });
    const leadTransferService = require('./leadTransferService');
    const resolvedTransfer = await leadTransferService.resolvePendingOnLeadStateChange(tenantId, existingRow.id, existingRow.lead_id, {
      status: 'cancelled',
      actorName: markedBy || 'System',
    });
    if (!resolvedTransfer && !existingRow.assigned_to) {
      await leadTransferService.broadcastPoolUpdated(tenantId);
    }
    const hotelRepository = require('../repositories/hotelRepository');
    await hotelRepository.deleteLeadHoldAllocations(tenantId, existingRow.id).catch(() => {});

    // Keep the WhatsApp conversation intact, just unlink the lead and pause AI autopilot
    const digits = String(existingRow.phone || '').replace(/\D/g, '');
    const phoneKey = digits.length >= 10 ? digits.slice(-10) : digits;
    await query(
      `UPDATE whatsapp_chats
          SET lead_id = NULL, ai_enabled = FALSE, needs_human = FALSE, updated_at = now()
        WHERE tenant_id = $1 AND (lead_id = $2 OR ($3 <> '' AND phone_key = $3))`,
      [tenantId, existingRow.id, phoneKey]
    );

    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, { type: 'WHATSAPP_CHATS_UPDATED' });
    websocketService.broadcastToTenant(tenantId, { type: 'LEAD_UPDATED', leadId: existingRow.id, leadCode: existingRow.lead_id });
  } catch (e) {}

  return rowToLead(updated);
}

async function listNotALeads(tenantId) {
  const rows = await leadRepository.listNotALeads(tenantId);
  return rows.map((r) => ({
    ...rowToLead(r),
    notALeadAt: r.not_a_lead_at || null,
    markedBy: r.marked_by || '',
  }));
}

async function restoreFromNotALead(tenantId, leadId) {
  const restored = await leadRepository.restoreNotALead(tenantId, leadId);
  if (!restored) {
    const err = new Error('Marked lead not found.');
    err.status = 404;
    throw err;
  }
  await leadRepository.recomputeAllPriorities().catch(() => {});
  try {
    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, { type: 'WHATSAPP_CHATS_UPDATED' });
    websocketService.broadcastToTenant(tenantId, { type: 'LEAD_UPDATED', leadId: restored.id, leadCode: restored.lead_id });
  } catch {}
  return rowToLead(restored);
}

async function listLeadsPaged(tenantId, params) {
  const result = await leadRepository.listLeadsPaged({ ...params, tenantId });
  return { leads: result.leads.map(rowToLead), totalCount: result.totalCount };
}

async function listLeadsForExport(tenantId, params = {}) {
  const rows = await leadRepository.listLeadsForExport({ ...params, tenantId });
  return rows.map(rowToLead);
}

async function listLeadsForPipeline(tenantId, assignedTo) {
  const rows = await leadRepository.listLeadsForPipeline(tenantId, assignedTo);
  return rows.map(rowToLead);
}

/** The newest cards of each stage, with the full count of every stage. */
async function getPipelinePage(tenantId, params) {
  const { leads, counts } = await leadRepository.listPipelinePage({ ...params, tenantId });
  return { leads: leads.map(rowToLead), counts };
}

async function getFollowUps(tenantId, leadId) {
  return leadRepository.listFollowUps(tenantId, leadId);
}

async function addFollowUp(tenantId, leadId, { note, activityType, nextFollowUpDate, createdBy, markDone = false }) {
  return leadRepository.insertFollowUp(
    tenantId, leadId, note, activityType,
    parseOptionalDate(nextFollowUpDate, 'Next follow-up date'), createdBy,
    { markDone }
  );
}

/**
 * Converts a lead into a booking: creates the booking from the lead's
 * fields, marks the lead Won + linked, and logs it on the lead's timeline.
 */
async function convertToBooking(tenantId, leadId, bookingExtras, actor) {
  const lead = await getLeadById(tenantId, leadId);
  if (!lead) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }
  if (lead.convertedBookingId) {
    const err = new Error('This lead has already been converted to a booking.');
    err.status = 400;
    throw err;
  }

  const resolvedTrip = bookingExtras?.trip || bookingExtras?.interest || lead.interest || '';
  const resolvedDeparture = bookingExtras?.departure || lead.departureDate || new Date().toISOString().slice(0, 10);
  let effectiveBatchId = bookingExtras?.batchId !== undefined ? (bookingExtras.batchId || null) : (lead.batchId || null);

  if (effectiveBatchId) {
    const { rows: tbRows } = await query(
      `SELECT id, trip_name, departure_date, boarding_end_date
       FROM tour_batches
       WHERE tenant_id = $1 AND id = $2 AND deleted = FALSE
       LIMIT 1`,
      [tenantId, effectiveBatchId]
    );
    const linkedBatch = tbRows[0];
    const startYmd = String(linkedBatch?.departure_date || '').slice(0, 10);
    const rawEndYmd = String(linkedBatch?.boarding_end_date || '').slice(0, 10);
    const endYmd = rawEndYmd && rawEndYmd >= startYmd ? rawEndYmd : startYmd;
    const depYmd = String(resolvedDeparture || '').slice(0, 10);
    const sameDate = Boolean(linkedBatch && startYmd && depYmd >= startYmd && depYmd <= endYmd);
    const sameTrip =
      linkedBatch &&
      String(resolvedTrip).trim().toLowerCase() === String(linkedBatch.trip_name || '').trim().toLowerCase();
    if (!linkedBatch || !sameDate || !sameTrip) {
      effectiveBatchId = null;
    }
  }

  const booking = await bookingService.createBooking(tenantId, {
    customerName: lead.customerName,
    email: lead.email,
    phone: lead.phone,
    trip: resolvedTrip,
    departure: resolvedDeparture,
    members: bookingExtras?.members || (lead.travelers ? Number(lead.travelers) : 1),
    pricePerPerson: bookingExtras?.pricePerPerson || 0,
    sharingType: bookingExtras?.sharingType || 'Double',
    teamMember: lead.assignedTo,
    travelStatus: 'Booked',
    notes: `Converted from Lead #${leadId}.` + (lead.notes ? `\n${lead.notes}` : ''),
    ...bookingExtras,
    batchId: effectiveBatchId,
  }, actor || 'System');

  await leadRepository.updateLead(
    tenantId, leadId,
    {
      ...lead,
      customerName: booking.customerName || lead.customerName,
      email: booking.email !== undefined ? booking.email : lead.email,
      phone: booking.phone || lead.phone,
      interest: booking.trip || lead.interest,
      departureDate: booking.departure || lead.departureDate,
      travelers: Number(booking.members || lead.travelers || 1),
      batchId: effectiveBatchId,
      stage: 'Won',
      convertedBookingId: booking.bookingId,
    },
    new Date().toISOString(),
    null
  );
  await leadRepository.insertFollowUp(
    tenantId, leadId,
    `Converted to Booking #${booking.bookingId}.`,
    'meeting', null, actor || 'System'
  );

  // Convert any lead room hold into the confirmed booking allocation cleanly
  try {
    if (lead.id) {
      const hotelRepository = require('../repositories/hotelRepository');
      await hotelRepository.deleteLeadHoldAllocations(tenantId, lead.id);
    }
  } catch (e) {}

  try {
    if (lead.id) {
      await query(
        `UPDATE whatsapp_chats c
         SET booking_id = $1, updated_at = now()
         WHERE c.tenant_id = $2
           AND c.lead_id = $3
           AND (
             c.booking_id IS NULL
             OR NOT EXISTS (
               SELECT 1 FROM bookings b WHERE b.id = c.booking_id AND b.deleted = FALSE
             )
           )`,
        [booking.id, tenantId, lead.id]
      );
    }
    if (booking.customerName && booking.customerName.trim()) {
      await query(
        `UPDATE whatsapp_chats SET customer_name = $1, updated_at = now() WHERE tenant_id = $2 AND (lead_id = $3 OR booking_id = $4)`,
        [booking.customerName.trim(), tenantId, lead.id, booking.id]
      );
    }
    const leadTransferService = require('./leadTransferService');
    await leadTransferService.resolvePendingOnLeadStateChange(tenantId, lead.id, leadId, {
      status: 'cancelled',
      actorName: actor || 'System',
      note: 'Pending transfer closed automatically because lead converted to booking.',
    });
    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, {
      type: 'WHATSAPP_CHATS_UPDATED',
      leadId: lead.id,
      leadCode: leadId,
      bookingId: booking.id,
    });
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_UPDATED',
      leadId: lead.id,
      leadCode: leadId,
    });
  } catch (e) {}

  return { lead: await getLeadById(tenantId, leadId), booking };
}

async function getLeadPool(tenantId) {
  const rows = await leadRepository.listPool(tenantId);
  return rows.map(rowToLead);
}

async function claimLead(tenantId, leadId, username) {
  const row = await leadRepository.claimLead(tenantId, leadId, username);
  if (!row) {
    const err = new Error('This lead has already been claimed by another team member.');
    err.status = 409;
    throw err;
  }
  return rowToLead(row);
}

/**
 * After an AI reply, checks whether the trip/travelers/departure-date the AI
 * is collecting (see aiService's conversation prompt) can be confidently read
 * from the conversation and are still missing on the matching lead - if so,
 * fills them in. Deliberately conservative: a field is only written when it
 * is both (a) currently empty on the lead, so a human's own entry - or an
 * earlier auto-fill - is never silently overwritten, and (b) explicitly
 * stated per the extraction, never inferred. The fill is logged as an
 * ordinary, visible follow-up note, so it reads in the lead's timeline
 * exactly like a human logging what the customer said, and is just as easy
 * to correct by hand if the AI got it wrong.
 */
const SIGNAL_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'trip', 'tour', 'trek', 'package',
  'days', 'nights', 'day', 'night', 'ex', 'via', 'new', 'special',
]);

/**
 * Lightweight pre-filter so Human Mode auto-extraction skips plain greetings
 * or acknowledgements ("hi", "ok", "thanks") without consuming AI quota.
 */
function hasLeadExtractionSignal(text, knownTitles = []) {
  const clean = String(text || '').trim();
  if (clean.length < 2) return false;
  if (/^\[(image|document|audio|video|sticker|unsupported[^\]]*)\]$/i.test(clean)) return false;

  if (/\d/.test(clean)) return true;
  if (/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|today|tomorrow|kal|parso|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i.test(clean)) return true;
  if (/\b(pax|member|members|people|person|persons|ppl|adult|adults|child|children|kids|couple|family|friends|solo|group|bande|log|travellers?|travelers?)\b/i.test(clean)) return true;
  if (/\b(pickup|pick\s*up|drop|boarding|my\s+name|mera\s+naam)\b/i.test(clean)) return true;
  if (/\b(trip|tour|trek|package|yatra|itinerary|budget)\b/i.test(clean)) return true;

  const lower = clean.toLowerCase();
  for (const title of knownTitles) {
    const tokens = String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !SIGNAL_STOP_WORDS.has(w));
    if (tokens.some((tok) => lower.includes(tok))) return true;
  }
  return false;
}

/**
 * Fills blank lead fields (name, trip, travellers, departure date, plus pickup
 * note when stated) from the conversation using AI extraction. Never
 * overwrites values already entered by a user or an earlier extraction, and
 * skips non-informative inbound messages when `latestMessage` has no signal.
 *
 * What it costs (Settings > AI Control tells the agency the same):
 *   - nothing when the agency switched auto-fill off;
 *   - nothing extra when Autopilot already answered this same message
 *     (`coveredByReply`) - one customer message is one credit;
 *   - otherwise 1 credit, given back if no detail was filled;
 *   - at most MAX_AUTOFILLS_PER_LEAD runs per customer.
 */
async function autoFillFromConversation(tenantId, phone, conversationText, { latestMessage = '', coveredByReply = false } = {}) {
  if (await leadRepository.isNonLeadPhone(tenantId, phone).catch(() => false)) {
    return;
  }
  let lead = await leadRepository.findByPhone(tenantId, phone);
  if (!lead) {
    try {
      const whatsappWebRepo = require('../repositories/whatsappWebRepository');
      const savedName = await whatsappWebRepo.getSavedContactName(tenantId, phone).catch(() => '');
      const created = await whatsappWebRepo.createLeadFromWhatsapp(tenantId, {
        customerName: savedName || '',
        phone,
      });
      if (created?.id) {
        const { query } = require('../config/db');
        const rawDigits = String(phone || '').replace(/\D+/g, '');
        const last10 = rawDigits.slice(-10);
        await query(
          `UPDATE whatsapp_chats SET lead_id = $1, updated_at = now()
           WHERE tenant_id = $2 AND lead_id IS NULL AND (phone = $3 OR phone_key = $4)`,
          [created.id, tenantId, phone, last10]
        );
        lead = await leadRepository.findByPhone(tenantId, phone);
      }
    } catch (createErr) {
      // ignore
    }
  }
  if (!lead) return;
  if (Number(lead.ai_autofill_count) >= MAX_AUTOFILLS_PER_LEAD) return;
  if (!(await require('./aiControlService').getControl(tenantId)).autofillActive) return;

  const missingName = !lead.customer_name || lead.customer_name === 'WhatsApp Contact' || lead.customer_name === 'Guest' || lead.customer_name === 'New Inquiry' || lead.customer_name === 'EZZYSYNC';
  const missingTrip = !lead.interest || lead.interest === 'Inquiry via WhatsApp' || lead.interest === 'Inquiry';
  const missingMembers = !lead.travelers;
  const missingDeparture = !lead.departure_date;
  if (!missingName && !missingTrip && !missingMembers && !missingDeparture) return;

  const aiContextRepository = require('../repositories/aiContextRepository');
  const knownTitles = await aiContextRepository.listKnownTripTitles(tenantId).catch(() => []);

  // When triggered per inbound message (including Human Mode), skip Gemini if
  // that message carries no trip/pax/date/pickup/name signal.
  const signalText = latestMessage ? String(latestMessage) : String(conversationText || '');
  if (!hasLeadExtractionSignal(signalText, knownTitles)) return;

  // An AI credit, like any other: skipped quietly once plan credits and the
  // AI Wallet are both empty - the lead just keeps what a person typed.
  const aiUsageService = require('./aiUsageService');
  if (!(await leadRepository.claimAutoFillRun(tenantId, lead.id, MAX_AUTOFILLS_PER_LEAD))) return;
  const allowance = coveredByReply
    ? { ok: true, charge: null }
    : await aiUsageService.tryConsume(tenantId, 'lead_autofill');
  if (!allowance.ok) {
    await leadRepository.releaseAutoFillRun(tenantId, lead.id);
    return;
  }
  // A run that filled nothing delivered nothing, so the credit goes back (it
  // may have come from the prepaid wallet).
  const giveBack = async () => {
    if (allowance.charge) await aiUsageService.refund(tenantId, allowance.charge).catch(() => {});
  };

  const aiService = require('./aiService');
  const currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  let extracted;
  try {
    extracted = await aiService.extractLeadFieldsFromConversation(conversationText, {
      currentDate,
      knownPackages: knownTitles,
      adContext: lead.notes || '',
    });
  } catch (err) {
    // The model never answered, so this does not use up one of the runs.
    await giveBack();
    await leadRepository.releaseAutoFillRun(tenantId, lead.id);
    throw err;
  }
  if (!extracted) {
    await giveBack();
    await leadRepository.releaseAutoFillRun(tenantId, lead.id);
    return;
  }

  const updates = {};
  const filled = [];
  if (missingName && extracted.customerName && extracted.customerName.trim()) {
    const cleanName = extracted.customerName.trim();
    updates.customerName = cleanName;
    filled.push(`Name: ${cleanName}`);
    const { query } = require('../config/db');
    await query(
      `UPDATE whatsapp_chats SET customer_name = $1, updated_at = now() WHERE tenant_id = $2 AND lead_id = $3`,
      [cleanName, tenantId, lead.id]
    ).catch(() => {});
  }
  if (missingTrip && extracted.tripName && extracted.tripName.trim()) {
    const cleanTrip = extracted.tripName.trim();
    updates.interest = cleanTrip;
    filled.push(`Trip: ${cleanTrip}`);
  }
  if (missingMembers && Number(extracted.members) > 0) {
    updates.travelers = Math.round(Number(extracted.members));
    filled.push(`Travelers: ${updates.travelers}`);
  }
  if (missingDeparture && /^\d{4}-\d{2}-\d{2}$/.test(extracted.departureDate || '')) {
    const parsed = new Date(`${extracted.departureDate}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime())) {
      updates.departureDate = extracted.departureDate;
      filled.push(`Departure: ${extracted.departureDate}`);
    }
  }
  if (extracted.pickupDrop && extracted.pickupDrop.trim()) {
    const cleanPickup = extracted.pickupDrop.trim();
    const existingNotes = String(lead.notes || '');
    if (!existingNotes.toLowerCase().includes(cleanPickup.toLowerCase())) {
      updates.notes = existingNotes ? `${existingNotes}\nPickup/Drop: ${cleanPickup}` : `Pickup/Drop: ${cleanPickup}`;
      filled.push(`Pickup/Drop: ${cleanPickup}`);
    }
  }
  if (Object.keys(updates).length === 0) {
    await giveBack();
    return;
  }

  await updateLead(tenantId, lead.lead_id, updates, 'AI Auto-Fill');
  await leadRepository.insertFollowUp(
    tenantId, lead.lead_id,
    `AI auto-filled from the conversation: ${filled.join(', ')}.`,
    'note', null, 'AI Auto-Fill'
  );
  await leadRepository.recomputeAllPriorities().catch(() => {});

  try {
    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_UPDATED',
      leadId: lead.id,
      leadCode: lead.lead_id,
    });
  } catch (wsErr) {}
}

/** Loads recent WhatsApp turns for a contact phone and runs auto-fill. */
async function autoFillFromChatHistory(tenantId, phone, { latestMessage = '', limit = 12, coveredByReply = false } = {}) {
  if (await leadRepository.isNonLeadPhone(tenantId, phone).catch(() => false)) {
    return;
  }
  const aiContextRepository = require('../repositories/aiContextRepository');
  const historyRows = await aiContextRepository.getChatHistoryByPhone(tenantId, phone, limit);
  const conversationText = historyRows
    .map((r) => `${r.direction === 'inbound' ? 'Customer' : 'Agent'}: ${r.message_text || ''}`)
    .join('\n');
  if (!conversationText) return;
  await autoFillFromConversation(tenantId, phone, conversationText, { latestMessage, coveredByReply });
}

module.exports = {
  getLeadById,
  createLead,
  updateLead,
  updateStage,
  softDeleteLead,
  markAsNotALead,
  listNotALeads,
  restoreFromNotALead,
  listLeadsPaged,
  listLeadsForExport,
  listLeadsForPipeline,
  getPipelinePage,
  getFollowUps,
  addFollowUp,
  convertToBooking,
  getLeadPool,
  claimLead,
  autoFillFromConversation,
  autoFillFromChatHistory,
  hasLeadExtractionSignal,
  bulkImportLeads,
};
