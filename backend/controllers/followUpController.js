const followUpRepository = require('../repositories/followUpRepository');
const followUpQueueService = require('../services/followUpQueueService');
const auditService = require('../services/auditService');
const { invalidateTenantChatCounts } = require('../services/whatsappChatCountsCache');
const { shouldScopeToSelf } = require('../config/permissions');

// The Follow-ups page shows the whole queue, so its lists must not stop at a
// page-sized limit; this only guards against an unbounded response.
const MAX_QUEUE_ROWS = 5000;

/** Open leads and Confirming bookings that nobody has scheduled a follow-up for. */
async function listUnscheduled(req, res, next) {
  try {
    const { search, departureFrom, departureTo, trip } = req.query;
    const canRead = (moduleKey) => req.user.role === 'ADMIN' || !!req.user.permissions?.[moduleKey]?.read;
    const ownerFor = (moduleKey) => (shouldScopeToSelf(req.user, moduleKey) ? req.user.name : req.query.assignedTo);
    const queue = await followUpQueueService.getUnscheduled(req.user.tenantId, {
      search,
      trip,
      departureFrom,
      departureTo,
      leadOwner: canRead('leads') ? ownerFor('leads') : null,
      bookingOwner: canRead('bookings') ? ownerFor('bookings') : null,
      includeLeads: canRead('leads'),
      includeBookings: canRead('bookings'),
      limit: MAX_QUEUE_ROWS,
    });
    res.json(queue);
  } catch (err) {
    next(err);
  }
}

async function list(req, res, next) {
  try {
    const { overdue, dueToday, search, departureDate, departureFrom, departureTo, trip } = req.query;
    const assignedTo = shouldScopeToSelf(req.user, 'followUps') ? req.user.name : req.query.assignedTo;
    const followUps = await followUpRepository.listDueFollowUps(req.user.tenantId, {
      overdue: overdue === 'true',
      dueToday: dueToday === 'true',
      assignedTo,
      search,
      departureDate,
      departureFrom,
      departureTo,
      trip,
      limit: MAX_QUEUE_ROWS,
    });
    res.json({ followUps });
  } catch (err) {
    next(err);
  }
}

async function listCompleted(req, res, next) {
  try {
    const { search, departureDate, departureFrom, departureTo, trip, completedSince } = req.query;
    const assignedTo = shouldScopeToSelf(req.user, 'followUps') ? req.user.name : req.query.assignedTo;
    const followUps = await followUpRepository.listCompletedFollowUps(req.user.tenantId, {
      assignedTo,
      search,
      departureDate,
      departureFrom,
      departureTo,
      trip,
      completedSince,
      // Without a start date this is the whole history, so keep the default page.
      ...(completedSince ? { limit: MAX_QUEUE_ROWS } : {}),
    });
    res.json({ followUps });
  } catch (err) {
    next(err);
  }
}

async function markDone(req, res, next) {
  try {
    const { outcomeNote } = req.body;
    const followUp = await followUpRepository.markDone(req.user.tenantId, req.params.id, outcomeNote);
    if (!followUp) return res.status(404).json({ message: 'Follow-up not found.' });
    invalidateTenantChatCounts(req.user.tenantId);
    await auditService.logAction(req, 'MARK_FOLLOW_UP_DONE', { followUpId: req.params.id });
    res.json({ followUp });
  } catch (err) {
    next(err);
  }
}

async function reschedule(req, res, next) {
  try {
    const { nextFollowUpDate, note, activityType } = req.body || {};
    const parsed = nextFollowUpDate ? new Date(nextFollowUpDate) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) {
      return res.status(400).json({ message: 'Valid nextFollowUpDate is required.' });
    }
    const followUp = await followUpRepository.rescheduleFollowUp(req.user.tenantId, req.params.id, {
      nextFollowUpDate: parsed.toISOString(),
      note,
      activityType,
    });
    if (!followUp) return res.status(404).json({ message: 'Follow-up not found.' });
    invalidateTenantChatCounts(req.user.tenantId);
    await auditService.logAction(req, 'RESCHEDULE_FOLLOW_UP', { followUpId: req.params.id });
    res.json({ followUp });
  } catch (err) {
    next(err);
  }
}

module.exports = { list, listUnscheduled, listCompleted, markDone, reschedule };
