import React from 'react';
import { Link } from 'react-router-dom';
import { Eye, Trash2, FileText, Send, Edit2, Compass, MessageSquare, Layers } from 'lucide-react';
import { formatCurrency, formatDate, formatRelativeDate, daysUntil, dueLabel } from '../../utils/formatters';
import { getCustomBatchLabel } from '../../utils/batchHelpers';
import { TravelStatusBadge } from '../common/StatusBadge.jsx';
import { SkeletonTableRows } from '../common/Skeleton.jsx';
import { Table, Thead, Tbody, Tr, Th, Td } from '../common/Table.jsx';
import EmptyState from '../common/EmptyState.jsx';

import { usePermission } from '../../hooks/usePermission.js';

export default function BookingTable({ bookings, loading, onView, onEdit, onDelete, onSendInvoice, onSendWhatsApp, onShareItinerary, onOpenChat }) {
  const canEdit = usePermission('bookings', 'update');
  const canDelete = usePermission('bookings', 'delete');
  const canDownload = usePermission('invoices', 'download');

  const getFollowUpDisplay = (dateStr) => {
    if (!dateStr) return <span className="text-slate-300">-</span>;
    const isOverdue = (daysUntil(dateStr) ?? 0) < 0;
    return (
      <span className={`font-semibold text-xs ${isOverdue ? 'text-red-500 font-bold' : 'text-slate-500'}`} title={dueLabel(dateStr)}>
        {formatDate(dateStr)}
      </span>
    );
  };

  const renderBatchBadge = (b) => {
    if (!b?.batchId || (!b.batchName && !b.batchCustomId)) return null;
    const customLabel = getCustomBatchLabel({
      name: b.batchName,
      tripName: b.batchTripName || b.trip,
      departureDate: b.batchDepartureDate || b.departure,
    });
    const badgeLabel = customLabel || b.batchCustomId || 'Group Batch';
    const target = b.batchCustomId ? `/tour-batches?open=${encodeURIComponent(b.batchCustomId)}` : '/tour-batches';
    return (
      <Link
        to={target}
        onClick={(e) => e.stopPropagation()}
        title={`Linked Group Batch: ${b.batchName || badgeLabel} — Click to open`}
        className="inline-flex items-center gap-1 max-w-full truncate px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900/50 text-[10px] font-bold mt-0.5 transition"
      >
        <Layers size={10} className="shrink-0" />
        <span className="truncate">{badgeLabel}</span>
      </Link>
    );
  };

  return (
    <div className="card p-0 overflow-hidden">
      {/* Desktop Table View */}
      <div className="hidden md:block">
        <Table>
          <Thead>
            <Th className="px-2.5 py-2.5">Customer</Th>
            <Th className="px-2.5 py-2.5">Trip &amp; Pax</Th>
            <Th className="px-2.5 py-2.5">Departure</Th>
            <Th className="px-2.5 py-2.5">Booked On</Th>
            <Th className="px-2.5 py-2.5">Pending</Th>
            <Th className="px-2.5 py-2.5">Follow-up</Th>
            <Th className="px-2.5 py-2.5">Owner</Th>
            <Th className="px-2.5 py-2.5">Status</Th>
            <Th className="px-2.5 py-2.5 text-right">Actions</Th>
          </Thead>
          <Tbody>
            {loading && <SkeletonTableRows rows={6} cols={9} />}
            {!loading && bookings.map((b) => (
              <Tr key={b.bookingId}>
                <Td className="px-2.5 py-2.5 max-w-[165px]">
                  <button
                    type="button"
                    onClick={() => onView(b)}
                    className="font-medium text-slate-700 dark:text-zinc-200 hover:text-brand-600 dark:hover:text-brand-400 hover:underline text-left cursor-pointer block truncate max-w-full"
                    title={`View ${b.customerName}'s booking`}
                  >
                    {b.customerName}
                  </button>
                  {b.bookingType === 'b2b' && (
                    <span
                      className="inline-block max-w-full truncate px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-900/50 text-[10px] font-bold mt-0.5"
                      title={`B2B Partner: ${b.b2bPartnerName || 'Partner'}`}
                    >
                      B2B · {b.b2bPartnerName || 'Partner'}
                    </span>
                  )}
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
                    {b.phone ? (
                      <a
                        href={`tel:${b.phone}`}
                        className="text-brand-600 dark:text-brand-400 hover:underline"
                        title={`Call ${b.phone}`}
                      >
                        {b.phone}
                      </a>
                    ) : (
                      <span>-</span>
                    )}
                  </div>
                </Td>
                <Td className="px-2.5 py-2.5 text-slate-500 dark:text-zinc-400 max-w-[160px]">
                  <span className="block truncate font-medium text-slate-700 dark:text-zinc-200" title={b.trip}>
                    {b.trip}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">{b.members || 1} pax</span>
                    {renderBatchBadge(b)}
                  </div>
                </Td>
                <Td className="px-2.5 py-2.5 text-slate-500 dark:text-zinc-400 text-xs whitespace-nowrap">{formatDate(b.departure)}</Td>
                <Td className="px-2.5 py-2.5 text-slate-500 dark:text-zinc-400 text-xs whitespace-nowrap">
                  <span title={b.bookingTimestamp ? `${formatDate(b.bookingTimestamp)} (${formatRelativeDate(b.bookingTimestamp)})` : undefined}>
                    {b.bookingTimestamp ? formatDate(b.bookingTimestamp) : '-'}
                  </span>
                </Td>
                <Td className="px-2.5 py-2.5 text-slate-700 dark:text-zinc-200 font-semibold text-xs whitespace-nowrap">
                  <span>{formatCurrency(b.remaining)}</span>
                  {b.bookingType === 'b2b' && Number(b.guestCollectAmount || 0) > 0 && (
                    <span className="block text-[10px] font-semibold text-violet-600 dark:text-violet-400">
                      Collect: {formatCurrency(b.guestCollectAmount)}
                    </span>
                  )}
                </Td>
                <Td className="px-2.5 py-2.5">{getFollowUpDisplay(b.nextFollowUpDate)}</Td>
                <Td className="px-2.5 py-2.5 text-xs max-w-[110px]">
                  <span
                    className="block truncate text-slate-600 dark:text-zinc-300 font-medium"
                    title={b.createdBy ? `Booked by ${b.createdBy}` : undefined}
                  >
                    {b.teamMember || b.createdBy || <span className="text-slate-300 dark:text-zinc-600">Unassigned</span>}
                  </span>
                </Td>
                <Td className="px-2.5 py-2.5"><TravelStatusBadge status={b.travelStatus} /></Td>
                <Td className="px-2.5 py-2.5">
                  <div className="flex justify-end gap-0.5">
                    <button onClick={() => onView(b)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="View Booking"><Eye size={14} /></button>
                    {b.phone && onOpenChat && (
                      <button
                        type="button"
                        onClick={() => onOpenChat(b)}
                        className="btn-icon text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                        title="Open WhatsApp Chat"
                      >
                        <MessageSquare size={14} />
                      </button>
                    )}
                    {canEdit && (
                      <button onClick={() => onEdit(b)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="Edit Booking">
                        <Edit2 size={14} />
                      </button>
                    )}
                    {canDownload && b.bookingType !== 'b2b' && <button onClick={() => onSendInvoice(b)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="Email Invoice"><FileText size={14} /></button>}
                    {b.bookingType !== 'b2b' && <button onClick={() => onSendWhatsApp(b)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="Send Invoice PDF on WhatsApp"><Send size={14} /></button>}
                    {onShareItinerary && <button onClick={() => onShareItinerary(b)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="Share Itinerary on WhatsApp"><Compass size={14} /></button>}
                    {canDelete && (
                      <button onClick={() => onDelete(b)} className="btn-icon text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30" title="Delete Booking">
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </div>

      {/* Mobile Touch Card View */}
      <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
        {loading && (
          <div className="p-4 space-y-3">
            <div className="h-16 bg-slate-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
            <div className="h-16 bg-slate-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
          </div>
        )}
        {!loading && bookings.map((b) => (
          <div key={b.bookingId} className="p-3.5 space-y-2 hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => onView(b)}
                  className="font-bold text-sm text-slate-800 dark:text-zinc-100 hover:text-brand-600 dark:hover:text-brand-400 truncate block text-left cursor-pointer"
                >
                  {b.customerName}
                </button>
                {b.bookingType === 'b2b' && (
                  <span className="inline-block max-w-full truncate px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-900/50 text-[10px] font-bold mt-0.5">
                    B2B · {b.b2bPartnerName || 'Partner'}
                  </span>
                )}
                {b.phone && (
                  <a href={`tel:${b.phone}`} className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline block">
                    {b.phone}
                  </a>
                )}
              </div>
              <TravelStatusBadge status={b.travelStatus} />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-zinc-300 pt-1">
              <span className="font-semibold truncate max-w-[200px]">✈️ {b.trip}</span>
              <span className="font-bold text-slate-900 dark:text-white">
                Pending: <span className={Number(b.remaining) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>{formatCurrency(b.remaining)}</span>
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5 gap-2">
              <span>Departure: {formatDate(b.departure)}</span>
              <span>{b.members} Traveler{b.members > 1 ? 's' : ''}</span>
            </div>
            {renderBatchBadge(b) && (
              <div className="pt-0.5">{renderBatchBadge(b)}</div>
            )}
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Booked: {b.bookingTimestamp ? formatDate(b.bookingTimestamp) : '-'}</span>
              <span className="truncate max-w-[140px]">Owner: {b.teamMember || b.createdBy || 'Unassigned'}</span>
            </div>

            {/* Actions Toolbar — Delete isolated on the left so mobile taps never hit it accidentally */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-50 dark:border-zinc-800/60 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {canDelete && (
                  <button
                    onClick={() => onDelete(b)}
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 cursor-pointer"
                    title="Delete Booking"
                    aria-label="Delete Booking"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                {b.nextFollowUpDate && (
                  <span className="text-[10px] text-slate-400 truncate">Follow-up: {getFollowUpDisplay(b.nextFollowUpDate)}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button onClick={() => onView(b)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer" title="View">
                  <Eye size={15} />
                </button>
                {b.phone && onOpenChat && (
                  <button
                    type="button"
                    onClick={() => onOpenChat(b)}
                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                    title="Open WhatsApp Chat"
                  >
                    <MessageSquare size={15} />
                  </button>
                )}
                {canEdit && (
                  <button onClick={() => onEdit(b)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer" title="Edit">
                    <Edit2 size={15} />
                  </button>
                )}
                {canDownload && b.bookingType !== 'b2b' && (
                  <button onClick={() => onSendInvoice(b)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer" title="Email invoice to customer" aria-label="Email invoice to customer">
                    <FileText size={15} />
                  </button>
                )}
                {b.bookingType !== 'b2b' && (
                  <button onClick={() => onSendWhatsApp(b)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer" title="Send Invoice PDF on WhatsApp">
                    <Send size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {!loading && bookings.length === 0 && (
        <EmptyState title="No bookings found" message="Try adjusting your filters, or add a new booking to get started." />
      )}
    </div>
  );
}

function IconBtn({ children, onClick, title, danger }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`p-2 rounded-lg hover:bg-slate-100 ${danger ? 'text-red-500 hover:bg-red-50' : 'text-slate-500'}`}
    >
      {children}
    </button>
  );
}
