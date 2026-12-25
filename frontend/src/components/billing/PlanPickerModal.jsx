import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crown, Check, X, Loader2, Lock } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useToast } from '../../hooks/useToast.jsx';
import { usePlanCatalog } from '../../hooks/usePlanCatalog.js';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import { openRazorpayCheckout } from '../../services/paymentService';

const SUPPORT_EMAIL = 'support@ezzysync.com';

/**
 * Choose, renew or upgrade a plan, monthly or yearly.
 *
 * One component for the Profile "Upgrade / Manage" button and the
 * plan-expired paywall, so both show the same server-priced cards. Rules the
 * server also enforces are mirrored here so nobody clicks into a refusal:
 *   - legacy plans (Solo, old Agency Growth) appear only to their own holder;
 *   - an active plan can be renewed but not swapped for a lower one online;
 *   - only the account admin can pay.
 */
export default function PlanPickerModal({ open, onClose, title, subtitle, footer = null, dismissible = true }) {
  const { user } = useAuth();
  const toast = useToast();
  const { plans, loading, error } = usePlanCatalog();
  const { plan: current, isExpired, inGrace, isTrial, lapsedPlanId } = usePlanStatus();
  // In the grace days the old plan is over too: any plan can be chosen.
  const planEnded = isExpired || inGrace;
  const [cycle, setCycle] = useState('month');
  const [buying, setBuying] = useState(null);
  const isAdmin = user?.role === 'ADMIN';

  // Start on the tenant's own billing cycle once it is known.
  useEffect(() => {
    if (open && current?.billingCycle === 'year') setCycle('year');
  }, [open, current?.billingCycle]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && dismissible && !buying) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismissible, buying, onClose]);

  if (!open) return null;

  const activePaidId = !planEnded && !isTrial ? current?.id : null;
  const currentRank = plans.find((p) => p.id === activePaidId)?.rank || 0;
  const visible = plans.filter((p) => !p.legacy || p.id === activePaidId || p.id === lapsedPlanId);
  // Static class names so Tailwind keeps them; 4 cards (a legacy holder) get a
  // 2x2 grid on tablets and one row on wide screens instead of an orphan.
  const gridCols = visible.length >= 4 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3';

  const buy = (plan, planCycle) => {
    if (buying) return;
    setBuying(plan.id);
    openRazorpayCheckout({
      planId: plan.id,
      billingCycle: planCycle,
      planName: plan.name,
      user,
      onSuccess: (res) => {
        toast.success(res?.message || 'Payment successful. Your plan is active.');
        if (res?.token && res?.user) {
          localStorage.setItem('hf_token', res.token);
          localStorage.setItem('hf_user', JSON.stringify(res.user));
          window.location.reload();
          return;
        }
        setBuying(null);
        onClose?.();
      },
      onError: (message) => {
        setBuying(null);
        toast.error(typeof message === 'string' ? message : 'Payment could not be completed.');
      },
      onDismiss: () => setBuying(null),
    });
  };

  const close = () => {
    if (dismissible && !buying) onClose?.();
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-150" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-picker-title"
        className={`bg-white dark:bg-zinc-950 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-2xl w-full ${visible.length >= 4 ? 'max-w-6xl' : 'max-w-4xl'} overflow-hidden flex flex-col max-h-[94dvh]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-zinc-800 flex items-start justify-between gap-3 bg-slate-50/60 dark:bg-zinc-900/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#F97316]/10 text-[#F97316] flex items-center justify-center shrink-0">
              <Crown size={22} />
            </div>
            <div className="min-w-0">
              <h2 id="plan-picker-title" className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-100 tracking-tight">
                {title || 'Choose your plan'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {subtitle || 'Every feature on every plan. Plans differ in team logins, AI credits and storage.'}
              </p>
            </div>
          </div>
          {dismissible && (
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div className="px-4 sm:px-6 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-zinc-800 p-1 bg-slate-50 dark:bg-zinc-900" role="radiogroup" aria-label="Billing cycle">
            {[
              { id: 'month', label: 'Monthly' },
              { id: 'year', label: 'Yearly · 2 months free' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={cycle === opt.id}
                onClick={() => setCycle(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  cycle === opt.id
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">Prices + 18% GST, shown in full at checkout.</p>
        </div>

        {!isAdmin && (
          <p className="mx-4 sm:mx-6 mt-3 text-xs text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
            <Lock size={13} /> Only your account admin can change or pay for the plan.
          </p>
        )}

        {error && (
          <div className="p-6 text-center text-sm text-rose-600 dark:text-rose-400">
            {error} Please refresh, or email {SUPPORT_EMAIL}.
          </div>
        )}

        {loading && (
          <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-72 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/40 animate-pulse" />
            ))}
          </div>
        )}

        {!loading && !error && (
          <div className={`p-4 sm:p-6 overflow-y-auto grid grid-cols-1 gap-4 items-stretch ${gridCols}`}>
            {visible.map((plan) => {
              const yearlyAvailable = Boolean(plan.annualPriceLabel);
              const planCycle = cycle === 'year' && yearlyAvailable ? 'year' : 'month';
              const isCurrent = plan.id === activePaidId;
              const isLapsed = plan.id === lapsedPlanId && planEnded;
              const isLower = Boolean(activePaidId) && plan.purchasable && (plan.rank || 0) < currentRank;
              const price = planCycle === 'year' ? plan.annualPriceLabel : plan.priceLabel;
              const total = planCycle === 'year' ? plan.annualTotalWithGstLabel : plan.totalWithGstLabel;
              const isBuying = buying === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`p-5 rounded-2xl border flex flex-col justify-between relative ${
                    plan.highlight
                      ? 'border-2 border-[#F97316] bg-white dark:bg-zinc-900/80 shadow-lg shadow-orange-500/5'
                      : isCurrent
                      ? 'border-blue-500 bg-blue-50/30 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40'
                  }`}
                >
                  {(plan.badge || isCurrent) && (
                    <span className={`absolute -top-3 left-1/2 -translate-x-1/2 text-white text-[9px] uppercase tracking-widest font-black py-0.5 px-3 rounded-full whitespace-nowrap ${isCurrent ? 'bg-blue-600' : 'bg-[#F97316]'}`}>
                      {isCurrent ? 'Your plan' : plan.badge}
                    </span>
                  )}
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-bold text-slate-900 dark:text-zinc-100 text-sm">{plan.name}</h3>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">{plan.tagline}</p>
                    </div>
                    <div>
                      <div className="flex items-baseline text-slate-900 dark:text-zinc-100">
                        <span className="text-2xl font-black tabular-nums">{price}</span>
                        {plan.purchasable && (
                          <span className="ml-1 text-xs text-slate-500">/{planCycle === 'year' ? 'year' : 'month'}</span>
                        )}
                      </div>
                      {plan.purchasable && (
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                          + GST = {total}
                          {cycle === 'year' && !yearlyAvailable ? ' · monthly only' : ''}
                        </p>
                      )}
                    </div>
                    <ul className="space-y-2 text-xs text-slate-600 dark:text-zinc-300">
                      {plan.features.map((feature) => (
                        <li key={feature.label} className={`flex gap-2 items-start ${feature.included ? '' : 'text-slate-400'}`}>
                          {feature.included ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-px" />
                          ) : (
                            <X className="w-3.5 h-3.5 shrink-0 mt-px" />
                          )}
                          {feature.label}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {plan.purchasable ? (
                    <button
                      type="button"
                      disabled={Boolean(buying) || !isAdmin || isLower}
                      onClick={() => buy(plan, planCycle)}
                      title={isLower ? `To move to a smaller plan, email ${SUPPORT_EMAIL}` : undefined}
                      className={`mt-6 w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold border transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        plan.highlight && !isLower
                          ? 'bg-[#F97316] hover:bg-[#EA580C] text-white border-transparent shadow-md'
                          : isCurrent
                          ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                          : 'border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200'
                      }`}
                    >
                      {isBuying && <Loader2 size={14} className="animate-spin" />}
                      {isBuying
                        ? 'Opening payment…'
                        : isLower
                        ? 'Email support to switch'
                        : isCurrent || isLapsed
                        ? `Renew ${plan.name}`
                        : `Choose ${plan.name}`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => plan.contactUrl && window.open(plan.contactUrl, '_blank', 'noopener,noreferrer')}
                      className="mt-6 w-full py-2.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200 transition cursor-pointer"
                    >
                      Talk to sales
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="px-4 sm:px-6 py-3 border-t border-slate-100 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Need extra team logins? Email <a className="font-semibold text-slate-700 dark:text-zinc-300 hover:underline" href={`mailto:${SUPPORT_EMAIL}?subject=Extra%20team%20seats`}>{SUPPORT_EMAIL}</a>.
          </span>
          {footer}
        </div>
      </div>
    </div>,
    document.body
  );
}
