const Razorpay = require('razorpay');
const env = require('../config/env');

/**
 * The one place that talks to Razorpay's Orders API.
 *
 * Kept as its own module so subscription orders and AI Wallet top-ups share
 * it, and so tests can stub `createOrder` without a network call.
 */
function getInstance() {
  return new Razorpay({
    key_id: env.razorpayKeyId,
    key_secret: env.razorpayKeySecret,
  });
}

async function createOrder({ amount, receipt, notes }) {
  return getInstance().orders.create({ amount, currency: 'INR', receipt, notes });
}

module.exports = { createOrder };
