import React, { useState } from 'react';
import { Activity, FolderOpen, HardDrive, ScrollText, Sparkles, Terminal } from 'lucide-react';
import OverviewPanel from './OverviewPanel';
import AppLogsPanel from './AppLogsPanel';
import ServerLogsPanel from './ServerLogsPanel';
import StoragePanel from './StoragePanel';
import FilesPanel from './FilesPanel';
import AiUsagePanel from './AiUsagePanel';

// `shared` sections look the same for both environments, so they get no switch.
const PANELS = [
  { id: 'overview', label: 'Overview', icon: Activity, Panel: OverviewPanel, shared: true },
  { id: 'logs', label: 'App logs', icon: ScrollText, Panel: AppLogsPanel },
  { id: 'server', label: 'Server logs', icon: Terminal, Panel: ServerLogsPanel },
  { id: 'storage', label: 'Storage', icon: HardDrive, Panel: StoragePanel },
  { id: 'files', label: 'Files', icon: FolderOpen, Panel: FilesPanel, shared: true },
  { id: 'ai', label: 'AI usage', icon: Sparkles, Panel: AiUsagePanel },
];
const ENVIRONMENTS = [['prod', 'Production (Railway)'], ['dev', 'Development (Render)']];

/** System monitoring: servers, logs, storage and AI use, for live and test. */
export default function MonitoringTab() {
  const [active, setActive] = useState('overview');
  const [env, setEnv] = useState('prod');
  const { Panel, shared } = PANELS.find((p) => p.id === active);

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <nav aria-label="Monitoring sections" className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {PANELS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? 'page' : undefined}
              onClick={() => setActive(id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                active === id
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </nav>
        {!shared && (
          <div role="group" aria-label="Environment" className="inline-flex self-start p-1 rounded-xl bg-slate-200/70 dark:bg-zinc-800">
            {ENVIRONMENTS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={env === id}
                onClick={() => setEnv(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  env === id ? 'bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 shadow-xs' : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {/* A new environment starts fresh: filters and results of the other one do not carry over. */}
      <Panel key={env} env={env} />
    </div>
  );
}
