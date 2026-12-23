import React, { useId } from 'react';
import AiSwitch from './AiSwitch.jsx';

/**
 * One AI feature with its ON/OFF switch and what it costs, in plain words.
 * Used by Settings > AI Control and by the question after buying a plan.
 */
export default function AiSwitchCard({ icon: Icon, title, description, cost, offText, on, onChange, busy = false, disabled = false, children }) {
  const titleId = useId();
  return (
    <div className={`rounded-2xl border p-4 transition ${on ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-900/70 dark:bg-emerald-950/20' : 'border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'}`}>
      <div className="flex items-start gap-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${on ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400'}`}>
          <Icon size={19} />
        </div>
        <div className="min-w-0 flex-1">
          <p id={titleId} className="text-sm font-bold text-slate-900 dark:text-zinc-100">{title}</p>
          <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5 leading-relaxed">{description}</p>
        </div>
        <AiSwitch labelledBy={titleId} on={on} busy={busy} disabled={disabled} onChange={onChange} />
      </div>
      <p className="mt-3 text-xs font-semibold text-slate-700 dark:text-zinc-300 rounded-lg bg-slate-100/80 dark:bg-zinc-800/70 px-3 py-2">
        {on ? cost : offText}
      </p>
      {children}
    </div>
  );
}
