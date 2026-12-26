import React from 'react';
import { Database, GitCommit, Server } from 'lucide-react';
import { Card, ErrorNote, formatBytes, formatDateTime, Loading, Meter, RefreshButton, StateBadge, Badge, Unavailable, useMonitor } from './shared';

function ServiceRow({ service, showProject }) {
  const deploy = service.latestDeployment;
  const details = [showProject && service.project, service.plan, service.region].filter(Boolean).join(' · ');
  return (
    <li className="py-3 first:pt-0 last:pb-0 space-y-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 break-words">{service.name}</div>
          {details && <div className="text-[11px] text-slate-500 dark:text-zinc-400">{details}</div>}
        </div>
        <StateBadge state={service.state} />
      </div>
      {deploy && (
        <div className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
          <GitCommit size={12} className="shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">
            Latest deploy: <b className="font-semibold text-slate-700 dark:text-zinc-300">{deploy.status.toLowerCase().replace(/_/g, ' ')}</b>
            {' '}· {formatDateTime(deploy.createdAt)}
            {deploy.commit && <> · <code>{deploy.commit}</code></>}
            {deploy.commitMessage && <> {deploy.commitMessage}</>}
          </span>
        </div>
      )}
      {(service.cpu || service.memoryGb) && (
        <div className="flex flex-wrap gap-x-4 text-[11px] text-slate-600 dark:text-zinc-400 tabular-nums">
          {service.cpu && <span>CPU {service.cpu.now.toFixed(2)} vCPU (peak {service.cpu.peak.toFixed(2)})</span>}
          {service.memoryGb && <span>Memory {formatBytes(service.memoryGb.now * 1e9)} (peak {formatBytes(service.memoryGb.peak * 1e9)})</span>}
          <span className="text-slate-400 dark:text-zinc-500">last hour</span>
        </div>
      )}
      {service.expiresAt && (
        <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">{new Date(service.expiresAt) < new Date() ? 'Free database expired on' : 'Free database expires on'} {formatDateTime(service.expiresAt)}</div>
      )}
    </li>
  );
}

function DatabaseRow({ database }) {
  return (
    <div className="border-t border-slate-100 dark:border-zinc-800 pt-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-bold text-slate-700 dark:text-zinc-300 flex items-center gap-1.5"><Database size={13} /> Database data</span>
        {database.ok ? <StateBadge state="running" /> : <Badge>{database.configured ? 'Not reachable' : 'Not configured'}</Badge>}
      </div>
      {database.ok ? (
        <div className="text-[11px] text-slate-600 dark:text-zinc-400 tabular-nums">
          {formatBytes(database.bytes)} · hosted on {database.hostedOn} · answered in {database.responseMs} ms
        </div>
      ) : (
        <div className="text-[11px] text-slate-500 dark:text-zinc-400">{database.message}</div>
      )}
    </div>
  );
}

function Billing({ billing }) {
  if (!billing.ok) return <Unavailable info={{ configured: true, message: `Usage bill: ${billing.message}` }} />;
  return billing.workspaces.map((w, i) => (
    <Meter
      money
      key={w.name + i}
      label={billing.workspaces.length > 1 ? `This month's usage (${w.name})` : "This month's usage"}
      percent={w.percent}
      value={`$${w.usedUsd.toFixed(2)} of $${billing.limitUsd.toFixed(2)}`}
      note={`Billing cycle ends ${formatDateTime(w.periodEnd)}`}
    />
  ));
}

function Environment({ title, data }) {
  const { hosting, database } = data;
  const services = hosting.ok ? [...hosting.services, ...(hosting.databases || [])] : [];
  const showProject = new Set(services.map((s) => s.project).filter(Boolean)).size > 1;
  return (
    <Card title={title} icon={Server} action={hosting.ok && <span className="text-[11px] text-slate-500 dark:text-zinc-400">{services.length} services</span>}>
      <div className="space-y-4">
        {!hosting.ok && <Unavailable info={hosting} />}
        {hosting.ok && services.length === 0 && <p className="text-xs text-slate-500 dark:text-zinc-400">No services found.</p>}
        {services.length > 0 && (
          <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
            {services.map((s) => <ServiceRow key={s.id} service={s} showProject={showProject} />)}
          </ul>
        )}
        {hosting.volumes?.map((v, i) => (
          <Meter key={v.name + i} label={`Disk: ${v.name}`} percent={v.percent} value={`${Math.round(v.usedMb)} MB of ${v.totalMb} MB`} note={v.service} />
        ))}
        {hosting.billing && <Billing billing={hosting.billing} />}
        <DatabaseRow database={database} />
      </div>
    </Card>
  );
}

export default function OverviewPanel() {
  const { data, loading, error, reload } = useMonitor('overview');
  const fetchedAt = data && (data.prod.hosting.fetchedAt || data.prod.database.fetchedAt);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-zinc-400">Live and test servers side by side.</p>
        <RefreshButton onClick={reload} loading={loading} fetchedAt={fetchedAt} />
      </div>
      <ErrorNote message={error} />
      {!data && loading && <Loading label="Checking servers…" />}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <Environment title="Production (Railway)" data={data.prod} />
          <Environment title="Development (Render)" data={data.dev} />
        </div>
      )}
    </div>
  );
}
