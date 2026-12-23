const { pool, query } = require('../config/db');
const planService = require('./planService');
const aiWalletRepository = require('../repositories/aiWalletRepository');
const { getAiCreditCost } = require('../config/planCatalog');
const logger = require('../utils/logger').child({ module: 'ai_usage' });

/**
 * AI credits: the monthly plan allowance, then the AI Wallet.
 *
 * Every AI call an agency causes costs credits, weighted by how heavy it is
 * (config/planCatalog.js AI_CREDIT_COSTS): a reply, draft or lead auto-fill
 * is 1, a PDF/ticket extraction 2, a full AI itinerary 5. Each plan includes
 * so many credits per calendar month (Starter 2,000, Growth 8,000; -1
 * unlimited); beyond that, credits come from the prepaid AI Wallet.
 *
 * Months are India time: an agency in Jaipur expects its allowance to reset
 * at its own midnight on the 1st, not at 5:30 am.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function currentPeriod(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);
}

/** The 1st of next month (IST), as 'YYYY-MM-DD', for "resets on" messages. */
function nextResetDate(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const next = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1));
  return next.toISOString().slice(0, 10);
}

async function usedThisPeriod(tenantId, period = currentPeriod()) {
  const { rows } = await query(
    'SELECT used FROM ai_usage_monthly WHERE tenant_id = $1 AND period = $2',
    [tenantId, period]
  );
  return rows[0]?.used || 0;
}

/** Share of the monthly credits at which the agency is warned. */
const LOW_CREDITS_AT = 0.8;

/**
 * Where the agency's credits stand, for the alert at the top of the CRM:
 *   low    - 80% of this month's plan credits are used
 *   wallet - plan credits are finished, the AI Wallet is paying
 *   empty  - both are finished, so AI has stopped (the CRM has not)
 */
function creditAlertLevel({ limit, used, walletCredits }) {
  if (limit <= 0) return null;
  if (used >= limit) return walletCredits > 0 ? 'wallet' : 'empty';
  return used >= limit * LOW_CREDITS_AT ? 'low' : null;
}

/** Background AI spends credits with nobody watching, so open screens are told at 80%, 100% and wallet-empty. */
function announceIfThresholdCrossed(tenantId, { limit, usedBefore, usedAfter, walletCredits }) {
  if (limit <= 0) return;
  const crossed = (mark) => usedBefore < mark && usedAfter >= mark;
  if (!crossed(limit * LOW_CREDITS_AT) && !crossed(limit) && walletCredits !== 0) return;
  try {
    require('./websocketService').broadcastToTenant(tenantId, { type: 'AI_CREDITS_ALERT' });
  } catch (err) {
    logger.warn({ err, tenantId }, 'Could not announce the AI credit alert');
  }
}

/**
 * Spends the credits an AI action costs: from this month's plan allowance
 * first, then from the AI Wallet. All or nothing.
 *
 * The monthly row is locked (FOR UPDATE) for the length of the charge, so two
 * AI calls landing at the same moment are serialised per tenant and cannot
 * both squeeze past the last credits; the wallet debit is conditional on the
 * balance, so it can never go negative either.
 *
 * @returns {Promise<{ ok: boolean, reason?: 'plan'|'limit', used: number, limit: number,
 *   resetsOn: string, cost: number, walletCredits?: number,
 *   charge?: { monthly: number, wallet: number, period: string, feature: string } }>}
 */
async function tryConsume(tenantId, feature = 'ai') {
  const limits = await planService.getTenantPlanLimits(tenantId);
  const limit = Number(limits.aiActionsPerMonth ?? 0);
  const cost = getAiCreditCost(feature);
  const period = currentPeriod();
  const resetsOn = nextResetDate();

  // A plan with no AI allowance at all is a plan without AI, not one whose
  // AI is paid entirely from the wallet - as before the wallet existed.
  if (!limits.canUseAi || limit === 0) {
    return { ok: false, reason: 'plan', used: await usedThisPeriod(tenantId, period), limit: 0, resetsOn, cost };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ($1, $2, 0)
       ON CONFLICT (tenant_id, period) DO NOTHING`,
      [tenantId, period]
    );
    const { rows } = await client.query(
      'SELECT used FROM ai_usage_monthly WHERE tenant_id = $1 AND period = $2 FOR UPDATE',
      [tenantId, period]
    );
    const used = rows[0]?.used || 0;
    const monthlyLeft = limit < 0 ? Infinity : Math.max(0, limit - used);
    const fromMonthly = Math.min(cost, monthlyLeft);
    const fromWallet = cost - fromMonthly;

    let walletCredits = null;
    if (fromWallet > 0) {
      walletCredits = await aiWalletRepository.debit(client, tenantId, fromWallet, feature);
      if (walletCredits === null) {
        await client.query('ROLLBACK');
        logger.info({ tenantId, feature, cost, limit }, 'AI credits used up (monthly and wallet)');
        return {
          ok: false,
          reason: 'limit',
          used,
          limit,
          resetsOn,
          cost,
          walletCredits: await aiWalletRepository.getBalance(tenantId),
        };
      }
    }

    if (fromMonthly > 0) {
      await client.query(
        `UPDATE ai_usage_monthly SET used = used + $3, updated_at = now()
          WHERE tenant_id = $1 AND period = $2`,
        [tenantId, period, fromMonthly]
      );
    }
    await client.query('COMMIT');
    announceIfThresholdCrossed(tenantId, { limit, usedBefore: used, usedAfter: used + fromMonthly, walletCredits });

    return {
      ok: true,
      used: used + fromMonthly,
      limit,
      resetsOn,
      cost,
      ...(walletCredits !== null && { walletCredits }),
      charge: { monthly: fromMonthly, wallet: fromWallet, period, feature },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Whether the tenant could pay for this feature right now (monthly credits
 * left plus wallet), without spending anything.
 *
 * For gates that may still decide not to call the AI after passing (the
 * webhook waits out a burst and only answers the last message): they check
 * here, and tryConsume() is called at the one point the model is really used.
 */
async function hasAllowance(tenantId, feature = 'ai') {
  const limits = await planService.getTenantPlanLimits(tenantId);
  const limit = Number(limits.aiActionsPerMonth ?? 0);
  if (!limits.canUseAi || limit === 0) return false;
  if (limit < 0) return true;
  const cost = getAiCreditCost(feature);
  const monthlyLeft = Math.max(0, limit - (await usedThisPeriod(tenantId)));
  if (monthlyLeft >= cost) return true;
  return monthlyLeft + (await aiWalletRepository.getBalance(tenantId)) >= cost;
}

/**
 * Gives a charge back - for a call that failed on our side, not the user's.
 * Each part returns to the bucket it came from, and the monthly part to the
 * month it was taken in (a call that straddles midnight on the 1st must not
 * refund into the new month).
 *
 * Called without a charge (older call sites), it returns one monthly credit.
 */
async function refund(tenantId, charge = null) {
  const monthly = charge ? Number(charge.monthly) || 0 : 1;
  const wallet = charge ? Number(charge.wallet) || 0 : 0;
  const period = charge?.period || currentPeriod();
  try {
    if (monthly > 0) {
      await query(
        `UPDATE ai_usage_monthly SET used = GREATEST(used - $3, 0), updated_at = now()
          WHERE tenant_id = $1 AND period = $2`,
        [tenantId, period, monthly]
      );
    }
    if (wallet > 0) {
      await aiWalletRepository.refund(tenantId, wallet, charge?.feature);
    }
  } catch (err) {
    logger.warn({ err, tenantId, charge }, 'AI usage refund failed');
  }
}

/** What the plan page shows: used and allowed this month, plus the wallet. */
async function getUsage(tenantId) {
  const limits = await planService.getTenantPlanLimits(tenantId);
  const [used, walletCredits] = await Promise.all([
    usedThisPeriod(tenantId),
    aiWalletRepository.getBalance(tenantId),
  ]);
  const limit = limits.canUseAi ? Number(limits.aiActionsPerMonth ?? 0) : 0;
  return {
    used,
    limit,
    walletCredits,
    alert: creditAlertLevel({ limit, used, walletCredits }),
    period: currentPeriod(),
    resetsOn: nextResetDate(),
  };
}

/** The message an agent sees when the allowance is gone. */
function limitMessage({ reason, limit, resetsOn, cost = 1 }) {
  if (reason === 'plan') return 'AI is not available on your account right now. Please choose a plan to use AI.';
  const resets = new Date(`${resetsOn}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const needs = cost > 1 ? `This needs ${cost} AI credits. ` : '';
  return `${needs}You have used your ${Number(limit).toLocaleString('en-IN')} AI credits for this month and your AI Wallet is empty. Top up your AI Wallet to continue, or wait until ${resets}.`;
}

module.exports = { tryConsume, hasAllowance, refund, getUsage, limitMessage, currentPeriod, nextResetDate };
