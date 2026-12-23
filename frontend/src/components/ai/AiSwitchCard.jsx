import React, { useId } from 'react';
import { Loader2 } from 'lucide-react';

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
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby={titleId}
          disabled={disabled || busy}
          onClick={() => onChange(!on)}
          className="flex items-center gap-2 min-h-[36px] shrink-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          <span className={`text-xs font-bold w-7 text-right ${on ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-zinc-400'}`}>
            {busy ? <Loader2 size={14} className="animate-spin ml-auto" /> : on ? 'ON' : 'OFF'}
          </span>
          <span className={`relative w-11 h-6 rounded-full transition-colors ${on ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-zinc-700'}`}>
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
          </span>
        </button>
      </div>
      <p className="mt-3 text-xs font-semibold text-slate-700 dark:text-zinc-300 rounded-lg bg-slate-100/80 dark:bg-zinc-800/70 px-3 py-2">
        {on ? cost : offText}
      </p>
      {children}
    </div>
  );
}
