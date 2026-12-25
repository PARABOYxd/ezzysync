import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar, Search, MapPin, Users, Eye, FileText, MessageCircle, ArrowUpDown, Copy } from 'lucide-react';
import * as bookingService from '../services/bookingService';
import * as invoiceService from '../services/invoiceService';
import * as whatsappService from '../services/whatsappService';
import { useToast } from '../hooks/useToast.jsx';
import { formatDate, formatCurrency } from '../utils/formatters';
import { TravelStatusBadge } from '../components/common/StatusBadge.jsx';
import { SkeletonTableRows } from '../components/common/Skeleton.jsx';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/common/Table.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Pagination from '../components/common/Pagination.jsx';
import BookingViewDrawer from '../components/booking/BookingViewDrawer.jsx';
import DateRangeField from '../components/common/DateRangeField.jsx';
import FieldSelectionModal from '../components/common/FieldSelectionModal.jsx';
import {
  UPCOMING_COPY_FIELDS,
  UPCOMING_COPY_STORAGE_KEY,
  DEFAULT_UPCOMING_COPY_KEYS,
  loadSavedFieldKeys,
  saveFieldKeys,
  formatUpcomingCopyText,
} from '../utils/bookingFieldOptions';

const getTodayString = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function UpcomingTrips() {
  const [searchParams] = useSearchParams();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tripFilter, setTripFilter] = useState('');
  const [dateFromFilter, setDateFromFilter] = useState(() => getTodayString());
  const [dateToFilter, setDateToFilter] = useState('');

  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyTrips, setCopyTrips] = useState([]);
  const [loadingCopyTrips, setLoadingCopyTrips] = useState(false);
  const [manualCopyText, setManualCopyText] = useState('');
  const [copyDateFrom, setCopyDateFrom] = useState('');
  const [copyDateTo, setCopyDateTo] = useState('');
  const [selectedCopyFields, setSelectedCopyFields] = useState(() =>
    loadSavedFieldKeys(UPCOMING_COPY_STORAGE_KEY, UPCOMING_COPY_FIELDS, DEFAULT_UPCOMING_COPY_KEYS)
  );
  
  const [filters, setFilters] = useState({
    status: 'Booked', // Locked to Booked travel status
    trip: '',
    departureFrom: getTodayString(), // Default to today or future
    departureTo: '',
    sort: 'departure_asc', // Sorted by departure date ascending
    page: 1,
    limit: 10,
  });

  const [pagination, setPagination] = useState({
    totalCount: 0,
    totalPages: 1,
    currentPage: 1,
    limit: 10,
  });

  const [viewingBooking, setViewingBooking] = useState(null);
  const toast = useToast();

  const load = useCallback(() => {
    setLoading(true);
    bookingService
      .getBookings(filters)
      .then((data) => {
        setBookings(data.bookings || []);
        setPagination(data.pagination || { totalCount: 0, totalPages: 1, currentPage: 1, limit: 10 });
      })
      .catch(() => toast.error('Could not load upcoming trips.'))
      .finally(() => setLoading(false));
  }, [filters, toast]);

  useEffect(load, [load]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const hasCustomRange = Boolean(dateFromFilter || dateToFilter);
    setFilters((prev) => ({
      ...prev,
      trip: tripFilter,
      departureFrom: hasCustomRange ? dateFromFilter : getTodayString(),
      departureTo: hasCustomRange ? dateToFilter : '',
      page: 1,
    }));
  };

  const handleReset = () => {
    const today = getTodayString();
    setTripFilter('');
    setDateFromFilter(today);
    setDateToFilter('');
    setFilters((prev) => ({
      ...prev,
      trip: '',
      departureFrom: today,
      departureTo: '',
      page: 1,
    }));
  };

  const handleCopyFieldsChange = (nextKeys) => {
    setSelectedCopyFields(nextKeys);
    saveFieldKeys(UPCOMING_COPY_STORAGE_KEY, nextKeys);
  };

  const openCopyModal = () => {
    setCopyDateFrom(filters.departureFrom || '');
    setCopyDateTo(filters.departureTo || '');
    setManualCopyText('');
    setCopyModalOpen(true);
  };

  useEffect(() => {
    if (!copyModalOpen) return;
    let cancelled = false;
    const loadForCopy = async () => {
      setLoadingCopyTrips(true);
      setManualCopyText('');
      try {
        const hasCopyRange = Boolean(copyDateFrom || copyDateTo);
        const collected = [];
        let page = 1;
        let totalPages;
        do {
          const res = await bookingService.getBookings({
            status: filters.status,
            trip: filters.trip,
            departureFrom: hasCopyRange ? copyDateFrom : '',
            departureTo: hasCopyRange ? copyDateTo : '',
            sort: 'departure_asc',
            limit: 500,
            page,
          });
          if (cancelled) return;
          const rows = res.bookings || [];
          collected.push(...rows);
          totalPages = res.pagination?.totalPages || 1;
          page += 1;
        } while (page <= totalPages);
        if (!cancelled) setCopyTrips(collected);
      } catch {
        if (!cancelled) toast.error('Could not load trips for copy.');
      } finally {
        if (!cancelled) setLoadingCopyTrips(false);
      }
    };
    loadForCopy();
    return () => { cancelled = true; };
  }, [copyModalOpen, copyDateFrom, copyDateTo, filters.status, filters.trip, toast]);

  const legacyCopy = (text) => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    ta.style.fontSize = '16px';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  };

  const handleCopyConfirm = async () => {
    if (selectedCopyFields.length === 0) {
      toast.error('Select at least one field to copy.');
      return;
    }
    if (loadingCopyTrips) return;
    if (copyTrips.length === 0) {
      toast.error('No booked trips found for the selected range.');
      return;
    }

    // Important for mobile browsers: `copyTrips` is already preloaded so NO
    // network `await` happens before clipboard write (preserves user gesture).
    const fullText = formatUpcomingCopyText(copyTrips, selectedCopyFields);
    let copied;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(fullText);
        copied = true;
      } catch {
        copied = legacyCopy(fullText);
      }
    } else {
      copied = legacyCopy(fullText);
    }

    if (copied) {
      toast.success(`Copied ${copyTrips.length} trip detail${copyTrips.length === 1 ? '' : 's'} to clipboard!`);
      setCopyModalOpen(false);
    } else {
      setManualCopyText(fullText);
      toast.error('Auto-copy blocked by browser — tap and copy the text box below.');
    }
  };

  const handleSendInvoice = async (b) => {
    try {
      await invoiceService.emailInvoice(b.bookingId);
      toast.success(`Invoice emailed to ${b.email}.`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send invoice.');
    }
  };

  const handleSendWhatsApp = async (b) => {
    try {
      const res = await whatsappService.sendWhatsApp(b.bookingId);
      toast.success(res?.message || `Invoice PDF sent to ${b.customerName} on WhatsApp & shared to Live Chat.`);
    } catch (err) {
      const msg = err.response?.data?.message || 'WhatsApp is not connected. Please connect WhatsApp in WhatsApp Live Chat or Settings to send invoices.';
      toast.error(msg);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Premium Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-zinc-900 p-6 rounded-2xl border border-slate-100 dark:border-zinc-800 shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
            <Calendar className="text-brand-600 animate-pulse" size={24} />
            Upcoming Booked Trips
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            Track confirmed bookings sorted by departure date in ascending order.
          </p>
        </div>
        <button
          type="button"
          onClick={openCopyModal}
          className="btn-primary text-xs px-3.5 py-2.5 flex items-center gap-2 shadow-sm font-semibold rounded-xl cursor-pointer"
          title="Select fields and copy trip details"
        >
          <Copy size={15} />
          <span>Copy Details</span>
        </button>
      </div>

      {/* Glassmorphic Premium Filters */}
      <form onSubmit={handleSearchSubmit} className="bg-white dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          {/* Trip Name Filter */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
              Trip / Itinerary Name
            </label>
            <div className="relative">
              <MapPin className="absolute left-3 top-3.5 text-slate-400" size={16} />
              <input
                type="text"
                placeholder="e.g. Goa Tour, Bali Adventure..."
                value={tripFilter}
                onChange={(e) => setTripFilter(e.target.value)}
                className="w-full text-sm bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl pl-10 pr-4 py-2.5 outline-none focus:border-brand-500 font-medium text-slate-700 dark:text-zinc-200 transition"
              />
            </div>
          </div>

          {/* Departure Date Range Filter */}
          <DateRangeField
            label="Departure Date Range"
            from={dateFromFilter}
            to={dateToFilter}
            compact={false}
            onFromChange={(e) => setDateFromFilter(e.target.value)}
            onToChange={(e) => setDateToFilter(e.target.value)}
            onClear={() => { setDateFromFilter(''); setDateToFilter(''); }}
          />

          {/* Buttons */}
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 bg-brand-600 hover:bg-brand-500 text-white font-bold rounded-xl text-xs px-4 py-3 shadow-md hover:shadow-lg transition duration-200 flex items-center justify-center gap-1.5"
            >
              <Search size={14} /> Filter
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 font-bold rounded-xl text-xs px-4 py-3 transition duration-200"
            >
              Reset
            </button>
          </div>
        </div>
      </form>

      {/* Booked Table Card */}
      <div className="card p-0 overflow-hidden bg-white dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 rounded-2xl shadow-sm">
        {/* Desktop Table View */}
        <div className="hidden md:block">
          <Table>
            <Thead>
              <Th>Customer</Th>
              <Th>Trip / Package</Th>
              <Th>
                <span className="flex items-center gap-1">
                  Departure Date <ArrowUpDown size={12} className="text-brand-500" />
                </span>
              </Th>
              <Th>Pax</Th>
              <Th>Total Price</Th>
              <Th>Pending (₹)</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </Thead>
            <Tbody>
              {loading && <SkeletonTableRows rows={6} cols={8} />}
              {!loading && bookings.map((b) => (
                <Tr key={b.bookingId}>
                  <Td>
                    <p className="font-semibold text-slate-800 dark:text-zinc-200">{b.customerName}</p>
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500 font-mono mt-0.5">{b.phone || b.email || '-'}</p>
                  </Td>
                  <Td>
                    <p className="font-medium text-slate-700 dark:text-zinc-300">{b.trip}</p>
                    {b.batchName && (
                      <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded font-semibold mt-1">
                        Batch: {b.batchName} ({b.batchCustomId})
                      </span>
                    )}
                  </Td>
                  <Td>
                    <span className="bg-orange-50 text-orange-700 dark:bg-orange-950/20 dark:text-orange-400 px-2.5 py-1 rounded-lg text-xs font-bold font-mono">
                      {formatDate(b.departure)}
                    </span>
                  </Td>
                  <Td className="text-slate-600 dark:text-zinc-400 font-medium">
                    <span className="flex items-center gap-1">
                      <Users size={13} className="text-slate-400" /> {b.members}
                    </span>
                  </Td>
                  <Td className="text-slate-700 dark:text-zinc-300 font-semibold">
                    {formatCurrency(b.totalAmount)}
                  </Td>
                  <Td>
                    <span className={`font-bold font-mono ${b.remaining > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                      {formatCurrency(b.remaining)}
                    </span>
                  </Td>
                  <Td>
                    <TravelStatusBadge status={b.travelStatus} />
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <button
                        onClick={() => setViewingBooking(b)}
                        className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300"
                        title="View Details"
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        onClick={() => handleSendInvoice(b)}
                        className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300"
                        title="Email Invoice"
                      >
                        <FileText size={14} />
                      </button>
                      <button
                        onClick={() => handleSendWhatsApp(b)}
                        className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300"
                        title="Send Invoice on WhatsApp"
                      >
                        <MessageCircle size={14} />
                      </button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </div>

        {/* Mobile Cards View */}
        <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
          {loading && (
            <div className="p-6 text-center text-slate-400 text-xs">
              <span className="animate-spin inline-block mr-2">⏳</span> Loading upcoming trips...
            </div>
          )}
          {!loading && bookings.map((b) => (
            <div key={b.bookingId} className="p-4 space-y-3 hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-800 dark:text-zinc-100 text-sm truncate">{b.customerName}</p>
                  {b.phone && (
                    <a
                      href={`tel:${b.phone}`}
                      className="text-xs text-brand-600 dark:text-brand-400 font-mono hover:underline inline-block mt-0.5"
                    >
                      {b.phone}
                    </a>
                  )}
                </div>
                <TravelStatusBadge status={b.travelStatus} />
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-zinc-800/50 border border-slate-100 dark:border-zinc-800 space-y-1.5">
                <p className="text-xs font-bold text-slate-700 dark:text-zinc-200 truncate">{b.trip}</p>
                {b.batchName && (
                  <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded font-semibold">
                    Batch: {b.batchName} ({b.batchCustomId})
                  </span>
                )}
                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="bg-orange-50 text-orange-700 dark:bg-orange-950/20 dark:text-orange-400 px-2 py-0.5 rounded font-bold font-mono text-[11px]">
                    Departs: {formatDate(b.departure)}
                  </span>
                  <span className="flex items-center gap-1 text-slate-500 dark:text-zinc-400 text-[11px] font-semibold">
                    <Users size={12} /> {b.members} Pax
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Total</span>
                  <span className="font-semibold text-slate-700 dark:text-zinc-300">
                    {formatCurrency(b.totalAmount)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Pending</span>
                  <span className={`font-bold font-mono ${b.remaining > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                    {formatCurrency(b.remaining)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100/80 dark:border-zinc-800/80">
                <button
                  onClick={() => setViewingBooking(b)}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-xs font-semibold hover:bg-slate-50 transition min-h-[38px]"
                >
                  <Eye size={14} /> View
                </button>
                <button
                  onClick={() => handleSendInvoice(b)}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-xs font-semibold hover:bg-slate-200 transition min-h-[38px]"
                  title="Email Invoice"
                >
                  <FileText size={14} /> Invoice
                </button>
                <button
                  onClick={() => handleSendWhatsApp(b)}
                  className="flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100 transition min-h-[38px]"
                  title="WhatsApp"
                >
                  <MessageCircle size={14} /> WhatsApp
                </button>
              </div>
            </div>
          ))}
        </div>

        {!loading && bookings.length === 0 && (
          <EmptyState
            title="No Booked Trips Found"
            message="No upcoming booked trips match your active filters."
          />
        )}
      </div>

      {/* Pagination Controls */}
      {!loading && (
        <Pagination
          currentPage={filters.page}
          totalPages={pagination.totalPages}
          totalCount={pagination.totalCount}
          limit={filters.limit}
          itemName="trips"
          onPageChange={(p) => setFilters((prev) => ({ ...prev, page: p }))}
          onLimitChange={(nextLimit) => setFilters((prev) => ({ ...prev, limit: nextLimit, page: 1 }))}
          className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
        />
      )}

      {/* Booking View Detail Drawer */}
      <BookingViewDrawer
        open={!!viewingBooking}
        booking={viewingBooking}
        onClose={() => setViewingBooking(null)}
        onRefresh={load}
      />

      {/* Copy Details Field & Date Range Selection Modal */}
      <FieldSelectionModal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        title="Copy Upcoming Trip Details"
        subtitle={filters.trip ? `Filtered by trip "${filters.trip}".` : 'Select date range & fields to copy in Key : Value format.'}
        fields={UPCOMING_COPY_FIELDS}
        selectedKeys={selectedCopyFields}
        onChange={handleCopyFieldsChange}
        onResetDefaults={() => handleCopyFieldsChange(DEFAULT_UPCOMING_COPY_KEYS)}
        extraContent={(
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
              <DateRangeField
                label="Departure Date Range for Copy"
                from={copyDateFrom}
                to={copyDateTo}
                onFromChange={(e) => setCopyDateFrom(e.target.value)}
                onToChange={(e) => setCopyDateTo(e.target.value)}
                onClear={() => { setCopyDateFrom(''); setCopyDateTo(''); }}
              />
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {loadingCopyTrips
                  ? 'Loading matching trips...'
                  : `${copyTrips.length} booked trip${copyTrips.length === 1 ? '' : 's'} ready to copy`}
              </p>
            </div>
            {manualCopyText && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Tap text below to select &amp; copy manually
                </label>
                <textarea
                  readOnly
                  value={manualCopyText}
                  onFocus={(e) => e.target.select()}
                  rows={5}
                  className="w-full text-xs font-mono bg-amber-50/50 dark:bg-zinc-950 border border-amber-300 dark:border-amber-800 rounded-xl p-2.5 text-slate-800 dark:text-zinc-200"
                />
              </div>
            )}
          </div>
        )}
        previewText={formatUpcomingCopyText(
          copyTrips.length > 0
            ? copyTrips.slice(0, 1)
            : (bookings.length > 0
                ? bookings.slice(0, 1)
                : [{
                    customerName: 'ABC',
                    phone: '+919876543210',
                    members: 2,
                    boysCount: 1,
                    girlsCount: 1,
                    departure: copyDateFrom || getTodayString(),
                    pickup: 'Delhi',
                    sharingType: 'Double',
                    teamMember: 'Payal',
                    pricePerPerson: 5000,
                    paid: 2000,
                    remaining: 8000,
                    email: 'abc@example.com',
                    trip: 'Sample Trip',
                  }]),
          selectedCopyFields
        )}
        confirmLabel={loadingCopyTrips ? 'Loading trips...' : `Copy to Clipboard (${copyTrips.length})`}
        confirmIcon={Copy}
        onConfirm={handleCopyConfirm}
        loading={loadingCopyTrips}
      />
    </div>
  );
}
