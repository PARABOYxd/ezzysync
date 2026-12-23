const env = require('../config/env');
const paymentService = require('../services/paymentService');
const paymentRepository = require('../repositories/paymentRepository');

async function createSubscriptionOrder(req, res, next) {
  try {
    // Only the plan comes from the browser. The amount used to come with it,
    // which meant the customer chose what to pay - the service now prices the
    // order itself from the plan catalog.
    const { planId, billingCycle } = req.body;
    const order = await paymentService.createSubscriptionOrder(req.user.tenantId, req.user.userId, planId, billingCycle);
    res.json(order);
  } catch (err) {
    // A missing/unknown plan or downgrade refusal is the caller's mistake and
    // says so plainly; anything else is Razorpay-shaped and gets parsed by
    // the service, which knows what that SDK's errors look like.
    if (!(err.status && err.status < 500)) {
      req.log?.error({ err, apiResponse: err.response?.data || err.error }, 'Error creating subscription order');
    }
    const shaped = paymentService.describeOrderCreationError(err);
    res.status(shaped.status).json(shaped.code ? { message: shaped.message, code: shaped.code } : { message: shaped.message });
  }
}

async function verifySubscription(req, res, next) {
  try {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, planId } = req.body;

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      return res.status(400).json({ message: 'Missing required payment verification parameters.' });
    }
    // Razorpay ids and signatures are short ASCII tokens. Anything else is not
    // a real callback, and a NUL byte in one used to fail the "record this as
    // a failed payment" insert and come back as a 500.
    const RAZORPAY_TOKEN = /^[A-Za-z0-9_]{1,128}$/;
    if (![razorpay_payment_id, razorpay_order_id, razorpay_signature].every((v) => typeof v === 'string' && RAZORPAY_TOKEN.test(v))) {
      return res.status(400).json({ message: 'Payment verification parameters are not valid.' });
    }

    const verified = paymentService.verifyPaymentSignature({
      razorpay_payment_id,
      razorpay_order_id,
      razorpay_signature,
    });

    if (!verified) {
      req.log?.warn({ razorpay_order_id, razorpay_payment_id }, 'Payment signature verification failed');
      await paymentRepository.updatePaymentFailed({
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        rawResponse: { error: 'Signature mismatch' },
      });
      return res.status(400).json({ message: 'Invalid payment signature. Verification failed.' });
    }

    // The plan is read from the order row inside the service; the request's
    // planId is only a fallback for very old orders without one.
    const upgrade = await paymentService.completePaymentAndUpgrade({
      tenantId: req.user.tenantId,
      userId: req.user.userId,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      planId: typeof planId === 'string' ? planId.trim().toUpperCase() : null,
      rawResponse: req.body,
    });

    if (!upgrade) {
      return res.status(404).json({ message: 'User not found after upgrade.' });
    }

    // The service refused to move an active tenant onto a lower plan. The
    // payment is captured and recorded; nothing about their access changed,
    // so there is no new token to hand back.
    if (upgrade.unchanged) {
      req.log?.warn({ razorpay_order_id }, 'Downgrade payment received; plan left unchanged');
      return res.json({ success: true, message: upgrade.message, planChanged: false });
    }

    req.log?.info({ razorpay_order_id, razorpay_payment_id, plan: upgrade.planId }, 'Tenant plan upgraded successfully');
    res.json({
      success: true,
      message: `You're on ${upgrade.planName}${upgrade.billingCycle === 'year' ? ' (yearly)' : ''}. Thank you!`,
      token: upgrade.token,
      user: upgrade.user,
      planId: upgrade.planId,
      billingCycle: upgrade.billingCycle,
    });
  } catch (err) {
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ message: err.message });
    }
    req.log?.error({ err }, 'Error verifying subscription payment');
    res.status(500).json({ message: 'Failed to verify payment subscription.' });
  }
}

/**
 * Razorpay Webhook Handler (POST /api/payments/webhook)
 * Listens for payment.captured, order.paid, payment.failed from Razorpay server
 */
async function handleRazorpayWebhook(req, res) {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const event = req.body.event;
    const payload = req.body.payload;

    req.log?.info({ event, orderId: payload?.order?.entity?.id }, 'Razorpay Webhook received');

    // Mandatory. It used to be checked only when the header was present, so
    // leaving the header off skipped verification: anyone who had created an
    // order (which any logged-in user can) could post `payment.captured` for
    // it here and get the plan upgraded without paying. Razorpay always signs.
    if (typeof signature !== 'string' || !signature || !req.rawBody) {
      req.log?.warn('Razorpay webhook rejected: no signature');
      return res.status(400).json({ message: 'Invalid webhook signature.' });
    }
    const isValid = paymentService.verifyWebhookSignature(req.rawBody, signature, env.razorpayWebhookSecret);
    if (!isValid) {
      req.log?.warn('Razorpay webhook signature verification failed');
      return res.status(400).json({ message: 'Invalid webhook signature.' });
    }

    const result = await paymentService.processWebhookEvent({ event, payload, rawResponse: req.body });
    if (result?.upgraded) {
      req.log?.info({ orderId: result.orderId, tenantId: result.tenantId }, 'Webhook successfully upgraded tenant plan');
    } else if (result?.walletCredited !== undefined) {
      req.log?.info({ orderId: result.orderId, tenantId: result.tenantId, credited: result.walletCredited }, 'Webhook processed AI Wallet top-up');
    } else if (event === 'refund.processed' || event === 'refund.created') {
      req.log?.info({ paymentId: result?.paymentId }, 'Webhook marked payment as refunded');
    }

    res.json({ status: 'ok' });
  } catch (err) {
    req.log?.error({ err }, 'Error handling Razorpay webhook');
    res.status(500).json({ message: 'Webhook processing error' });
  }
}

module.exports = {
  createSubscriptionOrder,
  verifySubscription,
  handleRazorpayWebhook,
};
