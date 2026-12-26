import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Download, FileJson, Search } from 'lucide-react';
import api from '../../api';
import Pagination from '../Pagination';
import {
  buttonClass, Card, DatabaseNote, ErrorNote, fileStamp, formatDateTime, formatNumber, inputClass, LevelBadge, Loading,
  RefreshButton, saveFile, tableHeadClass, Unavailable, useMonitor,
} from './shared';

const PERIODS = [
  ['', 'All time'],
  ['1', 'Last 1 hour'],
  ['24', 'Last 24 hours'],
  ['168', 'Last 7 days'],
  ['custom', 'Choose dates'],
];
const EMPTY = { level: 'all', tenantId: '', period: '', from: '', to: '' };

const toIso = (local) => (local && !Number.isNaN(new Date(local).getTime()) ? new Date(local).toISOString() : undefined);

function CopyJsonButton({ row }) {
  const [state, setState] = useState('');
  useEffect(() => {
    if (!state) return undefined;
    const timer = setTimeout(() => setState(''), 1500);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(row, null, 2));
      setState('Copied');
    } catch {
      setState('Copy failed');
    }
  };
  return (
    <button type="button" onClick={copy} className={`${buttonClass} !px-2 !py-1 whitespace-nowrap`}>
      {state === 'Copied' ? <Check size={12} /> : <Copy size={12} />} {state || 'Copy JSON'}
    </button>
  );
}

function LogRow({ row }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className="align-top hover:bg-slate-50/80 dark:hover:bg-zinc-800/40">
        <td className="py-2.5 pl-3 pr-1">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label={open ? 'Hide details' : 'Show details'}
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-zinc-700 cursor-pointer"
          >
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </td>
        <td className="py-3 px-2 whitespace-nowrap text-slate-600 dark:text-zinc-400 tabular-nums">{formatDateTime(row.createdAt, true)}</td>
        <td className="py-3 px-2"><LevelBadge level={row.level} /></td>
        <td className="py-3 px-2 min-w-[260px]">
          <div className="font-semibold text-slate-900 dark:text-zinc-100 break-words">{row.message || '(no message)'}</div>
          {row.error && row.error !== row.message && <div className="text-rose-700 dark:text-rose-300 break-words line-clamp-2">{row.error}</div>}
          {row.endpoint && <code className="text-[11px] text-slate-500 dark:text-zinc-400 break-all">{row.endpoint}</code>}
        </td>
        <td className="py-3 px-2 text-slate-600 dark:text-zinc-400 max-w-[160px] break-words">{row.agency || (row.tenantId ? 'Deleted agency' : 'System')}</td>
        <td className="py-2.5 px-3 text-right"><CopyJsonButton row={row} /></td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="px-3 pb-3">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 mb-1">Request ID: {row.requestId || '-'}</div>
            <pre className="max-h-80 overflow-auto rounded-xl bg-slate-950 text-slate-100 p-3 text-[11px] whitespace-pre-wrap break-words">
              {JSON.stringify(row.context, null, 2).replace(/\\n/g, '\n')}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}

export default function AppLogsPanel({ env }) {
  const [filters, setFilters] = useState(EMPTY);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [exporting, setExporting] = useState('');
  const [exportError, setExportError] = useState('');

  // Search after typing stops, not on every letter.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchText]);

  const query = useMemo(() => {
    const { level, tenantId, period } = filters;
    const custom = period === 'custom';
    return {
      env,
      level,
      tenantId: tenantId || undefined,
      search: search || undefined,
      from: custom ? toIso(filters.from) : period ? new Date(Date.now() - Number(period) * 3600 * 1000).toISOString() : undefined,
      to: custom ? toIso(filters.to) : undefined,
    };
  }, [env, filters, search]);

  const { data, loading, error, reload } = useMonitor('logs', { ...query, page, limit });
  const { data: agencyData } = useMonitor('agencies', { env });
  const change = (patch) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  const total = data?.pagination?.total || 0;
  const exportLogs = async (format) => {
    setExporting(format);
    setExportError('');
    try {
      const res = await api.get('/monitor/logs/export', { params: { ...query, format }, responseType: 'blob' });
      saveFile(res.data, `ezzysync-${env}-logs-${fileStamp()}.${format}`);
    } catch (err) {
      // With a blob request, the server's message arrives as a blob too.
      const text = await err.response?.data?.text?.().catch(() => '');
      let message = '';
      try { message = JSON.parse(text).error; } catch { /* not JSON */ }
      setExportError(message || 'Could not download the logs. Try again.');
    } finally {
      setExporting('');
    }
  };

  const filtered = searchText || JSON.stringify(filters) !== JSON.stringify(EMPTY);

  return (
    <div className="space-y-4">
      <DatabaseNote env={env} hostedOn={data?.hostedOn} />
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search logs"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              maxLength={200}
              placeholder="Search message, address, request ID or error…"
              className={`${inputClass} w-full !pl-9`}
            />
          </div>
          <select aria-label="Level" value={filters.level} onChange={(e) => change({ level: e.target.value })} className={inputClass}>
            <option value="all">All levels</option>
            <option value="error">Errors</option>
            <option value="warn">Warnings</option>
            <option value="info">Info</option>
          </select>
          <select aria-label="Agency" value={filters.tenantId} onChange={(e) => change({ tenantId: e.target.value })} className={`${inputClass} max-w-[200px]`}>
            <option value="">All agencies</option>
            {agencyData?.agencies?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select aria-label="Period" value={filters.period} onChange={(e) => change({ period: e.target.value })} className={inputClass}>
            {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {filters.period === 'custom' && (
            <>
              <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                From <input type="datetime-local" value={filters.from} onChange={(e) => change({ from: e.target.value })} className={`${inputClass} dark:[color-scheme:dark]`} />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                To <input type="datetime-local" value={filters.to} onChange={(e) => change({ to: e.target.value })} className={`${inputClass} dark:[color-scheme:dark]`} />
              </label>
            </>
          )}
          {filtered && (
            <button type="button" onClick={() => { setSearchText(''); change(EMPTY); }} className={buttonClass}>Clear</button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={Boolean(exporting) || !total} onClick={() => exportLogs('csv')} className={buttonClass}>
              <Download size={13} /> {exporting === 'csv' ? 'Preparing…' : 'Download CSV'}
            </button>
            <button type="button" disabled={Boolean(exporting) || !total} onClick={() => exportLogs('json')} className={buttonClass}>
              <FileJson size={13} /> {exporting === 'json' ? 'Preparing…' : 'Download JSON'}
            </button>
            {data?.ok && total > data.exportMaxRows && (
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">Download has the newest {formatNumber(data.exportMaxRows)} of {formatNumber(total)}.</span>
            )}
          </div>
          <RefreshButton onClick={reload} loading={loading} />
        </div>
        <p className="mt-2 text-[11px] text-slate-500 dark:text-zinc-400">
          The CRM saves warnings and errors here for 7 days. Info lines are only in Server logs.
        </p>
      </Card>
      <ErrorNote message={error || exportError} />

      {!data && loading && <Loading label="Loading logs…" />}
      {data && !data.ok && <Unavailable info={data} />}
      {data?.ok && (
        <Card className={`!p-0 overflow-hidden ${loading ? 'opacity-60' : ''}`}>
          <div className="relative overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className={tableHeadClass}>
                  <th className="w-8"><span className="sr-only">Details</span></th>
                  <th className="py-3 px-2">Time</th>
                  <th className="py-3 px-2">Level</th>
                  <th className="py-3 px-2">Message</th>
                  <th className="py-3 px-2">Agency</th>
                  <th className="py-3 px-3"><span className="sr-only">Copy</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {data.logs.map((row) => <LogRow key={row.id} row={row} />)}
                {data.logs.length === 0 && (
                  <tr><td colSpan={6} className="py-12 text-center text-slate-500 dark:text-zinc-400 font-semibold">
                    {filtered ? 'No logs match these filters.' : 'No warnings or errors saved.'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            className="px-4 pb-4"
            currentPage={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalCount={total}
            limit={limit}
            itemName="logs"
            pageSizeOptions={[20, 50, 100, 200]}
            onPageChange={setPage}
            onLimitChange={(n) => { setLimit(n); setPage(1); }}
          />
        </Card>
      )}
    </div>
  );
}
