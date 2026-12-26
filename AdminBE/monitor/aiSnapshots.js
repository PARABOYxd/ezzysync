const { query } = require('../db');

/**
 * The CRM keeps only a monthly total of the plan credits each agency used, so
 * "today" and "last 7 days" cannot be read from it. This writes that total
 * down several times a day; the difference between two days is a day's usage.
 * It only reads the CRM's table and writes to its own (admin_ai_usage_daily).
 */
const EVERY_MS = 15 * 60 * 1000;
const KEEP_DAYS = 120;

async function takeSnapshot() {
  await query(`
    INSERT INTO admin_ai_usage_daily (tenant_id, day, period, used)
    SELECT tenant_id, (now() AT TIME ZONE 'Asia/Kolkata')::date, period, used
      FROM ai_usage_monthly
     WHERE period = to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')
    ON CONFLICT (tenant_id, day) DO UPDATE SET used = EXCLUDED.used, updated_at = now()
  `);
  await query(`DELETE FROM admin_ai_usage_daily WHERE day < (now() AT TIME ZONE 'Asia/Kolkata')::date - $1::int`, [KEEP_DAYS]);
}

function startAiSnapshots() {
  const run = () => takeSnapshot().catch((err) => console.warn('[Monitor] AI usage snapshot skipped:', err.message));
  run();
  setInterval(run, EVERY_MS).unref();
}

module.exports = { takeSnapshot, startAiSnapshots };
