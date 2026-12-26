const { readOnly, hostedOn, isConfigured, DEV_NOT_CONFIGURED } = require('./databases');
const { cached, envNumber, failure } = require('./util');

/** AI credits per agency, AI failures, and an estimate of the Gemini spend. */

const CACHE_MS = 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Kept in step with backend/services/planService.js and backend/config/planCatalog.js.
const TRIAL_CREDITS = 300;
const GRACE_DAYS = 3;
const TRIAL_DAYS = Math.max(1, Number.parseInt(process.env.DEFAULT_TRIAL_DAYS, 10) || 14);

// Messages written by backend/services/aiService.js.
const FAILED_CALL = '[aiService] All Gemini models failed to generate content';
const FAILED_ATTEMPT = '[aiService] Model % generateContent failed%';

/** Dates are India dates, as the credit month is. */
const istDay = (ms) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Months from the one holding `fromDay` to the one holding `toDay`, as YYYY-MM. */
function monthsBetween(fromDay, toDay) {
  const months = [];
  let [y, m] = fromDay.split('-').map(Number);
  const last = toDay.slice(0, 7);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    months.push(month);
    if (month >= last) return months;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
}

/**
 * Credits used per agency from `startDay` (India date) until now.
 *
 * Whole months come from the CRM's own totals. A month the window enters
 * part-way needs a snapshot from before that day; when counting had not
 * started by then the answer is null, not a guess.
 */
async function creditsSince(query, startDay, today, trackingSince) {
  const months = monthsBetween(startDay, today);
  const startsMidMonth = !startDay.endsWith('-01');
  if (startsMidMonth && !(trackingSince && trackingSince < startDay)) return null;

  const totals = new Map();
  const add = (id, n) => totals.set(id, (totals.get(id) || 0) + n);

  const monthly = await query('SELECT tenant_id, period, used FROM ai_usage_monthly WHERE period = ANY($1)', [months]);
  const before = new Map();
  if (startsMidMonth) {
    const { rows } = await query(
      `SELECT DISTINCT ON (tenant_id) tenant_id, used
         FROM admin_ai_usage_daily WHERE period = $1 AND day < $2::date
        ORDER BY tenant_id, day DESC`,
      [months[0], startDay]
    );
    rows.forEach((r) => before.set(r.tenant_id, r.used));
  }
  for (const row of monthly.rows) {
    const already = row.period === months[0] ? before.get(row.tenant_id) || 0 : 0;
    add(row.tenant_id, Math.max(0, row.used - already));
  }

  const wallet = await query(
    `SELECT tenant_id, -SUM(credits)::int AS used
       FROM ai_wallet_transactions
      WHERE type IN ('debit', 'refund') AND created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata')
      GROUP BY tenant_id`,
    [startDay]
  );
  wallet.rows.forEach((r) => add(r.tenant_id, Math.max(0, r.used)));
  return totals;
}

const sum = (map) => (map ? [...map.values()].reduce((a, b) => a + b, 0) : null);

/** This month's plan credits for an agency, by the CRM's own rules. -1 means unlimited. */
function monthlyCredits(t, now) {
  if (t.is_suspended) return { limit: 0, status: 'Suspended' };
  if (t.is_paused) return { limit: 0, status: 'Paused' };
  const grace = GRACE_DAYS * DAY_MS;
  if (!t.plan_id || t.plan_id === 'FREE' || t.plan_id === 'TRIAL') {
    const ends = t.plan_expires_at
      ? new Date(t.plan_expires_at).getTime()
      : new Date(t.created_at).getTime() + (TRIAL_DAYS + (Number(t.trial_extended_days) || 0)) * DAY_MS;
    return now < ends + grace ? { limit: TRIAL_CREDITS, status: 'Trial' } : { limit: 0, status: 'Trial ended' };
  }
  if (t.plan_expires_at && now >= new Date(t.plan_expires_at).getTime() + grace) return { limit: 0, status: 'Plan ended' };
  return { limit: t.can_use_ai ? Number(t.ai_actions_per_month) || 0 : 0, status: 'Active' };
}

async function loadFailures(query, today) {
  // Errors logged as text are stored one letter per key, so they are joined before reading.
  const { rows } = await query(
    `WITH failed AS (
       SELECT l.created_at, l.message = $1 AS whole_call,
              COALESCE(CASE WHEN l.context->'err'->>'0' IS NOT NULL
                THEN (SELECT string_agg(e.value, '' ORDER BY e.key::int) FROM jsonb_each_text(l.context->'err') e WHERE e.key ~ '^[0-9]{1,6}$')
                ELSE l.context->>'err' END, '') AS detail
         FROM app_logs l
        WHERE l.created_at >= now() - interval '7 days' AND (l.message = $1 OR l.message LIKE $2)
     )
     SELECT whole_call,
            CASE WHEN detail ~* '"code": ?429|RESOURCE_EXHAUSTED|status code 429' THEN 'limit'
                 WHEN detail ~* 'timeout|ETIMEDOUT|ECONNABORTED' THEN 'timeout'
                 WHEN detail ~* '"code": ?404|status code 404' THEN 'model'
                 WHEN detail ~* '"code": ?40[013]|status code 40[013]' THEN 'rejected'
                 ELSE 'other' END AS reason,
            COUNT(*)::int AS last7,
            (COUNT(*) FILTER (WHERE created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Kolkata')))::int AS today
       FROM failed GROUP BY 1, 2`,
    [FAILED_CALL, FAILED_ATTEMPT, today]
  );
  const collect = (whole) => {
    const out = { today: 0, last7: 0, reasons: { limit: 0, timeout: 0, model: 0, rejected: 0, other: 0 } };
    for (const row of rows.filter((r) => r.whole_call === whole)) {
      out.today += row.today;
      out.last7 += row.last7;
      out.reasons[row.reason] += row.last7;
    }
    return out;
  };
  return { calls: collect(true), attempts: collect(false) };
}

/**
 * Money figures. The CRM does not store Gemini tokens, so spend is credits
 * used x AI_COST_PER_CREDIT_INR; without that setting no amount is shown.
 */
function buildBudget({ monthCredits, prepayCredits, prepayDate }) {
  const costPerCredit = envNumber('AI_COST_PER_CREDIT_INR');
  const monthlyBudget = envNumber('AI_MONTHLY_BUDGET_INR');
  const prepayBalance = envNumber('AI_PREPAY_BALANCE_INR');
  const spentThisMonth = costPerCredit === null ? null : monthCredits * costPerCredit;
  const prepaySpent = costPerCredit === null ? null : (prepayCredits ?? monthCredits) * costPerCredit;
  return {
    costPerCredit,
    spentThisMonth,
    monthlyBudget,
    monthlyLeft: monthlyBudget === null || spentThisMonth === null ? null : monthlyBudget - spentThisMonth,
    prepayBalance,
    prepayDate,
    // False when usage since the balance date is unknown and this month's is used instead.
    prepayFromDate: prepayCredits !== null,
    prepaySpent,
    prepayLeft: prepayBalance === null || prepaySpent === null ? null : prepayBalance - prepaySpent,
  };
}

function balanceDate(today) {
  const raw = (process.env.AI_PREPAY_BALANCE_DATE || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) && raw <= today ? raw : null;
}

async function loadAi(query) {
  const now = Date.now();
  const today = istDay(now);
  const monthStart = `${today.slice(0, 7)}-01`;

  const hasSnapshots = (await query(`SELECT to_regclass('public.admin_ai_usage_daily') IS NOT NULL AS yes`)).rows[0].yes;
  const trackingSince = hasSnapshots
    ? (await query('SELECT MIN(day)::text AS day FROM admin_ai_usage_daily')).rows[0].day
    : null;

  // One connection runs one query at a time, so these are in order, not parallel.
  const since = (day) => creditsSince(query, day, today, trackingSince);
  const month = await since(monthStart);
  const windows = {
    today: await since(today),
    last7: await since(addDays(today, -6)),
    last30: await since(addDays(today, -29)),
  };
  const prepayDate = balanceDate(today);
  const prepayCredits = prepayDate ? sum(await since(prepayDate)) : null;
  const failures = await loadFailures(query, today);

  const { rows } = await query(
    `SELECT t.id, COALESCE(NULLIF(t.company_name, ''), t.name) AS name, t.plan_id, t.plan_expires_at, t.created_at,
            t.trial_extended_days, t.is_suspended, t.is_paused, p.can_use_ai, p.ai_actions_per_month,
            COALESCE(u.used, 0) AS plan_used, COALESCE(w.balance, 0) AS wallet
       FROM tenants t
       LEFT JOIN plans p ON p.id = t.plan_id
       LEFT JOIN ai_usage_monthly u ON u.tenant_id = t.id AND u.period = $1
       LEFT JOIN ai_wallets w ON w.tenant_id = t.id
      WHERE LOWER(t.email) NOT IN ('admin@gmail.com', 'admin@ezzysync.com')`,
    [today.slice(0, 7)]
  );

  const used = (map, id) => (map ? map.get(id) || 0 : null);
  const agencies = rows.map((t) => {
    const { limit, status } = monthlyCredits(t, now);
    const planLeft = limit < 0 ? null : Math.max(0, limit - t.plan_used);
    return {
      id: t.id,
      name: t.name,
      planId: t.plan_id || 'TRIAL',
      status,
      limit,
      planUsed: t.plan_used,
      planLeft,
      wallet: t.wallet,
      // What the agency can spend now: null is unlimited, 0 when AI is off for it.
      creditsLeft: limit < 0 ? null : limit === 0 ? 0 : planLeft + t.wallet,
      usedMonth: used(month, t.id),
      usedToday: used(windows.today, t.id),
      usedLast7: used(windows.last7, t.id),
      usedLast30: used(windows.last30, t.id),
    };
  }).sort((a, b) => b.usedMonth - a.usedMonth || a.name.localeCompare(b.name));

  const monthCredits = sum(month);
  return {
    month: today.slice(0, 7),
    trackingSince,
    totals: {
      today: sum(windows.today),
      last7: sum(windows.last7),
      last30: sum(windows.last30),
      month: monthCredits,
      walletBalance: agencies.reduce((n, a) => n + a.wallet, 0),
    },
    failures,
    agencies,
    budget: buildBudget({ monthCredits, prepayCredits, prepayDate }),
  };
}

function getAi(target, refresh) {
  if (!isConfigured(target)) return DEV_NOT_CONFIGURED;
  return cached(`ai:${target}`, CACHE_MS, refresh, async () => {
    try {
      return { ok: true, configured: true, hostedOn: hostedOn(target), ...(await readOnly(target, loadAi)) };
    } catch (err) {
      return failure(err, 'AI usage');
    }
  });
}

module.exports = { getAi };
