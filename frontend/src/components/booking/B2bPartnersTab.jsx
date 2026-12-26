import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Building2, Search, Phone, Users, IndianRupee, ArrowDownLeft,
  ArrowUpRight, Eye, CheckCircle2, Trash2, Loader2, RefreshCw, Calendar,
} from 'lucide-react';
import Drawer from '../common/Drawer.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Button from '../ui/Button.jsx';
import { formatCurrency, formatDate } from '../../utils/formatters';
import * as bookingService from '../../services/bookingService';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';

const SETTLEMENT_METHODS = ['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Other'];

export default function B2bPartnersTab({ onViewBooking }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [selectedPartnerName, setSelectedPartnerName] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [settlementForm, setSettlementForm] = useState({
    direction: 'received',
    amount: '',
    method: 'Bank Transfer',
    settledOn: new Date().toISOString().slice(0, 10),
    notes: '',
  });
  const [savingSettlement, setSavingSettlement] = useState(false);
  const [updatingBookingId, setUpdatingBookingId] = useState(null);

  const loadPartners = useCallback(() => {
    setLoading(true);
    bookingService
      .getB2bPartners()
      .then((rows) => setPartners(rows || []))
      .catch(() => toast.error('Could not load B2B partners.'))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  const loadPartnerDetail = useCallback(
    async (partnerName) => {
      if (!partnerName) return;
      setDetailLoading(true);
      try {
        const data = await bookingService.getB2bPartnerDetail(partnerName);
        setDetail(data);
        const net = Number(data?.summary?.netBalance || 0);
        setSettlementForm((prev) => ({
          ...prev,
          direction: net < 0 ? 'paid_to_partner' : 'received',
          amount: Math.abs(net) > 0 ? String(Math.abs(net)) : '',
        }));
      } catch {
        toast.error('Could not load partner ledger details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [toast]
  );

  const openPartner = (partner) => {
    setSelectedPartnerName(partner.partnerName);
    setDetail(null);
    loadPartnerDetail(partner.partnerName);
  };

  const filteredPartners = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return partners;
    return partners.filter(
      (p) =>
        String(p.partnerName || '').toLowerCase().includes(q) ||
        String(p.partnerPhone || '').toLowerCase().includes(q)
    );
  }, [partners, search]);

  const totals = useMemo(() => {
    return partners.reduce(
      (acc, p) => {
        acc.totalBilled += Number(p.totalB2bBilled || 0);
        acc.guestCashCollected += Number(p.guestCashCollected || 0);
        acc.guestCollectTarget += Number(p.guestCollectExpected || 0);
        const net = Number(p.netBalance || 0);
        if (net > 0) acc.receivable += net;
        if (net < 0) acc.payable += Math.abs(net);
        return acc;
      },
      { totalBilled: 0, guestCashCollected: 0, guestCollectTarget: 0, receivable: 0, payable: 0 }
    );
  }, [partners]);

  const handleRecordSettlement = async (e) => {
    e.preventDefault();
    if (!selectedPartnerName) return;
    const amt = Number(settlementForm.amount);
    if (!(amt > 0)) {
      toast.error('Enter an amount greater than zero.');
      return;
    }
    setSavingSettlement(true);
    try {
      await bookingService.recordB2bSettlement({
        partnerName: selectedPartnerName,
        partnerPhone: detail?.summary?.partnerPhone || '',
        direction: settlementForm.direction,
        amount: amt,
        method: settlementForm.method,
        settledOn: settlementForm.settledOn || new Date().toISOString().slice(0, 10),
        notes: settlementForm.notes.trim(),
      });
      toast.success('Settlement recorded.');
      setSettlementForm((prev) => ({ ...prev, amount: '', notes: '' }));
      await Promise.all([loadPartnerDetail(selectedPartnerName), loadPartners()]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not record settlement.');
    } finally {
      setSavingSettlement(false);
    }
  };

  const handleDeleteSettlement = async (settlement) => {
    const ok = await confirm({
      title: 'Delete settlement entry?',
      message: `Remove ${formatCurrency(settlement.amount)} (${settlement.direction === 'paid_to_partner' ? 'Paid to Partner' : 'Received'}) from ledger?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await bookingService.removeB2bSettlement(settlement.id);
      toast.success('Settlement entry removed.');
      await Promise.all([loadPartnerDetail(selectedPartnerName), loadPartners()]);
    } catch {
      toast.error('Could not remove settlement.');
    }
  };

  const handleQuickCollectGuestCash = async (b) => {
    const target = Number(b.guestCollectAmount || 0);
    setUpdatingBookingId(b.bookingId);
    try {
      await bookingService.updateGuestCollection(b.bookingId, target);
      toast.success(`Marked ₹${target.toLocaleString('en-IN')} collected from ${b.customerName}.`);
      await Promise.all([loadPartnerDetail(selectedPartnerName), loadPartners()]);
    } catch {
      toast.error('Could not update guest collection.');
    } finally {
      setUpdatingBookingId(null);
    }
  };

  const renderBalanceBadge = (netBalance) => {
    const net = Number(netBalance || 0);
    if (net > 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60">
          <ArrowDownLeft size={12} /> To Receive {formatCurrency(net)}
        </span>
      );
    }
    if (net < 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60">
          <ArrowUpRight size={12} /> Pay Partner {formatCurrency(Math.abs(net))}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60">
        <CheckCircle2 size={12} /> Settled
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Active Partners</p>
          <p className="text-xl font-extrabold text-slate-800 dark:text-zinc-100 mt-1">{partners.length}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">B2B vendor accounts</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Total B2B Billed</p>
          <p className="text-xl font-extrabold text-slate-800 dark:text-zinc-100 mt-1">{formatCurrency(totals.totalBilled)}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Your B2B revenue</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Guest Cash Collected</p>
          <p className="text-xl font-extrabold text-violet-700 dark:text-violet-300 mt-1">{formatCurrency(totals.guestCashCollected)}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Target: {formatCurrency(totals.guestCollectTarget)}</p>
        </div>
        <div className="card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Partner Net Balance</p>
          <div className="mt-1 space-y-0.5">
            <p className="text-sm font-extrabold text-amber-700 dark:text-amber-300">
              Receive: {formatCurrency(totals.receivable)}
            </p>
            {totals.payable > 0 && (
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                Pay Partner: {formatCurrency(totals.payable)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Search + Refresh Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative w-full sm:w-72">
          <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
            <Search size={14} />
          </span>
          <input
            type="text"
            className="input pl-8 h-9 text-xs w-full bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700"
            placeholder="Search B2B partner or phone…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button type="button" onClick={loadPartners} className="btn-secondary h-9 px-3 text-xs gap-1.5">
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh Ledger
        </button>
      </div>

      {/* Partner List */}
      <div className="card p-0 overflow-hidden">
        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 size={16} className="animate-spin" /> Loading B2B partner ledger…
          </div>
        ) : filteredPartners.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <Building2 size={24} className="mx-auto text-slate-300" />
            <p className="text-sm font-bold text-slate-700 dark:text-zinc-200">No B2B partners yet</p>
            <p className="text-xs text-slate-400">
              Create a booking with Booking Type = B2B to automatically build your partner ledger.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="px-4 py-3 font-bold">Partner / Vendor</th>
                    <th className="px-4 py-3 font-bold">Bookings · Pax</th>
                    <th className="px-4 py-3 font-bold">B2B Bill</th>
                    <th className="px-4 py-3 font-bold">Guest Cash</th>
                    <th className="px-4 py-3 font-bold">Settled</th>
                    <th className="px-4 py-3 font-bold">Net Balance</th>
                    <th className="px-4 py-3 font-bold text-right">Ledger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {filteredPartners.map((p) => (
                    <tr key={p.partnerName} className="hover:bg-slate-50/60 dark:hover:bg-zinc-800/30 transition">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openPartner(p)}
                          className="font-bold text-slate-800 dark:text-zinc-100 hover:text-brand-600 hover:underline text-left block"
                        >
                          {p.partnerName}
                        </button>
                        {p.partnerPhone && (
                          <a href={`tel:${p.partnerPhone}`} className="text-[11px] text-brand-600 hover:underline">
                            {p.partnerPhone}
                          </a>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-zinc-300 font-medium">
                        {p.bookingsCount || 0} · {p.totalSeats || 0} pax
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-800 dark:text-zinc-100">{formatCurrency(p.totalB2bBilled)}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-zinc-300">
                        <span className="font-semibold text-violet-700 dark:text-violet-300">{formatCurrency(p.guestCashCollected)}</span>
                        {Number(p.guestCollectExpected || 0) > 0 && (
                          <span className="text-[10px] text-slate-400 block">Target {formatCurrency(p.guestCollectExpected)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-zinc-300">
                        <div>In: {formatCurrency(p.directPaidToAgency || 0)}</div>
                        {Number(p.paidToPartner || 0) > 0 && (
                          <div className="text-[10px] text-slate-400">Out: {formatCurrency(p.paidToPartner)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">{renderBalanceBadge(p.netBalance)}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openPartner(p)}
                          className="btn-secondary h-8 px-3 text-xs gap-1"
                        >
                          <Eye size={13} /> Open Ledger
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
              {filteredPartners.map((p) => (
                <div key={p.partnerName} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openPartner(p)}
                        className="font-bold text-sm text-slate-800 dark:text-zinc-100 hover:text-brand-600 text-left block truncate"
                      >
                        {p.partnerName}
                      </button>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                        <span>{p.bookingsCount || 0} booking{p.bookingsCount === 1 ? '' : 's'} · {p.totalSeats || 0} pax</span>
                        {p.partnerPhone && (
                          <a href={`tel:${p.partnerPhone}`} className="text-brand-600 font-semibold">
                            {p.partnerPhone}
                          </a>
                        )}
                      </div>
                    </div>
                    {renderBalanceBadge(p.netBalance)}
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-zinc-900 p-2 text-center text-[11px]">
                    <div>
                      <span className="text-slate-400 block">B2B Bill</span>
                      <span className="font-bold text-slate-800 dark:text-zinc-100">{formatCurrency(p.totalB2bBilled)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Guest Cash</span>
                      <span className="font-bold text-violet-700 dark:text-violet-300">{formatCurrency(p.guestCashCollected)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Paid Direct</span>
                      <span className="font-bold text-slate-700 dark:text-zinc-200">{formatCurrency(p.directPaidToAgency || 0)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openPartner(p)}
                    className="btn-secondary w-full h-9 text-xs justify-center gap-1.5"
                  >
                    <Eye size={13} /> Open Ledger &amp; Settle
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Partner Detail & Settlement Drawer */}
      <Drawer
        open={Boolean(selectedPartnerName)}
        onClose={() => {
          setSelectedPartnerName(null);
          setDetail(null);
        }}
        title={
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <Building2 size={16} className="text-violet-600" />
            <span>B2B Ledger · {selectedPartnerName}</span>
          </div>
        }
        size="xl"
      >
        {detailLoading || !detail ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 size={16} className="animate-spin" /> Loading partner details…
          </div>
        ) : (
          <div className="space-y-6">
            {/* Partner Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 bg-slate-50/60 dark:bg-zinc-900">
                <p className="text-[10px] font-bold uppercase text-slate-400">B2B Billed</p>
                <p className="text-base font-extrabold text-slate-800 dark:text-zinc-100 mt-0.5">
                  {formatCurrency(detail.summary.totalB2bBilled)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 bg-slate-50/60 dark:bg-zinc-900">
                <p className="text-[10px] font-bold uppercase text-slate-400">Guest Cash Collected</p>
                <p className="text-base font-extrabold text-violet-700 dark:text-violet-300 mt-0.5">
                  {formatCurrency(detail.summary.guestCashCollected)}
                </p>
                <p className="text-[10px] text-slate-400">of {formatCurrency(detail.summary.guestCollectExpected)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 bg-slate-50/60 dark:bg-zinc-900">
                <p className="text-[10px] font-bold uppercase text-slate-400">Partner Transfers</p>
                <p className="text-base font-extrabold text-slate-800 dark:text-zinc-100 mt-0.5">
                  {formatCurrency(detail.summary.directPaidToAgency || 0)}
                </p>
                {Number(detail.summary.paidToPartner || 0) > 0 && (
                  <p className="text-[10px] text-rose-600">Paid Back: {formatCurrency(detail.summary.paidToPartner)}</p>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 bg-white dark:bg-zinc-900">
                <p className="text-[10px] font-bold uppercase text-slate-400">Net Balance</p>
                <div className="mt-1">{renderBalanceBadge(detail.summary.netBalance)}</div>
              </div>
            </div>

            {/* Record Settlement Form */}
            <form onSubmit={handleRecordSettlement} className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-800 dark:text-zinc-100">Record Partner Settlement</p>
                <div className="inline-flex rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSettlementForm((p) => ({ ...p, direction: 'received' }))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      settlementForm.direction === 'received'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    Received from Partner
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettlementForm((p) => ({ ...p, direction: 'paid_to_partner' }))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      settlementForm.direction === 'paid_to_partner'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    Paid Back to Partner
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <Input
                  label="Amount (₹)"
                  icon={IndianRupee}
                  type="number"
                  min={1}
                  required
                  placeholder="e.g. 5000"
                  value={settlementForm.amount}
                  onChange={(e) => setSettlementForm((p) => ({ ...p, amount: e.target.value }))}
                />
                <Select
                  label="Method"
                  value={settlementForm.method}
                  onChange={(e) => setSettlementForm((p) => ({ ...p, method: e.target.value }))}
                  options={SETTLEMENT_METHODS}
                />
                <Input
                  label="Date"
                  icon={Calendar}
                  type="date"
                  value={settlementForm.settledOn}
                  onChange={(e) => setSettlementForm((p) => ({ ...p, settledOn: e.target.value }))}
                />
                <Input
                  label="Note / Reference"
                  placeholder="UTR / Cash note"
                  value={settlementForm.notes}
                  onChange={(e) => setSettlementForm((p) => ({ ...p, notes: e.target.value }))}
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={savingSettlement}>
                  {savingSettlement ? 'Saving…' : 'Save Settlement'}
                </Button>
              </div>
            </form>

            {/* Partner Bookings */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Guest Bookings ({detail.bookings.length})
              </h4>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {detail.bookings.map((b) => {
                  const target = Number(b.guestCollectAmount || 0);
                  const collected = Number(b.guestCollectedAmount || 0);
                  const canQuickCollect = target > 0 && collected < target;
                  return (
                    <div
                      key={b.bookingId}
                      className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-800 dark:text-zinc-100">{b.customerName}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-zinc-300">{b.trip}</span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-[10px] font-semibold text-slate-600 dark:text-zinc-300">
                            {b.travelStatus}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          {b.phone && <span className="flex items-center gap-1"><Phone size={11} /> {b.phone}</span>}
                          <span>· {formatDate(b.departure)}</span>
                          <span>· <Users size={11} className="inline mr-0.5" />{b.members} pax</span>
                          {b.pickup && <span>· {b.pickup}</span>}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p className="font-bold text-slate-800 dark:text-zinc-100">B2B: {formatCurrency(b.totalAmount)}</p>
                          {target > 0 && (
                            <p className="text-[11px] text-violet-700 dark:text-violet-300 font-semibold">
                              Guest Cash: {formatCurrency(collected)} / {formatCurrency(target)}
                            </p>
                          )}
                        </div>
                        {canQuickCollect && (
                          <button
                            type="button"
                            disabled={updatingBookingId === b.bookingId}
                            onClick={() => handleQuickCollectGuestCash(b)}
                            className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold transition disabled:opacity-50"
                          >
                            {updatingBookingId === b.bookingId ? 'Saving…' : 'Mark Collected'}
                          </button>
                        )}
                        {onViewBooking && (
                          <button
                            type="button"
                            onClick={() => onViewBooking(b)}
                            className="btn-secondary h-8 px-2.5 text-[11px]"
                            title="Open Booking"
                          >
                            <Eye size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Settlement History */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Settlement History ({detail.settlements.length})
              </h4>
              {detail.settlements.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-3 border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl text-center">
                  No settlements logged yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {detail.settlements.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              s.direction === 'paid_to_partner'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {s.direction === 'paid_to_partner' ? 'Paid Back' : 'Received'}
                          </span>
                          <span className="font-extrabold text-slate-800 dark:text-zinc-100">
                            {formatCurrency(s.amount)}
                          </span>
                          <span className="text-slate-400">· {s.method}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatDate(s.settledOn)} {s.notes ? `· ${s.notes}` : ''} {s.createdBy ? `· by ${s.createdBy}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSettlement(s)}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition shrink-0"
                        title="Delete Settlement"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
