import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { dismissAiNotice } from '../../services/aiControlService';
import { requestWalletTopUp } from '../../services/aiWalletService';

const TONES = {
  red: 'bg-rose-700 text-white',
  orange: 'bg-orange-700 text-white',
  amber: 'bg-amber-100 text-amber-950 border-b border-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:border-amber-900',
  blue: 'bg-sky-100 text-sky-950 border-b border-sky-200 dark:bg-sky-950 dark:text-sky-100 dark:border-sky-900',
};
const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const num = (n) => Number(n || 0).toLocaleString('en-IN');

function Banner({ tone, tag, children, action, onDismiss }) {
  return (
    <div role="status" className={`${TONES[tone]} px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 text-xs font-medium shrink-0`}>
      <div className="flex items-start sm:items-center gap-2 min-w-0">
        <span className="px-2 py-0.5 rounded bg-black/15 dark:bg-white/15 font-bold text-[11px] shrink-0">{tag}</span>
        <span className="leading-snug">{children}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
        {action}
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss" className="p-1.5 rounded-lg hover:bg-black/10 cursor-pointer"><X size={15} /></button>
        )}
      </div>
    </div>
  );
}

const actionCls = 'flex-1 sm:flex-none text-center px-3.5 py-1.5 bg-white text-slate-900 hover:bg-slate-100 font-bold rounded-lg shadow-xs cursor-pointer';

/**
 * The one account message at the top of the CRM: the most important of plan
 * ended, last days to renew, AI credits, and the AI switches. Never two at once.
 */
export default function AccountBanner({ onRenew, onChooseAi }) {
  const { user } = useAuth();
  const { plan, limits, usage, aiControl, isExpired, isReadOnly, inGrace, graceEndsAt, graceDaysLeft, lapsedPlanId } = usePlanStatus();
  const isAdmin = user?.role === 'ADMIN';
  const alert = usage?.aiAlert || null;

  // A credit warning is dismissed for this month and this level only, so the
  // 100% one still appears after the 80% one was closed.
  const alertKey = alert ? `ai_alert_seen:${user?.tenantId || ''}:${alert}:${usage?.aiActionsResetOn}` : '';
  const [closed, setClosed] = useState({});
  const alertClosed = alertKey && (closed[alertKey] || localStorage.getItem(alertKey) === '1');
  const closeAlert = () => {
    localStorage.setItem(alertKey, '1');
    setClosed((c) => ({ ...c, [alertKey]: true }));
  };

  if (!plan) return null;
  const what = lapsedPlanId ? 'plan' : 'free trial';
  const renew = isAdmin
    ? <button type="button" onClick={onRenew} className={actionCls}>{lapsedPlanId ? 'Renew plan' : 'Choose a plan'}</button>
    : null;

  if (isExpired) {
    return (
      <Banner tone="red" tag={isReadOnly ? 'View only' : plan.name} action={renew}>
        {isReadOnly
          ? `Your ${what} has ended. You can view and export everything, but not add, edit or send. Your data is safe${isAdmin ? '. Renew and all of it opens again.' : '.'}`
          : 'Your account is on hold. Please contact support.'}
      </Banner>
    );
  }
  if (inGrace) {
    return (
      <Banner tone="orange" tag={`${graceDaysLeft} ${graceDaysLeft === 1 ? 'day' : 'days'} left to renew`} action={renew}>
        Your {what} has ended and AI is paused. Everything else works until {day(graceEndsAt)}. After that your account becomes view-only.
      </Banner>
    );
  }
  if (aiControl?.needsChoice && isAdmin) {
    return (
      <Banner tone="blue" tag="AI is off" action={<button type="button" onClick={onChooseAi} className={actionCls}>Choose now</button>}>
        Should AI reply to customers and fill leads for you? It stays off until you choose.
      </Banner>
    );
  }
  if (alert && !alertClosed) {
    const topUp = isAdmin ? <button type="button" onClick={() => requestWalletTopUp()} className={actionCls}>Top up credits</button> : null;
    const reset = day(`${usage.aiActionsResetOn}T00:00:00`);
    if (alert === 'empty') {
      return (
        <Banner tone="red" tag="AI credits finished" action={topUp} onDismiss={closeAlert}>
          AI has stopped. Leads, chats and bookings keep working. {isAdmin ? 'Top up to start AI again, or wait' : 'Ask your admin to top up, or wait'} until {reset}.
        </Banner>
      );
    }
    if (alert === 'wallet') {
      return (
        <Banner tone="amber" tag="Using AI Wallet" action={topUp} onDismiss={closeAlert}>
          This month&apos;s {num(limits.aiActionsPerMonth)} plan credits are used. AI is now using your wallet: {num(usage.aiWalletCredits)} credits left.
        </Banner>
      );
    }
    return (
      <Banner tone="amber" tag="80% AI credits used" action={topUp} onDismiss={closeAlert}>
        {num(limits.aiActionsPerMonth - usage.aiActions)} of {num(limits.aiActionsPerMonth)} plan credits left until {reset}.
      </Banner>
    );
  }
  if (aiControl?.showNotice && isAdmin) {
    return (
      <Banner
        tone="blue"
        tag="New: AI Control"
        action={<Link to="/settings?tab=ai" onClick={() => dismissAiNotice().catch(() => {})} className={actionCls}>See AI settings</Link>}
        onDismiss={() => dismissAiNotice().catch(() => {})}
      >
        AI fills lead details from your chats. It uses 1 credit, at most 3 times per customer. You can now turn it off any time.
      </Banner>
    );
  }
  return null;
}
