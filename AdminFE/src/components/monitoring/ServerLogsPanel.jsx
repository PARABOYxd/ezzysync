import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { buttonClass, Card, ErrorNote, fileStamp, inputClass, Loading, RefreshButton, saveFile, Unavailable, useMonitor } from './shared';

const lineText = (l) => `${l.at} ${l.level ? `[${l.level}] ` : ''}${l.text}`;

export default function ServerLogsPanel({ env }) {
  const [serviceId, setServiceId] = useState('');
  const [type, setType] = useState('runtime');
  const [limit, setLimit] = useState(200);
  const [search, setSearch] = useState('');

  const overview = useMonitor('overview');
  const hosting = overview.data?.[env]?.hosting;
  const services = useMemo(() => (hosting?.ok ? [...hosting.services, ...(hosting.databases || [])] : []), [hosting]);
  const selected = services.find((s) => s.id === serviceId) || services[0];

  // A database has no build of its own.
  const logType = selected?.kind === 'database' ? 'runtime' : type;
  const { data, loading, error, reload } = useMonitor(
    'server-logs',
    { env, serviceId: selected?.id, type: logType, limit },
    { enabled: Boolean(selected) }
  );

  // The newest line is last, so start there.
  const box = useRef(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [data]);

  const lines = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const all = data?.lines || [];
    return needle ? all.filter((l) => lineText(l).toLowerCase().includes(needle)) : all;
  }, [data, search]);

  const download = (ext) => {
    const name = (data.service || 'server').replace(/[^a-z0-9-]+/gi, '-');
    saveFile(`${lines.map(lineText).join('\n')}\n`, `${name}-${logType}-${fileStamp()}.${ext}`);
  };

  if (!overview.data) return overview.loading ? <Loading label="Finding services…" /> : <ErrorNote message={overview.error} />;
  if (!hosting.ok) return <Unavailable info={hosting} />;
  if (!selected) return <Unavailable info={{ configured: true, message: 'No services found.' }} />;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Service" value={selected.id} onChange={(e) => setServiceId(e.target.value)} className={`${inputClass} font-semibold`}>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.kind === 'database' ? ' (database)' : ''}</option>)}
          </select>
          <select aria-label="Log type" value={logType} disabled={selected.kind === 'database'} onChange={(e) => setType(e.target.value)} className={inputClass}>
            <option value="runtime">Running logs</option>
            <option value="build">Latest build logs</option>
          </select>
          <select aria-label="Lines" value={limit} onChange={(e) => setLimit(Number(e.target.value))} className={inputClass}>
            {[100, 200, 500, 1000].map((n) => <option key={n} value={n}>Last {n} lines</option>)}
          </select>
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input type="search" aria-label="Search these lines" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search these lines…" className={`${inputClass} w-full !pl-9`} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
          <div className="flex flex-wrap gap-2">
            {['txt', 'log'].map((ext) => (
              <button key={ext} type="button" disabled={!lines.length || loading} onClick={() => download(ext)} className={buttonClass}>
                <Download size={13} /> Download .{ext}
              </button>
            ))}
          </div>
          <RefreshButton onClick={reload} loading={loading} fetchedAt={data?.fetchedAt} />
        </div>
      </Card>
      <ErrorNote message={error} />
      {loading && !data && <Loading label="Loading server logs…" />}
      {data && !data.ok && <Unavailable info={data} />}
      {data?.ok && (
        <div className={loading ? 'opacity-60' : ''}>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mb-1.5">
            {search.trim() ? `${lines.length} of ${data.lines.length} lines match` : `${lines.length} lines, newest at the bottom`}
          </div>
          <pre ref={box} tabIndex={0} aria-label="Server log lines" className="h-[520px] overflow-auto rounded-2xl bg-slate-950 text-slate-100 p-4 text-[11px] leading-relaxed whitespace-pre-wrap break-words">
            {lines.length === 0 ? 'No lines.' : lines.map((l, i) => (
              <div key={i} className={/err|fatal|crit/i.test(l.level || '') ? 'text-rose-300' : /warn/i.test(l.level || '') ? 'text-amber-300' : ''}>
                {lineText(l)}
              </div>
            ))}
          </pre>
        </div>
      )}
    </div>
  );
}
