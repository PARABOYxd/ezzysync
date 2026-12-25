import React from 'react';
import { Loader2 } from 'lucide-react';

/** The ON/OFF switch itself. The word beside it always says how it is now, not what a click will do. */
export default function AiSwitch({ labelledBy, on, busy = false, disabled = false, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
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
  );
}
