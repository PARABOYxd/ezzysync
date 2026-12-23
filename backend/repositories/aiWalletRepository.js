const { pool, query } = require('../config/db');

/**
 * The AI Wallet: prepaid AI credits that never expire.
 *
 * `ai_wallets.balance` is the number spent from; `ai_wallet_transactions` is
 * the ledger that explains it. Every change to the balance writes both in the
 * same transaction, and the balance can never go below zero (CHECK + the
 * conditional UPDATE in debit).
 *
 * Functions that take a `client` run inside the caller's transaction, so an AI
 * charge that spans the monthly allowance and the wallet commits or rolls back
 * as one.
 */

async function getBalance(tenantId, db = { query }) {
  const { rows } = await db.query('SELECT balance FROM ai_wallets WHERE tenant_id = $1', [tenantId]);
  return rows[0]?.balance || 0;
}

/**
 * Takes `credits` from the wallet, or takes nothing. Returns the new balance,
 * or null when the wallet does not hold that many.
 */
async function debit(client, tenantId, credits, feature) {
  const { rows } = await client.query(
    `UPDATE ai_wallets SET balance = balance - $2, updated_at = now()
      WHERE tenant_id = $1 AND balance >= $2
      RETURNING balance`,
    [tenantId, credits]
  );
  if (!rows.length) return null;
  await client.query(
    `INSERT INTO ai_wallet_transactions (tenant_id, type, credits, balance_after, feature)
     VALUES ($1, 'debit', $2, $3, $4)`,
    [tenantId, -credits, rows[0].balance, feature || null]
  );
  return rows[0].balance;
}

/** Adds credits back (a refund for an AI call that failed on our side). */
async function refund(tenantId, credits, feature) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const balance = await addCredits(client, tenantId, credits);
    await client.query(
      `INSERT INTO ai_wallet_transactions (tenant_id, type, credits, balance_after, feature)
       VALUES ($1, 'refund', $2, $3, $4)`,
      [tenantId, credits, balance, feature || null]
    );
    await client.query('COMMIT');
    return balance;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function addCredits(client, tenantId, credits) {
  const { rows } = await client.query(
    `INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, $2)
     ON CONFLICT (tenant_id) DO UPDATE
       SET balance = ai_wallets.balance + EXCLUDED.balance, updated_at = now()
     RETURNING balance`,
    [tenantId, credits]
  );
  return rows[0].balance;
}

/**
 * Credits a paid top-up exactly once per order.
 *
 * The ledger row goes in first and is unique per order (partial unique index
 * on order_id WHERE type = 'topup'); only the caller whose insert lands adds
 * to the balance. Verify and the webhook can both arrive for the same payment
 * and the wallet still grows once.
 *
 * @returns {Promise<{ credited: boolean, balance: number }>}
 */
async function creditTopUp(tenantId, credits, orderId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO ai_wallet_transactions (tenant_id, type, credits, balance_after, order_id)
       VALUES ($1, 'topup', $2, 0, $3)
       ON CONFLICT (order_id) WHERE type = 'topup' DO NOTHING
       RETURNING id`,
      [tenantId, credits, orderId]
    );
    if (!inserted.rows.length) {
      await client.query('ROLLBACK');
      return { credited: false, balance: await getBalance(tenantId) };
    }
    const balance = await addCredits(client, tenantId, credits);
    await client.query('UPDATE ai_wallet_transactions SET balance_after = $2 WHERE id = $1', [inserted.rows[0].id, balance]);
    await client.query('COMMIT');
    return { credited: true, balance };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * A manual correction by a super admin (goodwill credit, reversing a refund).
 * A negative adjustment never takes the balance below zero.
 */
async function adjust(tenantId, credits, note) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, 0) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId]
    );
    const { rows } = await client.query(
      `UPDATE ai_wallets SET balance = balance + $2, updated_at = now()
        WHERE tenant_id = $1 AND balance + $2 >= 0
        RETURNING balance`,
      [tenantId, credits]
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return null;
    }
    await client.query(
      `INSERT INTO ai_wallet_transactions (tenant_id, type, credits, balance_after, note)
       VALUES ($1, 'adjustment', $2, $3, $4)`,
      [tenantId, credits, rows[0].balance, note || null]
    );
    await client.query('COMMIT');
    return rows[0].balance;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Recent ledger rows. Debits are collapsed per day and feature so one busy
 * Autopilot day reads as one line, not hundreds.
 */
/**
 * Removes up to `credits` for a refunded top-up, never below zero, once per
 * order. Returns how many credits were actually removed.
 */
async function reverseTopUp(tenantId, credits, orderId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const done = await client.query(
      `SELECT 1 FROM ai_wallet_transactions WHERE tenant_id = $1 AND type = 'adjustment' AND order_id = $2`,
      [tenantId, orderId]
    );
    const credited = await client.query(
      `SELECT 1 FROM ai_wallet_transactions WHERE tenant_id = $1 AND type = 'topup' AND order_id = $2`,
      [tenantId, orderId]
    );
    if (done.rows.length || !credited.rows.length) {
      await client.query('ROLLBACK');
      return { removed: 0, balance: null };
    }
    const { rows } = await client.query(
      `SELECT balance FROM ai_wallets WHERE tenant_id = $1 FOR UPDATE`,
      [tenantId]
    );
    const balance = Number(rows[0]?.balance || 0);
    const removed = Math.min(balance, credits);
    const after = balance - removed;
    if (removed > 0) {
      await client.query(`UPDATE ai_wallets SET balance = $2, updated_at = now() WHERE tenant_id = $1`, [tenantId, after]);
    }
    await client.query(
      `INSERT INTO ai_wallet_transactions (tenant_id, type, credits, balance_after, order_id, note)
       VALUES ($1, 'adjustment', $2, $3, $4, 'Payment refunded')`,
      [tenantId, -removed, after, orderId]
    );
    await client.query('COMMIT');
    return { removed, balance: after };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function listTransactions(tenantId, limit = 20) {
  const { rows } = await query(
    `SELECT * FROM (
       SELECT id::text AS id, type, credits, balance_after, order_id, feature, note, created_at
         FROM ai_wallet_transactions
        WHERE tenant_id = $1 AND type <> 'debit'
       UNION ALL
       SELECT ('debit-' || feature || '-' || day)::text AS id, 'debit' AS type, SUM(credits)::int AS credits,
              NULL::int AS balance_after, NULL AS order_id, feature, NULL AS note, MAX(created_at) AS created_at
         FROM (
           SELECT credits, COALESCE(feature, 'ai') AS feature, created_at,
                  (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day
             FROM ai_wallet_transactions
            WHERE tenant_id = $1 AND type = 'debit'
         ) d
        GROUP BY feature, day
     ) t
     ORDER BY created_at DESC
     LIMIT $2`,
    [tenantId, limit]
  );
  return rows;
}

module.exports = {
  getBalance,
  debit,
  refund,
  creditTopUp,
  adjust,
  listTransactions,
  reverseTopUp,
};
