const { query } = require('../config/db');

/**
 * Records an order before checkout opens. `amount` is the total Razorpay will
 * charge (price + GST); `baseAmount` / `gstAmount` are its split. `planId`
 * holds the plan id for a subscription and the pack id for a wallet top-up.
 */
async function createPaymentRecord({
  tenantId,
  userId,
  orderId,
  planId,
  amount,
  currency = 'INR',
  kind = 'subscription',
  billingCycle = null,
  credits = null,
  baseAmount = null,
  gstAmount = null,
}) {
  const { rows } = await query(
    `INSERT INTO payments (tenant_id, user_id, order_id, plan_id, amount, currency, status,
                           kind, billing_cycle, credits, base_amount, gst_amount)
     VALUES ($1, $2, $3, $4, $5, $6, 'created', $7, $8, $9, $10, $11)
     ON CONFLICT (order_id) DO UPDATE SET amount = EXCLUDED.amount, plan_id = EXCLUDED.plan_id
     RETURNING *`,
    [tenantId, userId, orderId, planId, amount, currency, kind,
      kind === 'subscription' ? billingCycle || 'month' : null, credits, baseAmount, gstAmount]
  );
  return rows[0];
}

/**
 * Marks an order captured if - and only if - it was not captured already.
 *
 * Verify (from the browser) and the webhook (from Razorpay) both arrive for
 * the same payment, often within a second of each other. Only the caller that
 * gets a row back here applies the purchase; the other sees `null` and leaves
 * it alone. Before this, both called setTenantPlan, so renewing the same plan
 * added two months for the price of one.
 */
async function markCapturedOnce({ orderId, paymentId, signature = null, rawResponse = null }, db = { query }) {
  // 'refunded' is final too: a late or redelivered capture webhook for an
  // order that support already refunded must not apply it a second time.
  const { rows } = await db.query(
    `UPDATE payments
        SET status = 'captured',
            payment_id = COALESCE($2, payment_id),
            signature = COALESCE($3, signature),
            raw_response = COALESCE($4, raw_response),
            updated_at = now()
      WHERE order_id = $1 AND status NOT IN ('captured', 'refunded')
      RETURNING *`,
    [orderId, paymentId, signature, rawResponse ? JSON.stringify(rawResponse) : null]
  );
  return rows[0] || null;
}

async function updatePaymentSuccess({ orderId, paymentId, signature, rawResponse = null }) {
  const { rows } = await query(
    `UPDATE payments
     SET status = 'captured',
         payment_id = $2,
         signature = $3,
         raw_response = $4,
         updated_at = now()
     WHERE order_id = $1
     RETURNING *`,
    [orderId, paymentId, signature, rawResponse ? JSON.stringify(rawResponse) : null]
  );
  return rows[0];
}

async function updatePaymentFailed({ orderId, paymentId = null, rawResponse = null }) {
  // A captured payment stays captured: a late or replayed failure event (or a
  // second, tampered verify call) must not flip money we already applied.
  const { rows } = await query(
    `UPDATE payments
     SET status = 'failed',
         payment_id = COALESCE($2, payment_id),
         raw_response = $3,
         updated_at = now()
     WHERE order_id = $1 AND status <> 'captured'
     RETURNING *`,
    [orderId, paymentId, rawResponse ? JSON.stringify(rawResponse) : null]
  );
  return rows[0];
}

/**
 * Moves a payment to `status`, once. Returns the row only when it actually
 * changed, so Razorpay sending both refund.created and refund.processed (or
 * redelivering either) is acted on a single time.
 */
async function updatePaymentStatusByPaymentId(paymentId, status, rawResponse = null) {
  const { rows } = await query(
    `UPDATE payments
     SET status = $2,
         raw_response = $3,
         updated_at = now()
     WHERE payment_id = $1 AND status IS DISTINCT FROM $2
     RETURNING *`,
    [paymentId, status, rawResponse ? JSON.stringify(rawResponse) : null]
  );
  return rows[0];
}

async function findPaymentByOrderId(orderId) {
  const { rows } = await query(`SELECT * FROM payments WHERE order_id = $1`, [orderId]);
  return rows[0];
}

async function findPaymentByPaymentId(paymentId) {
  const { rows } = await query(`SELECT * FROM payments WHERE payment_id = $1`, [paymentId]);
  return rows[0];
}

module.exports = {
  createPaymentRecord,
  markCapturedOnce,
  updatePaymentSuccess,
  updatePaymentFailed,
  updatePaymentStatusByPaymentId,
  findPaymentByOrderId,
  findPaymentByPaymentId,
};
