const leadService = require('../services/leadService');
const leadTransferService = require('../services/leadTransferService');
const { withoutProtectedFields } = require('../utils/protectedFields');
const { pageParams } = require('../utils/pagination');
const auditService = require('../services/auditService');
const broadcastService = require('../services/broadcastService');
const { shouldScopeToSelf } = require('../config/permissions');
const { buildCsv } = require('../utils/csv');

function extractLeadFilterQuery(req) {
  const {
    stage, stages, priority, search, sort,
    createdFrom, createdTo,
    departureDate, departureFrom, departureTo,
    tripName, missingTrip, missingDate, departureWindow,
  } = req.query;
  const assignedTo = shouldScopeToSelf(req.user, 'leads') ? req.user.name : req.query.assignedTo;

  return {
    stage, stages, priority, assignedTo, search, sort,
    createdFrom, createdTo,
    departureDate, departureFrom, departureTo,
    tripName, missingTrip, missingDate, departureWindow,
  };
}

function formatDateOnly(val) {
  if (!val) return '';
  const d = new Date(val);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : String(val).slice(0, 10);
}

async function list(req, res, next) {
  try {
    const { page, limit } = pageParams(req.query);
    const filterParams = extractLeadFilterQuery(req);

    const result = await leadService.listLeadsPaged(req.user.tenantId, {
      page, limit, ...filterParams,
    });

    res.json({
      leads: result.leads,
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

async function exportCSV(req, res, next) {
  try {
    const filterParams = extractLeadFilterQuery(req);
    const leads = await leadService.listLeadsForExport(req.user.tenantId, filterParams);

    const headers = [
      'Lead ID', 'Customer Name', 'Phone', 'Email', 'Trip / Interest',
      'Departure Date', 'Travelers', 'Budget', 'Stage', 'Priority',
      'Source', 'Assigned To', 'Next Follow-up', 'Converted Booking ID',
      'Notes', 'Created At',
    ];
    const rows = leads.map((l) => [
      l.leadId,
      l.customerName,
      l.phone,
      l.email,
      l.interest,
      l.departureDate,
      l.travelers === '' ? '' : Number(l.travelers),
      l.budget,
      l.stage,
      l.priority,
      l.source,
      l.assignedTo,
      formatDateOnly(l.nextFollowUpDate),
      l.convertedBookingId || '',
      l.notes,
      formatDateOnly(l.createdAt),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="leads-${today}.csv"`);
    res.send(buildCsv(headers, rows, { bom: true }));
  } catch (err) {
    next(err);
  }
}

async function pipeline(req, res, next) {
  try {
    const { limit } = pageParams(req.query, { defaultLimit: 50 });
    const assignedTo = shouldScopeToSelf(req.user, 'leads') ? req.user.name : String(req.query.assignedTo || '');
    const result = await leadService.getPipelinePage(req.user.tenantId, {
      assignedTo,
      search: String(req.query.search || ''),
      stage: String(req.query.stage || ''),
      limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const lead = await leadService.getLeadById(req.user.tenantId, req.params.id);
    if (!lead) return res.status(404).json({ message: 'Lead not found.' });
    if (shouldScopeToSelf(req.user, 'leads') && lead.assignedTo !== req.user.name) {
      return res.status(403).json({ message: 'Access denied.' });
    }
    res.json({ lead });
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const lead = await leadService.createLead(req.user.tenantId, req.body, req.user.email);
    await auditService.logAction(req, 'CREATE_LEAD_ENTRY', { leadId: lead.leadId, customerName: lead.customerName });
    res.status(201).json({ lead });
  } catch (err) {
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const updates = withoutProtectedFields(req.body, ['leadId', 'lead_id', 'convertedBookingId', 'converted_booking_id', 'customerId', 'customer_id']);
    if (req.user.role === 'TEAM_MEMBER') {
      delete updates.assignedTo;
      delete updates.assigned_to;
    }
    const lead = await leadService.updateLead(req.user.tenantId, req.params.id, updates, req.user.name || req.user.email, { validate: true });
    await auditService.logAction(req, 'UPDATE_LEAD_ENTRY', { leadId: req.params.id, updates: Object.keys(req.body) });
    res.json({ lead });
  } catch (err) {
    next(err);
  }
}

async function updateStage(req, res, next) {
  try {
    const { stage } = req.body;
    if (!stage) return res.status(400).json({ message: 'Stage is required.' });
    const lead = await leadService.updateStage(req.user.tenantId, req.params.id, stage, req.user.name || req.user.email);
    await auditService.logAction(req, 'UPDATE_LEAD_STAGE', { leadId: req.params.id, stage });
    res.json({ lead });
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    await leadService.softDeleteLead(req.user.tenantId, req.params.id, req.user.name || req.user.email);
    await auditService.logAction(req, 'DELETE_LEAD_ENTRY', { leadId: req.params.id });
    res.json({ message: 'Lead deleted.' });
  } catch (err) {
    next(err);
  }
}

async function markNotALead(req, res, next) {
  try {
    const lead = await leadService.markAsNotALead(req.user.tenantId, req.params.id, req.user.name || req.user.email);
    await auditService.logAction(req, 'MARK_NOT_A_LEAD', { leadId: req.params.id });
    res.json({ lead, message: 'Marked as Not a Lead.' });
  } catch (err) {
    next(err);
  }
}

async function listNotALeads(req, res, next) {
  try {
    const leads = await leadService.listNotALeads(req.user.tenantId);
    res.json({ leads });
  } catch (err) {
    next(err);
  }
}

async function restoreLead(req, res, next) {
  try {
    const lead = await leadService.restoreFromNotALead(req.user.tenantId, req.params.id);
    await auditService.logAction(req, 'RESTORE_NOT_A_LEAD', { leadId: req.params.id });
    res.json({ lead, message: 'Lead restored.' });
  } catch (err) {
    next(err);
  }
}

async function convert(req, res, next) {
  try {
    const result = await leadService.convertToBooking(req.user.tenantId, req.params.id, req.body, req.user.name || req.user.email);
    await auditService.logAction(req, 'CONVERT_LEAD_TO_BOOKING', { leadId: req.params.id, bookingId: result.booking.bookingId });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function listFollowUps(req, res, next) {
  try {
    // A list for another tenant's (or a deleted) record used to come back as
    // an empty 200, indistinguishable from a real record with no history.
    const lead = await leadService.getLeadById(req.user.tenantId, req.params.id);
    if (!lead) return res.status(404).json({ message: 'Lead not found.' });
    const logs = await leadService.getFollowUps(req.user.tenantId, req.params.id);
    res.json({ followUps: logs });
  } catch (err) {
    next(err);
  }
}

async function createFollowUp(req, res, next) {
  try {
    const { note, activityType, nextFollowUpDate, markDone } = req.body;
    if (!note) return res.status(400).json({ message: 'Note content is required.' });
    const log = await leadService.addFollowUp(req.user.tenantId, req.params.id, {
      note, activityType: activityType || 'note', nextFollowUpDate, createdBy: req.user.name, markDone: Boolean(markDone),
    });
    await auditService.logAction(req, 'CREATE_LEAD_FOLLOW_UP_LOG', { leadId: req.params.id, activityType });
    res.status(201).json({ followUp: log });
  } catch (err) {
    next(err);
  }
}

// A refresh asks for everything the drawer has scrolled through in one go.
const MAX_POOL_ROWS = 1000;

/** The whole pool overview, or with `before` just the next page of leads. */
async function listPool(req, res, next) {
  try {
    const { limit } = pageParams(req.query, {
      defaultLimit: leadTransferService.POOL_PAGE_SIZE,
      maxLimit: MAX_POOL_ROWS,
    });
    const before = String(req.query.before || '');
    res.json(before
      ? await leadTransferService.listPoolPage(req.user.tenantId, { limit, before })
      : await leadTransferService.getCombinedLeadPool(req.user.tenantId, { limit }));
  } catch (err) {
    next(err);
  }
}

/** Just the number on the top bar's Lead Pool button, which every page shows. */
async function poolCount(req, res, next) {
  try {
    res.json(await leadTransferService.getLeadPoolCount(req.user.tenantId));
  } catch (err) {
    next(err);
  }
}

async function claimLead(req, res, next) {
  try {
    const lead = await leadService.claimLead(req.user.tenantId, req.params.id, req.user.name || req.user.email);
    await auditService.logAction(req, 'CLAIM_LEAD', { leadId: req.params.id });
    await leadTransferService.broadcastPoolUpdated(req.user.tenantId);
    res.json({ lead });
  } catch (err) {
    next(err);
  }
}

async function listTransferCandidates(req, res, next) {
  try {
    const candidates = await leadTransferService.listCandidates(req.user.tenantId);
    res.json({ candidates });
  } catch (err) {
    next(err);
  }
}

async function requestTransfer(req, res, next) {
  try {
    const { toUserId, toUserName, reason } = req.body || {};
    const result = await leadTransferService.requestTransfer(
      req.user.tenantId,
      req.params.id,
      { toUserId, toUserName, reason },
      req.user
    );
    await auditService.logAction(req, 'REQUEST_LEAD_TRANSFER', {
      leadId: req.params.id,
      from: result.transfer.fromUserName,
      to: result.transfer.toUserName || 'Open Pool',
      reason: result.transfer.reason,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function acceptTransfer(req, res, next) {
  try {
    const result = await leadTransferService.acceptTransfer(req.user.tenantId, req.params.id, req.user);
    await auditService.logAction(req, 'ACCEPT_LEAD_TRANSFER', {
      leadId: req.params.id,
      from: result.transfer.fromUserName,
      intendedTo: result.transfer.toUserName || 'Open Pool',
      acceptedBy: result.transfer.acceptedByName,
      reason: result.transfer.reason,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function declineTransfer(req, res, next) {
  try {
    const { reason } = req.body || {};
    const result = await leadTransferService.declineTransfer(
      req.user.tenantId,
      req.params.id,
      { reason },
      req.user
    );
    await auditService.logAction(req, 'DECLINE_LEAD_TRANSFER', {
      leadId: req.params.id,
      from: result.transfer.fromUserName,
      declinedBy: req.user.name || req.user.email,
      reason: result.transfer.declineReason,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function cancelTransfer(req, res, next) {
  try {
    const result = await leadTransferService.cancelTransfer(req.user.tenantId, req.params.id, req.user);
    await auditService.logAction(req, 'CANCEL_LEAD_TRANSFER', {
      leadId: req.params.id,
      from: result.transfer.fromUserName,
      to: result.transfer.toUserName || 'Open Pool',
      cancelledBy: req.user.name || req.user.email,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function bulkImport(req, res, next) {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: 'No rows to import.' });
    }
    if (rows.length > 500) {
      return res.status(400).json({ message: 'Import is capped at 500 rows at a time - split the file and try again.' });
    }
    const result = await leadService.bulkImportLeads(req.user.tenantId, rows, req.user.name || req.user.email);
    await auditService.logAction(req, 'BULK_IMPORT_LEADS', { created: result.created, skipped: result.skipped, failed: result.failed });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

const leadRepository = require('../repositories/leadRepository');

async function getBroadcastCandidates(req, res, next) {
  try {
    const {
      stage, priority, search, sort,
      createdFrom, createdTo,
      departureDate, departureFrom, departureTo,
      tripName, missingTrip, missingDate, departureWindow, cap,
    } = req.query;
    const assignedTo = shouldScopeToSelf(req.user, 'leads') ? req.user.name : req.query.assignedTo;
    const data = await leadRepository.listBroadcastCandidates(
      req.user.tenantId,
      {
        stage, priority, assignedTo, search, sort,
        createdFrom, createdTo, departureDate, departureFrom, departureTo,
        tripName, missingTrip, missingDate, departureWindow,
      },
      { cap: cap || 200 }
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
}

async function broadcast(req, res, next) {
  try {
    const { leadIds, templateId } = req.body;
    const result = await broadcastService.broadcastToLeads(req.user.tenantId, {
      leadIds,
      templateId,
      userId: req.user.userId || req.user.id,
      sentBy: req.user.name || req.user.email,
    });
    await auditService.logAction(req, 'BROADCAST_TO_LEADS', {
      requested: result.totalCount,
      broadcastId: result.broadcastId,
      templateId,
    });
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

async function cancelBroadcast(req, res, next) {
  try {
    const log = await broadcastService.cancelBroadcast(req.user.tenantId, req.params.broadcastId);
    if (!log) return res.status(404).json({ message: 'Active broadcast not found.' });
    res.json({ log });
  } catch (err) {
    next(err);
  }
}

async function listBroadcasts(req, res, next) {
  try {
    const broadcasts = await broadcastService.listBroadcasts(req.user.tenantId);
    res.json({ broadcasts });
  } catch (err) {
    next(err);
  }
}

async function getBroadcastQuota(req, res, next) {
  try {
    const quota = await broadcastService.getBroadcastQuota(req.user.tenantId);
    res.json(quota);
  } catch (err) {
    next(err);
  }
}

async function getBroadcastDetail(req, res, next) {
  try {
    const detail = await broadcastService.getBroadcastDetail(req.user.tenantId, req.params.broadcastId);
    if (!detail) return res.status(404).json({ message: 'Broadcast not found.' });
    res.json(detail);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  list, exportCSV, pipeline, getOne, create, update, updateStage, remove,
  markNotALead, listNotALeads, restoreLead,
  convert,
  listFollowUps, createFollowUp, listPool, poolCount, claimLead,
  listTransferCandidates, requestTransfer, acceptTransfer, declineTransfer, cancelTransfer,
  bulkImport, broadcast,
  cancelBroadcast, getBroadcastCandidates,
  listBroadcasts, getBroadcastDetail, getBroadcastQuota,
};
