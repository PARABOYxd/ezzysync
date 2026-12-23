import React from 'react';
import { Sparkles, Wallet } from 'lucide-react';
import { requestWalletTopUp } from '../../services/aiWalletService';

const resetLabel = (iso) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '';

const fmt = (n) => Number(n).toLocaleString('en-IN');

/**
 * This month's AI credits plus the AI Wallet: used, left, when they reset.
 *
 * `compact` is the one-line hint beside an AI button ("5 credits · 1,840
 * left"), so an agent sees what a click costs before making it; `cost` is
 * that button's price in credits. The full version is the plan page's meter.
 */
export default function AiUsageMeter({ limits, usage, compact = false, cost = 1, className = '', showTopUp = true }) {
  if (!limits || !usage) return null;
  const limit = Number(limits.aiActionsPerMonth ?? 0);
  const used = Number(usage.aiActions ?? 0);
  const wallet = Number(usage.aiWalletCredits ?? 0);

  if (!limits.canUseAi) {
    return compact ? <span className={`text-[10px] text-slate-400 ${className}`}>AI needs an active plan</span> : null;
  }

  const unlimited = limit < 0;
  const monthlyLeft = unlimited ? Infinity : Math.max(0, limit - used);
  const totalLeft = unlimited ? Infinity : monthlyLeft + wallet;
  const pct = unlimited || limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const cannotAfford = !unlimited && totalLeft < cost;
  const tone = cannotAfford ? 'rose' : !unlimited && monthlyLeft === 0 ? 'amber' : pct >= 80 ? 'amber' : 'emerald';
  const bar = { rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500' }[tone];
  const text = { rose: 'text-rose-600', amber: 'text-amber-600', emerald: 'text-slate-500' }[tone];
  const costLabel = `${cost} ${cost === 1 ? 'credit' : 'credits'}`;

  if (compact) {
    return (
      <span
        className={`text-[10px] font-medium ${text} ${className}`}
        title={`${fmt(used)} of ${unlimited ? 'unlimited' : fmt(limit)} plan credits used this month · ${fmt(wallet)} in AI Wallet`}
      >
        {cannotAfford ? (
          <>
            Not enough AI credits ·{' '}
            <button type="button" onClick={() => requestWalletTopUp()} className="underline font-semibold cursor-pointer">
              Top up
            </button>
          </>
        ) : (
          `${costLabel} · ${unlimited ? 'unlimited' : `${fmt(totalLeft)} left`}`
        )}
      </span>
    );
  }

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700 dark:text-zinc-300 flex items-center gap-1.5">
          <Sparkles size={14} className="text-amber-500" /> AI credits this month
        </span>
        <span className="font-bold text-slate-800 dark:text-zinc-100 tabular-nums">
          {fmt(used)} / {unlimited ? '∞' : fmt(limit)}
        </span>
      </div>
      {!unlimited && (
        <div
          className="h-1.5 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden"
          role="progressbar"
          aria-valuenow={used}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-label="AI credits used this month"
        >
          <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className={`text-[11px] font-medium ${text}`}>
        {unlimited
          ? 'Unlimited'
          : monthlyLeft === 0
          ? `Plan credits used · reset ${resetLabel(usage.aiActionsResetOn)}`
          : `${fmt(monthlyLeft)} left · reset ${resetLabel(usage.aiActionsResetOn)}`}
      </p>
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-zinc-800">
        <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400 flex items-center gap-1.5">
          <Wallet size={13} className="text-emerald-500" /> AI Wallet: <strong className="tabular-nums">{fmt(wallet)}</strong>
        </span>
        {showTopUp && (
          <button
            type="button"
            onClick={() => requestWalletTopUp()}
            className="text-[11px] font-semibold text-[#F97316] hover:text-[#EA580C] hover:underline cursor-pointer"
          >
            Top up
          </button>
        )}
      </div>
    </div>
  );
}
