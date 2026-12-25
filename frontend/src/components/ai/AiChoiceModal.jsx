import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import AiSwitchCard from './AiSwitchCard.jsx';
import { AI_FEATURES } from './aiFeatures.js';
import { useToast } from '../../hooks/useToast.jsx';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import { updateAiControl } from '../../services/aiControlService';

/**
 * Asked once after an agency buys a plan. Until it is answered the server
 * keeps background AI off, so closing this never spends a credit.
 */
export default function AiChoiceModal({ open, onClose }) {
  const toast = useToast();
  const { limits, plan, aiControl } = usePlanStatus();
  const [choice, setChoice] = useState({ autopilot: aiControl?.autopilot !== false, autofill: aiControl?.autofill !== false });
  const [saving, setSaving] = useState(false);
  const credits = Number(limits?.aiActionsPerMonth ?? 0);
  const anyOn = choice.autopilot || choice.autofill;

  const save = async (value) => {
    setSaving(true);
    try {
      await updateAiControl(value);
      toast.success(value.autopilot || value.autofill ? 'Saved. AI is working for you.' : 'AI is off. You can turn it on any time in Settings.');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save your choice. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? () => {} : onClose} title="Keep AI on?" size="lg">
      <div className="space-y-4">
        <p className="text-sm text-slate-700 dark:text-zinc-300 leading-relaxed flex gap-2">
          <Sparkles size={18} className="text-amber-500 shrink-0 mt-0.5" />
          <span>
            Your {plan?.name ? `${plan.name} plan` : 'plan'} includes{' '}
            <strong>{credits < 0 ? 'unlimited' : credits.toLocaleString('en-IN')} AI credits every month</strong>.
            Choose what AI should do by itself. It stays off until you choose.
          </span>
        </p>
        {Object.entries(AI_FEATURES).map(([key, feature]) => (
          <AiSwitchCard key={key} {...feature} on={choice[key]} disabled={saving} onChange={(on) => setChoice((c) => ({ ...c, [key]: on }))} />
        ))}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button type="button" disabled={saving} onClick={() => save({ autopilot: false, autofill: false })} className="btn-secondary px-4 py-2.5 text-sm">
            Keep both off
          </button>
          <button type="button" disabled={saving || !anyOn} onClick={() => save(choice)} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-50">
            {saving ? 'Saving…' : 'Save my choice'}
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-zinc-400">You can change this any time in Settings → AI Control.</p>
      </div>
    </Modal>
  );
}
