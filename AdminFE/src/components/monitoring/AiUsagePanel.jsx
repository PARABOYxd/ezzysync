import React, { useState } from 'react';
import { AlertTriangle, IndianRupee, Search, Sparkles } from 'lucide-react';
import { planLabel } from '../../utils/plans';
import {
  Badge, Card, DatabaseNote, ErrorNote, formatDay, formatInr, formatNumber, inputClass, Loading, Meter, RefreshButton, Stat,
  tableHeadClass, Unavailable, useMonitor,
} from './shared';

const REASONS = [
  ['limit', 'Gemini limit reached (429)'],
  ['timeout', 'Timed out'],
  ['model', 'Model does not exist (404)'],
  ['rejected', 'Key or request rejected (400/403)'],
  ['other', 'Other error'],
];

function Failures({ failures }) {
  const { calls, attempts } = failures;
  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="text-slate-500 dark:text-zinc-400 font-semibold">Failed today</div>
          <div className="text-xl font-black text-slate-900 dark:text-zinc-100">{formatNumber(calls.today)}</div>
        </div>
        <div>
          <div className="text-slate-500 dark:text-zinc-400 font-semibold">Failed, last 7 days</div>
          <div className="text-xl font-black text-slate-900 dark:text-zinc-100">{formatNumber(calls.last7)}</div>
        </div>
      </div>
      {(calls.last7 > 0 || attempts.last7 > 0) && (
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={tableHeadClass}>
              <th className="py-2 px-2">Reason, last 7 days</th>
              <th className="py-2 px-2 text-right">Failed calls</th>
              <th className="py-2 px-2 text-right">Failed tries</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
            {REASONS.filter(([key]) => calls.reasons[key] || attempts.reasons[key]).map(([key, label]) => (
              <tr key={key} className="text-slate-600 dark:text-zinc-400">
                <td className="py-1.5 px-2">{label}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{formatNumber(calls.reasons[key])}</td>
                <td className="py-1.5 px-2 text-right tabular-nums">{formatNumber(attempts.reasons[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
        A failed try means one Gemini model did not answer and the next was tried. A failed call means none of them answered.
        The CRM does not count successful calls yet.
      </p>
    </div>
  );
}

function Budget({ budget }) {
  const { costPerCredit, spentThisMonth, monthlyBudget, monthlyLeft, prepayBalance, prepayLeft, prepaySpent, prepayDate, prepayFromDate } = budget;
  const missing = [
    costPerCredit === null && 'AI_COST_PER_CREDIT_INR',
    monthlyBudget === null && 'AI_MONTHLY_BUDGET_INR',
    prepayBalance === null && 'AI_PREPAY_BALANCE_INR',
  ].filter(Boolean);
  const left = (n) => (n >= 0 ? `${formatInr(n)} left` : `${formatInr(-n)} over`);
  return (
    <div className="space-y-4 text-xs">
      {spentThisMonth !== null && monthlyBudget > 0 && (
        <Meter money label="This month's budget" percent={(spentThisMonth / monthlyBudget) * 100} value={`${formatInr(spentThisMonth)} of ${formatInr(monthlyBudget)}`} note={left(monthlyLeft)} />
      )}
      {spentThisMonth !== null && monthlyBudget === null && <p>Estimated spend this month: <b>{formatInr(spentThisMonth)}</b></p>}
      {prepaySpent !== null && prepayBalance > 0 && (
        <Meter
          money
          label="Prepaid balance"
          percent={(prepaySpent / prepayBalance) * 100}
          value={`${formatInr(prepaySpent)} of ${formatInr(prepayBalance)}`}
          note={left(prepayLeft)}
        />
      )}
      {prepaySpent !== null && prepayBalance !== null && (
        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
          {prepayFromDate ? `Balance counted from ${formatDay(prepayDate)}.` : "Balance uses only this month's spend, because usage since the balance date is not known."}
        </p>
      )}
      {missing.length > 0 && (
        <Unavailable info={{ configured: false, message: `Add on the admin server: ${missing.join(', ')}.` }} />
      )}
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
        {costPerCredit !== null && `Estimate: credits used × ${formatInr(costPerCredit)}. `}
        Exact tokens are not saved by the CRM, so check the real bill in Google AI Studio.
      </p>
    </div>
  );
}

const creditsLeftText = (a) => (a.creditsLeft === null ? 'Unlimited' : formatNumber(a.creditsLeft));

function Agencies({ agencies }) {
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const matches = agencies.filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()));
  const shown = showAll || search.trim() ? matches : matches.slice(0, 10);
  return (
    <>
      <div className="relative max-w-xs mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input type="search" aria-label="Search agencies" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search agencies…" className={`${inputClass} w-full !pl-9`} />
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className={tableHeadClass}>
              <th className="py-2.5 px-3">Agency</th>
              <th className="py-2.5 px-3">Plan</th>
              <th className="py-2.5 px-3 text-right">Credits left</th>
              <th className="py-2.5 px-3 text-right">Today</th>
              <th className="py-2.5 px-3 text-right">7 days</th>
              <th className="py-2.5 px-3 text-right">30 days</th>
              <th className="py-2.5 px-3 text-right">This month</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
            {shown.map((a) => (
              <tr key={a.id}>
                <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-zinc-100 min-w-[140px] break-words">{a.name}</td>
                <td className="py-2.5 px-3 whitespace-nowrap">
                  {a.status === 'Trial' || a.status === 'Trial ended'
                    ? <Badge tone={a.status === 'Trial' ? 'good' : 'muted'}>{a.status}</Badge>
                    : <Badge tone={a.status === 'Active' ? 'good' : 'muted'}>{planLabel(a.planId)}{a.status !== 'Active' && ` · ${a.status}`}</Badge>}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                  <b className="text-slate-900 dark:text-zinc-100">{creditsLeftText(a)}</b>
                  {a.creditsLeft === 0 && a.limit !== 0 && <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 ml-1"><AlertTriangle size={11} /> AI stopped</div>}
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {a.limit > 0 && `${formatNumber(a.planLeft)} plan + `}{formatNumber(a.wallet)} wallet
                  </div>
                </td>
                {[a.usedToday, a.usedLast7, a.usedLast30, a.usedMonth].map((n, i) => (
                  <td key={i} className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-zinc-400">{formatNumber(n)}</td>
                ))}
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-500 dark:text-zinc-400 font-semibold">No agencies found.</td></tr>}
          </tbody>
        </table>
      </div>
      {!search.trim() && matches.length > 10 && (
        <button type="button" onClick={() => setShowAll(!showAll)} className="mt-3 text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer">
          {showAll ? 'Show top 10' : `Show all ${matches.length} agencies`}
        </button>
      )}
    </>
  );
}

export default function AiUsagePanel({ env }) {
  const { data, loading, error, reload } = useMonitor('ai', { env });
  const { totals } = data || {};
  const waiting = totals && [totals.today, totals.last7, totals.last30].some((n) => n === null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-zinc-400">AI credits agencies used, India time.</p>
        <RefreshButton onClick={reload} loading={loading} fetchedAt={data?.fetchedAt} />
      </div>
      <ErrorNote message={error} />
      {!data && loading && <Loading label="Loading AI usage…" />}
      {data && !data.ok && <Unavailable info={data} />}
      {data?.ok && (
        <>
          <DatabaseNote env={env} hostedOn={data.hostedOn} />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Stat label="Credits used today" value={formatNumber(totals.today)} />
            <Stat label="Last 7 days" value={formatNumber(totals.last7)} />
            <Stat label="Last 30 days" value={formatNumber(totals.last30)} />
            <Stat label="This month" value={formatNumber(totals.month)} note={`${formatNumber(totals.walletBalance)} wallet credits unused`} />
          </div>
          {waiting && (
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              "-" means not known yet. Daily counting {data.trackingSince ? `started ${formatDay(data.trackingSince)}` : 'has not started'}, and each period fills in once it is fully covered.
            </p>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card title="AI failures" icon={AlertTriangle}><Failures failures={data.failures} /></Card>
            <Card title="Gemini spend (estimate)" icon={IndianRupee}><Budget budget={data.budget} /></Card>
          </div>
          <Card title="Agencies by AI use this month" icon={Sparkles}><Agencies agencies={data.agencies} /></Card>
        </>
      )}
    </div>
  );
}
