import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import { appRequire, helpers, db } from './app.mjs';

const express = appRequire('express');
const request = appRequire('supertest');
const env = appRequire('../config/env');
const aiUsageService = appRequire('../services/aiUsageService');
const aiWalletService = appRequire('../services/aiWalletService');
const aiWalletRepository = appRequire('../repositories/aiWalletRepository');
const paymentController = appRequire('../controllers/paymentController');
const razorpayClient = appRequire('../services/razorpayClient');
const { requireAiAllowance } = appRequire('../middleware/planMiddleware');
const { createTenant, createUser, authHeaderFor, unique } = helpers;
const { query } = db;

/**
 * AI credits are weighted, the month's plan credits are spent first, and the
 * prepaid AI Wallet pays for the rest. Wallet money is real money, so every
 * test here is about it moving exactly once, never below zero, and only
 * inside the agency that paid for it.
 */

async function setUsed(tenantId, used) {
  await query(
    `INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, period) DO UPDATE SET used = EXCLUDED.used`,
    [tenantId, aiUsageService.currentPeriod(), used]
  );
}

async function setWallet(tenantId, balance) {
  await query(
    `INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, $2)
     ON CONFLICT (tenant_id) DO UPDATE SET balance = EXCLUDED.balance`,
    [tenantId, balance]
  );
}

const wallet = (tenantId) => aiWalletRepository.getBalance(tenantId);
const used = async (tenantId) => (await aiUsageService.getUsage(tenantId)).used;

function signedWebhook(body) {
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = crypto.createHmac('sha256', env.razorpayWebhookSecret).update(rawBody).digest('hex');
  return { headers: { 'x-razorpay-signature': signature }, rawBody, body };
}

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (payload) => { res.body = payload; return res; };
  return res;
}

const sign = (orderId, paymentId) =>
  crypto.createHmac('sha256', env.razorpayKeySecret).update(`${orderId}|${paymentId}`).digest('hex');

function walletApi() {
  const app = express();
  app.use(express.json());
  app.use('/api/ai-wallet', appRequire('../routes/aiWalletRoutes'));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => res.status(err.status || 500).json({ message: err.message }));
  return app;
}

describe('weighted AI credits', () => {
  it('charges each feature its own cost', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    expect(await aiUsageService.tryConsume(t.tenantId, 'reply_draft')).toMatchObject({ ok: true, cost: 1, used: 1 });
    expect(await aiUsageService.tryConsume(t.tenantId, 'pdf_extract')).toMatchObject({ ok: true, cost: 2, used: 3 });
    expect(await aiUsageService.tryConsume(t.tenantId, 'itinerary_generate')).toMatchObject({ ok: true, cost: 5, used: 8 });
    expect(await aiUsageService.tryConsume(t.tenantId, 'something_new')).toMatchObject({ ok: true, cost: 1, used: 9 });
  });

  it('spends the month first, then the wallet, splitting one action across both', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 1998); // 2 monthly credits left
    await setWallet(t.tenantId, 10);

    const result = await aiUsageService.tryConsume(t.tenantId, 'itinerary_generate'); // costs 5
    expect(result).toMatchObject({ ok: true, charge: { monthly: 2, wallet: 3 }, walletCredits: 7 });
    expect(await used(t.tenantId)).toBe(2000);
    expect(await wallet(t.tenantId)).toBe(7);
  });

  it('refuses without spending anything when month + wallet cannot cover the cost', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 1999);
    await setWallet(t.tenantId, 3);

    const result = await aiUsageService.tryConsume(t.tenantId, 'itinerary_generate'); // needs 5, has 4
    expect(result).toMatchObject({ ok: false, reason: 'limit', cost: 5, walletCredits: 3 });
    expect(await used(t.tenantId)).toBe(1999);
    expect(await wallet(t.tenantId)).toBe(3);
  });

  it('keeps working from the wallet once the month is used up', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 2000);
    await setWallet(t.tenantId, 2);
    expect(await aiUsageService.tryConsume(t.tenantId, 'reply_draft')).toMatchObject({ ok: true, charge: { monthly: 0, wallet: 1 } });
    expect(await aiUsageService.hasAllowance(t.tenantId, 'reply_draft')).toBe(true);
    expect(await aiUsageService.hasAllowance(t.tenantId, 'pdf_extract')).toBe(false); // 1 left, needs 2
  });

  it('never overdraws the wallet under concurrent calls', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 2000);
    await setWallet(t.tenantId, 4);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => aiUsageService.tryConsume(t.tenantId, 'pdf_extract'))
    );
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(await wallet(t.tenantId)).toBe(0);
  });

  it('refunds each part of a charge to the bucket it came from', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 1998);
    await setWallet(t.tenantId, 10);
    const result = await aiUsageService.tryConsume(t.tenantId, 'itinerary_generate');
    await aiUsageService.refund(t.tenantId, result.charge);
    expect(await used(t.tenantId)).toBe(1998);
    expect(await wallet(t.tenantId)).toBe(10);
    const { rows } = await query(
      `SELECT type, credits FROM ai_wallet_transactions WHERE tenant_id = $1 ORDER BY created_at`,
      [t.tenantId]
    );
    expect(rows.map((r) => [r.type, r.credits])).toEqual([['debit', -3], ['refund', 3]]);
  });

  it('gives the wallet back when an AI route fails on our side', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 2000);
    await setWallet(t.tenantId, 10);
    const app = express();
    app.use((req, res, next) => { req.user = { tenantId: t.tenantId }; next(); });
    app.post('/ai', requireAiAllowance('itinerary_generate'), (req, res) => res.status(503).json({}));
    await request(app).post('/ai');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await wallet(t.tenantId)).toBe(10);
  });

  it('answers 429 with the cost and wallet balance when nothing is left', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setUsed(t.tenantId, 2000);
    await setWallet(t.tenantId, 1);
    const app = express();
    app.use((req, res, next) => { req.user = { tenantId: t.tenantId }; next(); });
    app.post('/ai', requireAiAllowance('itinerary_generate'), (req, res) => res.json({}));
    const res = await request(app).post('/ai');
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: 'AI_LIMIT_REACHED', cost: 5, walletCredits: 1 });
    expect(res.body.message).toMatch(/needs 5 AI credits/);
  });

  it('treats a plan with no monthly AI as no AI, even with wallet credits', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await setWallet(t.tenantId, 100);
    const planService = appRequire('../services/planService');
    const real = await planService.getTenantPlanLimits(t.tenantId);
    vi.spyOn(planService, 'getTenantPlanLimits').mockResolvedValue({ ...real, canUseAi: true, aiActionsPerMonth: 0 });
    try {
      expect(await aiUsageService.tryConsume(t.tenantId, 'reply_draft')).toMatchObject({ ok: false, reason: 'plan' });
      expect(await aiUsageService.hasAllowance(t.tenantId, 'reply_draft')).toBe(false);
    } finally {
      vi.restoreAllMocks();
    }
    expect(await wallet(t.tenantId)).toBe(100);
  });

  it('keeps one agency\'s wallet out of another\'s reach', async () => {
    const a = await createTenant({ planId: 'STARTER' });
    const b = await createTenant({ planId: 'STARTER' });
    await setUsed(b.tenantId, 2000);
    await setWallet(a.tenantId, 100);
    expect((await aiUsageService.tryConsume(b.tenantId, 'reply_draft')).ok).toBe(false);
    expect(await wallet(a.tenantId)).toBe(100);
  });
});

describe('AI Wallet top-ups', () => {
  let created;
  beforeEach(() => {
    created = [];
    vi.spyOn(razorpayClient, 'createOrder').mockImplementation(async (params) => {
      created.push(params);
      return { id: unique('order_ai'), amount: params.amount, currency: 'INR' };
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('prices a pack from the catalog, plus GST', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const order = await aiWalletService.createTopUpOrder(t.tenantId, t.userId, 'pack_1000');
    expect(created[0].amount).toBe(49900 + Math.round(49900 * 0.18));
    expect(order).toMatchObject({ packId: 'pack_1000', credits: 1000, baseAmount: 49900 });
    const { rows } = await query('SELECT kind, credits, plan_id FROM payments WHERE order_id = $1', [order.id]);
    expect(rows[0]).toMatchObject({ kind: 'ai_wallet', credits: 1000, plan_id: 'pack_1000' });
  });

  it('refuses an unknown pack before creating any order', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await expect(aiWalletService.createTopUpOrder(t.tenantId, t.userId, 'pack_free')).rejects.toMatchObject({ status: 400 });
    expect(created).toHaveLength(0);
  });

  it('does not sell credits to an account whose plan has lapsed', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await query(`UPDATE tenants SET plan_expires_at = now() - interval '1 day' WHERE id = $1`, [t.tenantId]);
    await expect(aiWalletService.createTopUpOrder(t.tenantId, t.userId, 'pack_500')).rejects.toMatchObject({ status: 403 });
    expect(created).toHaveLength(0);
  });

  it('credits a paid pack once, however many times verify and the webhook report it', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const order = await aiWalletService.createTopUpOrder(t.tenantId, t.userId, 'pack_500');
    const paymentId = unique('pay');

    await Promise.all([
      aiWalletService.completeTopUp({ tenantId: t.tenantId, orderId: order.id, paymentId }),
      aiWalletService.completeTopUp({ tenantId: t.tenantId, orderId: order.id, paymentId }),
    ]);
    const res = mockRes();
    await paymentController.handleRazorpayWebhook(
      signedWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: order.id } } } }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(await wallet(t.tenantId)).toBe(500);

    const { rows } = await query('SELECT status FROM payments WHERE order_id = $1', [order.id]);
    expect(rows[0].status).toBe('captured');
  });

  it('never moves a wallet order onto the plan path', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const order = await aiWalletService.createTopUpOrder(t.tenantId, t.userId, 'pack_500');
    const res = mockRes();
    await paymentController.handleRazorpayWebhook(
      signedWebhook({ event: 'order.paid', payload: { order: { entity: { id: order.id } }, payment: { entity: { id: unique('pay') } } } }),
      res
    );
    const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [t.tenantId]);
    expect(rows[0].plan_id).toBe('STARTER');
    expect(await wallet(t.tenantId)).toBe(500);
  });

  it('takes the credits back once when a top-up is refunded', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const order = await aiWalletService.createTopUpOrder(t.tenantId, t.userId, 'pack_500');
    const paymentId = unique('pay');
    await aiWalletService.completeTopUp({ tenantId: t.tenantId, orderId: order.id, paymentId });
    await aiUsageService.tryConsume(t.tenantId, 'reply_draft'); // monthly, wallet untouched
    await setWallet(t.tenantId, 450); // 50 already spent from this pack

    for (const event of ['refund.created', 'refund.processed', 'refund.processed']) {
      await paymentController.handleRazorpayWebhook(
        signedWebhook({ event, payload: { refund: { entity: { payment_id: paymentId } } } }),
        mockRes()
      );
    }
    expect(await wallet(t.tenantId)).toBe(0);
    const { rows } = await query(
      `SELECT credits FROM ai_wallet_transactions WHERE tenant_id = $1 AND type = 'adjustment' AND order_id = $2`,
      [t.tenantId, order.id]
    );
    expect(rows.map((r) => r.credits)).toEqual([-450]);

    // A capture redelivered after the refund credits nothing.
    await paymentController.handleRazorpayWebhook(
      signedWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: order.id } } } }),
      mockRes()
    );
    expect(await wallet(t.tenantId)).toBe(0);
  });

  it('refuses to credit another agency\'s order', async () => {
    const owner = await createTenant({ planId: 'STARTER' });
    const intruder = await createTenant({ planId: 'STARTER' });
    const order = await aiWalletService.createTopUpOrder(owner.tenantId, owner.userId, 'pack_2200');
    await expect(
      aiWalletService.completeTopUp({ tenantId: intruder.tenantId, orderId: order.id, paymentId: unique('pay') })
    ).rejects.toMatchObject({ status: 400 });
    expect(await wallet(intruder.tenantId)).toBe(0);
    expect(await wallet(owner.tenantId)).toBe(0);
  });

  describe('the /api/ai-wallet API', () => {
    it('shows the balance, packs and history to any team member', async () => {
      const t = await createTenant({ planId: 'STARTER' });
      await setWallet(t.tenantId, 42);
      const member = await createUser(t.tenantId);
      const res = await request(walletApi()).get('/api/ai-wallet')
        .set('Authorization', authHeaderFor({ tenantId: t.tenantId, userId: member.id, role: 'TEAM_MEMBER' }));
      expect(res.status).toBe(200);
      expect(res.body.balance).toBe(42);
      expect(res.body.packs.map((p) => p.id)).toEqual(['pack_500', 'pack_1000', 'pack_2200']);
      expect(Array.isArray(res.body.transactions)).toBe(true);
    });

    it('lets only the admin buy credits', async () => {
      const t = await createTenant({ planId: 'STARTER' });
      const member = await createUser(t.tenantId);
      const res = await request(walletApi()).post('/api/ai-wallet/create-order').send({ packId: 'pack_500' })
        .set('Authorization', authHeaderFor({ tenantId: t.tenantId, userId: member.id, role: 'TEAM_MEMBER' }));
      expect(res.status).toBe(403);
      expect(created).toHaveLength(0);
    });

    it('credits the wallet on a correctly signed verify', async () => {
      const t = await createTenant({ planId: 'STARTER' });
      const auth = authHeaderFor({ tenantId: t.tenantId, userId: t.userId, role: 'ADMIN' });
      const orderRes = await request(walletApi()).post('/api/ai-wallet/create-order').send({ packId: 'pack_1000' }).set('Authorization', auth);
      expect(orderRes.status).toBe(200);
      const orderId = orderRes.body.id;
      const paymentId = unique('pay');

      const res = await request(walletApi()).post('/api/ai-wallet/verify').set('Authorization', auth).send({
        razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(orderId, paymentId),
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ success: true, credits: 1000, balance: 1000 });
    });

    it('rejects a bad signature without crediting anything', async () => {
      const t = await createTenant({ planId: 'STARTER' });
      const auth = authHeaderFor({ tenantId: t.tenantId, userId: t.userId, role: 'ADMIN' });
      const orderRes = await request(walletApi()).post('/api/ai-wallet/create-order').send({ packId: 'pack_500' }).set('Authorization', auth);
      const res = await request(walletApi()).post('/api/ai-wallet/verify').set('Authorization', auth).send({
        razorpay_order_id: orderRes.body.id, razorpay_payment_id: 'pay_fake', razorpay_signature: 'deadbeef',
      });
      expect(res.status).toBe(400);
      expect(await wallet(t.tenantId)).toBe(0);
      const { rows } = await query('SELECT status FROM payments WHERE order_id = $1', [orderRes.body.id]);
      expect(rows[0].status).toBe('failed');
    });

    it('does not reveal or credit another agency\'s order', async () => {
      const owner = await createTenant({ planId: 'STARTER' });
      const other = await createTenant({ planId: 'STARTER' });
      const order = await aiWalletService.createTopUpOrder(owner.tenantId, owner.userId, 'pack_500');
      const paymentId = unique('pay');
      const res = await request(walletApi()).post('/api/ai-wallet/verify')
        .set('Authorization', authHeaderFor({ tenantId: other.tenantId, userId: other.userId, role: 'ADMIN' }))
        .send({ razorpay_order_id: order.id, razorpay_payment_id: paymentId, razorpay_signature: sign(order.id, paymentId) });
      expect(res.status).toBe(404);
      expect(await wallet(other.tenantId)).toBe(0);
    });
  });
});

describe('super admin adjustments', () => {
  it('adds and removes credits with a reason, never below zero', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    expect(await aiWalletService.adjustBalance(t.tenantId, 50, 'Goodwill')).toEqual({ balance: 50 });
    expect(await aiWalletService.adjustBalance(t.tenantId, -20, 'Correction')).toEqual({ balance: 30 });
    await expect(aiWalletService.adjustBalance(t.tenantId, -31, 'Too much')).rejects.toMatchObject({ status: 400 });
    await expect(aiWalletService.adjustBalance(t.tenantId, 10, '  ')).rejects.toMatchObject({ status: 400 });
    await expect(aiWalletService.adjustBalance(t.tenantId, 1.5, 'Half')).rejects.toMatchObject({ status: 400 });
    expect(await wallet(t.tenantId)).toBe(30);
  });

  it('reports an unknown agency as not found', async () => {
    await expect(
      aiWalletService.adjustBalance('00000000-0000-0000-0000-000000000000', 10, 'x')
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('super admin plan changes', () => {
  const superAdminService = appRequire('../services/superAdminService');
  const admin = { email: 'admin@example.com' };

  it('assigns the new plans and extra seats', async () => {
    const t = await createTenant({ planId: 'FREE' });
    const updated = await superAdminService.updateTenantPlan(t.tenantId, { planId: 'GROWTH', extraSeats: 3 }, admin);
    expect(updated).toMatchObject({ plan_id: 'GROWTH', extra_seats: 3 });
  });

  it('can assign Enterprise, which has a plans row and unlimited logins', async () => {
    const t = await createTenant({ planId: 'FREE' });
    await superAdminService.updateTenantPlan(t.tenantId, { planId: 'ENTERPRISE' }, admin);
    const limits = await appRequire('../services/planService').getTenantPlanLimits(t.tenantId);
    expect(limits).toMatchObject({ id: 'ENTERPRISE', isExpired: false, maxTeamMembers: -1, canUseAi: true });
  });

  it('refuses an unknown plan or a bad seat count', async () => {
    const t = await createTenant({ planId: 'FREE' });
    await expect(superAdminService.updateTenantPlan(t.tenantId, { planId: 'GOLD' }, admin)).rejects.toMatchObject({ status: 400 });
    await expect(superAdminService.updateTenantPlan(t.tenantId, { extraSeats: -1 }, admin)).rejects.toMatchObject({ status: 400 });
    await expect(superAdminService.updateTenantPlan(t.tenantId, { extraSeats: 2.5 }, admin)).rejects.toMatchObject({ status: 400 });
    const { rows } = await query('SELECT plan_id, extra_seats FROM tenants WHERE id = $1', [t.tenantId]);
    expect(rows[0]).toMatchObject({ plan_id: 'FREE', extra_seats: 0 });
  });
});
