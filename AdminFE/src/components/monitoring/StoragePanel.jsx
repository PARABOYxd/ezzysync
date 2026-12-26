import React from 'react';
import { Cloud, Database, HardDrive } from 'lucide-react';
import { Card, DatabaseNote, ErrorNote, formatBytes, formatDateTime, formatNumber, Loading, Meter, RefreshButton, tableHeadClass, Unavailable, useMonitor } from './shared';

function Volumes({ volumes }) {
  if (!volumes.ok) return <Unavailable info={volumes} />;
  if (!volumes.volumes.length) return <p className="text-xs text-slate-500 dark:text-zinc-400">No disks found.</p>;
  return (
    <div className="space-y-4">
      {volumes.volumes.map((v, i) => (
        <Meter key={v.name + i} label={v.name} percent={v.percent} value={`${Math.round(v.usedMb)} MB of ${v.totalMb} MB`} note={`${Math.max(0, Math.round(v.totalMb - v.usedMb))} MB free`} />
      ))}
    </div>
  );
}

function R2({ r2 }) {
  if (!r2.ok) return <Unavailable info={r2} />;
  return (
    <div className="space-y-4">
      <Meter
        label="Free plan space"
        percent={r2.percent}
        value={`${formatBytes(r2.bytes)} of ${formatBytes(r2.freeTierBytes)}`}
        note={`${formatBytes(r2.freeBytesLeft)} free`}
      />
      <ul className="text-xs divide-y divide-slate-100 dark:divide-zinc-800">
        {r2.buckets.map((b) => (
          <li key={b.name} className="py-2 flex flex-wrap justify-between gap-x-3">
            <span className="font-semibold text-slate-700 dark:text-zinc-300 break-all">{b.name}</span>
            <span className="text-slate-500 dark:text-zinc-400 tabular-nums">{b.ok ? `${formatNumber(b.objects)} files · ${formatBytes(b.bytes)}` : b.message}</span>
          </li>
        ))}
      </ul>
      {r2.partial && <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Some files could not be counted, so the real total may be higher.</p>}
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">Counted {formatDateTime(r2.fetchedAt)}. Live and test share these buckets if both use the same keys.</p>
    </div>
  );
}

function Tables({ database }) {
  const largest = Math.max(1, ...database.tables.map((t) => t.bytes));
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className={tableHeadClass}>
            <th className="py-2.5 px-3">Table</th>
            <th className="py-2.5 px-3">Size</th>
            <th className="py-2.5 px-3 text-right">Rows (approx.)</th>
            <th className="py-2.5 px-3 text-right" title="Deleted or changed rows still taking space until Postgres cleans them">Dead rows</th>
            <th className="py-2.5 px-3">Last cleaned</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
          {database.tables.map((t) => (
            <tr key={t.name}>
              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-zinc-100">{t.name}</td>
              <td className="py-2.5 px-3 min-w-[170px]" title={`Indexes: ${formatBytes(t.indexBytes)}`}>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-20 shrink-0">
                    <div className="h-full rounded-r bg-blue-500" style={{ width: `${Math.max(2, (t.bytes / largest) * 100)}%` }} />
                  </div>
                  <span className="tabular-nums text-slate-600 dark:text-zinc-400 whitespace-nowrap">{formatBytes(t.bytes)}</span>
                </div>
              </td>
              <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-zinc-400">{formatNumber(t.rows)}</td>
              <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-zinc-400">{formatNumber(t.deadRows)}</td>
              <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-zinc-400">{t.lastCleanedAt ? formatDateTime(t.lastCleanedAt) : 'Not yet'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function StoragePanel({ env }) {
  const { data, loading, error, reload } = useMonitor('storage', { env });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-zinc-400">Saved for a few minutes to keep it fast. Refresh for the latest.</p>
        <RefreshButton onClick={reload} loading={loading} fetchedAt={data?.database.fetchedAt} />
      </div>
      <ErrorNote message={error} />
      {!data && loading && <Loading label="Measuring storage…" />}
      {data && (
        <>
          <DatabaseNote env={env} hostedOn={data.database.hostedOn} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card title="Railway disk" icon={HardDrive}><Volumes volumes={data.volumes} /></Card>
            <Card title="Cloudflare R2 files" icon={Cloud}><R2 r2={data.r2} /></Card>
          </div>
          <Card title="Database" icon={Database} action={data.database.ok && <span className="text-sm font-black text-slate-900 dark:text-zinc-100">{formatBytes(data.database.bytes)}</span>}>
            {data.database.ok ? <Tables database={data.database} /> : <Unavailable info={data.database} />}
          </Card>
        </>
      )}
    </div>
  );
}
