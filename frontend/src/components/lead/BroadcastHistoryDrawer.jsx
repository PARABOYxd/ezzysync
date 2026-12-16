import React, { useCallback, useEffect, useState } from 'react';
import { History, ChevronLeft, CheckCircle2, XCircle, Clock, MessageCircleReply, Loader2, StopCircle } from 'lucide-react';
import Drawer from '../common/Drawer.jsx';
import * as leadService from '../../services/leadService';
import { formatDate } from '../../utils/formatters';
import { useToast } from '../../hooks/useToast.jsx';

const DELIVERY_LABELS = {
  read: { label: 'Read', className: 'text-emerald-600' },
  delivered: { label: 'Delivered', className: 'text-blue-600' },
  sent: { label: 'Sent', className: 'text-slate-500' },
  pending: { label: 'Pending', className: 'text-amber-600' },
  failed: { label: 'Failed', className: 'text-rose-600' },
};

const JOB_STATUS_BADGE = {
  queued: 'bg-amber-50 text-amber-700 border-amber-200',
  running: 'bg-blue-50 text-blue-700 border-blue-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function BroadcastHistoryDrawer({ open, onClose }) {
  const toast = useToast();
  const [broadcasts, setBroadcasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);

  const loadList = useCallback((silent = false) => {
    if (!silent) setLoading(true);
    return leadService.getBroadcastHistory()
      .then(setBroadcasts)
      .catch(() => { if (!silent) toast.error('Could not load broadcast history.'); })
      .finally(() => { if (!silent) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setDetail(null);
    loadList(false);
  }, [open, loadList]);

  const hasActiveList = broadcasts.some((b) => b.status === 'queued' || b.status === 'running');
  const activeDetailStatus = detail?.log?.status || selected?.status;
  const isDetailActive = activeDetailStatus === 'queued' || activeDetailStatus === 'running';

  useEffect(() => {
    if (!open || (!hasActiveList && !isDetailActive)) return undefined;
    const timer = setInterval(() => {
      loadList(true);
      if (selected?.id) {
        leadService.getBroadcastDetail(selected.id).then(setDetail).catch(() => {});
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [open, hasActiveList, isDetailActive, selected?.id, loadList]);

  const openDetail = (b) => {
    setSelected(b);
    setLoadingDetail(true);
    leadService.getBroadcastDetail(b.id)
      .then(setDetail)
      .catch(() => toast.error('Could not load this broadcast.'))
      .finally(() => setLoadingDetail(false));
  };

  const handleCancel = async (broadcastId) => {
    if (cancellingId) return;
    setCancellingId(broadcastId);
    try {
      await leadService.cancelBroadcast(broadcastId);
      toast.success('Remaining queued messages cancelled.');
      await loadList(true);
      if (selected?.id === broadcastId) {
        const d = await leadService.getBroadcastDetail(broadcastId).catch(() => null);
        if (d) setDetail(d);
      }
    } catch {
      toast.error('Could not cancel broadcast.');
    } finally {
      setCancellingId(null);
    }
  };

  const displayLog = detail?.log || selected;

  return (
    <Drawer open={open} onClose={onClose} title={selected ? 'Broadcast Details' : 'Broadcast History'} size="lg">
      {selected ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => { setSelected(null); setDetail(null); }}
            className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <ChevronLeft size={14} /> Back to history
          </button>

          <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-slate-800">{displayLog.template_name || 'Broadcast'}</p>
                {displayLog.status && (
                  <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-full border ${JOB_STATUS_BADGE[displayLog.status] || JOB_STATUS_BADGE.completed}`}>
                    {displayLog.status}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Sent by {displayLog.sent_by || 'someone'} &middot; {formatDate(displayLog.created_at)} &middot;{' '}
                {displayLog.sent_count}/{displayLog.requested_count} sent
                {displayLog.failed_count > 0 ? ` · ${displayLog.failed_count} failed` : ''}
              </p>
            </div>
            {(displayLog.status === 'queued' || displayLog.status === 'running') && (
              <button
                type="button"
                disabled={cancellingId === displayLog.id}
                onClick={() => handleCancel(displayLog.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100 cursor-pointer shrink-0"
              >
                <StopCircle size={13} /> Stop
              </button>
            )}
          </div>

          {loadingDetail ? (
            <p className="text-xs text-slate-400 text-center py-8">Loading...</p>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden max-h-96 overflow-y-auto">
              <ul className="divide-y divide-slate-100">
                {(detail?.recipients || []).map((r) => {
                  const delivery = DELIVERY_LABELS[r.delivery_status] || null;
                  const isPending = r.status === 'pending';
                  const isCancelled = r.status === 'cancelled';
                  const isFailed = r.status === 'failed' || (!isPending && !isCancelled && !r.sent);
                  return (
                    <li key={r.id} className="flex items-center justify-between p-3 text-xs gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-700 truncate">{r.customer_name || r.phone}</p>
                        <p className="text-slate-400">{r.phone}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {r.replied && (
                          <span className="flex items-center gap-1 text-brand-600 font-semibold" title="Customer replied">
                            <MessageCircleReply size={13} /> Replied
                          </span>
                        )}
                        {isPending ? (
                          <span className="flex items-center gap-1 text-amber-600 font-semibold">
                            <Loader2 size={13} className="animate-spin" /> Pending
                          </span>
                        ) : isCancelled ? (
                          <span className="text-slate-400 font-semibold">Cancelled</span>
                        ) : isFailed ? (
                          <span className="flex items-center gap-1 text-rose-600 font-semibold" title={r.error}>
                            <XCircle size={13} /> Failed
                          </span>
                        ) : delivery ? (
                          <span className={`flex items-center gap-1 font-semibold ${delivery.className}`}>
                            <CheckCircle2 size={13} /> {delivery.label}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-slate-400 font-semibold">
                            <Clock size={13} /> Sent
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {loading ? (
            <p className="text-xs text-slate-400 text-center py-8">Loading...</p>
          ) : broadcasts.length === 0 ? (
            <div className="text-center py-12">
              <History size={28} className="mx-auto text-slate-300 mb-2" />
              <p className="text-sm text-slate-500">No broadcasts sent yet.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {broadcasts.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => openDetail(b)}
                    className="w-full flex items-center justify-between p-3.5 text-left hover:bg-slate-50 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-slate-800 truncate">{b.template_name || 'Broadcast'}</p>
                        {b.status && b.status !== 'completed' && (
                          <span className={`px-1.5 py-0.5 text-[10px] font-bold uppercase rounded border ${JOB_STATUS_BADGE[b.status] || ''}`}>
                            {b.status}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {b.sent_by || 'someone'} &middot; {formatDate(b.created_at)}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-slate-600 shrink-0 ml-3">
                      {b.sent_count}/{b.requested_count}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Drawer>
  );
}
