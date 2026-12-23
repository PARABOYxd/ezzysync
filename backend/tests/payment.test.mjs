import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';
import { db, appRequire, helpers } from './app.mjs';

const { query } = db;
const paymentService = appRequire('../services/paymentService');
const paymentController = appRequire('../controllers/paymentController');
const paymentRepository = appRequire('../repositories/paymentRepository');
const env = appRequire('../config/env');
const razorpayClient = appRequire('../services/razorpayClient');
const planRepository = appRequire('../repositories/planRepository');
const { createTenant, resetTenantData, unique } = helpers;

/**
 * Money moving without a client-visible mistake is the whole job here.
 *
 * Every test below either reproduces an incident this project already had
 * (a cheap plan silently replacing an active expensive one, the amount
 * coming from the browser instead of the price list) or closes a gap that
 * was open (the webhook route accepting an unsigned payload).
 */

/** A webhook request signed the way Razorpay signs it: HMAC of the raw bytes. */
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

function signRazorpay(orderId, paymentId, secret = env.razorpayKeySecret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

describe('Payments', () => {
  beforeEach(async () => {
    await resetTenantData();
  });

  describe('signature verification', () => {
    it('accepts a signature computed with the real secret', () => {
      const orderId = 'order_1';
      const paymentId = 'pay_1';
      const signature = signRazorpay(orderId, paymentId);
      expect(
        paymentService.verifyPaymentSignature({
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: signature,
        })
      ).toBe(true);
    });

    it('rejects a tampered signature', () => {
      expect(
        paymentService.verifyPaymentSignature({
          razorpay_order_id: 'order_1',
          razorpay_payment_id: 'pay_1',
          razorpay_signature: 'not-the-real-one',
        })
      ).toBe(false);
    });

    it('rejects when a field is missing rather than treating it as unsigned-but-ok', () => {
      expect(paymentService.verifyPaymentSignature({ razorpay_order_id: 'order_1' })).toBe(false);
    });

    it('verifies a webhook body the same way, and rejects a tampered one', () => {
      const rawBody = JSON.stringify({ event: 'payment.captured' });
      const signature = crypto.createHmac('sha256', env.razorpayKeySecret).update(rawBody).digest('hex');
      expect(paymentService.verifyWebhookSignature(rawBody, signature, env.razorpayKeySecret)).toBe(true);
      expect(paymentService.verifyWebhookSignature(rawBody, 'wrong', env.razorpayKeySecret)).toBe(false);
    });
  });

  describe('opening a subscription order', () => {
    it('refuses an unrecognised plan before any charge is created', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      await expect(
        paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'NOT_A_PLAN')
      ).rejects.toMatchObject({ status: 400 });
    });

    it('refuses to open a cheaper order while a better plan is still active', async () => {
      // A Starter payment must not replace an active Growth plan - the exact
      // incident that put the guard here (a SOLO payment once replaced PRO).
      const tenant = await createTenant({ planId: 'GROWTH' });
      await expect(
        paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'STARTER')
      ).rejects.toMatchObject({ status: 409 });
    });

    it('refuses an active legacy PRO tenant moving down to Starter', async () => {
      const tenant = await createTenant({ planId: 'PRO' });
      await expect(
        paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'STARTER')
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('completing a payment', () => {
    it('upgrades the tenant and returns a fresh token', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'PRO', amount: 249900,
      });

      const result = await paymentService.completePaymentAndUpgrade({
        tenantId: tenant.tenantId,
        userId: tenant.userId,
        orderId,
        paymentId: unique('pay'),
        signature: 'sig',
      });

      expect(result.token).toBeTruthy();
      expect(result.user.planId).toBe('PRO');

      const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [tenant.tenantId]);
      expect(rows[0].plan_id).toBe('PRO');

      const paid = await query('SELECT status, payment_id FROM payments WHERE order_id = $1', [orderId]);
      expect(paid.rows[0].status).toBe('captured');
      expect(paid.rows[0].payment_id).toBeTruthy();
    });

    it('records the payment but leaves a better active plan unchanged', async () => {
      const tenant = await createTenant(); // active PRO
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'SOLO', amount: 99900,
      });

      const result = await paymentService.completePaymentAndUpgrade({
        tenantId: tenant.tenantId,
        userId: tenant.userId,
        orderId,
        paymentId: unique('pay'),
      });

      expect(result.unchanged).toBe(true);
      expect(result.token).toBeUndefined();

      const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [tenant.tenantId]);
      expect(rows[0].plan_id).toBe('PRO');
    });

    it('trusts the order\'s own plan over a different one the caller supplies', async () => {
      // A caller could open a SOLO order, pay it, then call verify with
      // planId: 'PRO'. The order row is what gets charged, so it - not the
      // request - decides which plan is granted.
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'SOLO', amount: 99900,
      });

      const result = await paymentService.completePaymentAndUpgrade({
        tenantId: tenant.tenantId,
        userId: tenant.userId,
        orderId,
        paymentId: unique('pay'),
        planId: 'PRO', // bait-and-switch attempt
      });

      expect(result.user.planId).toBe('SOLO');
    });

    it('throws when the payment cannot be matched to any real plan', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      await expect(
        paymentService.completePaymentAndUpgrade({
          tenantId: tenant.tenantId,
          userId: tenant.userId,
          orderId: 'never-existed',
          paymentId: 'x',
          planId: 'GARBAGE',
        })
      ).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('verifySubscription (the /verify route)', () => {
    it('rejects when required fields are missing', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const req = { body: {}, user: { tenantId: tenant.tenantId, userId: tenant.userId } };
      const res = mockRes();
      await paymentController.verifySubscription(req, res, () => {});
      expect(res.statusCode).toBe(400);
    });

    it('rejects a bad signature and marks the payment failed', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'PRO', amount: 249900,
      });

      const req = {
        body: { razorpay_order_id: orderId, razorpay_payment_id: 'pay_x', razorpay_signature: 'wrong', planId: 'PRO' },
        user: { tenantId: tenant.tenantId, userId: tenant.userId },
      };
      const res = mockRes();
      await paymentController.verifySubscription(req, res, () => {});

      expect(res.statusCode).toBe(400);
      const { rows } = await query('SELECT status FROM payments WHERE order_id = $1', [orderId]);
      expect(rows[0].status).toBe('failed');
    });

    it('upgrades on a correctly signed payment and returns a token', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'PRO', amount: 249900,
      });
      const paymentId = unique('pay');
      const signature = signRazorpay(orderId, paymentId);

      const req = {
        body: { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature, planId: 'PRO' },
        user: { tenantId: tenant.tenantId, userId: tenant.userId },
      };
      const res = mockRes();
      await paymentController.verifySubscription(req, res, () => {});

      expect(res.statusCode).toBe(200);
      expect(res.body.token).toBeTruthy();
      expect(res.body.planChanged).not.toBe(false);
    });
  });

  describe('the Razorpay webhook', () => {
    it('upgrades the tenant for a known order on order.paid', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'PRO', amount: 249900,
      });

      const req = signedWebhook({
        event: 'order.paid',
        payload: { order: { entity: { id: orderId } }, payment: { entity: { id: unique('pay') } } },
      });
      const res = mockRes();
      await paymentController.handleRazorpayWebhook(req, res);

      expect(res.statusCode).toBe(200);
      const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [tenant.tenantId]);
      expect(rows[0].plan_id).toBe('PRO');
    });

    it('marks a payment failed on payment.failed', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'SOLO', amount: 99900,
      });

      const req = signedWebhook({
        event: 'payment.failed', payload: { payment: { entity: { order_id: orderId, id: unique('pay') } } },
      });
      const res = mockRes();
      await paymentController.handleRazorpayWebhook(req, res);

      expect(res.statusCode).toBe(200);
      const { rows } = await query('SELECT status FROM payments WHERE order_id = $1', [orderId]);
      expect(rows[0].status).toBe('failed');
    });

    it('refuses a webhook with no signature, and does not change the plan', async () => {
      // This was a documented gap: with no header, verification was skipped
      // and the plan was upgraded. Anyone able to create an order could post
      // `order.paid` for it and never pay.
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'SOLO', amount: 99900,
      });

      const req = {
        headers: {}, // no x-razorpay-signature
        rawBody: undefined, // no captured raw body
        body: {
          event: 'order.paid',
          payload: { order: { entity: { id: orderId } }, payment: { entity: { id: unique('pay') } } },
        },
      };
      const res = mockRes();
      await paymentController.handleRazorpayWebhook(req, res);

      expect(res.statusCode).toBe(400);
      const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [tenant.tenantId]);
      expect(rows[0].plan_id).toBe('FREE');
    });

    it('refuses a webhook whose signature does not match the body', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'SOLO', amount: 99900,
      });
      const req = signedWebhook({ event: 'order.paid', payload: { order: { entity: { id: 'some-other-order' } } } });
      req.body = { event: 'order.paid', payload: { order: { entity: { id: orderId } } } };
      req.rawBody = Buffer.from(JSON.stringify(req.body));

      const res = mockRes();
      await paymentController.handleRazorpayWebhook(req, res);
      expect(res.statusCode).toBe(400);
      const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [tenant.tenantId]);
      expect(rows[0].plan_id).toBe('FREE');
    });

    it('ignores an event for an order it has never seen', async () => {
      const req = signedWebhook({
        event: 'order.paid', payload: { order: { entity: { id: 'no-such-order' } }, payment: { entity: { id: 'x' } } },
      });
      const res = mockRes();
      await paymentController.handleRazorpayWebhook(req, res);
      expect(res.statusCode).toBe(200); // Razorpay still gets a 200 so it stops retrying
    });
  });

  describe('pricing, GST and billing cycles', () => {
    let created;
    beforeEach(() => {
      created = [];
      vi.spyOn(razorpayClient, 'createOrder').mockImplementation(async (params) => {
        created.push(params);
        return { id: unique('order_rzp'), amount: params.amount, currency: 'INR' };
      });
    });
    afterEach(() => vi.restoreAllMocks());

    it('charges the plan price plus 18% GST and records the split', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const order = await paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'STARTER');
      expect(created[0].amount).toBe(235882); // 199900 + 35982
      expect(order).toMatchObject({ planId: 'STARTER', billingCycle: 'month', baseAmount: 199900, gstAmount: 35982 });
      const { rows } = await query('SELECT amount, base_amount, gst_amount, kind, billing_cycle FROM payments WHERE order_id = $1', [order.id]);
      expect(rows[0]).toMatchObject({ amount: 235882, base_amount: 199900, gst_amount: 35982, kind: 'subscription', billing_cycle: 'month' });
    });

    it('prices yearly billing at 10 months and grants a year', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const order = await paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'GROWTH', 'year');
      expect(created[0].amount).toBe(3999000 + Math.round(3999000 * 0.18));

      await paymentService.completePaymentAndUpgrade({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId: order.id, paymentId: unique('pay'), signature: 's',
      });
      const { rows } = await query(
        `SELECT plan_id, plan_expires_at > now() + interval '360 days' AS about_a_year FROM tenants WHERE id = $1`,
        [tenant.tenantId]
      );
      expect(rows[0]).toMatchObject({ plan_id: 'GROWTH', about_a_year: true });
    });

    it('refuses an unknown billing cycle', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      await expect(
        paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'STARTER', 'weekly')
      ).rejects.toMatchObject({ status: 400 });
      expect(created).toHaveLength(0);
    });

    it('does not sell legacy plans to new customers', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      await expect(
        paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'SOLO')
      ).rejects.toMatchObject({ status: 400 });
      expect(created).toHaveLength(0);
    });

    it('lets a legacy customer renew their own plan at the old price, monthly only', async () => {
      const tenant = await createTenant({ planId: 'SOLO' });
      await paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'SOLO');
      expect(created[0].amount).toBe(99900 + Math.round(99900 * 0.18));
      await expect(
        paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'SOLO', 'year')
      ).rejects.toMatchObject({ status: 400 });
    });

    it('lets a lapsed legacy customer renew the plan that lapsed', async () => {
      const tenant = await createTenant({ planId: 'PRO' });
      await query(`UPDATE tenants SET plan_expires_at = now() - interval '1 day' WHERE id = $1`, [tenant.tenantId]);
      await paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'PRO');
      expect(created).toHaveLength(1);
    });

    it('lets a legacy customer move up to Growth', async () => {
      const tenant = await createTenant({ planId: 'PRO' });
      await paymentService.createSubscriptionOrder(tenant.tenantId, tenant.userId, 'GROWTH');
      expect(created).toHaveLength(1);
    });
  });

  describe('applying a payment exactly once', () => {
    it('extends a renewal once even when verify and the webhook both arrive', async () => {
      const tenant = await createTenant({ planId: 'STARTER' });
      const before = (await query('SELECT plan_expires_at FROM tenants WHERE id = $1', [tenant.tenantId])).rows[0].plan_expires_at;
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'STARTER', amount: 235882, billingCycle: 'month',
      });
      const paymentId = unique('pay');

      await paymentService.completePaymentAndUpgrade({ tenantId: tenant.tenantId, userId: tenant.userId, orderId, paymentId, signature: 's' });
      const req = signedWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });
      const res = mockRes();
      await paymentController.handleRazorpayWebhook(req, res);
      expect(res.statusCode).toBe(200);

      const { rows } = await query(
        `SELECT (plan_expires_at - $2::timestamptz) < interval '32 days' AS one_month FROM tenants WHERE id = $1`,
        [tenant.tenantId, before]
      );
      expect(rows[0].one_month).toBe(true);
    });

    it('applies a plan concurrently verified twice only once', async () => {
      const tenant = await createTenant({ planId: 'STARTER' });
      const before = (await query('SELECT plan_expires_at FROM tenants WHERE id = $1', [tenant.tenantId])).rows[0].plan_expires_at;
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'STARTER', amount: 235882,
      });
      const args = { tenantId: tenant.tenantId, userId: tenant.userId, orderId, paymentId: unique('pay'), signature: 's' };
      await Promise.all([paymentService.completePaymentAndUpgrade(args), paymentService.completePaymentAndUpgrade(args)]);
      const { rows } = await query(
        `SELECT (plan_expires_at - $2::timestamptz) < interval '32 days' AS one_month FROM tenants WHERE id = $1`,
        [tenant.tenantId, before]
      );
      expect(rows[0].one_month).toBe(true);
    });

    it('refuses to apply another agency\'s order', async () => {
      const owner = await createTenant({ planId: 'FREE' });
      const intruder = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: owner.tenantId, userId: owner.userId, orderId, planId: 'GROWTH', amount: 530882,
      });
      await expect(paymentService.completePaymentAndUpgrade({
        tenantId: intruder.tenantId, userId: intruder.userId, orderId, paymentId: unique('pay'),
      })).rejects.toMatchObject({ status: 400 });
      const { rows } = await query('SELECT plan_id FROM tenants WHERE id = $1', [intruder.tenantId]);
      expect(rows[0].plan_id).toBe('FREE');
    });

    it('does not let a late failure event un-capture a paid order', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'STARTER', amount: 235882,
      });
      await paymentService.completePaymentAndUpgrade({ tenantId: tenant.tenantId, userId: tenant.userId, orderId, paymentId: unique('pay') });
      await paymentRepository.updatePaymentFailed({ orderId, rawResponse: { late: true } });
      const { rows } = await query('SELECT status FROM payments WHERE order_id = $1', [orderId]);
      expect(rows[0].status).toBe('captured');
    });

    it('leaves the order uncaptured when the plan change fails, so a retry applies it', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'GROWTH', amount: 530882,
      });
      const args = { tenantId: tenant.tenantId, userId: tenant.userId, orderId, paymentId: unique('pay') };
      const spy = vi.spyOn(planRepository, 'setTenantPlan').mockRejectedValueOnce(new Error('db blip'));
      await expect(paymentService.completePaymentAndUpgrade(args)).rejects.toThrow('db blip');
      expect((await query('SELECT status FROM payments WHERE order_id = $1', [orderId])).rows[0].status).toBe('created');

      spy.mockRestore();
      await paymentService.completePaymentAndUpgrade(args);
      const { rows } = await query('SELECT plan_id, plan_expires_at > now() AS active FROM tenants WHERE id = $1', [tenant.tenantId]);
      expect(rows[0]).toMatchObject({ plan_id: 'GROWTH', active: true });
    });

    it('never re-applies an order that was refunded', async () => {
      const tenant = await createTenant({ planId: 'FREE' });
      const orderId = unique('order');
      const paymentId = unique('pay');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'STARTER', amount: 235882,
      });
      await paymentService.completePaymentAndUpgrade({ tenantId: tenant.tenantId, userId: tenant.userId, orderId, paymentId });
      const after = (await query('SELECT plan_expires_at FROM tenants WHERE id = $1', [tenant.tenantId])).rows[0].plan_expires_at;

      await paymentController.handleRazorpayWebhook(
        signedWebhook({ event: 'refund.processed', payload: { refund: { entity: { payment_id: paymentId } } } }),
        mockRes()
      );
      const res = mockRes();
      await paymentController.handleRazorpayWebhook(
        signedWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } }),
        res
      );
      const { rows } = await query(
        'SELECT abs(extract(epoch FROM t.plan_expires_at - $2::timestamptz)) < 1 AS same, p.status FROM tenants t JOIN payments p ON p.tenant_id = t.id WHERE t.id = $1 AND p.order_id = $3',
        [tenant.tenantId, after, orderId]
      );
      expect(rows[0]).toMatchObject({ same: true, status: 'refunded' });
    });

    it('does not claim a lower plan when the webhook already kept the better one', async () => {
      const tenant = await createTenant({ planId: 'GROWTH' });
      const orderId = unique('order');
      const paymentId = unique('pay');
      await paymentRepository.createPaymentRecord({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, planId: 'STARTER', amount: 235882,
      });
      await paymentController.handleRazorpayWebhook(
        signedWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: paymentId, order_id: orderId } } } }),
        mockRes()
      );
      const result = await paymentService.completePaymentAndUpgrade({
        tenantId: tenant.tenantId, userId: tenant.userId, orderId, paymentId, signature: 's',
      });
      expect(result.unchanged).toBe(true);
      expect(result.message).toContain('Growth');
      expect((await query('SELECT plan_id FROM tenants WHERE id = $1', [tenant.tenantId])).rows[0].plan_id).toBe('GROWTH');
    });
  });
});
