/**
 * Puts a LOCAL test login into a plan / AI credit state, to look at it by hand:
 *
 *   node qa/scripts/test-state.mjs plan5 view-only
 *
 * Works only on *@ezzysync.local logins in a database on this computer.
 */
import { sql, closeBackend } from '../tests/support/tenant.js';

const SET_USED = `INSERT INTO ai_usage_monthly (tenant_id, period, used)
  VALUES ($1, to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'), $2)
  ON CONFLICT (tenant_id, period) DO UPDATE SET used = EXCLUDED.used`;
const SET_WALLET = `INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, $2)
  ON CONFLICT (tenant_id) DO UPDATE SET balance = EXCLUDED.balance`;
const plan = (id, offset) => sql(`UPDATE tenants SET plan_id = 'GROWTH', plan_expires_at = now() + $2::interval WHERE id = $1`, [id, offset]);
const credits = async (id, used, wallet) => { await sql(SET_USED, [id, used]); await sql(SET_WALLET, [id, wallet]); };
const ai = (id, chosen, notice) => sql(
  `UPDATE settings SET ai_autopilot_enabled = TRUE, ai_autofill_enabled = TRUE, ai_notice_pending = $3,
          ai_choice_at = CASE WHEN $2 THEN now() END WHERE tenant_id = $1`, [id, chosen, notice]);
const normal = async (id) => { await plan(id, '30 days'); await credits(id, 0, 0); await ai(id, true, false); };

const STATES = {
  normal,
  notice: async (id) => { await normal(id); await ai(id, true, true); },
  ask: async (id) => { await normal(id); await ai(id, false, false); },
  'credits-80': async (id) => { await normal(id); await credits(id, 6400, 0); },
  wallet: async (id) => { await normal(id); await credits(id, 8000, 450); },
  empty: async (id) => { await normal(id); await credits(id, 8000, 0); },
  grace: async (id) => { await normal(id); await plan(id, '-1 day'); },
  'view-only': async (id) => { await normal(id); await plan(id, '-4 days'); },
};

const [login, state] = process.argv.slice(2);
try {
  if (!login || !STATES[state]) throw new Error(`Use: node qa/scripts/test-state.mjs <plan5|plan1|expired> <${Object.keys(STATES).join('|')}>`);
  const { rows: [db] } = await sql(`SELECT inet_server_addr() IS NULL OR inet_server_addr() <<= '127.0.0.0/8' OR host(inet_server_addr()) = '::1' AS local`);
  if (!db.local) throw new Error('Refused: this database is not on this computer.');
  const { rows: [user] } = await sql('SELECT tenant_id FROM users WHERE email = $1', [`${login}@ezzysync.local`]);
  if (!user) throw new Error(`No login ${login}@ezzysync.local here.`);
  await STATES[state](user.tenant_id);
  console.log(`${login}@ezzysync.local is now: ${state}. Wait 30 seconds, then refresh the CRM.`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await closeBackend();
}
