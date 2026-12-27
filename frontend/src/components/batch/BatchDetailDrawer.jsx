import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Drawer from '../common/Drawer.jsx';
import Select from '../ui/Select.jsx';
import ProgressBar from '../ui/ProgressBar.jsx';
import { TravelStatusBadge, PaymentStatusBadge } from '../common/StatusBadge.jsx';
import BroadcastLeadsDrawer from '../lead/BroadcastLeadsDrawer.jsx';
import ConvertLeadDrawer from '../lead/ConvertLeadDrawer.jsx';
import FieldSelectionModal from '../common/FieldSelectionModal.jsx';
import * as batchService from '../../services/batchService';
import * as quotationService from '../../services/quotationService';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { getCustomBatchLabel, formatCoordinatorCashSheet } from '../../utils/batchHelpers';
import {
  CASH_SHEET_COPY_FIELDS,
  CASH_SHEET_COPY_STORAGE_KEY,
  DEFAULT_CASH_SHEET_COPY_KEYS,
  loadSavedFieldKeys,
  saveFieldKeys,
} from '../../utils/bookingFieldOptions';
import { copyText } from '../../utils/clipboard.js';
import { Link2, Unlink, Users, MapPin, Calendar, ExternalLink, Wallet, Hourglass, Target, Download, Send, TrendingUp, CheckCircle2, Loader2, Copy } from 'lucide-react';

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function MetaChip({ icon: Icon, children }) {
  return (
    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] bg-[var(--surface-muted)] border border-[var(--border)]/60 rounded-lg px-2.5 py-1.5">
      <Icon size={13} strokeWidth={1.75} className="text-[var(--text-secondary)] shrink-0" />
      <span className="truncate">{children}</span>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, subtext = '', tone }) {
  const tones = {
    success: { bg: 'bg-[var(--success-bg)]', fg: 'text-[var(--success)]' },
    warning: { bg: 'bg-[var(--warning-bg)]', fg: 'text-[var(--warning)]' },
    brand: { bg: 'bg-[var(--primary)]/10', fg: 'text-[var(--primary)]' },
    danger: { bg: 'bg-[var(--danger-bg)]', fg: 'text-[var(--danger)]' },
  };
  const t = tones[tone] || tones.brand;
  return (
    <div className={`${t.bg} border border-[var(--border)]/60 rounded-xl p-3 space-y-1`}>
      <div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${t.fg}`}>
        <Icon size={13} strokeWidth={1.75} /> {label}
      </div>
      <p className={`text-base sm:text-lg font-bold tabular-nums ${t.fg}`}>{value}</p>
      {subtext && <p className="text-[10px] text-[var(--text-secondary)] truncate">{subtext}</p>}
    </div>
  );
}

export default function BatchDetailDrawer({ open, onClose, batchId, onChanged }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [linkingBooking, setLinkingBooking] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [linkingLead, setLinkingLead] = useState(false);
  const [itineraryUuid, setItineraryUuid] = useState(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [cashSheetModalOpen, setCashSheetModalOpen] = useState(false);
  const [manualCashSheetText, setManualCashSheetText] = useState('');
  const [selectedCashSheetFields, setSelectedCashSheetFields] = useState(() =>
    loadSavedFieldKeys(CASH_SHEET_COPY_STORAGE_KEY, CASH_SHEET_COPY_FIELDS, DEFAULT_CASH_SHEET_COPY_KEYS)
  );
  const [broadcastAudience, setBroadcastAudience] = useState(null); // 'roster' | 'pipeline' | null
  const [convertingLead, setConvertingLead] = useState(null);
  const toast = useToast();
  const confirm = useConfirm();

  const load = () => {
    if (!batchId) return;
    setLoading(true);
    batchService.getBatchById(batchId)
      .then((data) => {
        setDetail(data);
        if (data.batch?.sourceQuotationId) {
          quotationService.getQuotation(data.batch.sourceQuotationId)
            .then((q) => setItineraryUuid(q.id))
            .catch(() => setItineraryUuid(null));
        } else {
          setItineraryUuid(null);
        }
      })
      .catch(() => toast.error('Could not load tour batch.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) {
      setSelectedBookingId('');
      setSelectedLeadId('');
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, batchId]);

  const handleLink = async (booking, { force = false, syncTrip = false } = {}) => {
    if (!booking?.bookingId) return;
    setLinkingBooking(true);
    try {
      await batchService.linkBooking(batchId, booking.bookingId, { force, syncTrip });
      toast.success(`${booking.customerName} linked to this batch.`);
      setSelectedBookingId('');
      load();
      onChanged?.();
    } catch (err) {
      const code = err.response?.data?.code;
      if (code === 'BATCH_TRIP_MISMATCH') {
        const confirmed = await confirm({
          title: 'Sync trip name & link booking?',
          message: `This booking is on the same date (${formatDate(booking.departure)}) with trip "${booking.trip || 'Custom'}". Update its trip to "${detail?.batch?.tripName}" and link to this batch?`,
          danger: false,
          confirmText: 'Sync trip & Link',
        });
        if (confirmed) {
          handleLink(booking, { force, syncTrip: true });
        }
        return;
      }
      // A warning, not a hard stop - the agency decides whether losing the
      // customer is worse than overbooking the seat.
      if (code === 'BATCH_CAPACITY_EXCEEDED') {
        const confirmed = await confirm({
          title: 'Batch capacity exceeded',
          message: `${err.response.data.message}\n\nLink anyway?`,
          danger: false,
          confirmText: 'Link anyway',
        });
        if (confirmed) {
          handleLink(booking, { force: true, syncTrip });
        }
        return;
      }
      if (code === 'ALREADY_LINKED_TO_BATCH') {
        toast.error(err.response?.data?.message || 'Booking is already linked to another batch.');
        setSelectedBookingId('');
        load();
        return;
      }
      toast.error(err.response?.data?.message || 'Could not link booking.');
    } finally {
      setLinkingBooking(false);
    }
  };

  const handleLinkLead = async (lead) => {
    if (!lead?.leadId) return;
    setLinkingLead(true);
    try {
      await batchService.linkLead(batchId, lead.leadId);
      toast.success(`${lead.customerName || 'Lead'} added to batch pipeline.`);
      setSelectedLeadId('');
      load();
      onChanged?.();
    } catch (err) {
      if (err.response?.data?.code === 'ALREADY_LINKED_TO_BATCH') {
        toast.error(err.response?.data?.message || 'Lead is already linked to another batch.');
        setSelectedLeadId('');
        load();
        return;
      }
      toast.error(err.response?.data?.message || 'Could not link lead.');
    } finally {
      setLinkingLead(false);
    }
  };

  const handleExportRosterCsv = async () => {
    if (!batchId || exportingCsv) return;
    setExportingCsv(true);
    try {
      const blob = await batchService.exportRosterCsv(batchId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeDate = String(detail?.batch?.departureDate || '').slice(0, 10) || 'batch';
      a.href = url;
      a.download = `roster-${batchId}-${safeDate}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Batch roster exported to CSV.');
    } catch {
      toast.error('Could not export roster CSV.');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleCashSheetFieldsChange = (nextKeys) => {
    setSelectedCashSheetFields(nextKeys);
    saveFieldKeys(CASH_SHEET_COPY_STORAGE_KEY, nextKeys);
  };

  const handleCopyCashSheet = () => {
    if (!detail?.batch) return;
    const activeCount = (detail.bookings || []).filter(
      (b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded'
    ).length;
    if (activeCount === 0) {
      toast.info('No active bookings in this batch yet.');
      return;
    }
    setManualCashSheetText('');
    setCashSheetModalOpen(true);
  };

  const handleConfirmCopyCashSheet = async () => {
    if (!detail?.batch) return;
    if (selectedCashSheetFields.length === 0) {
      toast.error('Select at least one field to copy.');
      return;
    }
    const text = formatCoordinatorCashSheet(
      detail.batch,
      detail.bookings || [],
      formatDate,
      selectedCashSheetFields
    );
    const ok = await copyText(text);
    if (ok) {
      toast.success('Coordinator cash sheet copied (B2B cost hidden).');
      setCashSheetModalOpen(false);
    } else {
      setManualCashSheetText(text);
      toast.error('Auto-copy blocked by browser — tap and copy the text box below.');
    }
  };

  const handleUnlink = async (booking) => {
    const confirmed = await confirm({
      title: 'Remove booking from batch?',
      message: `Remove ${booking.customerName} from this batch?`,
      confirmText: 'Remove',
    });
    if (!confirmed) return;
    try {
      await batchService.unlinkBooking(batchId, booking.bookingId);
      toast.success('Booking unlinked from batch.');
      load();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not unlink booking.');
    }
  };

  const handleUnlinkLead = async (lead) => {
    const confirmed = await confirm({
      title: 'Remove lead from batch?',
      message: `Remove ${lead.customerName} from this batch?`,
      confirmText: 'Remove',
    });
    if (!confirmed) return;
    try {
      await batchService.unlinkLead(batchId, lead.leadId);
      toast.success('Lead unlinked from batch.');
      load();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not unlink lead.');
    }
  };

  if (!open) return null;

  const { batch, bookings = [], leads = [], suggestedBookings = [], suggestedLeads = [], summary } = detail || {};
  const selectedBookingCandidate = suggestedBookings.find((b) => b.bookingId === selectedBookingId) || null;
  const selectedLeadCandidate = suggestedLeads.find((l) => l.leadId === selectedLeadId) || null;
  const hasMultiBoarding = Boolean(
    batch?.boardingEndDate && String(batch.boardingEndDate).slice(0, 10) > String(batch.departureDate || '').slice(0, 10)
  );
  const customLabel = getCustomBatchLabel(batch);
  const boardingRangeLabel = hasMultiBoarding
    ? `${formatDate(batch.departureDate)} – ${formatDate(batch.boardingEndDate)}`
    : formatDate(batch?.departureDate);

  return (
    <Drawer open={open} onClose={onClose} title={customLabel ? `${batch.tripName} · ${customLabel}` : (batch?.tripName || 'Tour Batch')}>
      {loading || !batch ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading batch details">
          <div className="skeleton h-20 rounded-2xl" />
          <div className="skeleton h-10 rounded-xl" />
          <div className="grid grid-cols-2 gap-3">
            <div className="skeleton h-16 rounded-xl" />
            <div className="skeleton h-16 rounded-xl" />
          </div>
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-16 rounded-xl" />)}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Info summary row */}
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <MetaChip icon={MapPin}>{batch.tripName}</MetaChip>
              <MetaChip icon={Calendar}>{boardingRangeLabel}</MetaChip>
              <MetaChip icon={Users}>
                Confirmed: {summary.confirmedSeats} / {summary.totalCapacity} seats
                {(Number(summary.confirmedBoys || 0) > 0 || Number(summary.confirmedGirls || 0) > 0)
                  ? ` (${summary.confirmedBoys || 0}B · ${summary.confirmedGirls || 0}G)`
                  : ''}
              </MetaChip>
              <MetaChip icon={Target}>Pipeline: {summary.pipelineLeadsCount ?? leads.length} leads ({summary.pipelineSeats ?? 0} pax)</MetaChip>
            </div>
            {batch.notes && <p className="text-sm text-[var(--text-secondary)]">{batch.notes}</p>}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {itineraryUuid && (
                <Link
                  to={`/quote-preview/${itineraryUuid}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)] hover:text-[var(--primary-hover)] px-2.5 py-1.5 rounded-lg bg-[var(--primary)]/10 transition-colors"
                >
                  <ExternalLink size={13} strokeWidth={1.75} /> Itinerary
                </Link>
              )}
              <button
                type="button"
                onClick={handleExportRosterCsv}
                disabled={exportingCsv}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {exportingCsv ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                <span>Roster CSV</span>
              </button>
              <button
                type="button"
                onClick={handleCopyCashSheet}
                disabled={bookings.filter((b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded').length === 0}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)] disabled:opacity-40 transition-colors cursor-pointer"
                title="Copy coordinator cash collection sheet (B2B rate hidden)"
              >
                <Copy size={13} />
                <span>Copy Cash Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => setBroadcastAudience('roster')}
                disabled={bookings.filter((b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded').length === 0}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Send size={13} />
                <span>Message Roster</span>
              </button>
            </div>
          </div>

          {/* Capacity bar */}
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs font-semibold text-[var(--text-secondary)]">
              <span>Capacity</span>
              <span className="tabular-nums">
                {summary.totalCapacity > 0 ? Math.min(100, Math.round((summary.confirmedSeats / summary.totalCapacity) * 100)) : 0}% filled &middot; {Math.max(summary.totalCapacity - summary.confirmedSeats, 0)} seats left
              </span>
            </div>
            <ProgressBar value={summary.confirmedSeats} max={summary.totalCapacity} />
          </div>

          {/* Financials & Profit rollup */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <StatCard icon={Wallet} label="Collected" value={formatCurrency(summary.totalPaid)} tone="success" />
            <StatCard icon={Hourglass} label="Pending" value={formatCurrency(summary.totalPending)} tone="warning" />
            <StatCard
              icon={TrendingUp}
              label="Net Profit"
              value={formatCurrency(summary.netProfit || 0)}
              subtext={`Rev ${formatCurrency(summary.totalRevenue || 0)} · Cost ${formatCurrency(summary.totalCost || 0)}`}
              tone={(summary.netProfit || 0) < 0 ? 'danger' : 'brand'}
            />
          </div>

          {/* Link existing booking (dropdown of matching trip + departure date) */}
          <div className="space-y-2 border-t border-[var(--border)] pt-4">
            <h4 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide">Link an existing booking</h4>
            <div className="flex items-stretch gap-2">
              <div className="flex-1 min-w-0">
                <Select
                  value={selectedBookingId}
                  onChange={(e) => setSelectedBookingId(e.target.value)}
                  disabled={suggestedBookings.length === 0}
                  options={[
                    {
                      value: '',
                      label:
                        suggestedBookings.length === 0
                          ? `No unlinked bookings for ${batch.tripName} (${boardingRangeLabel})`
                          : `Select booking (${suggestedBookings.length} matching)...`,
                    },
                    ...suggestedBookings.map((b) => ({
                      value: b.bookingId,
                      label: `${b.customerName} · ${b.departure ? formatDate(b.departure) : '-'} · ${b.pickup || 'No pickup'} · ${b.members} pax${b.bookingType === 'b2b' ? ` · B2B: ${b.b2bPartnerName || 'Partner'}` : ''} (${b.bookingId})`,
                    })),
                  ]}
                />
              </div>
              <button
                type="button"
                disabled={!selectedBookingCandidate || linkingBooking}
                onClick={() => selectedBookingCandidate && handleLink(selectedBookingCandidate)}
                className="inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
              >
                {linkingBooking ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                <span>Link</span>
              </button>
            </div>
          </div>

          {/* Linked bookings roster */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide">
              Roster ({bookings.length} booking{bookings.length !== 1 ? 's' : ''})
            </h4>
            {bookings.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)] py-6 text-center border border-dashed border-[var(--border)] rounded-xl">
                No bookings linked yet. Search above to add travellers to this batch.
              </p>
            ) : (
              <div className="space-y-2">
                {bookings.map((b) => (
                  <div
                    key={b.bookingId}
                    className="border border-[var(--border)] rounded-xl p-3 flex items-center gap-3 hover:bg-[var(--surface-muted)] transition-colors duration-150"
                  >
                    <div className="w-9 h-9 shrink-0 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] text-xs font-bold flex items-center justify-center">
                      {initials(b.customerName)}
                    </div>
                    <div className="text-xs min-w-0 flex-1">
                      <p className="font-semibold text-[var(--text-primary)] truncate">{b.customerName}</p>
                      <p className="text-[var(--text-secondary)] truncate">
                        {b.phone} &middot; {b.members} pax
                        {(Number(b.boysCount || 0) > 0 || Number(b.girlsCount || 0) > 0)
                          ? ` (${b.boysCount || 0}B · ${b.girlsCount || 0}G)`
                          : ''}
                        {b.departure ? ` · ${formatDate(b.departure)}` : ''}
                        {b.pickup ? ` · ${b.pickup}` : ''}
                      </p>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        <TravelStatusBadge status={b.travelStatus} />
                        <PaymentStatusBadge status={b.paymentStatus} />
                        {b.bookingType === 'b2b' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-900/50">
                            B2B · {b.b2bPartnerName || 'Partner'}
                            {Number(b.guestCollectAmount || 0) > 0
                              ? ` · Collect ${formatCurrency(b.guestCollectAmount)}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-mono text-[var(--text-secondary)] tabular-nums">{formatCurrency(b.totalAmount)}</span>
                      <button
                        onClick={() => handleUnlink(b)}
                        aria-label={`Unlink ${b.customerName} from this batch`}
                        title="Unlink from batch"
                        className="w-11 h-11 flex items-center justify-center rounded-lg bg-[var(--danger-bg)] text-[var(--danger)]
                          hover:bg-red-100 dark:hover:bg-red-950/40 active:bg-red-200 dark:active:bg-red-950/60 transition-colors duration-150
                          focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)]"
                      >
                        <Unlink size={16} strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Linked leads roster + Same-date lead linker */}
          <div className="space-y-3 mt-6 border-t border-[var(--border)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide">
                Lead Pipeline ({leads.length} lead{leads.length !== 1 ? 's' : ''})
              </h4>
              {leads.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBroadcastAudience('pipeline')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/20 transition-colors cursor-pointer"
                >
                  <Send size={12} /> Message Pipeline
                </button>
              )}
            </div>
            {leads.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)] py-4 text-center border border-dashed border-[var(--border)] rounded-xl">
                No active leads linked to this batch yet.
              </p>
            ) : (
              <div className="space-y-2">
                {leads.map((l) => (
                  <div
                    key={l.leadId}
                    className="border border-[var(--border)] rounded-xl p-3 flex items-center gap-3 hover:bg-[var(--surface-muted)] transition-colors duration-150"
                  >
                    <div className="w-9 h-9 shrink-0 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] text-xs font-bold flex items-center justify-center">
                      {initials(l.customerName)}
                    </div>
                    <div className="text-xs min-w-0 flex-1">
                      <p className="font-semibold text-[var(--text-primary)] truncate">{l.customerName || 'New Inquiry'}</p>
                      <p className="text-[var(--text-secondary)] truncate">
                        {l.phone}
                        {l.travelers ? ` · ${l.travelers} pax` : ''}
                        {l.departureDate ? ` · ${formatDate(l.departureDate)}` : ''}
                        {l.pickupLocation ? ` · ${l.pickupLocation}` : ''}
                      </p>
                      <div className="flex gap-1.5 mt-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-zinc-800 text-[var(--text-secondary)]">
                          <Target size={10} /> {l.stage}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConvertingLead(l)}
                        aria-label={`Convert ${l.customerName} to booking`}
                        title="Convert lead to booking"
                        className="inline-flex items-center gap-1 px-2.5 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <CheckCircle2 size={14} /> Book
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUnlinkLead(l)}
                        aria-label={`Unlink ${l.customerName} from this batch`}
                        title="Unlink from batch"
                        className="w-9 h-9 flex items-center justify-center rounded-lg bg-[var(--danger-bg)] text-[var(--danger)]
                          hover:bg-red-100 dark:hover:bg-red-950/40 active:bg-red-200 dark:active:bg-red-950/60 transition-colors duration-150
                          focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)] cursor-pointer"
                      >
                        <Unlink size={15} strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Dropdown of unlinked leads with matching trip & departure window */}
            <div className="space-y-1.5 pt-2">
              <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Link matching lead ({boardingRangeLabel})
              </p>
              <div className="flex items-stretch gap-2">
                <div className="flex-1 min-w-0">
                  <Select
                    value={selectedLeadId}
                    onChange={(e) => setSelectedLeadId(e.target.value)}
                    disabled={suggestedLeads.length === 0}
                    options={[
                      {
                        value: '',
                        label:
                          suggestedLeads.length === 0
                            ? `No unlinked leads for ${batch.tripName} (${boardingRangeLabel})`
                            : `Select lead (${suggestedLeads.length} matching)...`,
                      },
                      ...suggestedLeads.map((l) => ({
                        value: l.leadId,
                        label: `${l.customerName || 'New Inquiry'} · ${l.departureDate ? formatDate(l.departureDate) : '-'} · ${l.pickupLocation || 'No pickup'}${l.travelers ? ` · ${l.travelers} pax` : ''} · ${l.stage}`,
                      })),
                    ]}
                  />
                </div>
                <button
                  type="button"
                  disabled={!selectedLeadCandidate || linkingLead}
                  onClick={() => selectedLeadCandidate && handleLinkLead(selectedLeadCandidate)}
                  className="inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[var(--primary)]/15 text-[var(--primary)] hover:bg-[var(--primary)]/25 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                >
                  {linkingLead ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                  <span>Link</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <BroadcastLeadsDrawer
        open={Boolean(broadcastAudience)}
        onClose={() => setBroadcastAudience(null)}
        batchBroadcast={
          broadcastAudience && batch
            ? {
                batchId: batch.batchId,
                audience: broadcastAudience,
                label:
                  broadcastAudience === 'roster'
                    ? `Message Confirmed Roster (${batch.tripName})`
                    : `Message Lead Pipeline (${batch.tripName})`,
              }
            : null
        }
        leads={
          broadcastAudience === 'roster'
            ? bookings
                .filter((b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded')
                .map((b) => ({
                  leadId: b.bookingId,
                  customerName: b.customerName,
                  phone: b.phone,
                  interest: b.trip,
                  assignedTo: b.teamMember,
                }))
            : leads
        }
      />

      <ConvertLeadDrawer
        open={Boolean(convertingLead)}
        onClose={() => setConvertingLead(null)}
        lead={convertingLead}
        onConverted={() => {
          load();
          onChanged?.();
        }}
      />

      <FieldSelectionModal
        open={cashSheetModalOpen}
        onClose={() => setCashSheetModalOpen(false)}
        title="Copy Coordinator Cash Sheet"
        subtitle="Select fields to include in Key : Value format. B2B vendor cost stays strictly hidden."
        fields={CASH_SHEET_COPY_FIELDS}
        selectedKeys={selectedCashSheetFields}
        onChange={handleCashSheetFieldsChange}
        onResetDefaults={() => handleCashSheetFieldsChange(DEFAULT_CASH_SHEET_COPY_KEYS)}
        manualCopyText={manualCashSheetText}
        previewText={
          detail?.batch
            ? formatCoordinatorCashSheet(
                detail.batch,
                (bookings || []).filter((b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded').slice(0, 1),
                formatDate,
                selectedCashSheetFields
              )
            : ''
        }
        confirmLabel={`Copy Cash Sheet (${bookings.filter((b) => b.travelStatus !== 'Cancelled' && b.travelStatus !== 'Refunded').length})`}
        confirmIcon={Copy}
        onConfirm={handleConfirmCopyCashSheet}
      />
    </Drawer>
  );
}
