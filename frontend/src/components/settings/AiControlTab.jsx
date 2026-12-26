import React, { useCallback, useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import AiSwitchCard from '../ai/AiSwitchCard.jsx';
import { AI_FEATURES } from '../ai/aiFeatures.js';
import AiReplyAudience from '../ai/AiReplyAudience.jsx';
import AiUsageMeter from '../common/AiUsageMeter.jsx';
import { useToast } from '../../hooks/useToast.jsx';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import { usePlanCatalog } from '../../hooks/usePlanCatalog.js';
import { updateAiControl } from '../../services/aiControlService';
import { whatsappWebService } from '../../services/whatsappWebService';

const PRICE_ROWS = [
  { feature: 'autopilot_reply', label: 'AI answers one customer message', note: 'Lead auto-fill from the same message is included' },
  { feature: 'lead_autofill', label: 'Lead auto-fill on its own', note: 'At most 3 times per customer' },
  { feature: 'reply_draft', label: 'AI writes a reply for you to send', note: 'Only when you press the button' },
  { feature: 'itinerary_pdf', label: 'Read a PDF or ticket', note: 'Only when you press the button' },
  { feature: 'itinerary_generate', label: 'Create a full itinerary', note: 'Only when you press the button' },
];

/** Settings > AI Control: what AI does by itself, and what each thing costs. */
export default function AiControlTab({ onOpenWhatsApp }) {
  const toast = useToast();
  const { limits, usage, aiControl, loading } = usePlanStatus();
  const { aiCreditCosts } = usePlanCatalog();
  const [savingKey, setSavingKey] = useState(null);
  const [overview, setOverview] = useState(null);
  const [overviewFailed, setOverviewFailed] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await whatsappWebService.getConnectionOverview());
      setOverviewFailed(false);
    } catch {
      setOverviewFailed(true);
    }
  }, []);
  useEffect(() => { loadOverview(); }, [loadOverview]);

  if (!aiControl) {
    return loading ? <div className="skeleton h-72 rounded-2xl" /> : <p className="card text-sm text-slate-600">Could not load your AI settings. Please refresh the page.</p>;
  }

  const paused = !limits?.canUseAi;
  // Until the question after purchase is answered both are off in practice.
  const isOn = (key) => aiControl[key] && !aiControl.needsChoice;

  const change = async (key, on) => {
    setSavingKey(key);
    try {
      await updateAiControl({ [key]: on });
      // Turning replies on also includes new customers.
      if (key === 'autopilot') await loadOverview();
      toast.success(`${AI_FEATURES[key].title} is ${on ? 'ON' : 'OFF'}.`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not change this. Please try again.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
      <div className="lg:col-span-2 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">AI Control</h2>
          <p className="text-sm text-slate-600 dark:text-zinc-400">Two things AI can do by itself. Off means no AI and no credits.</p>
        </div>

        {paused && (
          <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            <Lock size={16} className="shrink-0 mt-0.5" /> AI is paused because your plan has ended. Your switches are saved and work again after you renew.
          </p>
        )}

        <AiSwitchCard {...AI_FEATURES.autopilot} on={isOn('autopilot')} busy={savingKey === 'autopilot'} disabled={Boolean(savingKey) || paused} onChange={(on) => change('autopilot', on)}>
          {overview && <AiReplyAudience active={isOn('autopilot') && !paused} overview={overview} onChanged={loadOverview} onConnectWhatsApp={onOpenWhatsApp} />}
          {!overview && overviewFailed && (
            <p className="mt-3 text-xs text-slate-600 dark:text-zinc-400">
              Could not load your chats.{' '}
              <button type="button" onClick={loadOverview} className="font-semibold text-brand-700 dark:text-brand-400 hover:underline cursor-pointer">Try again</button>
            </p>
          )}
        </AiSwitchCard>

        <AiSwitchCard {...AI_FEATURES.autofill} on={isOn('autofill')} busy={savingKey === 'autofill'} disabled={Boolean(savingKey) || paused} onChange={(on) => change('autofill', on)} />
      </div>

      <div className="space-y-4">
        {!paused && (
          <div className="card p-4">
            <AiUsageMeter limits={limits} usage={usage} />
          </div>
        )}
        <div className="card p-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">What uses credits</h3>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-zinc-800">
            {PRICE_ROWS.map((row) => (
              <li key={row.feature} className="py-2.5 flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-zinc-200">{row.label}</span>
                  <span className="block text-[11px] text-slate-500 dark:text-zinc-400">{row.note}</span>
                </span>
                <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
                  {aiCreditCosts[row.feature] ? `${aiCreditCosts[row.feature]} ${aiCreditCosts[row.feature] === 1 ? 'credit' : 'credits'}` : '…'}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
            Drafts, PDFs and itineraries have no switch: they run only when you press their button. When credits finish, only AI stops. Leads, chats and bookings keep working. Money is never taken automatically.
          </p>
        </div>
      </div>
    </div>
  );
}
