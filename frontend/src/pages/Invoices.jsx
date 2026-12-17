import React, { useEffect, useState } from 'react';
import { Download, Mail, Search } from 'lucide-react';
import * as bookingService from '../services/bookingService';
import * as invoiceService from '../services/invoiceService';
import { formatCurrency, formatDate } from '../utils/formatters';
import { PaymentStatusBadge } from '../components/common/StatusBadge.jsx';
import { SkeletonTableRows } from '../components/common/Skeleton.jsx';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/common/Table.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { usePermission } from '../hooks/usePermission.js';
import Input from '../components/ui/Input.jsx';
import Pagination from '../components/common/Pagination.jsx';
import BookingViewDrawer from '../components/booking/BookingViewDrawer.jsx';

export default function Invoices() {
  const canDownload = usePermission('invoices', 'download');
  const canEmail = usePermission('invoices', 'email');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all'); // 'all' | 'upcoming'
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalCount: 0, totalPages: 1, currentPage: 1, limit: 15 });
  const [viewingBookingId, setViewingBookingId] = useState(null);
  const toast = useToast();

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 400); // 400ms debounce
    return () => clearTimeout(handler);
  }, [searchInput]);

  const todayStr = new Date().toISOString().split('T')[0];

  useEffect(() => {
    setLoading(true);
    bookingService
      .getBookings({
        search: debouncedSearch,
        departureFrom: scopeFilter === 'upcoming' ? todayStr : '',
        sort: 'newest',
        page,
        limit: 15,
      })
      .then((res) => {
        setBookings(res.bookings || []);
        if (res.pagination) {
          setPagination(res.pagination);
        }
      })
      .catch(() => toast.error('Could not load bookings.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, scopeFilter, page]);

  const handleDownload = async (b) => {
    try {
      const blob = await invoiceService.downloadInvoice(b.bookingId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice-${b.bookingId}.pdf`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not generate invoice.');
    }
  };

  const handleEmail = async (b) => {
    try {
      await invoiceService.emailInvoice(b.bookingId);
      toast.success(`Invoice emailed to ${b.email}.`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not email invoice.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
            <span>Invoices</span>
            {!loading && (
              <span className="text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 font-semibold px-2 py-0.5 rounded-full">
                {pagination.totalCount ?? bookings.length}
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Download PDFs, email receipts, and track pending dues across all bookings.
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="w-full sm:max-w-xs">
          <Input icon={Search} placeholder="Search invoices, customer, phone…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/70 dark:border-zinc-700/70 self-start">
          {[
            { id: 'all', label: 'All Bookings' },
            { id: 'upcoming', label: 'Upcoming Departures' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setScopeFilter(opt.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                scopeFilter === opt.id
                  ? 'bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        {/* Desktop Table View — compact 7 columns so Invoice #, Date, Status, and Actions fit at 1080px */}
        <div className="hidden md:block">
          <Table>
            <Thead>
              <Th className="px-2.5 py-2.5">Invoice # / Date</Th>
              <Th className="px-2.5 py-2.5">Customer</Th>
              <Th className="px-2.5 py-2.5">Trip &amp; Departure</Th>
              <Th className="px-2.5 py-2.5">Total</Th>
              <Th className="px-2.5 py-2.5">Paid / Due</Th>
              <Th className="px-2.5 py-2.5">Status</Th>
              <Th className="px-2.5 py-2.5 text-right">Actions</Th>
            </Thead>
            <Tbody>
                {loading && <SkeletonTableRows rows={6} cols={7} />}
                {!loading && bookings.map((b) => {
                  const invNo = `INV-${String(b.bookingId || '').replace(/^BK-/, '')}`;
                  return (
                  <Tr key={b.bookingId}>
                    <Td className="px-2.5 py-2.5">
                      <span className="font-mono font-semibold text-xs text-slate-800 dark:text-zinc-200 block">
                        {invNo}
                      </span>
                      <span className="text-[11px] text-slate-400 block">
                        {formatDate(b.bookingTimestamp)}
                      </span>
                    </Td>
                    <Td className="px-2.5 py-2.5 max-w-[165px]">
                      <button
                        onClick={() => setViewingBookingId(b.bookingId)}
                        className="font-medium text-slate-800 dark:text-zinc-200 hover:text-brand-600 dark:hover:text-brand-400 hover:underline text-left cursor-pointer block truncate max-w-full"
                      >
                        {b.customerName}
                      </button>
                      <span className="text-[11px] text-slate-400 font-mono block truncate">
                        {b.phone || '-'}
                      </span>
                    </Td>
                    <Td className="px-2.5 py-2.5 max-w-[175px]">
                      <span className="text-slate-700 dark:text-zinc-200 font-medium block truncate" title={b.trip}>
                        {b.trip}
                      </span>
                      <span className="text-[11px] text-slate-400 block">
                        {b.members || 1} pax · {formatDate(b.departure)}
                      </span>
                    </Td>
                    <Td className="px-2.5 py-2.5 text-slate-800 dark:text-zinc-100 font-semibold font-mono text-xs">
                      {formatCurrency(b.totalAmount)}
                    </Td>
                    <Td className="px-2.5 py-2.5 font-mono text-xs">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold block">
                        {formatCurrency(b.paid)}
                      </span>
                      {Number(b.remaining || 0) > 0 && (
                        <span className="text-[10px] text-rose-500 font-semibold block">
                          Due: {formatCurrency(b.remaining)}
                        </span>
                      )}
                    </Td>
                    <Td className="px-2.5 py-2.5">
                      <PaymentStatusBadge status={b.paymentStatus} />
                    </Td>
                    <Td className="px-2.5 py-2.5">
                      <div className="flex justify-end gap-0.5">
                        {canDownload && (
                          <button title="Download PDF" onClick={() => handleDownload(b)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 cursor-pointer">
                            <Download size={15} />
                          </button>
                        )}
                        {canEmail && (
                          <button title="Email Invoice" onClick={() => handleEmail(b)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 cursor-pointer">
                            <Mail size={15} />
                          </button>
                        )}
                        {!canDownload && !canEmail && (
                          <span className="text-xs text-slate-400 dark:text-zinc-500 bg-slate-50 dark:bg-zinc-900 px-2 py-1 rounded">No Access</span>
                        )}
                      </div>
                    </Td>
                  </Tr>
                  );
                })}
            </Tbody>
          </Table>
        </div>

        {/* Mobile Cards View */}
        <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
          {loading && (
            <div className="p-6 text-center text-slate-400 text-xs">
              <span className="animate-spin inline-block mr-2">⏳</span> Loading invoices...
            </div>
          )}
          {!loading && bookings.map((b) => (
            <div key={b.bookingId} className="p-4 space-y-3 hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <button
                    onClick={() => setViewingBookingId(b.bookingId)}
                    className="font-bold text-slate-800 dark:text-zinc-100 text-sm text-left hover:text-brand-600 transition truncate block max-w-full"
                  >
                    {b.customerName}
                  </button>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono mt-0.5">{b.phone || '-'}</p>
                  <p className="text-xs text-slate-700 dark:text-zinc-300 font-medium truncate mt-0.5">{b.trip} ({b.members || 1} pax)</p>
                </div>
                <PaymentStatusBadge status={b.paymentStatus} />
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs pt-1 bg-slate-50 dark:bg-zinc-800/40 p-2.5 rounded-lg font-mono">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Rate / Pax</span>
                  <span className="font-medium text-slate-700 dark:text-zinc-300">{formatCurrency(b.pricePerPerson)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Total</span>
                  <span className="font-bold text-slate-800 dark:text-zinc-100">{formatCurrency(b.totalAmount)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Paid</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatCurrency(b.paid)}</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100/80 dark:border-zinc-800/80">
                {canDownload && (
                  <button
                    onClick={() => handleDownload(b)}
                    className="flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-xs font-semibold hover:bg-slate-200 transition min-h-[38px] cursor-pointer"
                  >
                    <Download size={14} /> PDF
                  </button>
                )}
                {canEmail && (
                  <button
                    onClick={() => handleEmail(b)}
                    className="flex items-center gap-1 px-3 py-2 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 text-xs font-semibold hover:bg-brand-100 transition min-h-[38px] cursor-pointer"
                  >
                    <Mail size={14} /> Email
                  </button>
                )}
                <button
                  onClick={() => setViewingBookingId(b.bookingId)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-xs font-semibold hover:bg-slate-50 transition min-h-[38px] cursor-pointer"
                >
                  View Details
                </button>
              </div>
            </div>
          ))}
        </div>

        {!loading && bookings.length === 0 && (
          <EmptyState title="No invoices found" message="Try adjusting your search or filter to see bookings." />
        )}
      </div>

      {!loading && (
        <Pagination
          currentPage={page}
          totalPages={pagination.totalPages}
          totalCount={pagination.totalCount}
          limit={pagination.limit}
          itemName="invoices"
          onPageChange={setPage}
          className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
        />
      )}

      <BookingViewDrawer
        open={!!viewingBookingId}
        onClose={() => setViewingBookingId(null)}
        booking={bookings.find(b => b.bookingId === viewingBookingId)}
        onRefresh={() => {
          bookingService
            .getBookings({ search: debouncedSearch, departureFrom: todayStr, sort: 'newest', page, limit: 15 })
            .then((res) => {
              setBookings(res.bookings || []);
              if (res.pagination) setPagination(res.pagination);
            });
        }}
      />
    </div>
  );
}
