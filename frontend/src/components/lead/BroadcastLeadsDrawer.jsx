import React, { useEffect, useMemo, useState } from 'react';
import { Send, CheckCircle2, XCircle, Users, AlertTriangle, Info, Clock, Loader2, StopCircle } from 'lucide-react';
import Drawer from '../common/Drawer.jsx';
import Button from '../ui/Button.jsx';
import * as leadService from '../../services/leadService';
import * as batchService from '../../services/batchService';
import * as whatsappTemplateService from '../../services/whatsappTemplateService';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useToast } from '../../hooks/useToast.jsx';

const GENERIC_NAMES = new Set([
  'new inquiry',
  'new enquiry',
  'whatsapp contact',
  'guest',
  'imported lead',
  'unknown',
  'customer',
  'lead',
]);

function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function isRealName(name) {
  const clean = String(name || '').trim();
  if (!clean) return false;
  if (GENERIC_NAMES.has(clean.toLowerCase())) return false;
  if (/^\+?\d{6,16}$/.test(clean.replace(/[\s-]/g, ''))) return false;
  return true;
}

function renderPreviewBody(body, lead, companyName = '') {
  let text = String(body || '');
  const real = isRealName(lead?.customerName) ? String(lead.customerName).trim() : '';
  if (real) {
    text = text.replace(/\{\{\s*(?:customer_name|name|fullname|1)\s*\}\}/gi, real);
  } else {
    text = text
      .replace(
        /\b(Hi|Hello|Hey|Namaste|Dear)\s+\{\{\s*(?:customer_name|name|fullname|1)\s*\}\}/gi,
        (_, greeting) => (greeting.toLowerCase() === 'dear' ? 'Dear Traveller' : greeting)
      )
      .replace(/\{\{\s*(?:customer_name|name|fullname|1)\s*\}\}/gi, 'there');
  }
  return text
    .replace(/\{\{\s*(?:trip|interest)\s*\}\}/gi, (lead?.interest || '').trim() || 'your upcoming trip')
    .replace(/\{\{\s*(?:agent_name|assigned_to)\s*\}\}/gi, (lead?.assignedTo || '').trim() || 'our team')
    .replace(/\{\{\s*company\s*\}\}/gi, String(companyName || '').trim() || 'our team')
    .trim();
}

export default function BroadcastLeadsDrawer({ open, onClose, leads, onSent, onOpenHistory, batchBroadcast = null }) {
  const toast = useToast();
  const { user } = useAuth();
  const companyName = (user?.companyName || user?.agencyName || user?.tenantName || '').trim();
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [queuedJob, setQueuedJob] = useState(null);
  const [liveDetail, setLiveDetail] = useState(null);
  const [quota, setQuota] = useState(null);

  useEffect(() => {
    if (!open) return;
    setQueuedJob(null);
    setLiveDetail(null);
    setTemplateId('');
    whatsappTemplateService.getTemplates()
      .then(setTemplates)
      .catch(() => toast.error('Could not load message templates.'));

    leadService.getBroadcastQuota()
      .then(setQuota)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Deduplicate selected leads by normalized phone for accurate preview count
  const { uniqueLeads, duplicatePhoneCount, noPhoneCount } = useMemo(() => {
    const seen = new Set();
    const uniq = [];
    let dup = 0;
    let noPhone = 0;
    for (const l of leads || []) {
      const key = normalizePhoneKey(l.phone);
      if (!key) {
        noPhone += 1;
        continue;
      }
      if (seen.has(key)) {
        dup += 1;
        continue;
      }
      seen.add(key);
      uniq.push(l);
    }
    return { uniqueLeads: uniq, duplicatePhoneCount: dup, noPhoneCount: noPhone };
  }, [leads]);

  const selectedTemplate = templates.find((t) => String(t.id) === String(templateId));

  const hasPlaceholder = useMemo(() => {
    if (!selectedTemplate?.body) return false;
    return /\{\{\s*(?:customer_name|name|1|trip|interest|agent_name|assigned_to|company)\s*\}\}/i.test(selectedTemplate.body);
  }, [selectedTemplate]);

  // Live poll queued broadcast progress while drawer stays open
  useEffect(() => {
    if (!open || !queuedJob?.broadcastId) return undefined;
    const status = liveDetail?.log?.status || queuedJob.status;
    if (status === 'completed' || status === 'cancelled' || status === 'failed') return undefined;

    let active = true;
    const fetchProgress = () => {
      leadService.getBroadcastDetail(queuedJob.broadcastId)
        .then((d) => {
          if (active && d) setLiveDetail(d);
        })
        .catch(() => {});
    };
    fetchProgress();
    const timer = setInterval(fetchProgress, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open, queuedJob?.broadcastId, queuedJob?.status, liveDetail?.log?.status]);

  const dailyLimit = quota?.dailyLimit ?? (quota?.metaConnected ? 1000 : 200);
  const usedToday = quota?.usedToday ?? quota?.sentToday ?? 0;
  const remainingToday = quota?.remainingToday ?? Math.max(0, dailyLimit - usedToday);
  const exceedsQuota = quota ? uniqueLeads.length > remainingToday : false;

  const handleSend = async () => {
    if (!templateId) {
      toast.error('Pick a template to send.');
      return;
    }
    if (uniqueLeads.length === 0) {
      toast.error('None of the selected leads have a valid phone number.');
      return;
    }
    if (exceedsQuota) {
      toast.error(`Only ${remainingToday} of ${dailyLimit} daily messages remaining.`);
      return;
    }
    setSending(true);
    try {
      const res = batchBroadcast?.batchId
        ? await batchService.broadcastBatch(batchBroadcast.batchId, {
            audience: batchBroadcast.audience || 'roster',
            templateId,
          })
        : await leadService.broadcastToLeads(uniqueLeads.map((l) => l.leadId), templateId);
      setQueuedJob(res);
      toast.success(`Broadcast queued for ${res.totalCount} unique recipient${res.totalCount === 1 ? '' : 's'} — sending safely in background.`);
      onSent?.();
      leadService.getBroadcastQuota().then(setQuota).catch(() => {});
    } catch (err) {
      toast.error(err.response?.data?.message || 'Broadcast failed.');
    } finally {
      setSending(false);
    }
  };

  const handleCancel = async () => {
    if (!queuedJob?.broadcastId || cancelling) return;
    setCancelling(true);
    try {
      await leadService.cancelBroadcast(queuedJob.broadcastId);
      const d = await leadService.getBroadcastDetail(queuedJob.broadcastId).catch(() => null);
      if (d) setLiveDetail(d);
      leadService.getBroadcastQuota().then(setQuota).catch(() => {});
      toast.success('Remaining messages cancelled.');
    } catch {
      toast.error('Could not cancel broadcast.');
    } finally {
      setCancelling(false);
    }
  };

  const liveLog = liveDetail?.log;
  const currentStatus = liveLog?.status || queuedJob?.status;
  const sentCount = liveLog?.sent_count ?? queuedJob?.sentCount ?? 0;
  const failedCount = liveLog?.failed_count ?? 0;
  const totalCount = liveLog?.requested_count ?? queuedJob?.totalCount ?? uniqueLeads.length;
  const processedCount = sentCount + failedCount;
  const progressPct = totalCount > 0 ? Math.min(100, Math.round((processedCount / totalCount) * 100)) : 0;

  return (
    <Drawer open={open} onClose={onClose} title={batchBroadcast?.label || 'Message Selected Leads'} size="lg">
      <div className="space-y-4">
        {/* Daily Rolling 24h Quota Bar */}
        {quota?.metaConnected ? (
          <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 rounded-xl space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Meta Cloud API Daily Limit (24h)
              </span>
              <span>{usedToday} / {dailyLimit} used &middot; {remainingToday} left</span>
            </div>
            <div className="w-full bg-emerald-200/60 dark:bg-emerald-900/40 rounded-full h-2 overflow-hidden">
              <div
                className="bg-emerald-600 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round((usedToday / dailyLimit) * 100))}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="p-3 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                Daily Broadcast Limit (24h Rolling)
              </span>
              <span>{usedToday} / {dailyLimit} used &middot; {remainingToday} left</span>
            </div>
            <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
              <div
                className={`h-2 rounded-full transition-all duration-500 ${remainingToday === 0 ? 'bg-rose-500' : 'bg-blue-600'}`}
                style={{ width: `${Math.min(100, Math.round((usedToday / dailyLimit) * 100))}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Messages send in background with 5–10s randomized pacing (max 200 per day &amp; 200 per batch).
            </p>
          </div>
        )}

        {/* Recipient Count + Dedup Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-100 rounded-xl p-3">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-brand-600 shrink-0" />
            <p className="text-xs text-slate-600">
              Sending to <span className="font-bold text-slate-800">{uniqueLeads.length}</span> unique phone number{uniqueLeads.length === 1 ? '' : 's'}
              <span className="text-slate-400"> (max 200)</span>
            </p>
          </div>
          {(duplicatePhoneCount > 0 || noPhoneCount > 0) && (
            <span className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
              {duplicatePhoneCount > 0 ? `${duplicatePhoneCount} duplicate phone${duplicatePhoneCount === 1 ? '' : 's'} skipped` : ''}
              {duplicatePhoneCount > 0 && noPhoneCount > 0 ? ' · ' : ''}
              {noPhoneCount > 0 ? `${noPhoneCount} missing phone` : ''}
            </span>
          )}
        </div>

        {exceedsQuota && !queuedJob && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>
              You selected <strong>{uniqueLeads.length}</strong> unique leads, but only <strong>{remainingToday}</strong> of {dailyLimit} daily messages remain in the last 24 hours. Please reduce selection to {remainingToday} or try later.
            </span>
          </div>
        )}

        {!queuedJob ? (
          <>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Template to send</label>
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full text-sm bg-white border border-slate-200 rounded-xl px-3 py-2.5 outline-none focus:border-brand-500 font-medium text-slate-700 transition"
              >
                <option value="">Select a template</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.type === 'template' ? `(Meta · ${t.meta_status || 'APPROVED'})` : '(Quick Message)'}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 mt-1.5">
                Supported placeholders: <code className="text-slate-600">{'{{customer_name}}'}</code>, <code className="text-slate-600">{'{{trip}}'}</code>, <code className="text-slate-600">{'{{agent_name}}'}</code>. Missing names like &ldquo;New Inquiry&rdquo; become a clean greeting (&ldquo;Hi,&rdquo;).
              </p>
              {templates.length === 0 && (
                <p className="text-xs text-slate-400 mt-1">No templates yet - add one in Settings &rarr; WhatsApp Configuration first.</p>
              )}
            </div>

            {selectedTemplate && !hasPlaceholder && uniqueLeads.length > 5 && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                <Info size={14} className="shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Tip: Adding <code className="font-semibold">{'{{customer_name}}'}</code> or <code className="font-semibold">{'{{trip}}'}</code> personalizes each message cleanly without changing your formatting and helps avoid duplicate-message flags.
                </span>
              </div>
            )}

            {selectedTemplate && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-slate-500">Preview for first recipient:</p>
                <div className="bg-[#dcf8c6] border border-emerald-200 rounded-2xl rounded-tl-none p-3 text-xs text-slate-800 whitespace-pre-wrap">
                  {renderPreviewBody(selectedTemplate.body, uniqueLeads[0], companyName)}
                </div>
              </div>
            )}

            <div className="border border-slate-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
              <ul className="divide-y divide-slate-100">
                {uniqueLeads.map((l) => (
                  <li key={l.leadId} className="flex items-center justify-between p-2.5 text-xs">
                    <span className="font-medium text-slate-700">{l.customerName || 'New Inquiry'}</span>
                    <span className="text-slate-400">{l.phone || 'no phone'}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button
                type="button"
                disabled={!templateId || sending || uniqueLeads.length === 0 || exceedsQuota}
                onClick={handleSend}
                className="text-sm gap-1.5"
              >
                <Send size={14} /> {sending ? 'Queueing...' : `Send to ${uniqueLeads.length}`}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  {(currentStatus === 'queued' || currentStatus === 'running') ? (
                    <Loader2 size={15} className="animate-spin text-brand-600" />
                  ) : currentStatus === 'cancelled' ? (
                    <StopCircle size={15} className="text-amber-600" />
                  ) : (
                    <CheckCircle2 size={15} className="text-emerald-600" />
                  )}
                  <span className="capitalize">
                    {currentStatus === 'queued' && 'Queued — starting background send...'}
                    {currentStatus === 'running' && `Sending in background (${processedCount} / ${totalCount})`}
                    {currentStatus === 'completed' && `Broadcast complete (${sentCount} sent, ${failedCount} failed)`}
                    {currentStatus === 'cancelled' && `Broadcast stopped (${sentCount} sent, ${failedCount} failed)`}
                    {currentStatus === 'failed' && 'Broadcast failed'}
                  </span>
                </div>
                <span className="text-xs font-bold text-slate-600">{progressPct}%</span>
              </div>

              <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                <div
                  className={`h-2 rounded-full transition-all duration-500 ${currentStatus === 'cancelled' ? 'bg-amber-500' : 'bg-brand-600'}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <p className="text-[11px] text-slate-500">
                You can safely close this drawer — messages continue sending safely in the background. Check live delivery anytime in Broadcast History.
              </p>
            </div>

            {liveDetail?.recipients?.length > 0 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                <ul className="divide-y divide-slate-100">
                  {liveDetail.recipients.map((r) => (
                    <li key={r.id} className="flex items-center justify-between p-2.5 text-xs">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-700">{r.customer_name || r.phone}</span>
                        <span className="text-slate-400 ml-2">{r.phone}</span>
                      </div>
                      {r.status === 'sent' || r.sent ? (
                        <span className="flex items-center gap-1 text-emerald-600 font-semibold shrink-0"><CheckCircle2 size={13} /> Sent</span>
                      ) : r.status === 'failed' ? (
                        <span className="flex items-center gap-1 text-rose-600 font-semibold shrink-0" title={r.error}><XCircle size={13} /> Failed</span>
                      ) : r.status === 'cancelled' ? (
                        <span className="flex items-center gap-1 text-slate-400 font-semibold shrink-0">Cancelled</span>
                      ) : (
                        <span className="flex items-center gap-1 text-amber-600 font-semibold shrink-0"><Clock size={13} /> Pending</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              {(currentStatus === 'queued' || currentStatus === 'running') ? (
                <Button type="button" variant="ghost" onClick={handleCancel} disabled={cancelling} className="text-rose-600 text-xs gap-1">
                  <StopCircle size={14} /> {cancelling ? 'Stopping...' : 'Stop Remaining'}
                </Button>
              ) : <span />}
              <div className="flex items-center gap-2">
                {onOpenHistory && (
                  <Button type="button" variant="secondary" onClick={onOpenHistory} className="text-xs">
                    Open History
                  </Button>
                )}
                <Button type="button" onClick={onClose} className="text-sm">Close</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}
