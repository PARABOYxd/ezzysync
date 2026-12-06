import React, { useState } from 'react';
import { Loader2, Phone, CalendarClock } from 'lucide-react';

function offsetIsoDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(11, 0, 0, 0);
  return d.toISOString();
}

const FOLLOW_UP_PRESETS = [
  { key: 'tomorrow', label: 'Tomorrow', days: 1, note: 'Follow-up scheduled for tomorrow' },
  { key: '2days', label: '+2 Days', days: 2, note: 'Follow-up scheduled in 2 days' },
  { key: '1week', label: '+1 Week', days: 7, note: 'Follow-up scheduled in 1 week' },
];

const CALL_PRESETS = [
  { key: 'spoke', label: 'Spoke · Interested', note: 'Spoke with customer — interested in package' },
  { key: 'no_answer', label: 'No Answer', note: 'Called customer — no answer, will try again' },
];

/**
 * 1-click follow-up and call-outcome chips shared by Lead & Booking drawers
 * so agents can log routine follow-ups without typing every time.
 */
export default function QuickFollowUpChips({ onQuickLog }) {
  const [busyKey, setBusyKey] = useState(null);

  const run = async (key, payload) => {
    if (busyKey || !onQuickLog) return;
    setBusyKey(key);
    try {
      await onQuickLog(payload);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="bg-slate-50/80 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 rounded-2xl p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 mr-1">
          <CalendarClock size={11} /> Quick Follow-up:
        </span>
        {FOLLOW_UP_PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => run(p.key, {
              note: p.note,
              activityType: 'whatsapp',
              nextFollowUpDate: offsetIsoDate(p.days),
            })}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:border-emerald-400 hover:text-emerald-700 transition disabled:opacity-50 cursor-pointer"
          >
            {busyKey === p.key && <Loader2 size={11} className="animate-spin" />}
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 mr-1">
          <Phone size={11} /> Quick Call Log:
        </span>
        {CALL_PRESETS.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => run(c.key, {
              note: c.note,
              activityType: 'call',
              nextFollowUpDate: null,
            })}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-400 hover:text-blue-700 transition disabled:opacity-50 cursor-pointer"
          >
            {busyKey === c.key && <Loader2 size={11} className="animate-spin" />}
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}
