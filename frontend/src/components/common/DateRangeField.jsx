import React from 'react';
import Input from '../ui/Input.jsx';

export default function DateRangeField({
  label,
  from,
  to,
  onFromChange,
  onToChange,
  onClear,
  compact = true,
}) {
  const hasValue = from || to;
  const heightCls = compact ? 'h-8' : 'h-9';

  return (
    <div className="flex flex-col gap-1 w-full sm:w-auto">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{label}</span>
        {hasValue && (
          <button
            type="button"
            onClick={onClear}
            className="text-[10px] text-brand-600 hover:text-brand-700 font-medium cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>
      <div className="flex items-center gap-1 w-full sm:w-auto">
        <Input
          type="date"
          className="flex-1 sm:w-auto"
          inputClassName={`w-full sm:w-auto ${heightCls} text-xs bg-white dark:bg-zinc-800`}
          title={`${label} from`}
          value={from || ''}
          onChange={onFromChange}
        />
        <span className="text-[10px] text-slate-300">to</span>
        <Input
          type="date"
          className="flex-1 sm:w-auto"
          inputClassName={`w-full sm:w-auto ${heightCls} text-xs bg-white dark:bg-zinc-800`}
          title={`${label} to`}
          value={to || ''}
          onChange={onToChange}
        />
      </div>
    </div>
  );
}
