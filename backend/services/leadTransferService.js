const leadRepository = require('../repositories/leadRepository');
const leadTransferRepository = require('../repositories/leadTransferRepository');
const { rowToLead } = require('../models/leadSchema');
const { shouldScopeToSelf } = require('../config/permissions');
const websocketService = require('./websocketService');

function mapTransferRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    leadUuid: row.lead_uuid,
    customerName: row.customer_name || 'New Inquiry',
    phone: row.phone || '',
    interest: row.interest || '',
    departureDate: row.departure_date || '',
    travelers: row.travelers !== null && row.travelers !== undefined ? Number(row.travelers) : null,
    stage: row.stage || 'New',
    priority: row.priority || 'Cold',
    currentAssignedTo: row.current_assigned_to || '',
    fromUserName: row.from_user_name || '',
    toUserName: row.to_user_name || '',
    reason: row.reason || '',
    status: row.status || 'pending',
    declinedByTarget: Boolean(row.declined_by_target),
    declineReason: row.decline_reason || '',
    declinedAt: row.declined_at || null,
    declinedByNames: Array.isArray(row.declined_by_names) ? row.declined_by_names : [],
    acceptedByName: row.accepted_by_name || null,
    createdAt: row.created_at,
    leadCreatedAt: row.lead_created_at || row.created_at,
  };
}

async function listCandidates(tenantId) {
  return leadTransferRepository.listActiveCandidates(tenantId);
}

const POOL_PAGE_SIZE = 200;

/** One page of unassigned leads. Asks for one extra row to learn if more follow. */
async function listPoolPage(tenantId, { limit = POOL_PAGE_SIZE, before = '' } = {}) {
  const rows = await leadRepository.listPool(tenantId, { limit: limit + 1, before });
  return { leads: rows.slice(0, limit).map(rowToLead), hasMore: rows.length > limit };
}

/** The pool as it opens: pending transfers, the newest leads and the totals. */
async function getCombinedLeadPool(tenantId, { limit = POOL_PAGE_SIZE } = {}) {
  const [page, unassignedCount, transferRows] = await Promise.all([
    listPoolPage(tenantId, { limit }),
    leadRepository.countPool(tenantId),
    leadTransferRepository.listPendingTransfers(tenantId),
  ]);
  const transfers = transferRows.map(mapTransferRow);
  return {
    ...page,
    transfers,
    unassignedCount,
    totalCount: unassignedCount + transfers.length,
  };
}

async function getLeadPoolCount(tenantId) {
  const [unassignedCount, transferCount] = await Promise.all([
    leadRepository.countPool(tenantId),
    leadTransferRepository.countPendingTransfers(tenantId),
  ]);
  return { totalCount: unassignedCount + transferCount, unassignedCount, transferCount };
}

async function broadcastPoolUpdated(tenantId) {
  try {
    const { totalCount, unassignedCount, transferCount } = await getLeadPoolCount(tenantId);
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_POOL_UPDATED',
      count: totalCount,
      unassignedCount,
      transferCount,
    });
  } catch (e) {}
}

function actorLabel(actor) {
  return String(actor?.name || actor?.email || 'Agent').trim();
}

async function requestTransfer(tenantId, leadId, { toUserId = null, toUserName = '', reason = '' } = {}, actor = {}) {
  const trimmedReason = String(reason || '').trim();
  if (trimmedReason.length < 3) {
    const err = new Error('Please enter a brief reason / handover note (at least 3 characters).');
    err.status = 400;
    throw err;
  }
  if (trimmedReason.length > 500) {
    const err = new Error('Handover reason must be 500 characters or fewer.');
    err.status = 400;
    throw err;
  }

  const leadRow = await leadRepository.getLeadById(tenantId, leadId);
  if (!leadRow) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }

  if (shouldScopeToSelf(actor, 'leads') && String(leadRow.assigned_to || '').trim() !== String(actor?.name || '').trim()) {
    const err = new Error('You can only request transfer for leads assigned to you.');
    err.status = 403;
    throw err;
  }

  if (leadRow.converted_booking_id || ['Won', 'Lost'].includes(leadRow.stage)) {
    const err = new Error('Closed or converted leads cannot be transferred.');
    err.status = 400;
    throw err;
  }

  const existingPending = await leadTransferRepository.getPendingByLeadUuid(tenantId, leadRow.id);
  if (existingPending) {
    const err = new Error('A transfer request is already pending for this lead.');
    err.status = 409;
    throw err;
  }

  let resolvedToId = null;
  let resolvedToName = '';
  const hasExplicitTarget = Boolean(toUserId || (toUserName && String(toUserName).trim()));
  if (hasExplicitTarget) {
    const targetUser = await leadTransferRepository.findActiveUserInTenant(tenantId, {
      userId: toUserId || null,
      name: toUserName || null,
    });
    if (!targetUser) {
      const err = new Error('Selected team member was not found.');
      err.status = 400;
      throw err;
    }
    if (targetUser.is_restricted) {
      const err = new Error('Cannot transfer a lead to a restricted team member.');
      err.status = 400;
      throw err;
    }
    if (String(leadRow.assigned_to || '').trim().toLowerCase() === targetUser.name.trim().toLowerCase()) {
      const err = new Error(`Lead is already assigned to ${targetUser.name}.`);
      err.status = 400;
      throw err;
    }
    resolvedToId = targetUser.id;
    resolvedToName = targetUser.name;
  }

  const fromName = String(leadRow.assigned_to || actorLabel(actor)).trim();
  let created;
  try {
    created = await leadTransferRepository.createTransfer({
      tenantId,
      leadUuid: leadRow.id,
      leadId: leadRow.lead_id,
      fromUserId: actor?.id || null,
      fromUserName: fromName,
      toUserId: resolvedToId,
      toUserName: resolvedToName,
      reason: trimmedReason,
    });
  } catch (err) {
    if (err?.code === '23505') {
      const conflict = new Error('A transfer request is already pending for this lead.');
      conflict.status = 409;
      throw conflict;
    }
    throw err;
  }

  const timelineNote = resolvedToName
    ? `Transfer requested by *${fromName}* for *${resolvedToName}*. Reason: ${trimmedReason}`
    : `Transfer requested by *${fromName}* to *Open Lead Pool*. Reason: ${trimmedReason}`;

  await leadRepository.insertFollowUp(
    tenantId,
    leadRow.lead_id,
    timelineNote,
    'note',
    null,
    actorLabel(actor)
  );

  try {
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_TRANSFER_REQUESTED',
      leadId: leadRow.id,
      leadCode: leadRow.lead_id,
      customerName: leadRow.customer_name || 'New Inquiry',
      fromUserName: fromName,
      toUserName: resolvedToName,
      reason: trimmedReason,
    });
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_UPDATED',
      leadId: leadRow.id,
      leadCode: leadRow.lead_id,
    });
    await broadcastPoolUpdated(tenantId);
  } catch (e) {}

  return {
    transfer: mapTransferRow({ ...created, customer_name: leadRow.customer_name, phone: leadRow.phone }),
    lead: rowToLead(await leadRepository.getLeadById(tenantId, leadId)),
  };
}

async function acceptTransfer(tenantId, leadId, actor = {}) {
  const actorName = actorLabel(actor);
  const { transfer, lead, previousAssignee } = await leadTransferRepository.acceptTransfer({
    tenantId,
    leadIdText: leadId,
    actorUserId: actor?.id || null,
    actorName,
  });

  try {
    websocketService.broadcastToTenant(tenantId, {
      type: 'WHATSAPP_CHAT_ASSIGNED',
      leadId: lead.id,
      leadCode: lead.lead_id,
      customerName: lead.customer_name,
      assignedTo: actorName,
      previousAssignee,
    });
    websocketService.broadcastToTenant(tenantId, { type: 'WHATSAPP_CHATS_UPDATED', leadId: lead.id, leadCode: lead.lead_id });
    websocketService.broadcastToTenant(tenantId, { type: 'LEAD_UPDATED', leadId: lead.id, leadCode: lead.lead_id });
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_TRANSFER_RESOLVED',
      outcome: 'accepted',
      leadId: lead.id,
      leadCode: lead.lead_id,
      customerName: lead.customer_name || 'New Inquiry',
      fromUserName: transfer.from_user_name,
      toUserName: transfer.to_user_name,
      resolvedBy: actorName,
    });
    await broadcastPoolUpdated(tenantId);
  } catch (e) {}

  return {
    transfer: mapTransferRow(transfer),
    lead: rowToLead(await leadRepository.getLeadById(tenantId, leadId)),
  };
}

async function declineTransfer(tenantId, leadId, { reason = '' } = {}, actor = {}) {
  const actorName = actorLabel(actor);
  const leadRow = await leadRepository.getLeadById(tenantId, leadId);
  if (!leadRow) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }

  const pending = await leadTransferRepository.getPendingByLeadUuid(tenantId, leadRow.id);
  if (!pending) {
    const err = new Error('No pending transfer request found for this lead.');
    err.status = 404;
    throw err;
  }

  const targetName = String(pending.to_user_name || '').trim().toLowerCase();
  const isTarget = Boolean(targetName) && targetName === actorName.toLowerCase();
  if (!isTarget && actor?.role !== 'ADMIN') {
    const err = new Error('Only the requested team member can decline this transfer.');
    err.status = 403;
    throw err;
  }

  const cleanDeclineReason = String(reason || '').trim().slice(0, 300);
  const updated = await leadTransferRepository.recordTargetDecline({
    tenantId,
    transferId: pending.id,
    actorName,
    declineReason: cleanDeclineReason,
  });

  const timelineNote = cleanDeclineReason
    ? `Transfer declined by *${actorName}* ("${cleanDeclineReason}") — remains open in Lead Pool for other team members while assigned to *${leadRow.assigned_to || pending.from_user_name}*.`
    : `Transfer declined by *${actorName}* — remains open in Lead Pool for other team members while assigned to *${leadRow.assigned_to || pending.from_user_name}*.`;

  await leadRepository.insertFollowUp(tenantId, leadRow.lead_id, timelineNote, 'note', null, actorName);

  try {
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_TRANSFER_RESOLVED',
      outcome: 'declined',
      leadId: leadRow.id,
      leadCode: leadRow.lead_id,
      customerName: leadRow.customer_name || 'New Inquiry',
      fromUserName: pending.from_user_name,
      toUserName: pending.to_user_name,
      resolvedBy: actorName,
      declineReason: cleanDeclineReason,
    });
    websocketService.broadcastToTenant(tenantId, { type: 'LEAD_UPDATED', leadId: leadRow.id, leadCode: leadRow.lead_id });
    await broadcastPoolUpdated(tenantId);
  } catch (e) {}

  return {
    transfer: mapTransferRow(updated),
    lead: rowToLead(await leadRepository.getLeadById(tenantId, leadId)),
  };
}

async function cancelTransfer(tenantId, leadId, actor = {}) {
  const actorName = actorLabel(actor);
  const leadRow = await leadRepository.getLeadById(tenantId, leadId);
  if (!leadRow) {
    const err = new Error('Lead not found.');
    err.status = 404;
    throw err;
  }

  const pending = await leadTransferRepository.getPendingByLeadUuid(tenantId, leadRow.id);
  if (!pending) {
    const err = new Error('No pending transfer request found for this lead.');
    err.status = 404;
    throw err;
  }

  const isRequester =
    (pending.from_user_id && actor?.id && String(pending.from_user_id) === String(actor.id)) ||
    pending.from_user_name.trim().toLowerCase() === actorName.toLowerCase() ||
    String(leadRow.assigned_to || '').trim().toLowerCase() === actorName.toLowerCase();

  if (!isRequester && actor?.role !== 'ADMIN') {
    const err = new Error('Only the requester or an Admin can cancel this transfer.');
    err.status = 403;
    throw err;
  }

  const resolved = await leadTransferRepository.resolvePendingByLeadUuid(tenantId, leadRow.id, {
    status: 'cancelled',
    resolvedByName: actorName,
    resolutionNote: 'Cancelled by requester/admin',
  });

  await leadRepository.insertFollowUp(
    tenantId,
    leadRow.lead_id,
    `Transfer request cancelled by *${actorName}*. Lead remains with *${leadRow.assigned_to || 'current owner'}*.`,
    'note',
    null,
    actorName
  );

  try {
    websocketService.broadcastToTenant(tenantId, {
      type: 'LEAD_TRANSFER_RESOLVED',
      outcome: 'cancelled',
      leadId: leadRow.id,
      leadCode: leadRow.lead_id,
      customerName: leadRow.customer_name || 'New Inquiry',
      fromUserName: pending.from_user_name,
      toUserName: pending.to_user_name,
      resolvedBy: actorName,
    });
    websocketService.broadcastToTenant(tenantId, { type: 'LEAD_UPDATED', leadId: leadRow.id, leadCode: leadRow.lead_id });
    await broadcastPoolUpdated(tenantId);
  } catch (e) {}

  return {
    transfer: mapTransferRow(resolved),
    lead: rowToLead(await leadRepository.getLeadById(tenantId, leadId)),
  };
}

async function resolvePendingOnLeadStateChange(tenantId, leadUuid, leadCode, { status = 'overridden', actorName = 'System', note = '' } = {}) {
  const resolved = await leadTransferRepository.resolvePendingByLeadUuid(tenantId, leadUuid, {
    status,
    resolvedByName: actorName,
    resolutionNote: note,
  });
  if (!resolved) return null;
  if (leadCode && note) {
    await leadRepository.insertFollowUp(tenantId, leadCode, note, 'note', null, actorName).catch(() => {});
  }
  await broadcastPoolUpdated(tenantId);
  return resolved;
}

module.exports = {
  listCandidates,
  getCombinedLeadPool,
  listPoolPage,
  POOL_PAGE_SIZE,
  getLeadPoolCount,
  broadcastPoolUpdated,
  requestTransfer,
  acceptTransfer,
  declineTransfer,
  cancelTransfer,
  resolvePendingOnLeadStateChange,
};
