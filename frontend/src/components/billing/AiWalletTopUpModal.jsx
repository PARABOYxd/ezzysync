import React, { useState } from 'react';
import { Sparkles, Wallet, Check, Loader2, Lock } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useToast } from '../../hooks/useToast.jsx';
import { usePlanCatalog } from '../../hooks/usePlanCatalog.js';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import { openWalletCheckout } from '../../services/aiWalletService';

/**
 * Buy prepaid AI credits. Opened from the AI meter, the Profile page, or
 * automatically when an AI button answers "no credits left".
 *
 * Packs and prices come from the server catalog. Credits land in the wallet
 * only after the server verifies the Razorpay signature, so this shows the
 * new balance from the server's reply, not from what was clicked.
 */
export default function AiWalletTopUpModal({ open, onClose, reason = null, onPurchased }) {
  const { user } = useAuth();
  const toast = useToast();
  const { walletPacks, aiCreditCosts: cost, loading, error } = usePlanCatalog();
  const { usage, limits, isExpired, inGrace, refresh } = usePlanStatus();
  const planEnded = isExpired || inGrace;
  const [buying, setBuying] = useState(null);
  const isAdmin = user?.role === 'ADMIN';

  const walletCredits = Number(usage?.aiWalletCredits ?? 0);
  const monthlyLimit = Number(limits?.aiActionsPerMonth ?? 0);
  const monthlyLeft = monthlyLimit < 0 ? null : Math.max(0, monthlyLimit - Number(usage?.aiActions ?? 0));

  const buy = (pack) => {
    if (buying) return;
    setBuying(pack.id);
    openWalletCheckout({
      pack,
      user,
      onSuccess: async (res) => {
        setBuying(null);
        toast.success(res?.message || 'AI credits added to your wallet.');
        await refresh();
        onPurchased?.(res);
        onClose?.();
      },
      onError: (message) => {
        setBuying(null);
        toast.error(typeof message === 'string' ? message : 'Payment could not be completed.');
      },
      onDismiss: () => setBuying(null),
    });
  };

  return (
    <Modal open={open} onClose={buying ? () => {} : onClose} title="Top up AI credits" size="lg">
      <div className="space-y-5">
        {reason === 'limit' && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
            You&apos;ve used this month&apos;s AI credits. Top up to keep AI replies, drafts and itineraries
            running. Your CRM, leads and manual chats keep working either way.
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
              <Sparkles size={13} className="text-amber-500" /> Plan credits left
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
              {monthlyLeft === null ? 'Unlimited' : monthlyLeft.toLocaleString('en-IN')}
            </p>
            <p className="text-[10.5px] text-slate-400">Reset on the 1st</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
              <Wallet size={13} className="text-emerald-500" /> Wallet credits
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
              {walletCredits.toLocaleString('en-IN')}
            </p>
            <p className="text-[10.5px] text-slate-400">Never expire</p>
          </div>
        </div>

        {planEnded && (
          <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
            <Lock size={13} /> Your plan has ended. Renew your plan first, then top up AI credits.
          </p>
        )}
        {!isAdmin && (
          <p className="text-xs text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
            <Lock size={13} /> Only your account admin can buy AI credits. Ask them to top up.
          </p>
        )}

        {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error} Please refresh and try again.</p>}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-40 rounded-2xl bg-slate-100 dark:bg-zinc-800 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {walletPacks.map((pack) => {
              const isBuying = buying === pack.id;
              const disabled = Boolean(buying) || !isAdmin || planEnded;
              return (
                <div
                  key={pack.id}
                  className={`relative rounded-2xl border p-4 flex flex-col ${
                    pack.popular
                      ? 'border-2 border-[#F97316] bg-orange-50/40 dark:bg-orange-950/10'
                      : 'border-slate-200 dark:border-zinc-800'
                  }`}
                >
                  {pack.popular && (
                    <span className="absolute -top-2.5 left-4 bg-[#F97316] text-white text-[9px] uppercase tracking-widest font-black py-0.5 px-2.5 rounded-full">
                      Recommended
                    </span>
                  )}
                  <p className="text-base font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                    {Number(pack.credits).toLocaleString('en-IN')} credits
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">{pack.perCreditLabel}</p>
                  <p className="mt-3 text-2xl font-black text-slate-900 dark:text-zinc-100 tabular-nums">{pack.priceLabel}</p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    + {pack.gstLabel} GST = {pack.totalWithGstLabel}
                  </p>
                  <button
                    type="button"
                    onClick={() => buy(pack)}
                    disabled={disabled}
                    className={`mt-4 w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                      pack.popular
                        ? 'bg-[#F97316] hover:bg-[#EA580C] text-white'
                        : 'border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200'
                    }`}
                  >
                    {isBuying ? <Loader2 size={14} className="animate-spin" /> : null}
                    {isBuying ? 'Opening payment…' : `Buy for ${pack.totalWithGstLabel}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <ul className="text-[11.5px] text-slate-500 dark:text-zinc-400 space-y-1">
          <li className="flex gap-1.5"><Check size={13} className="text-emerald-500 shrink-0 mt-px" /> Plan credits are used first; wallet credits only after they run out.</li>
          <li className="flex gap-1.5"><Check size={13} className="text-emerald-500 shrink-0 mt-px" /> AI reply or draft {cost.reply_draft || 1} credit · PDF extraction {cost.itinerary_pdf || '–'} · AI itinerary {cost.itinerary_generate || '–'}.</li>
          <li className="flex gap-1.5"><Check size={13} className="text-emerald-500 shrink-0 mt-px" /> Wallet credits never expire. Prices are before 18% GST, shown in full before you pay.</li>
        </ul>
      </div>
    </Modal>
  );
}
