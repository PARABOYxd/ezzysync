import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Moon, PlugZap, RefreshCw, XCircle } from 'lucide-react';
import api from '../../api';

// ---------------------------------------------------------------- formatting

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Number(bytes);
  let i = 0;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i += 1;
  }
  return `${value.toLocaleString('en-IN', { maximumFractionDigits: value < 10 && i > 0 ? 2 : value < 100 && i > 0 ? 1 : 0 })} ${units[i]}`;
}

export const formatNumber = (n) => (n === null || n === undefined ? '-' : Math.round(n).toLocaleString('en-IN'));
export const formatInr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function formatDateTime(value, withSeconds = false) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(withSeconds && { second: '2-digit' }),
  });
}

export const formatDay = (day) => (day ? new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '-');

/** Saves text or a Blob as a file on this computer. */
export function saveFile(content, filename, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileStamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

// ---------------------------------------------------------------------- data

/**
 * Loads /monitor/<path>. Changing the params reloads; an older answer that
 * arrives late is dropped, so the screen always matches the chosen filters.
 */
export function useMonitor(path, params = {}, { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, loading: enabled, error: '' });
  const latest = useRef(0);
  const key = JSON.stringify(params);

  const load = useCallback(async (refresh = false) => {
    const id = (latest.current += 1);
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await api.get(`/monitor/${path}`, { params: { ...JSON.parse(key), ...(refresh && { refresh: 1 }) } });
      if (id === latest.current) setState({ data: res.data, loading: false, error: '' });
    } catch (err) {
      if (id !== latest.current) return;
      const error = err.response?.data?.error || 'Could not reach the admin server. Try again.';
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [path, key]);

  useEffect(() => {
    if (enabled) load();
    else setState({ data: null, loading: false, error: '' });
    return () => { latest.current += 1; };
  }, [enabled, load]);

  return { ...state, reload: () => load(true) };
}

// ------------------------------------------------------------------ elements

export const inputClass =
  'px-3 py-2 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl text-xs text-slate-900 dark:text-zinc-100 placeholder-slate-400 focus:outline-none focus:border-amber-500';

export const buttonClass =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer';

export function Card({ title, icon: Icon, action, children, className = '' }) {
  return (
    <section className={`bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 shadow-xs min-w-0 ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
            {Icon && <Icon size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />}
            {title}
          </h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const TONES = {
  good: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
  warn: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900',
  bad: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900',
  muted: 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700',
};

export function Badge({ tone = 'muted', icon: Icon, children }) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${TONES[tone]}`}>
      {Icon && <Icon size={11} />}
      {children}
    </span>
  );
}

const STATES = {
  running: ['good', CheckCircle2, 'Running'],
  deploying: ['warn', Clock, 'Deploying'],
  sleeping: ['muted', Moon, 'Sleeping'],
  suspended: ['warn', Moon, 'Suspended'],
  stopped: ['muted', CircleDashed, 'Stopped'],
  not_deployed: ['muted', CircleDashed, 'No deployment'],
  deploy_failed: ['bad', XCircle, 'Last deploy failed'],
  down: ['bad', XCircle, 'Down'],
  unknown: ['muted', CircleDashed, 'Unknown'],
};

export function StateBadge({ state }) {
  const [tone, icon, label] = STATES[state] || ['warn', AlertTriangle, String(state || 'Unknown').replace(/_/g, ' ')];
  return <Badge tone={tone} icon={icon}>{label}</Badge>;
}

export function LevelBadge({ level }) {
  const isError = level === 'error' || level === 'fatal';
  const tone = isError ? 'bad' : level === 'warn' ? 'warn' : 'muted';
  const icon = isError ? XCircle : level === 'warn' ? AlertTriangle : undefined;
  return <Badge tone={tone} icon={icon}>{level}</Badge>;
}

/** How full something is, or with `money` how much of a limit is spent. The colour is always repeated in words. */
export function Meter({ label, percent, value, note, money = false }) {
  const known = Number.isFinite(percent);
  const [bar, Icon, word, text] = !known
    ? ['', null, '', '']
    : percent >= 90
      ? ['bg-rose-500', XCircle, percent >= 100 ? (money ? 'Limit reached' : 'Full') : money ? 'Near the limit' : 'Almost full', 'text-rose-700 dark:text-rose-300']
      : percent >= 75
        ? ['bg-amber-500', AlertTriangle, money ? 'Watch this' : 'Filling up', 'text-amber-800 dark:text-amber-300']
        : ['bg-emerald-500', CheckCircle2, 'Fine', 'text-emerald-700 dark:text-emerald-300'];
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-semibold text-slate-700 dark:text-zinc-300 break-all">{label}</span>
        <span className="text-slate-600 dark:text-zinc-400 tabular-nums">{value}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? Math.min(100, Math.round(percent)) : undefined}
        className="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden"
      >
        {known && <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, Math.max(percent, percent > 0 ? 1 : 0))}%` }} />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-[11px]">
        {known && (
          <span className={`inline-flex items-center gap-1 font-semibold ${text}`}>
            <Icon size={11} /> {percent.toLocaleString('en-IN', { maximumFractionDigits: 1 })}% used · {word}
          </span>
        )}
        {note && <span className="text-slate-500 dark:text-zinc-400">{note}</span>}
      </div>
    </div>
  );
}

export function Stat({ label, value, note }) {
  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 shadow-xs min-w-0">
      <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">{label}</div>
      <div className="text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1 break-words">{value}</div>
      {note && <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">{note}</div>}
    </div>
  );
}

/** Shown in place of a part that is not set up, paused or failing. */
export function Unavailable({ info }) {
  const missing = info?.configured === false;
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950/50 p-3 text-xs">
      {missing
        ? <PlugZap size={16} className="text-slate-400 shrink-0 mt-0.5" />
        : <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />}
      <div className="min-w-0">
        <div className="font-bold text-slate-700 dark:text-zinc-200">
          {info?.reason === 'not_applicable' ? 'Not used here' : missing ? 'Not configured' : 'Not available right now'}
        </div>
        <div className="text-slate-500 dark:text-zinc-400 break-words">{info?.message}</div>
      </div>
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500 dark:text-zinc-400">
      <span className="w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
      {label}
    </div>
  );
}

export function ErrorNote({ message }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-3 py-2 text-xs font-semibold">
      {message}
    </div>
  );
}

export function RefreshButton({ onClick, loading, fetchedAt }) {
  return (
    <div className="flex items-center gap-2">
      {fetchedAt && <span className="text-[11px] text-slate-500 dark:text-zinc-400">Updated {formatDateTime(fetchedAt)}</span>}
      <button type="button" onClick={onClick} disabled={loading} className={buttonClass}>
        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
      </button>
    </div>
  );
}

/** Says so when "Production" is really a local or test database. */
export function DatabaseNote({ env, hostedOn }) {
  if (env !== 'prod' || !hostedOn || hostedOn === 'Railway') return null;
  return (
    <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-2 text-xs font-semibold">
      <AlertTriangle size={14} className="shrink-0" />
      This admin server is connected to a database on: {hostedOn}. These are not the live Railway numbers.
    </div>
  );
}

export const tableHeadClass =
  'border-b border-slate-200 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-950/50 text-[11px] uppercase tracking-wider font-bold text-slate-500 dark:text-zinc-400';
