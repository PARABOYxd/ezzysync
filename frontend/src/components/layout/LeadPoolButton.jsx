import React, { useEffect, useState, useCallback } from 'react';
import MountWhenOpened from '../common/MountWhenOpened.jsx';
import lazyPage from '../../utils/lazyPage.js';
import * as leadService from '../../services/leadService';
import { usePermission } from '../../hooks/usePermission.js';
import { useTenantWebSocket } from '../../hooks/useTenantWebSocket.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useToast } from '../../hooks/useToast.jsx';

const LeadPoolDrawer = lazyPage(() => import('../lead/LeadPoolDrawer.jsx'));

/**
 * Global Topbar Lead Pool pill + dropdown so agents can monitor and claim
 * unassigned incoming leads or accept/decline handover transfers from any tab.
 */
export default function LeadPoolButton() {
  const canReadLeads = usePermission('leads', 'read');
  const { user } = useAuth();
  const toast = useToast();
  const [poolCount, setPoolCount] = useState(0);
  const [poolOpen, setPoolOpen] = useState(false);

  const refreshPoolCount = useCallback(() => {
    if (!canReadLeads) return;
    leadService
      .getLeadPoolOverview()
      .then((data) => setPoolCount(Number(data.totalCount || 0)))
      .catch(() => {});
  }, [canReadLeads]);

  useEffect(() => {
    refreshPoolCount();
    const onTransferUpdate = () => refreshPoolCount();
    const onVisible = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        refreshPoolCount();
      }
    };
    window.addEventListener('lead-transfers:updated', onTransferUpdate);
    window.addEventListener('lead-pool:claimed', onTransferUpdate);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('lead-transfers:updated', onTransferUpdate);
      window.removeEventListener('lead-pool:claimed', onTransferUpdate);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshPoolCount]);

  useTenantWebSocket((msg) => {
    if (!canReadLeads || !msg) return;
    if (msg.type === 'LEAD_POOL_UPDATED') {
      setPoolCount(Number(msg.count || 0));
      return;
    }
    if (msg.type === 'LEAD_CREATED') {
      refreshPoolCount();
      return;
    }
    const me = String(user?.name || '').trim().toLowerCase();
    const fromLower = String(msg.fromUserName || '').trim().toLowerCase();
    const toLower = String(msg.toUserName || '').trim().toLowerCase();
    if (msg.type === 'LEAD_TRANSFER_REQUESTED') {
      if (me && fromLower === me) return;
      if (!toLower || (me && toLower === me) || user?.role === 'ADMIN') {
        toast.info(
          msg.toUserName
            ? `Transfer request: ${msg.fromUserName} → ${msg.toUserName} (${msg.customerName || 'Lead'})`
            : `${msg.fromUserName} posted ${msg.customerName || 'a lead'} to Lead Pool`
        );
      }
    } else if (msg.type === 'LEAD_TRANSFER_RESOLVED') {
      if (me && fromLower === me) {
        if (msg.outcome === 'accepted') {
          toast.success(`${msg.resolvedBy} accepted lead ${msg.customerName || ''}`.trim());
        } else if (msg.outcome === 'declined') {
          toast.error(`${msg.resolvedBy} declined lead ${msg.customerName || ''} — still open in Pool`.trim());
        }
      }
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

      <MountWhenOpened open={poolOpen}>
        <LeadPoolDrawer
          isOpen={poolOpen}
          onClose={() => setPoolOpen(false)}
          onLeadClaimed={() => window.dispatchEvent(new CustomEvent('lead-pool:claimed'))}
          onPoolCountChange={setPoolCount}
          poolCount={poolCount}
        />
      </MountWhenOpened>
    </div>
  );
}
