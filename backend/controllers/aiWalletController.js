const aiWalletService = require('../services/aiWalletService');
const paymentService = require('../services/paymentService');
const paymentRepository = require('../repositories/paymentRepository');

// Razorpay ids and signatures are short ASCII tokens; anything else is not a
// real checkout callback.
const RAZORPAY_TOKEN = /^[A-Za-z0-9_]{1,128}$/;

async function getWallet(req, res, next) {
  try {
    res.json(await aiWalletService.getWallet(req.user.tenantId));
  } catch (err) {
    next(err);
  }
}

async function createOrder(req, res) {
  try {
    const order = await aiWalletService.createTopUpOrder(req.user.tenantId, req.user.userId, req.body?.packId);
    res.json(order);
  } catch (err) {
    if (!(err.status && err.status < 500)) {
      req.log?.error({ err, apiResponse: err.response?.data || err.error }, 'Error creating AI Wallet order');
    }
    const shaped = paymentService.describeOrderCreationError(err);
    const code = shaped.code || (err.status && err.status < 500 ? err.code : null);
    res.status(shaped.status).json(code ? { message: shaped.message, code } : { message: shaped.message });
  }
}

async function verify(req, res) {
  try {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = req.body || {};
    if (![razorpay_payment_id, razorpay_order_id, razorpay_signature].every((v) => typeof v === 'string' && RAZORPAY_TOKEN.test(v))) {
      return res.status(400).json({ message: 'Payment verification parameters are not valid.' });
    }

    const order = await paymentRepository.findPaymentByOrderId(razorpay_order_id);
    if (!order || order.tenant_id !== req.user.tenantId || order.kind !== 'ai_wallet') {
      return res.status(404).json({ message: 'That AI credit purchase was not found.' });
    }

    if (!paymentService.verifyPaymentSignature({ razorpay_payment_id, razorpay_order_id, razorpay_signature })) {
      req.log?.warn({ razorpay_order_id }, 'AI Wallet payment signature verification failed');
      await paymentRepository.updatePaymentFailed({
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        rawResponse: { error: 'Signature mismatch' },
      });
      return res.status(400).json({ message: 'Invalid payment signature. Verification failed.' });
    }

    const result = await aiWalletService.completeTopUp({
      tenantId: req.user.tenantId,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      rawResponse: req.body,
    });

    res.json({
      success: true,
      message: `${result.credits.toLocaleString('en-IN')} AI credits added to your wallet.`,
      credits: result.credits,
      balance: result.balance,
    });
  } catch (err) {
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ message: err.message });
    }
    req.log?.error({ err }, 'Error verifying AI Wallet payment');
    res.status(500).json({ message: 'Could not confirm the AI credit payment. If you were charged, the credits will be added automatically within a few minutes.' });
  }
}

module.exports = { getWallet, createOrder, verify };
