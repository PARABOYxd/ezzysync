import React, { useEffect, useState } from 'react';
import LeadPoolDrawer from '../lead/LeadPoolDrawer.jsx';
import * as leadService from '../../services/leadService';
import { usePermission } from '../../hooks/usePermission.js';
import { useTenantWebSocket } from '../../hooks/useTenantWebSocket.js';

/**
 * Global Topbar Lead Pool pill + dropdown so agents can monitor and claim
 * unassigned incoming leads from any tab without navigating back to /leads.
 */
export default function LeadPoolButton() {
  const canReadLeads = usePermission('leads', 'read');
  const [poolCount, setPoolCount] = useState(0);
  const [poolOpen, setPoolOpen] = useState(false);

  useEffect(() => {
    if (!canReadLeads) return;
    let active = true;
    leadService
      .getLeadPool()
      .then((list) => {
        if (active) setPoolCount(Array.isArray(list) ? list.length : 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canReadLeads]);

  useTenantWebSocket((msg) => {
    if (!canReadLeads || !msg) return;
    if (msg.type === 'LEAD_POOL_UPDATED') {
      setPoolCount(Number(msg.count || 0));
    }
  });

  if (!canReadLeads) return null;

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setPoolOpen((prev) => !prev)}
        title="View & claim unassigned leads from Lead Pool"
        className={`${
          poolCount > 0
            ? 'animate-pulse bg-brand-50 dark:bg-brand-950/50 border-brand-300 dark:border-brand-800 text-brand-700 dark:text-brand-300 hover:bg-brand-100 dark:hover:bg-brand-900/50'
            : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-brand-400/50'
        } h-8 px-2 sm:px-3 rounded-lg border text-xs font-semibold shadow-xs flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer`}
      >
        <span
          className={`h-2 w-2 rounded-full shrink-0 ${
            poolCount > 0 ? 'bg-brand-600 dark:bg-brand-400' : 'bg-slate-400 dark:bg-zinc-600'
          }`}
        />
        <span className="hidden sm:inline">Lead Pool</span>
        <span className="sm:hidden">Pool</span>
        <span
          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
            poolCount > 0
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
          }`}
        >
          {poolCount}
        </span>
      </button>

      <LeadPoolDrawer
        isOpen={poolOpen}
        onClose={() => setPoolOpen(false)}
        onLeadClaimed={() => window.dispatchEvent(new CustomEvent('lead-pool:claimed'))}
        onPoolCountChange={setPoolCount}
        poolCount={poolCount}
      />
    </div>
  );
}
