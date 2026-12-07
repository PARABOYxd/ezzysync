const { query } = require('../config/db');
const planService = require('./planService');
const logger = require('../utils/logger').child({ module: 'pdf_download_usage' });

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function currentPeriod(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);
}

function nextResetDate(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const next = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1));
  return next.toISOString().slice(0, 10);
}

async function usedThisPeriod(tenantId, period = currentPeriod()) {
  const { rows } = await query(
    'SELECT used FROM pdf_downloads_monthly WHERE tenant_id = $1 AND period = $2',
    [tenantId, period]
  );
  return rows[0]?.used || 0;
}

/**
 * Atomically consumes one monthly branded itinerary PDF download slot.
 * Free / expired / suspended plans get 0 downloads; paid & trial plans get
 * plan-tiered monthly allowances (Trial: 10, Solo: 50, Pro: 200).
 */
async function tryConsume(tenantId) {
  const limits = await planService.getTenantPlanLimits(tenantId);
  const limit = Number(limits.maxPdfDownloads ?? 0);
  const period = currentPeriod();
  const resetsOn = nextResetDate();

  if (limits.isExpired || limit === 0) {
    return {
      ok: false,
      reason: 'plan',
      used: await usedThisPeriod(tenantId, period),
      limit: 0,
      resetsOn,
    };
  }

  const { rows } = await query(
    `INSERT INTO pdf_downloads_monthly (tenant_id, period, used) VALUES ($1, $2, 1)
     ON CONFLICT (tenant_id, period) DO UPDATE
       SET used = pdf_downloads_monthly.used + 1, updated_at = now()
       WHERE $3::int < 0 OR pdf_downloads_monthly.used < $3::int
     RETURNING used`,
    [tenantId, period, limit]
  );

  if (!rows.length) {
    logger.info({ tenantId, limit }, 'Monthly itinerary PDF download limit reached');
    return { ok: false, reason: 'limit', used: limit, limit, resetsOn };
  }
  return { ok: true, used: rows[0].used, limit, resetsOn };
}

async function refund(tenantId) {
  await query(
    `UPDATE pdf_downloads_monthly SET used = GREATEST(used - 1, 0), updated_at = now()
      WHERE tenant_id = $1 AND period = $2`,
    [tenantId, currentPeriod()]
  ).catch((err) => logger.warn({ err, tenantId }, 'PDF download refund failed'));
}

async function getUsage(tenantId) {
  const limits = await planService.getTenantPlanLimits(tenantId);
  return {
    used: await usedThisPeriod(tenantId),
    limit: Number(limits.maxPdfDownloads ?? 0),
    resetsOn: nextResetDate(),
  };
}

module.exports = {
  tryConsume,
  refund,
  getUsage,
  currentPeriod,
  nextResetDate,
};
