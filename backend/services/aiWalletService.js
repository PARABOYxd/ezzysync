const env = require('../config/env');
const razorpayClient = require('./razorpayClient');
const planService = require('./planService');
const paymentRepository = require('../repositories/paymentRepository');
const aiWalletRepository = require('../repositories/aiWalletRepository');
const { getWalletPack, getWalletPackCatalog, withGst } = require('../config/planCatalog');
const { ValidationError, AuthorizationError, NotFoundError } = require('../errors/AppError');
const { query } = require('../config/db');
const logger = require('../utils/logger').child({ module: 'ai_wallet' });

/**
 * The AI Wallet: prepaid AI credits, bought in packs, that never expire and
 * are spent only after the month's plan credits run out.
 *
 * Purchase mirrors a subscription: the pack (never the amount) comes from the
 * browser, the price + GST is read from the catalog, the order is recorded
 * before checkout opens, and credits are added exactly once per paid order no
 * matter how many times verify and the webhook report it.
 */

async function getWallet(tenantId) {
  const [balance, transactions] = await Promise.all([
    aiWalletRepository.getBalance(tenantId),
    aiWalletRepository.listTransactions(tenantId, 20),
  ]);
  return { balance, packs: getWalletPackCatalog(), transactions };
}

async function createTopUpOrder(tenantId, userId, packId) {
  const pack = getWalletPack(typeof packId === 'string' ? packId.trim() : '');
  if (!pack) {
    throw new ValidationError('Choose an AI credit pack to continue.');
  }

  // Credits on a locked account could not be used, so they are not sold.
  const limits = await planService.getTenantPlanLimits(tenantId);
  if (planService.hasPlanEnded(limits)) {
    throw new AuthorizationError(
      'Your plan has ended. Renew your plan first, then top up AI credits.',
      'SUBSCRIPTION_REQUIRED'
    );
  }

  const { base, gst, total } = withGst(pack.priceInPaise);
  const order = await razorpayClient.createOrder({
    amount: total,
    receipt: `ai_${pack.id}_${tenantId.substring(0, 8)}_${Date.now()}`,
    notes: { tenantId, userId: userId || '', packId: pack.id, credits: String(pack.credits), kind: 'ai_wallet' },
  });

  await paymentRepository.createPaymentRecord({
    tenantId,
    userId,
    orderId: order.id,
    planId: pack.id,
    amount: total,
    currency: 'INR',
    kind: 'ai_wallet',
    credits: pack.credits,
    baseAmount: base,
    gstAmount: gst,
  });

  return {
    ...order,
    key_id: env.razorpayKeyId,
    packId: pack.id,
    credits: pack.credits,
    baseAmount: base,
    gstAmount: gst,
  };
}

/**
 * Adds a paid pack's credits to the wallet, once.
 *
 * `tenantId` must own the order. Credits come from the order row (written at
 * creation from the catalog), never from the caller.
 *
 * @returns {Promise<{ credited: boolean, balance: number, credits: number }>}
 */
async function completeTopUp({ tenantId, orderId, paymentId = null, signature = null, rawResponse = null }) {
  const order = orderId ? await paymentRepository.findPaymentByOrderId(orderId) : null;
  if (!order || order.kind !== 'ai_wallet' || order.tenant_id !== tenantId) {
    throw new ValidationError('That payment could not be matched to an AI credit purchase. Please contact support.');
  }
  const credits = Number(order.credits) || getWalletPack(order.plan_id)?.credits || 0;
  if (credits <= 0) {
    throw new ValidationError('That payment could not be matched to an AI credit pack. Please contact support.');
  }

  if (order.status === 'refunded') {
    logger.warn({ tenantId, orderId }, 'Capture arrived for a refunded AI Wallet order - not credited');
    return { credited: false, balance: await aiWalletRepository.getBalance(tenantId), credits };
  }

  await paymentRepository.markCapturedOnce({ orderId, paymentId, signature, rawResponse });
  const result = await aiWalletRepository.creditTopUp(tenantId, credits, orderId);
  if (result.credited) {
    logger.info({ tenantId, orderId, credits, balance: result.balance }, 'AI Wallet topped up');
  }
  return { ...result, credits };
}

/** A top-up payment was refunded: take its credits back (as many as remain). */
async function reverseTopUp(payment) {
  const credits = Number(payment.credits) || getWalletPack(payment.plan_id)?.credits || 0;
  if (credits <= 0) return { removed: 0 };
  const result = await aiWalletRepository.reverseTopUp(payment.tenant_id, credits, payment.order_id);
  if (result.removed < credits && result.balance !== null) {
    logger.warn(
      { tenantId: payment.tenant_id, orderId: payment.order_id, credits, removed: result.removed },
      'Refunded AI Wallet top-up had already been partly spent'
    );
  }
  return result;
}

/** Super admin correction, logged in the ledger with a reason. */
async function adjustBalance(tenantId, credits, note) {
  const n = Number(credits);
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 1000000) {
    throw new ValidationError('Enter a whole number of credits (positive to add, negative to remove).');
  }
  const reason = typeof note === 'string' ? note.trim().slice(0, 200) : '';
  if (!reason) {
    throw new ValidationError('Add a short reason for the adjustment.');
  }
  const { rows } = await query('SELECT 1 FROM tenants WHERE id = $1', [tenantId]);
  if (!rows.length) {
    throw new NotFoundError('Agency not found.');
  }
  const balance = await aiWalletRepository.adjust(tenantId, n, reason);
  if (balance === null) {
    throw new ValidationError('That would take the wallet below zero.');
  }
  return { balance };
}

module.exports = { getWallet, createTopUpOrder, completeTopUp, reverseTopUp, adjustBalance };
