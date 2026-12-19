import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Drawer from '../common/Drawer.jsx';
import Input from '../ui/Input.jsx';
import ProgressBar from '../ui/ProgressBar.jsx';
import { TravelStatusBadge, PaymentStatusBadge } from '../common/StatusBadge.jsx';
import BroadcastLeadsDrawer from '../lead/BroadcastLeadsDrawer.jsx';
import ConvertLeadDrawer from '../lead/ConvertLeadDrawer.jsx';
import * as batchService from '../../services/batchService';
import * as quotationService from '../../services/quotationService';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { Search, Link2, Unlink, Users, MapPin, Calendar, ExternalLink, Wallet, Hourglass, Target, Plus, Download, Send, TrendingUp, CheckCircle2, Loader2 } from 'lucide-react';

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
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [leadSearch, setLeadSearch] = useState('');
  const [leadSearchResults, setLeadSearchResults] = useState([]);
  const [searchingLeads, setSearchingLeads] = useState(false);
  const [itineraryUuid, setItineraryUuid] = useState(null);
  const [exportingCsv, setExportingCsv] = useState(false);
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
      setSearch('');
      setSearchResults([]);
      setLeadSearch('');
      setLeadSearchResults([]);
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, batchId]);

  useEffect(() => {
    if (!search.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      batchService.getBatchCandidates(batchId, search.trim())
        .then((data) => {
          setSearchResults(data?.bookings || []);
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (!leadSearch.trim()) {
      setLeadSearchResults([]);
      return;
    }
    setSearchingLeads(true);
    const t = setTimeout(() => {
      batchService.getBatchCandidates(batchId, leadSearch.trim())
        .then((data) => {
          setLeadSearchResults(data?.leads || []);
        })
        .catch(() => {})
        .finally(() => setSearchingLeads(false));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadSearch]);

  const handleLink = async (booking, { force = false, syncTrip = false } = {}) => {
    try {
      await batchService.linkBooking(batchId, booking.bookingId, { force, syncTrip });
      toast.success(`${booking.customerName} linked to this batch.`);
      setSearch('');
      setSearchResults([]);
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
      toast.error(err.response?.data?.message || 'Could not link booking.');
    }
  };

  const handleLinkLead = async (lead) => {
    try {
      await batchService.linkLead(batchId, lead.leadId);
      toast.success(`${lead.customerName || 'Lead'} added to batch pipeline.`);
      setLeadSearch('');
      setLeadSearchResults([]);
      load();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not link lead.');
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
  const displayedCandidateBookings = search.trim() ? searchResults : suggestedBookings;
  const displayedCandidateLeads = leadSearch.trim() ? leadSearchResults : suggestedLeads;

  return (
    <Drawer open={open} onClose={onClose} title={batch?.tripName || 'Tour Batch'}>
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
              <MetaChip icon={Calendar}>{formatDate(batch.departureDate)}</MetaChip>
              <MetaChip icon={Users}>Confirmed: {summary.confirmedSeats} / {summary.totalCapacity} seats</MetaChip>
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

          {/* Link existing booking */}
          <div className="space-y-2 border-t border-[var(--border)] pt-4">
            <h4 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide">Link an existing booking</h4>
            <Input
              icon={Search}
              placeholder="Search unlinked bookings by name, phone or ID…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              inputClassName="h-11 rounded-xl"
            />
            {searching && <p className="text-xs text-[var(--text-secondary)]">Searching…</p>}
            {!search.trim() && !searching && suggestedBookings.length > 0 && (
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Matching bookings on {formatDate(batch.departureDate)}:
              </p>
            )}
            {search.trim() && !searching && searchResults.length === 0 && (
              <p className="text-xs text-[var(--text-secondary)]">No unlinked bookings found for "{search}".</p>
            )}
            {!search.trim() && !searching && suggestedBookings.length === 0 && (
              <p className="text-[11px] text-[var(--text-secondary)]">
                No unlinked bookings on {formatDate(batch.departureDate)} — search above to find others.
              </p>
            )}
            {displayedCandidateBookings.length > 0 && (
              <div className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border)] overflow-hidden shadow-sm">
                {displayedCandidateBookings.map((b) => {
                  const sameTrip = b.trip === batch.tripName;
                  const sameDate = (b.departure || '').slice(0, 10) === (batch.departureDate || '').slice(0, 10);
                  const canLink = sameDate;
                  return (
                    <div key={b.bookingId} className="flex items-center justify-between px-3.5 py-2.5 hover:bg-[var(--surface-muted)] transition-colors duration-150 gap-2">
                      <div className="text-xs min-w-0">
                        <p className="font-semibold text-[var(--text-primary)] truncate">{b.customerName}</p>
                        <p className="text-[var(--text-secondary)] truncate">{b.phone} &middot; {b.members} pax &middot; {b.trip || 'No trip'}</p>
                        {!sameDate ? (
                          <p className="text-[var(--warning)] text-[10px] font-semibold mt-0.5">
                            Different date ({formatDate(b.departure)}) — must match {formatDate(batch.departureDate)}
                          </p>
                        ) : !sameTrip ? (
                          <p className="text-amber-600 dark:text-amber-400 text-[10px] font-semibold mt-0.5">
                            Same date · trip name differs (will sync on link)
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLink(b)}
                        disabled={!canLink}
                        aria-label={`Link ${b.customerName} to this batch`}
                        title={!canLink ? `Departure date must match ${formatDate(batch.departureDate)}` : sameTrip ? 'Link to this batch' : 'Sync trip name & link'}
                        className="w-11 h-11 flex items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--primary)]
                          hover:bg-[var(--primary)]/15 active:bg-[var(--primary)]/20 transition-colors duration-150
                          disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[var(--primary)]/10 shrink-0
                          focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] cursor-pointer"
                      >
                        <Link2 size={16} strokeWidth={1.75} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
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
                      <p className="text-[var(--text-secondary)] truncate">{b.phone} &middot; {b.members} pax</p>
                      <div className="flex gap-1.5 mt-1.5">
                        <TravelStatusBadge status={b.travelStatus} />
                        <PaymentStatusBadge status={b.paymentStatus} />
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
                        {l.phone}{l.travelers ? ` · ${l.travelers} pax` : ''}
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

            {/* Add / Link Matching Leads */}
            <div className="space-y-2 pt-2">
              <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Link leads {suggestedLeads.length > 0 && !leadSearch.trim() ? `(matching ${formatDate(batch.departureDate)})` : ''}
              </p>
              <Input
                icon={Search}
                placeholder="Search leads by name, phone or trip…"
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
                inputClassName="h-10 rounded-xl"
              />
              {searchingLeads && <p className="text-xs text-[var(--text-secondary)]">Searching leads…</p>}
              {leadSearch.trim() && !searchingLeads && leadSearchResults.length === 0 && (
                <p className="text-xs text-[var(--text-secondary)]">No matching leads found for "{leadSearch}".</p>
              )}
              {displayedCandidateLeads.length > 0 && (
                <div className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border)] overflow-hidden shadow-xs">
                  {displayedCandidateLeads.map((l) => (
                    <div key={l.leadId} className="flex items-center justify-between px-3.5 py-2 hover:bg-[var(--surface-muted)] gap-2">
                      <div className="text-xs min-w-0">
                        <p className="font-semibold text-[var(--text-primary)] truncate">{l.customerName || 'New Inquiry'}</p>
                        <p className="text-[var(--text-secondary)] truncate">
                          {l.phone}
                          {l.travelers ? ` · ${l.travelers} pax` : ''}
                          {l.departureDate ? ` · ${formatDate(l.departureDate)}` : ''}
                          {l.interest ? ` · ${l.interest}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLinkLead(l)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/20 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        <Plus size={13} /> Link
                      </button>
                    </div>
                  ))}
                </div>
              )}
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
    </Drawer>
  );
}
