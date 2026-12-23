import { useEffect, useState } from 'react';
import { Crown, ArrowUpRight, Users, CalendarClock, Wallet, Plus, Minus, RefreshCcw, Settings2, CheckCircle2 } from 'lucide-react';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import AiUsageMeter from '../common/AiUsageMeter.jsx';
import { getWallet, requestWalletTopUp } from '../../services/aiWalletService';

const SUPPORT_EMAIL = 'support@ezzysync.com';

const FEATURE_LABELS = {
  autopilot_reply: 'AI auto-replies',
  reply_draft: 'AI reply drafts',
  whatsapp_reply: 'AI replies',
  lead_autofill: 'Lead auto-fill',
  ticket_parse: 'Ticket extraction',
  itinerary_pdf: 'PDF extraction',
  pdf_extract: 'PDF extraction',
  itinerary_generate: 'AI itineraries',
  ai: 'AI actions',
};

const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function describeTxn(t) {
  if (t.type === 'topup') return 'Credits purchased';
  if (t.type === 'refund') return `Refund · ${FEATURE_LABELS[t.feature] || 'AI action'}`;
  if (t.type === 'adjustment' && t.order_id) return 'Purchase refunded';
  if (t.type === 'adjustment') return t.note ? `Adjusted by support · ${t.note}` : 'Adjusted by support';
  return `Used · ${FEATURE_LABELS[t.feature] || 'AI actions'}`;
}

function TxnIcon({ type }) {
  if (type === 'debit') return <Minus size={12} className="text-slate-500" />;
  if (type === 'refund') return <RefreshCcw size={12} className="text-blue-500" />;
  if (type === 'adjustment') return <Settings2 size={12} className="text-violet-500" />;
  return <Plus size={12} className="text-emerald-600" />;
}

/**
 * Profile's plan block: what the agency is on, seats, renewal, AI credits
 * and the AI Wallet. Every number is the server's (`/plans/me`,
 * `/ai-wallet`) so it agrees with what the API will actually allow.
 */
export default function SubscriptionCard({ onManagePlan }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const { loading, plan, limits, usage, isExpired, inGrace, graceEndsAt, isTrial, trialDaysLeft, expiresAt, lapsedPlanId } = usePlanStatus();
  const planEnded = isExpired || inGrace;
  const walletBalance = Number(usage?.aiWalletCredits ?? 0);

  const [txns, setTxns] = useState(null);
  const [txnError, setTxnError] = useState(false);

  // Reload the ledger whenever the balance moves (top-up, AI use, refund).
  useEffect(() => {
    let active = true;
    getWallet()
      .then((data) => {
        if (!active) return;
        setTxns(Array.isArray(data?.transactions) ? data.transactions : []);
        setTxnError(false);
      })
      .catch(() => active && setTxnError(true));
    return () => {
      active = false;
    };
  }, [walletBalance]);

  if (loading && !plan) {
    return <div className="skeleton h-72 rounded-2xl w-full" />;
  }

  const status = planEnded
    ? { label: lapsedPlanId ? 'Ended' : 'Trial ended', cls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/40' }
    : isTrial
    ? { label: 'Free trial', cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/40' }
    : { label: 'Active', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/40' };

  const summary = inGrace
    ? `Your ${lapsedPlanId ? 'plan' : 'free trial'} has ended. AI is paused; everything else works until ${fmtDate(graceEndsAt)}, then your account becomes view-only.`
    : isExpired
    ? `Your ${lapsedPlanId ? 'plan' : 'free trial'} has ended and your account is view-only. ${lapsedPlanId ? 'Renew' : 'Choose a plan'} to open everything again. Your data and wallet credits are safe.`
    : isTrial
    ? `Every feature is unlocked during your trial. ${trialDaysLeft ?? 0} ${trialDaysLeft === 1 ? 'day' : 'days'} left.`
    : `${plan?.billingCycle === 'year' ? 'Billed yearly' : 'Billed monthly'}${expiresAt ? ` · renews by ${fmtDate(expiresAt)}` : ''}.`;

  const maxSeats = Number(limits?.maxTeamMembers ?? 0);
  const seatsUsed = Number(usage?.teamMembers ?? 0);
  const extraSeats = Number(limits?.extraSeats ?? 0);

  return (
    <div className="card p-0 overflow-hidden border border-slate-200 dark:border-zinc-800">
      <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-transparent dark:from-amber-500/5 dark:via-orange-500/5 border-b border-slate-100 dark:border-zinc-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#F97316]/10 text-[#F97316] flex items-center justify-center shrink-0">
            <Crown size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-slate-900 dark:text-zinc-100 text-base flex flex-wrap items-center gap-2">
              {plan?.name || 'Your plan'}
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${status.cls}`}>{status.label}</span>
              {plan?.isLegacy && !isExpired && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300">
                  Older plan
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">{summary}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onManagePlan}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold shadow-xs transition cursor-pointer shrink-0"
        >
          {planEnded ? (lapsedPlanId ? 'Renew plan' : 'Choose a plan') : isTrial ? 'Choose a plan' : 'Manage plan'} <ArrowUpRight size={14} />
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 space-y-1">
            <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300 flex items-center gap-1.5">
              <Users size={14} className="text-emerald-500" /> Team logins
            </p>
            <p className="text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
              {maxSeats === 0 ? seatsUsed : `${seatsUsed} / ${maxSeats < 0 ? '∞' : maxSeats}`}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              {extraSeats > 0 ? `Includes ${extraSeats} extra ${extraSeats === 1 ? 'seat' : 'seats'}. ` : ''}
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Extra%20team%20seats`}
                className="font-semibold text-slate-700 dark:text-zinc-300 hover:underline"
              >
                Need more seats?
              </a>
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 space-y-1">
            <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300 flex items-center gap-1.5">
              <CalendarClock size={14} className="text-blue-500" /> {planEnded ? 'Ended on' : isTrial ? 'Trial ends' : 'Paid until'}
            </p>
            <p className="text-lg font-bold text-slate-900 dark:text-zinc-100">
              {expiresAt ? fmtDate(expiresAt) : isTrial ? `${trialDaysLeft ?? 0} days left` : '—'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-1">
              <CheckCircle2 size={12} className="text-emerald-500" /> Every feature included
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800">
            {planEnded ? (
              <p className="text-xs text-slate-600 dark:text-zinc-400">AI is paused until you {lapsedPlanId ? 'renew' : 'choose a plan'}.</p>
            ) : limits && usage ? (
              <AiUsageMeter limits={limits} usage={usage} showTopUp={false} />
            ) : (
              <p className="text-[11px] text-slate-500">AI usage is not available right now.</p>
            )}
          </div>
        </div>

        {/* AI Wallet */}
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800">
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <Wallet size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  AI Wallet: <span className="tabular-nums">{walletBalance.toLocaleString('en-IN')}</span> credits
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Used only after this month&apos;s plan credits run out. Never expires.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => requestWalletTopUp()}
              disabled={!isAdmin || planEnded}
              title={!isAdmin ? 'Only your account admin can buy AI credits' : planEnded ? 'Renew your plan first' : undefined}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-zinc-700 text-xs font-semibold text-slate-800 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus size={14} /> Top up credits
            </button>
          </div>

          <div className="border-t border-slate-100 dark:border-zinc-800 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-2">Recent wallet activity</p>
            {txnError ? (
              <p className="text-xs text-slate-500">Could not load wallet activity. Refresh to try again.</p>
            ) : txns === null ? (
              <div className="space-y-2">
                {[0, 1].map((i) => (
                  <div key={i} className="skeleton h-5 rounded w-full" />
                ))}
              </div>
            ) : txns.length === 0 ? (
              <p className="text-xs text-slate-500">No wallet activity yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-64 overflow-y-auto">
                {txns.map((t) => (
                  <li key={t.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <TxnIcon type={t.type} />
                      </span>
                      <span className="truncate text-slate-700 dark:text-zinc-300">{describeTxn(t)}</span>
                    </span>
                    <span className="flex items-center gap-3 shrink-0">
                      <span className="text-slate-400 hidden sm:inline">{fmtDate(t.created_at)}</span>
                      <span className={`font-semibold tabular-nums ${Number(t.credits) < 0 ? 'text-slate-600 dark:text-zinc-400' : 'text-emerald-600'}`}>
                        {Number(t.credits) > 0 ? '+' : ''}
                        {Number(t.credits).toLocaleString('en-IN')}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
