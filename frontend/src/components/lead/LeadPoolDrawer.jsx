import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ArrowRightLeft, Check, X, Ban, Loader2 } from 'lucide-react';
import * as leadService from '../../services/leadService';
import useInfiniteScroll from '../../hooks/useInfiniteScroll';
import useLeadPool from '../../hooks/useLeadPool';
import { useToast } from '../../hooks/useToast.jsx';
import { useAuth } from '../../hooks/useAuth.jsx';
import { formatRelativeDate, formatDate } from '../../utils/formatters';

export default function LeadPoolDrawer({ isOpen, onClose, onLeadClaimed, onPoolCountChange, poolCount }) {
  const { user } = useAuth();
  const [busyKey, setBusyKey] = useState('');
  const [decliningLeadId, setDecliningLeadId] = useState(null);
  const [declineReason, setDeclineReason] = useState('');
  const toast = useToast();

  const currentUserName = String(user?.name || '').trim();
  const currentUserLower = currentUserName.toLowerCase();
  const isAdmin = user?.role !== 'TEAM_MEMBER';

  // The count this list was last loaded with. When the count prop only echoes
  // that back, there is nothing new to fetch.
  const syncedCountRef = useRef(null);
  const handleCountChange = useCallback((count) => {
    syncedCountRef.current = count;
    onPoolCountChange?.(count);
  }, [onPoolCountChange]);
  const handleLoadError = useCallback(() => toast.error('Failed to load leads from pool.'), [toast]);

  const {
    leads, transfers, unassignedCount, hasMore, loading, loadingMore, loadMoreFailed,
    refresh: fetchPool, loadMore,
  } = useLeadPool({ onError: handleLoadError, onCountChange: handleCountChange });

  const { rootRef, sentinelRef } = useInfiniteScroll({
    enabled: isOpen && hasMore && !loading && !loadingMore && !loadMoreFailed,
    itemCount: leads.length,
    onLoadMore: loadMore,
  });

  const poolCountRef = useRef(poolCount);
  poolCountRef.current = poolCount;

  useEffect(() => {
    if (!isOpen) return;
    setDecliningLeadId(null);
    setDeclineReason('');
    syncedCountRef.current = poolCountRef.current;
    fetchPool({ fromTop: true });
  }, [isOpen, fetchPool]);

  // Someone added or claimed a lead while the list is open.
  useEffect(() => {
    if (isOpen && poolCount !== syncedCountRef.current) fetchPool();
  }, [isOpen, poolCount, fetchPool]);

  // Escape closes it, like every other panel in the app.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const notifySync = () => {
    window.dispatchEvent(new CustomEvent('lead-transfers:updated'));
    onLeadClaimed?.();
  };

  const handleClaim = async (leadId) => {
    if (busyKey) return;
    setBusyKey(`claim:${leadId}`);
    try {
      await leadService.claimLead(leadId);
      toast.success('Lead claimed successfully!');
      await fetchPool();
      notifySync();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to claim lead.');
      fetchPool();
    } finally {
      setBusyKey('');
    }
  };

  const handleAcceptTransfer = async (transfer) => {
    if (busyKey) return;
    setBusyKey(`accept:${transfer.leadId}`);
    try {
      await leadService.acceptLeadTransfer(transfer.leadId);
      toast.success(`Lead ${transfer.customerName || ''} is now assigned to you!`.trim());
      await fetchPool();
      notifySync();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not accept transfer.');
      fetchPool();
    } finally {
      setBusyKey('');
    }
  };

  const handleDeclineTransfer = async (transfer) => {
    if (busyKey) return;
    setBusyKey(`decline:${transfer.leadId}`);
    try {
      await leadService.declineLeadTransfer(transfer.leadId, { reason: declineReason.trim() });
      toast.info('Declined — lead remains open in Pool for other teammates.');
      setDecliningLeadId(null);
      setDeclineReason('');
      await fetchPool();
      notifySync();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not decline transfer.');
    } finally {
      setBusyKey('');
    }
  };

  const handleCancelTransfer = async (transfer) => {
    if (busyKey) return;
    setBusyKey(`cancel:${transfer.leadId}`);
    try {
      await leadService.cancelLeadTransfer(transfer.leadId);
      toast.success('Transfer request cancelled.');
      await fetchPool();
      notifySync();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel transfer.');
    } finally {
      setBusyKey('');
    }
  };

  if (!isOpen) return null;

  // Put requests directed specifically to the logged-in user first.
  const sortedTransfers = [...transfers].sort((a, b) => {
    const aForMe = currentUserLower && String(a.toUserName || '').trim().toLowerCase() === currentUserLower ? 0 : 1;
    const bForMe = currentUserLower && String(b.toUserName || '').trim().toLowerCase() === currentUserLower ? 0 : 1;
    return aForMe - bForMe;
  });

  const isEmpty = sortedTransfers.length === 0 && leads.length === 0;

  return (
    <>
      <div className="fixed inset-0 z-40 cursor-default" onClick={onClose} />

      <div
        role="dialog"
        aria-label="New leads pool"
        className="fixed inset-x-3 top-14 sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2.5 z-50 sm:w-96 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-xl flex flex-col overflow-hidden max-h-[min(78dvh,480px)] animate-[fadeIn_0.15s_ease-out]"
      >
        <div className="px-4 py-3 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between bg-slate-50/80 dark:bg-zinc-900 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold text-slate-800 dark:text-zinc-200">Lead Pool &amp; Transfers</h2>
            {(sortedTransfers.length + unassignedCount) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-brand-100 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 tabular-nums">
                {sortedTransfers.length + unassignedCount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lead pool"
            className="text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>

        <div ref={rootRef} className="flex-1 overflow-y-auto p-3 space-y-3 no-scrollbar">
          {loading && isEmpty ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-brand-500"></div>
            </div>
          ) : isEmpty ? (
            <div className="text-center py-8 text-xs text-slate-500">
              No pending transfers or unassigned leads in the pool.
            </div>
          ) : (
            <>
              {sortedTransfers.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 px-0.5">
                    <ArrowRightLeft size={11} />
                    <span>Transfer Requests ({sortedTransfers.length})</span>
                  </div>

                  {sortedTransfers.map((t) => {
                    const fromLower = String(t.fromUserName || '').trim().toLowerCase();
                    const toLower = String(t.toUserName || '').trim().toLowerCase();
                    const isSender = Boolean(currentUserLower && fromLower === currentUserLower);
                    const isIntendedTarget = Boolean(currentUserLower && toLower === currentUserLower);
                    const alreadyDeclinedByMe = Array.isArray(t.declinedByNames) &&
                      t.declinedByNames.some((n) => String(n || '').trim().toLowerCase() === currentUserLower);
                    const isDecliningThis = decliningLeadId === t.leadId;

                    return (
                      <div
                        key={t.id}
                        className={`rounded-xl p-3 border space-y-2 transition ${
                          isIntendedTarget && !alreadyDeclinedByMe
                            ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/60 dark:bg-amber-950/20'
                            : 'border-slate-200/80 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-800 dark:text-zinc-100 text-xs truncate">
                                {t.customerName || 'New Inquiry'}
                              </span>
                              {isIntendedTarget && !alreadyDeclinedByMe && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-bold">
                                  For You
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                              {[t.phone, t.interest, t.departureDate ? formatDate(t.departureDate) : ''].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {formatRelativeDate(t.createdAt)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 font-semibold">
                            From: {t.fromUserName || 'Agent'} &rarr; {t.toUserName ? `For: ${t.toUserName}` : 'Open to team'}
                          </span>
                          {t.declinedByTarget && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 font-semibold">
                              {t.toUserName || 'Target'} declined · Open
                            </span>
                          )}
                        </div>

                        {t.reason && (
                          <div className="text-[11px] text-slate-700 dark:text-zinc-300 bg-white dark:bg-zinc-800/80 border border-slate-100 dark:border-zinc-700/70 rounded-lg px-2.5 py-1.5">
                            &ldquo;{t.reason}&rdquo;
                          </div>
                        )}
                        {t.declinedByTarget && t.declineReason && (
                          <p className="text-[10px] text-rose-600 dark:text-rose-400">
                            Decline note: {t.declineReason}
                          </p>
                        )}

                        {isDecliningThis && (
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <input
                              type="text"
                              value={declineReason}
                              onChange={(e) => setDeclineReason(e.target.value)}
                              placeholder="Optional reason (e.g. on leave)…"
                              className="input h-8 text-base sm:text-xs flex-1 bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700"
                            />
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() => handleDeclineTransfer(t)}
                              className="px-2.5 h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              {busyKey === `decline:${t.leadId}` ? '…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => { setDecliningLeadId(null); setDeclineReason(''); }}
                              className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                              aria-label="Cancel decline"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        )}

                        {!isDecliningThis && (
                          <div className="flex items-center justify-end gap-1.5 pt-0.5">
                            {!isSender && (
                              <button
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() => handleAcceptTransfer(t)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 transition disabled:opacity-50 cursor-pointer"
                              >
                                {busyKey === `accept:${t.leadId}` ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Check size={12} />
                                )}
                                <span>{isIntendedTarget ? 'Accept' : 'Pick / Accept'}</span>
                              </button>
                            )}
                            {isIntendedTarget && !alreadyDeclinedByMe && (
                              <button
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() => { setDecliningLeadId(t.leadId); setDeclineReason(''); }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition disabled:opacity-50 cursor-pointer"
                              >
                                <X size={12} />
                                <span>Decline</span>
                              </button>
                            )}
                            {(isSender || isAdmin) && (
                              <button
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() => handleCancelTransfer(t)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-500 hover:text-rose-600 hover:border-rose-200 transition disabled:opacity-50 cursor-pointer"
                                title="Cancel transfer request"
                              >
                                <Ban size={11} />
                                <span>{busyKey === `cancel:${t.leadId}` ? '…' : 'Cancel'}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {leads.length > 0 && (
                <div className="space-y-2">
                  {sortedTransfers.length > 0 && (
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-0.5 pt-1">
                      Unassigned New Leads ({unassignedCount})
                    </div>
                  )}
                  {leads.map((lead) => (
                    <div
                      key={lead.leadId}
                      className="border border-slate-100 dark:border-zinc-800 rounded-xl p-3 bg-slate-50/50 dark:bg-zinc-900/50 flex items-center justify-between gap-3 hover:border-slate-200 dark:hover:border-zinc-700 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-700 dark:text-zinc-200 text-xs truncate">
                          {lead.customerName || 'New Inquiry'}
                        </div>
                        {lead.interest && (
                          <div className="text-[10px] text-slate-400 dark:text-zinc-500 font-medium truncate mt-0.5">
                            {lead.interest}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500 dark:text-zinc-400 font-medium mt-0.5">
                          {lead.phone}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-0.5 font-mono">
                          {lead.createdAt
                            ? `${formatRelativeDate(lead.createdAt)} · ${new Date(lead.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleClaim(lead.leadId)}
                        className="shrink-0 px-2.5 py-1.5 text-[10px] font-bold rounded-lg text-white bg-orange-500 hover:bg-orange-600 active:scale-95 transition disabled:opacity-50 cursor-pointer"
                      >
                        {busyKey === `claim:${lead.leadId}` ? '…' : 'Claim'}
                      </button>
                    </div>
                  ))}
                  {hasMore && (
                    <div ref={sentinelRef} className="text-center text-[10px] text-slate-500 dark:text-zinc-400 py-2">
                      {loadMoreFailed ? (
                        <button type="button" onClick={loadMore} className="font-semibold text-brand-600 dark:text-brand-400 cursor-pointer">
                          Could not load more. Try again
                        </button>
                      ) : `Loading older leads… (${leads.length} of ${unassignedCount})`}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
