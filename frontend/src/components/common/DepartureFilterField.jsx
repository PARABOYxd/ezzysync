import React, { useEffect, useRef, useState } from 'react';
import Input from '../ui/Input.jsx';

const pad2 = (n) => String(n).padStart(2, '0');

export function getMonthBounds(year, monthIndex) {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const ym = `${year}-${pad2(monthIndex + 1)}`;
  return { from: `${ym}-01`, to: `${ym}-${pad2(lastDay)}`, ym };
}

function getRelativeMonthBounds(offsetMonths = 0) {
  const d = new Date();
  const target = new Date(d.getFullYear(), d.getMonth() + offsetMonths, 1);
  return getMonthBounds(target.getFullYear(), target.getMonth());
}

function monthBoundsFromYm(ym) {
  const [yStr, mStr] = String(ym || '').split('-');
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return { from: '', to: '', ym: '' };
  }
  return getMonthBounds(year, monthIdx);
}

function formatMonthLabel(ym) {
  const [yStr, mStr] = String(ym || '').split('-');
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx)) return ym;
  const d = new Date(year, monthIdx, 1);
  const { from, to } = getMonthBounds(year, monthIdx);
  return `${d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })} (${from.slice(8)}–${to.slice(8)})`;
}

function inferDepartureMode(from, to) {
  if (!from && !to) return 'single';
  if (from && to) {
    const thisMonth = getRelativeMonthBounds(0);
    if (from === thisMonth.from && to === thisMonth.to) return 'this_month';

    const nextMonth = getRelativeMonthBounds(1);
    if (from === nextMonth.from && to === nextMonth.to) return 'next_month';

    const ym = from.slice(0, 7);
    const bounds = monthBoundsFromYm(ym);
    if (bounds.from && from === bounds.from && to === bounds.to) return 'month';

    if (from === to) return 'single';
    return 'range';
  }
  return 'range';
}

/**
 * Pattern A departure date selector supporting Single Date, Custom Range,
 * Pick Month, This Month, and Next Month while emitting normalized `{ from, to }`
 * YYYY-MM-DD bounds to keep backend queries and URL params uniform.
 */
export default function DepartureFilterField({
  label = 'Departure',
  from = '',
  to = '',
  onChange,
  compact = true,
}) {
  const [mode, setMode] = useState(() => inferDepartureMode(from, to));
  const prevValuesRef = useRef({ from, to });

  useEffect(() => {
    const prev = prevValuesRef.current;
    const hadValue = Boolean(prev.from || prev.to);
    const hasValue = Boolean(from || to);
    prevValuesRef.current = { from, to };

    // External Reset/Clear clears values -> snap back to clean single-date mode.
    if (hadValue && !hasValue) {
      setMode('single');
      return;
    }
    if (hasValue && (prev.from !== from || prev.to !== to)) {
      const inferred = inferDepartureMode(from, to);
      if (!(mode === 'range' && inferred === 'single')) {
        setMode(inferred);
      }
    }
  }, [from, to, mode]);

  const inputHeight = compact ? 'h-8' : 'h-9';
  const commonInputCls = `w-full sm:w-auto ${inputHeight} text-xs bg-white dark:bg-zinc-800`;

  const handleModeChange = (e) => {
    const nextMode = e.target.value;
    setMode(nextMode);

    if (nextMode === 'this_month') {
      const b = getRelativeMonthBounds(0);
      onChange({ from: b.from, to: b.to });
      return;
    }
    if (nextMode === 'next_month') {
      const b = getRelativeMonthBounds(1);
      onChange({ from: b.from, to: b.to });
      return;
    }
    if (nextMode === 'month') {
      if (from) {
        const b = monthBoundsFromYm(from.slice(0, 7));
        onChange({ from: b.from, to: b.to });
      }
      return;
    }
    if (nextMode === 'single') {
      const single = from || to || '';
      if (single && (from !== single || to !== single)) {
        onChange({ from: single, to: single });
      }
    }
  };

  const activeYm = (from || to || '').slice(0, 7);

  return (
    <div className="flex flex-col gap-1 w-full sm:w-auto">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{label}</span>
          <select
            aria-label={`${label} filter mode`}
            value={mode}
            onChange={handleModeChange}
            className="text-[10px] font-semibold text-slate-600 dark:text-zinc-300 bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded px-1.5 py-0.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-brand-500"
          >
            <option value="single">Single Date</option>
            <option value="range">Custom Range</option>
            <option value="month">Pick Month</option>
            <option value="this_month">This Month</option>
            <option value="next_month">Next Month</option>
          </select>
        </div>
        {(from || to) && (
          <button
            type="button"
            onClick={() => {
              if (mode === 'this_month' || mode === 'next_month') setMode('single');
              onChange({ from: '', to: '' });
            }}
            className="text-[10px] text-brand-600 hover:text-brand-700 font-medium cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {mode === 'single' && (
        <Input
          type="date"
          className="w-full sm:w-auto"
          inputClassName={commonInputCls}
          title={`${label} exact date`}
          value={from || ''}
          onChange={(e) => {
            const val = e.target.value;
            onChange({ from: val, to: val });
          }}
        />
      )}

      {mode === 'range' && (
        <div className="flex items-center gap-1 w-full sm:w-auto">
          <Input
            type="date"
            className="flex-1 sm:w-auto"
            inputClassName={commonInputCls}
            title={`${label} from`}
            value={from || ''}
            onChange={(e) => {
              const nextFrom = e.target.value;
              const nextTo = to && nextFrom && to < nextFrom ? nextFrom : to;
              onChange({ from: nextFrom, to: nextTo });
            }}
          />
          <span className="text-[10px] text-slate-300 shrink-0">to</span>
          <Input
            type="date"
            className="flex-1 sm:w-auto"
            inputClassName={commonInputCls}
            title={`${label} to`}
            value={to || ''}
            min={from || undefined}
            onChange={(e) => {
              const nextTo = e.target.value;
              onChange({ from, to: nextTo });
            }}
          />
        </div>
      )}

      {mode === 'month' && (
        <Input
          type="month"
          className="w-full sm:w-auto"
          inputClassName={commonInputCls}
          title="Select departure month"
          value={activeYm}
          onChange={(e) => {
            const ym = e.target.value;
            if (!ym) {
              onChange({ from: '', to: '' });
              return;
            }
            const b = monthBoundsFromYm(ym);
            onChange({ from: b.from, to: b.to });
          }}
        />
      )}

      {(mode === 'this_month' || mode === 'next_month') && (
        <div
          className={`${inputHeight} px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center whitespace-nowrap`}
          title={`${from} to ${to}`}
        >
          {formatMonthLabel(activeYm)}
        </div>
      )}
    </div>
  );
}
