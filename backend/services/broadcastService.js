const { query } = require('../config/db');
const whatsappTemplateRepository = require('../repositories/whatsappTemplateRepository');
const broadcastRepository = require('../repositories/broadcastRepository');
const settingsRepository = require('../repositories/settingsRepository');
const whatsappSendService = require('./whatsappSendService');
const planService = require('./planService');
const { broadcastToTenant } = require('./websocketService');
const logger = require('../utils/logger').child({ module: 'broadcastService' });

// Maximum recipients queued in a single broadcast request and QR Web rolling 24h limit.
const MAX_RECIPIENTS = 200;
const QR_DAILY_LIMIT = 200;
const META_DAILY_LIMIT = 1000;

const GENERIC_NAMES = new Set([
  'new inquiry',
  'new enquiry',
  'whatsapp contact',
  'guest',
  'imported lead',
  'unknown',
  'customer',
  'lead',
]);

const runningTenants = new Set();

function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function isRealCustomerName(name) {
  const clean = String(name || '').trim();
  if (!clean) return false;
  if (GENERIC_NAMES.has(clean.toLowerCase())) return false;
  if (/^\+?\d{6,16}$/.test(clean.replace(/[\s-]/g, ''))) return false;
  return true;
}

/**
 * Replaces supported CRM placeholders cleanly without altering the agent's phrasing.
 * Never reveals internal lead IDs; turns generic names like "New Inquiry" after a
 * greeting ("Hi {{customer_name}},") into a clean greeting ("Hi,").
 */
function renderBroadcastBody(
  templateBody,
  { customerName = '', trip = '', agentName = '', companyName = '', pax = '', departureDate = '' } = {}
) {
  let text = String(templateBody || '');
  const realName = isRealCustomerName(customerName) ? String(customerName).trim() : '';

  if (realName) {
    text = text.replace(/\{\{\s*(?:customer_name|name|fullname|1)\s*\}\}/gi, realName);
  } else {
    text = text
      .replace(
        /\b(Hi|Hello|Hey|Namaste|Dear)\s+\{\{\s*(?:customer_name|name|fullname|1)\s*\}\}/gi,
        (_, greeting) => (greeting.toLowerCase() === 'dear' ? 'Dear Traveller' : greeting)
      )
      .replace(/\{\{\s*(?:customer_name|name|fullname|1)\s*\}\}/gi, 'there');
  }

  const cleanTrip = String(trip || '').trim() || 'your upcoming trip';
  const cleanAgent = String(agentName || '').trim() || 'our team';
  const cleanCompany = String(companyName || '').trim() || 'our team';
  const cleanPax = pax ? String(pax) : '';
  const cleanDate = String(departureDate || '').trim();

  text = text
    .replace(/\{\{\s*(?:trip|interest)\s*\}\}/gi, cleanTrip)
    .replace(/\{\{\s*(?:agent_name|assigned_to)\s*\}\}/gi, cleanAgent)
    .replace(/\{\{\s*company\s*\}\}/gi, cleanCompany);

  if (cleanPax) {
    text = text.replace(/\{\{\s*(?:pax|travelers)\s*\}\}/gi, cleanPax);
  }
  if (cleanDate) {
    text = text.replace(/\{\{\s*(?:date|departure_date)\s*\}\}/gi, cleanDate);
  }

  return text.trim();
}

function safeEmitBroadcastUpdate(tenantId, payload) {
  try {
    broadcastToTenant(tenantId, { type: 'BROADCAST_UPDATED', ...payload });
  } catch (_) {}
}

/**
 * Shared dedup + daily-quota + background queue builder for both Lead broadcasts
 * and Group Batch Roster/Pipeline broadcasts.
 */
async function enqueueRecipientRows(
  tenantId,
  { rawRecipients = [], templateId, userId, sentBy, emptyError = 'None of the selected recipients have a valid phone number.' } = {}
) {
  if (!Array.isArray(rawRecipients) || rawRecipients.length === 0) {
    const err = new Error('Select at least one recipient to message.');
    err.status = 400;
    throw err;
  }
  if (rawRecipients.length > MAX_RECIPIENTS) {
    const err = new Error(`Broadcasts are capped at ${MAX_RECIPIENTS} recipients at a time.`);
    err.status = 400;
    throw err;
  }
  if (!templateId) {
    const err = new Error('Pick a template to send.');
    err.status = 400;
    throw err;
  }

  const template = await whatsappTemplateRepository.getTemplateById(tenantId, templateId);
  if (!template) {
    const err = new Error('Template not found.');
    err.status = 404;
    throw err;
  }

  const seenPhones = new Set();
  const uniqueRows = [];
  let duplicatesRemoved = 0;
  let missingPhoneSkipped = 0;

  for (const r of rawRecipients) {
    const phoneKey = normalizePhoneKey(r.phone);
    if (!phoneKey) {
      missingPhoneSkipped += 1;
      continue;
    }
    if (seenPhones.has(phoneKey)) {
      duplicatesRemoved += 1;
      continue;
    }
    seenPhones.add(phoneKey);
    uniqueRows.push(r);
  }

  if (uniqueRows.length === 0) {
    const err = new Error(emptyError);
    err.status = 400;
    throw err;
  }

  const quota = await getBroadcastQuota(tenantId);
  if (uniqueRows.length > quota.remainingToday) {
    const err = new Error(
      `Daily broadcast limit reached (${quota.usedToday}/${quota.dailyLimit} used in the last 24h). Only ${quota.remainingToday} remaining today.`
    );
    err.status = 400;
    throw err;
  }

  const log = await broadcastRepository.createBroadcastLog(tenantId, {
    templateId,
    templateName: template.name,
    sentBy,
    requestedCount: uniqueRows.length,
    sentCount: 0,
    failedCount: 0,
    status: 'queued',
    userId: userId || null,
  });

  await broadcastRepository.insertRecipients(
    tenantId,
    log.id,
    uniqueRows.map((r) => ({
      leadId: r.leadId || null,
      leadCode: r.leadCode || '',
      customerName: r.customerName || '',
      phone: r.phone || '',
      chatId: null,
      messageId: null,
      sent: false,
      status: 'pending',
    }))
  );

  enqueueTenantBroadcasts(tenantId);

  return {
    queued: true,
    status: 'queued',
    broadcastId: log.id,
    totalCount: uniqueRows.length,
    sentCount: 0,
    duplicatesRemoved,
    missingPhoneSkipped,
    remainingToday: Math.max(0, quota.remainingToday - uniqueRows.length),
    dailyLimit: quota.dailyLimit,
    results: [],
  };
}

/**
 * Queues a broadcast campaign to up to 200 unique-phone leads and returns
 * immediately so large batches never hit the browser HTTP timeout.
 * Never skips opted_out leads (only skips invalid or duplicate phones).
 */
async function broadcastToLeads(tenantId, { leadIds, templateId, userId, sentBy } = {}) {
  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    const err = new Error('Select at least one lead to message.');
    err.status = 400;
    throw err;
  }

  const { rows: matchedLeads } = await query(
    `SELECT id, lead_id, customer_name, phone, interest, assigned_to
     FROM leads
     WHERE tenant_id = $1 AND lead_id = ANY($2::text[]) AND deleted IS NOT TRUE`,
    [tenantId, leadIds]
  );

  const byCode = new Map(matchedLeads.map((r) => [String(r.lead_id), r]));
  const rawRecipients = leadIds
    .map((code) => byCode.get(String(code)))
    .filter(Boolean)
    .map((r) => ({
      leadId: r.id,
      leadCode: r.lead_id,
      customerName: r.customer_name || '',
      phone: r.phone || '',
    }));

  return enqueueRecipientRows(tenantId, {
    rawRecipients,
    templateId,
    userId,
    sentBy,
    emptyError: 'None of the selected leads have a valid phone number.',
  });
}

function enqueueTenantBroadcasts(tenantId) {
  if (!tenantId || runningTenants.has(tenantId)) return;
  runningTenants.add(tenantId);
  setImmediate(async () => {
    try {
      await processTenantBroadcasts(tenantId);
    } catch (err) {
      logger.error({ err, tenantId }, '[Broadcast] Background queue crashed');
    } finally {
      runningTenants.delete(tenantId);
    }
  });
}

async function processTenantBroadcasts(tenantId) {
  const allActive = await broadcastRepository.listActiveBroadcasts();
  const tenantJobs = allActive.filter((b) => String(b.tenant_id) === String(tenantId));
  for (const job of tenantJobs) {
    await runSingleBroadcastJob(tenantId, job);
  }
}

/**
 * An ended plan sends nothing. What is left of the broadcast is cancelled, not
 * parked: renewing weeks later must not send customers an old offer.
 */
async function stopIfReadOnly(tenantId, broadcastId) {
  if (!planService.isReadOnly(await planService.getTenantPlanLimits(tenantId))) return false;
  logger.info({ tenantId, broadcastId }, '[Broadcast] Plan has ended - cancelling the rest of this broadcast');
  await cancelBroadcast(tenantId, broadcastId);
  return true;
}

async function runSingleBroadcastJob(tenantId, job) {
  const broadcastId = job.id;
  if (await stopIfReadOnly(tenantId, broadcastId)) return;
  const template = job.template_id
    ? await whatsappTemplateRepository.getTemplateById(tenantId, job.template_id)
    : null;

  if (!template) {
    await broadcastRepository.updateBroadcastStatus(tenantId, broadcastId, { status: 'failed' });
    safeEmitBroadcastUpdate(tenantId, { broadcastId, status: 'failed' });
    return;
  }

  const settings = await settingsRepository.getSettings(tenantId).catch(() => null);
  let companyName = (settings?.companyName || settings?.company_name || '').trim();
  if (!companyName) {
    const { rows: tRows } = await query(`SELECT name FROM tenants WHERE id = $1`, [tenantId]).catch(() => ({ rows: [] }));
    companyName = (tRows[0]?.name || '').trim();
  }

  await broadcastRepository.updateBroadcastStatus(tenantId, broadcastId, { status: 'running' });
  safeEmitBroadcastUpdate(tenantId, { broadcastId, status: 'running' });

  const pending = await broadcastRepository.listPendingRecipients(broadcastId);
  let sentIndex = 0;

  for (const recipient of pending) {
    if (await stopIfReadOnly(tenantId, broadcastId)) return;

    const currentLog = await broadcastRepository.getBroadcastLog(tenantId, broadcastId);
    if (!currentLog || currentLog.status === 'cancelled') {
      break;
    }

    try {
      const chat = await whatsappSendService.findOrStartChat(tenantId, {
        phone: recipient.phone,
        customerName: isRealCustomerName(recipient.customer_name) ? recipient.customer_name : '',
      });

      let sendResult;
      if (chat.transport === 'cloud_api') {
        const cleanName = isRealCustomerName(recipient.customer_name) ? recipient.customer_name.trim() : 'there';
        sendResult = await whatsappSendService.sendTemplate(tenantId, {
          chat,
          template,
          variables: {
            customer_name: cleanName,
            trip: recipient.lead_interest || 'your trip',
            agent_name: recipient.lead_assigned_to || 'our team',
          },
          userId: job.user_id || null,
        });
      } else {
        if (sentIndex > 0) {
          const delayMs = Math.floor(Math.random() * 5000) + 5000;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }

        const recheck = await broadcastRepository.getBroadcastLog(tenantId, broadcastId);
        if (!recheck || recheck.status === 'cancelled') {
          break;
        }

        const personalizedText = renderBroadcastBody(template.body, {
          customerName: recipient.customer_name,
          trip: recipient.lead_interest,
          agentName: recipient.lead_assigned_to,
          companyName,
          pax: recipient.lead_travelers,
          departureDate: recipient.lead_departure_date,
        });

        sendResult = await whatsappSendService.sendText(tenantId, {
          chat,
          userId: job.user_id || null,
          messageText: personalizedText,
        });
      }

      await broadcastRepository.updateRecipientResult(recipient.id, {
        status: 'sent',
        sent: true,
        chatId: chat.id,
        messageId: sendResult?.messageId || null,
        error: null,
      });
      sentIndex += 1;
    } catch (err) {
      logger.warn({ err, tenantId, recipientId: recipient.id }, '[Broadcast] Could not message this recipient');
      await broadcastRepository.updateRecipientResult(recipient.id, {
        status: 'failed',
        sent: false,
        error: err.message || 'Send failed',
      });
    }

    const updatedLog = await broadcastRepository.syncBroadcastCounts(broadcastId);
    if (sentIndex % 3 === 0 || sentIndex === 1) {
      safeEmitBroadcastUpdate(tenantId, {
        broadcastId,
        status: updatedLog?.status || 'running',
        sentCount: updatedLog?.sent_count || 0,
        failedCount: updatedLog?.failed_count || 0,
        requestedCount: updatedLog?.requested_count || 0,
      });
    }
  }

  const finalCheck = await broadcastRepository.getBroadcastLog(tenantId, broadcastId);
  if (finalCheck && finalCheck.status !== 'cancelled') {
    await broadcastRepository.syncBroadcastCounts(broadcastId);
    const doneLog = await broadcastRepository.updateBroadcastStatus(tenantId, broadcastId, { status: 'completed' });
    safeEmitBroadcastUpdate(tenantId, {
      broadcastId,
      status: 'completed',
      sentCount: doneLog?.sent_count || 0,
      failedCount: doneLog?.failed_count || 0,
      requestedCount: doneLog?.requested_count || 0,
    });
  }
}

async function cancelBroadcast(tenantId, broadcastId) {
  const log = await broadcastRepository.cancelBroadcast(tenantId, broadcastId);
  if (!log) return null;
  safeEmitBroadcastUpdate(tenantId, {
    broadcastId,
    status: 'cancelled',
    sentCount: log.sent_count,
    failedCount: log.failed_count,
    requestedCount: log.requested_count,
  });
  return log;
}

async function resumePendingBroadcasts() {
  const active = await broadcastRepository.listActiveBroadcasts();
  const tenantIds = new Set(active.map((b) => String(b.tenant_id)));
  for (const tenantId of tenantIds) {
    enqueueTenantBroadcasts(tenantId);
  }
  return tenantIds.size;
}

async function getBroadcastQuota(tenantId) {
  const { rows } = await query(
    `SELECT
       COALESCE(COUNT(*) FILTER (WHERE status = 'sent' OR (status IS NULL AND sent = TRUE)), 0)::int AS sent_today,
       COALESCE(COUNT(*) FILTER (WHERE status = 'pending'), 0)::int AS pending_today
     FROM broadcast_recipients
     WHERE tenant_id = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
    [tenantId]
  );
  const sentToday = rows[0]?.sent_today || 0;
  const pendingToday = rows[0]?.pending_today || 0;
  const usedToday = sentToday + pendingToday;

  const settings = await settingsRepository.getSettings(tenantId);
  const isMetaConnected = Boolean(
    (settings?.whatsappPhoneNumberId || settings?.whatsapp_phone_number_id) &&
    (settings?.whatsappAccessToken || settings?.whatsapp_access_token)
  );
  const dailyLimit = isMetaConnected ? META_DAILY_LIMIT : QR_DAILY_LIMIT;

  return {
    sentToday,
    pendingToday,
    usedToday,
    dailyLimit,
    remainingToday: Math.max(0, dailyLimit - usedToday),
    metaLimit: META_DAILY_LIMIT,
    qrSafetyLimit: QR_DAILY_LIMIT,
    metaConnected: isMetaConnected,
  };
}

async function listBroadcasts(tenantId) {
  return broadcastRepository.listBroadcasts(tenantId);
}

async function getBroadcastDetail(tenantId, broadcastId) {
  return broadcastRepository.getBroadcastDetail(tenantId, broadcastId);
}

module.exports = {
  broadcastToLeads,
  enqueueRecipientRows,
  cancelBroadcast,
  resumePendingBroadcasts,
  getBroadcastQuota,
  listBroadcasts,
  getBroadcastDetail,
  renderBroadcastBody,
  isRealCustomerName,
  normalizePhoneKey,
  MAX_RECIPIENTS,
  QR_DAILY_LIMIT,
  META_DAILY_LIMIT,
};
