import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { buildWhatsAppChatNav } from '../utils/whatsappMessageFormatters';
import { Plus, Download, Copy, Building2, CalendarCheck2 } from 'lucide-react';
import { getLocalTodayIso } from '../utils/formatters';
import { copyText } from '../utils/clipboard';
import BookingFilters from '../components/booking/BookingFilters.jsx';
import BookingTable from '../components/booking/BookingTable.jsx';
import BookingFormDrawer from '../components/booking/BookingFormDrawer.jsx';
import BookingViewDrawer from '../components/booking/BookingViewDrawer.jsx';
import B2bPartnersTab from '../components/booking/B2bPartnersTab.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import Pagination from '../components/common/Pagination.jsx';
import DateRangeField from '../components/common/DateRangeField.jsx';
import FieldSelectionModal from '../components/common/FieldSelectionModal.jsx';
import {
  BOOKING_CSV_FIELDS,
  BOOKING_CSV_STORAGE_KEY,
  DEFAULT_BOOKING_CSV_KEYS,
  BOOKING_COPY_FIELDS,
  BOOKING_COPY_STORAGE_KEY,
  DEFAULT_BOOKING_COPY_KEYS,
  formatBookingCopyText,
  loadSavedFieldKeys,
  saveFieldKeys,
} from '../utils/bookingFieldOptions';
import * as bookingService from '../services/bookingService';
import * as invoiceService from '../services/invoiceService';
import * as whatsappService from '../services/whatsappService';
import { useToast } from '../hooks/useToast.jsx';
import { usePermission } from '../hooks/usePermission.js';

export default function Bookings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(() => (
    searchParams.get('tab') === 'b2b-partners' ? 'b2b-partners' : 'bookings'
  ));
  const [filters, setFilters] = useState(() => {
    const legacyDep = searchParams.get('departureDate') || '';
    return {
      search: searchParams.get('search') || '',
      status: searchParams.get('status') || '',
      paymentStatus: searchParams.get('paymentStatus') || '',
      bookingType: searchParams.get('bookingType') || '',
      b2bPartnerName: searchParams.get('b2bPartnerName') || '',
      trip: searchParams.get('trip') || '',
      teamMember: searchParams.get('teamMember') || '',
      departureFrom: searchParams.get('departureFrom') || legacyDep,
      departureTo: searchParams.get('departureTo') || legacyDep,
      createdFrom: searchParams.get('createdFrom') || '',
      createdTo: searchParams.get('createdTo') || '',
      sort: searchParams.get('sort') || 'newest',
      page: Math.max(1, Number.parseInt(searchParams.get('page'), 10) || 1),
      limit: Math.max(10, Number.parseInt(searchParams.get('limit'), 10) || 10),
    };
  });

  useEffect(() => {
    const next = new URLSearchParams();
    if (activeTab === 'b2b-partners') next.set('tab', 'b2b-partners');
    Object.entries(filters).forEach(([k, v]) => {
      if (k === 'limit' && v === 10) return;
      if (k === 'page' && v === 1) return;
      if (k === 'sort' && v === 'newest') return;
      if (v !== '' && v !== null && v !== undefined) next.set(k, String(v));
    });
    setSearchParams(next, { replace: true });
  }, [filters, activeTab, setSearchParams]);

  const [pagination, setPagination] = useState({
    totalCount: 0,
    totalPages: 1,
    currentPage: 1,
    limit: 10,
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState(null);
  const [viewingBooking, setViewingBooking] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [selectedCsvFields, setSelectedCsvFields] = useState(() =>
    loadSavedFieldKeys(BOOKING_CSV_STORAGE_KEY, BOOKING_CSV_FIELDS, DEFAULT_BOOKING_CSV_KEYS)
  );
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyBookings, setCopyBookings] = useState([]);
  const [loadingCopyBookings, setLoadingCopyBookings] = useState(false);
  const [manualCopyText, setManualCopyText] = useState('');
  const [copyDateFrom, setCopyDateFrom] = useState('');
  const [copyDateTo, setCopyDateTo] = useState('');
  const [selectedCopyFields, setSelectedCopyFields] = useState(() =>
    loadSavedFieldKeys(BOOKING_COPY_STORAGE_KEY, BOOKING_COPY_FIELDS, DEFAULT_BOOKING_COPY_KEYS)
  );

  const toast = useToast();
  const loadSeqRef = useRef(0);

  const load = useCallback(() => {
    const reqId = ++loadSeqRef.current;
    setLoading(true);
    bookingService
      .getBookings(filters)
      .then((data) => {
        if (reqId !== loadSeqRef.current) return;
        setBookings(data.bookings || []);
        setPagination(data.pagination || { totalCount: 0, totalPages: 1, currentPage: 1, limit: 10 });
      })
      .catch(() => {
        if (reqId !== loadSeqRef.current) return;
        toast.error('Could not load bookings.');
      })
      .finally(() => {
        if (reqId === loadSeqRef.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  useEffect(load, [load]);

  const handleCsvFieldsChange = (nextKeys) => {
    setSelectedCsvFields(nextKeys);
    saveFieldKeys(BOOKING_CSV_STORAGE_KEY, nextKeys);
  };

  const handleCopyFieldsChange = (nextKeys) => {
    setSelectedCopyFields(nextKeys);
    saveFieldKeys(BOOKING_COPY_STORAGE_KEY, nextKeys);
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
      setLoadingCopyBookings(true);
      setManualCopyText('');
      try {
        const hasCopyRange = Boolean(copyDateFrom || copyDateTo);
        const collected = [];
        let page = 1;
        let totalPages = 1;
        do {
          const res = await bookingService.getBookings({
            search: filters.search,
            status: filters.status,
            bookingType: filters.bookingType,
            b2bPartnerName: filters.b2bPartnerName,
            trip: filters.trip,
            teamMember: filters.teamMember,
            createdFrom: filters.createdFrom,
            createdTo: filters.createdTo,
            sort: filters.sort || 'newest',
            departureFrom: hasCopyRange ? copyDateFrom : '',
            departureTo: hasCopyRange ? copyDateTo : '',
            limit: 500,
            page,
          });
          if (cancelled) return;
          collected.push(...(res.bookings || []));
          totalPages = res.pagination?.totalPages || 1;
          page += 1;
        } while (page <= totalPages);
        if (!cancelled) setCopyBookings(collected);
      } catch {
        if (!cancelled) toast.error('Could not load bookings for copy.');
      } finally {
        if (!cancelled) setLoadingCopyBookings(false);
      }
    };
    loadForCopy();
    return () => { cancelled = true; };
  }, [
    copyModalOpen,
    copyDateFrom,
    copyDateTo,
    filters.search,
    filters.status,
    filters.bookingType,
    filters.b2bPartnerName,
    filters.trip,
    filters.teamMember,
    filters.createdFrom,
    filters.createdTo,
    filters.sort,
    toast,
  ]);

  const handleCopyConfirm = async () => {
    if (selectedCopyFields.length === 0) {
      toast.error('Select at least one field to copy.');
      return;
    }
    if (loadingCopyBookings) return;
    if (copyBookings.length === 0) {
      toast.error('No bookings found for the selected filters.');
      return;
    }
    const fullText = formatBookingCopyText(copyBookings, selectedCopyFields);
    const copied = await copyText(fullText);
    if (copied) {
      toast.success(`Copied ${copyBookings.length} booking detail${copyBookings.length === 1 ? '' : 's'} to clipboard!`);
      setCopyModalOpen(false);
    } else {
      setManualCopyText(fullText);
      toast.error('Auto-copy blocked by browser — tap and copy the text box below.');
    }
  };

  const handleExportConfirm = async () => {
    if (selectedCsvFields.length === 0) {
      toast.error('Select at least one field to export.');
      return;
    }
    setExportingCsv(true);
    try {
      const exportParams = {};
      Object.entries(filters).forEach(([k, v]) => {
        if (k === 'page' || k === 'limit') return;
        if (v !== '' && v !== null && v !== undefined) exportParams[k] = v;
      });
      const isFiltered = Object.keys(exportParams).some((k) => k !== 'sort');
      exportParams.fields = selectedCsvFields.join(',');
      const blob = await bookingService.exportBookingsCSV(exportParams);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = getLocalTodayIso();
      a.href = url;
      a.download = isFiltered ? `bookings-filtered-${today}.csv` : `bookings-${today}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(isFiltered ? 'Filtered bookings exported.' : 'All bookings exported.');
      setExportModalOpen(false);
    } catch {
      toast.error('Export failed.');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await bookingService.deleteBooking(deleteTarget.bookingId);
      toast.success('Booking deleted.');
      setDeleteTarget(null);
      window.dispatchEvent(new Event('followups:updated'));
      load();
    } catch {
      toast.error('Could not delete booking.');
    } finally {
      setDeleting(false);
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

  const handleShareItinerary = (b) => {
    if (!b.phone) {
      toast.error('This booking has no phone number on file.');
      return;
    }
    const { to, state } = buildWhatsAppChatNav(b.phone, location, {
      openItinerary: true,
      returnLabel: 'Bookings',
    });
    navigate(to, { state });
  };

  const handleOpenChat = (b) => {
    if (!b.phone) {
      toast.error('This booking has no phone number on file.');
      return;
    }
    const { to, state } = buildWhatsAppChatNav(b.phone, location, { returnLabel: 'Bookings' });
    navigate(to, { state });
  };

  const canCreate = usePermission('bookings', 'create');

  const handleFiltersChange = (newFilters) => {
    setFilters({ ...newFilters, page: 1 });
  };

  return (
    <div className="space-y-5">
      {/* Same header as Leads: title + count on the left, the main action on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
            <span>Bookings</span>
            {!loading && activeTab === 'bookings' && (
              <span className="text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 font-semibold px-2 py-0.5 rounded-full">
                {pagination.totalCount ?? bookings.length}
              </span>
            )}
          </h1>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-zinc-800 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('bookings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition ${
                activeTab === 'bookings'
                  ? 'bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-700'
              }`}
            >
              <CalendarCheck2 size={13} /> All Bookings
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('b2b-partners')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition ${
                activeTab === 'b2b-partners'
                  ? 'bg-white dark:bg-zinc-900 text-violet-700 dark:text-violet-300 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-700'
              }`}
            >
              <Building2 size={13} /> B2B Partners
            </button>
          </div>
        </div>
        {canCreate && (
          <button className="btn-primary" onClick={() => { setEditingBooking(null); setFormOpen(true); }}>
            <Plus size={16} /> Add Booking
          </button>
        )}
      </div>

      {activeTab === 'b2b-partners' ? (
        <B2bPartnersTab onViewBooking={(b) => setViewingBooking(b)} />
      ) : (
        <>
          <BookingFilters
            filters={filters}
            onChange={handleFiltersChange}
            onExport={() => setExportModalOpen(true)}
            onCopyDetails={openCopyModal}
          />

          <BookingTable
            bookings={bookings}
            loading={loading}
            onView={setViewingBooking}
            onEdit={(b) => { setEditingBooking(b); setFormOpen(true); }}
            onDelete={setDeleteTarget}
            onSendInvoice={handleSendInvoice}
            onSendWhatsApp={handleSendWhatsApp}
            onShareItinerary={handleShareItinerary}
            onOpenChat={handleOpenChat}
          />

          {/* Pagination Controls */}
          {!loading && (
            <Pagination
              currentPage={filters.page}
              totalPages={pagination.totalPages}
              totalCount={pagination.totalCount}
              limit={filters.limit}
              itemName="bookings"
              onPageChange={(p) => setFilters((prev) => ({ ...prev, page: p }))}
              className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
            />
          )}
        </>
      )}

      <BookingFormDrawer
        open={formOpen}
        booking={editingBooking}
        onClose={() => setFormOpen(false)}
        onSaved={load}
      />
      <BookingViewDrawer open={!!viewingBooking} booking={viewingBooking} onClose={() => setViewingBooking(null)} onRefresh={load} />
      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete booking?"
        message={`This will remove "${deleteTarget?.customerName}"'s booking from the active list. This can be recovered from sheet history if needed.`}
      />
      <FieldSelectionModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Export Bookings CSV"
        subtitle={`Choose the columns to include in your CSV export (${pagination.totalCount} matching booking${pagination.totalCount === 1 ? '' : 's'}).`}
        fields={BOOKING_CSV_FIELDS}
        selectedKeys={selectedCsvFields}
        onChange={handleCsvFieldsChange}
        onResetDefaults={() => handleCsvFieldsChange(DEFAULT_BOOKING_CSV_KEYS)}
        confirmLabel="Download CSV"
        confirmIcon={Download}
        onConfirm={handleExportConfirm}
        loading={exportingCsv}
      />
      <FieldSelectionModal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        title="Copy Booking Details"
        subtitle="Select fields & departure range to copy matching bookings in Key : Value format."
        fields={BOOKING_COPY_FIELDS}
        selectedKeys={selectedCopyFields}
        onChange={handleCopyFieldsChange}
        onResetDefaults={() => handleCopyFieldsChange(DEFAULT_BOOKING_COPY_KEYS)}
        extraContent={(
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
              {loadingCopyBookings
                ? 'Loading matching bookings...'
                : `${copyBookings.length} booking${copyBookings.length === 1 ? '' : 's'} ready to copy`}
            </p>
          </div>
        )}
        manualCopyText={manualCopyText}
        previewText={formatBookingCopyText(
          copyBookings.length > 0
            ? copyBookings.slice(0, 1)
            : (bookings.length > 0
                ? bookings.slice(0, 1)
                : [{
                    bookingId: 'BK-SAMPLE',
                    customerName: 'ABC',
                    phone: '+919876543210',
                    trip: 'Sample Trip',
                    members: 2,
                    boysCount: 1,
                    girlsCount: 1,
                    departure: copyDateFrom || getLocalTodayIso(),
                    pickup: 'Delhi',
                    sharingType: 'Double',
                    teamMember: 'Payal',
                    pricePerPerson: 5000,
                    totalAmount: 10000,
                    paid: 2000,
                    remaining: 8000,
                    travelStatus: 'Booked',
                    paymentStatus: 'Partial',
                    email: 'abc@example.com',
                  }]),
          selectedCopyFields
        )}
        confirmLabel={loadingCopyBookings ? 'Loading bookings...' : `Copy to Clipboard (${copyBookings.length})`}
        confirmIcon={Copy}
        onConfirm={handleCopyConfirm}
        loading={loadingCopyBookings}
      />
    </div>
  );
}
