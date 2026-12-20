import React from 'react';
import { Eye, Trash2, Edit2, MessageSquare, UserX, User, ArrowRightLeft } from 'lucide-react';
import { formatRelativeDate, formatDate, daysUntil, dueLabel } from '../../utils/formatters';
import { LeadStageBadge, LeadPriorityBadge } from '../common/StatusBadge.jsx';
import { SkeletonTableRows } from '../common/Skeleton.jsx';
import { Table, Thead, Tbody, Tr, Th, Td } from '../common/Table.jsx';
import EmptyState from '../common/EmptyState.jsx';
import { usePermission } from '../../hooks/usePermission.js';
import { useAuth } from '../../hooks/useAuth.jsx';

const LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Negotiating', 'Future Plan', 'Won', 'Lost'];
const STAGE_SELECT_STYLES = {
  New: 'badge-new',
  Contacted: 'badge-contacted',
  Qualified: 'badge-quoted',
  Negotiating: 'badge-followup',
  'Future Plan': 'badge-lost',
  Won: 'badge-confirmed',
  Lost: 'badge-lost',
};

export default function LeadTable({
  leads,
  loading,
  onView,
  onEdit,
  onDelete,
  onNotALead,
  onTransfer,
  onOpenChat,
  onStageChange,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
}) {
  const { user } = useAuth();
  const isTeamMember = user?.role === 'TEAM_MEMBER';
  const canEdit = usePermission('leads', 'update');
  const canDelete = usePermission('leads', 'delete');
  const showSelection = !!selectedIds;
  const allSelected = showSelection && leads.length > 0 && leads.every((l) => selectedIds.has(l.leadId));

  const getFollowUpDisplay = (dateStr) => {
    if (!dateStr) return <span className="text-slate-300">-</span>;
    const isOverdue = (daysUntil(dateStr) ?? 0) < 0;
    return (
      <span className={`font-semibold text-xs ${isOverdue ? 'text-red-500 font-bold' : 'text-slate-500'}`} title={dueLabel(dateStr)}>
        {formatDate(dateStr)}
      </span>
    );
  };

  return (
    <div className="card p-0 overflow-hidden">
      {/* Desktop Table View */}
      <div className="hidden md:block">
        <Table>
          <Thead>
            {showSelection && (
              <Th className="w-8">
                <input
                  type="checkbox"
                  checked={allSelected}
                  aria-label="Select all leads on this page"
                  onChange={() => onToggleSelectAll(leads.map((l) => l.leadId), !allSelected)}
                  className="rounded text-brand-600 focus:ring-brand-500/20 border-slate-300"
                />
              </Th>
            )}
            <Th>Customer</Th>
            <Th>Interest</Th>
            {!isTeamMember && <Th>Source</Th>}
            {!isTeamMember && <Th>Assigned To</Th>}
            <Th>Follow-up</Th>
            <Th>Created</Th>
            <Th>Priority</Th>
            <Th>Stage</Th>
            <Th className="text-right">Actions</Th>
          </Thead>
          <Tbody>
            {loading && <SkeletonTableRows rows={6} cols={(isTeamMember ? 7 : 9) + (showSelection ? 1 : 0)} />}
            {!loading && leads.map((l) => (
              <Tr key={l.leadId}>
                {showSelection && (
                  <Td>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(l.leadId)}
                      aria-label={`Select lead ${l.customerName || l.leadId}`}
                      onChange={() => onToggleSelect(l.leadId)}
                      className="rounded text-brand-600 focus:ring-brand-500/20 border-slate-300"
                    />
                  </Td>
                )}
                <Td className="whitespace-normal max-w-[180px]">
                  <button
                    type="button"
                    onClick={() => onView(l)}
                    className="font-medium text-xs sm:text-sm text-slate-700 dark:text-zinc-200 hover:text-brand-600 dark:hover:text-brand-400 hover:underline text-left cursor-pointer block truncate max-w-full"
                    title={`View ${l.customerName || 'New Inquiry'}'s details & logs`}
                  >
                    {l.customerName || 'New Inquiry'}
                  </button>
                  {l.phone ? (
                    <a
                      href={`tel:${l.phone}`}
                      className="text-xs text-brand-600 dark:text-brand-400 hover:underline inline-block"
                      title={`Call ${l.phone}`}
                    >
                      {l.phone}
                    </a>
                  ) : (
                    <span className="text-xs text-slate-400">-</span>
                  )}
                </Td>
                <Td className="whitespace-normal max-w-[200px] lg:max-w-[240px] text-slate-500 dark:text-zinc-400">
                  <span
                    title={l.interest || ''}
                    className="font-medium text-xs sm:text-[13px] text-slate-700 dark:text-zinc-300 line-clamp-2 break-words"
                  >
                    {l.interest || '-'}
                  </span>
                  {(l.departureDate || l.travelers) && (
                    <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                      {l.departureDate && <span>📅 {formatDate(l.departureDate)}</span>}
                      {l.travelers && <span>👥 {l.travelers} pax</span>}
                    </div>
                  )}
                </Td>
                {!isTeamMember && <Td className="text-slate-500 dark:text-zinc-400">{l.source}</Td>}
                {!isTeamMember && (
                  <Td className="text-slate-500 dark:text-zinc-400">
                    <div>{l.assignedTo || '-'}</div>
                    {l.pendingTransfer && (
                      <div
                        className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px] font-semibold"
                        title={`Pending transfer: ${l.pendingTransfer.reason}`}
                      >
                        <span>&#9203; &rarr; {l.pendingTransfer.toUserName || 'Open Pool'}</span>
                      </div>
                    )}
                  </Td>
                )}
                <Td>{getFollowUpDisplay(l.nextFollowUpDate)}</Td>
                <Td className="text-slate-500 dark:text-zinc-400 text-xs">{formatRelativeDate(l.createdAt)}</Td>
                <Td><LeadPriorityBadge priority={l.priority} stage={l.stage} /></Td>
                <Td>
                  {canEdit && onStageChange ? (
                    <select
                      aria-label={`Stage for ${l.customerName || l.leadId}`}
                      value={l.stage || 'New'}
                      onChange={(e) => onStageChange(l, e.target.value)}
                      className={`badge-tint ${STAGE_SELECT_STYLES[l.stage] || 'badge-lost'} text-[11px] font-bold rounded-full px-2 py-0.5 border-0 outline-none cursor-pointer`}
                    >
                      {LEAD_STAGES.map((st) => (
                        <option key={st} value={st} className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100">
                          {st}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <LeadStageBadge stage={l.stage} />
                  )}
                </Td>
                <Td>
                  <div className="flex justify-end gap-1">
                    <button onClick={() => onView(l)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="View Lead">
                      <Eye size={14} />
                    </button>
                    {l.phone && onOpenChat && (
                      <button
                        type="button"
                        onClick={() => onOpenChat(l)}
                        className="btn-icon text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                        title="Open WhatsApp Chat"
                      >
                        <MessageSquare size={14} />
                      </button>
                    )}
                    {canEdit && (
                      <button onClick={() => onEdit(l)} className="btn-icon text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300" title="Edit Lead">
                        <Edit2 size={14} />
                      </button>
                    )}
                    {canEdit && onTransfer && !l.pendingTransfer && !l.convertedBookingId && !['Won', 'Lost'].includes(l.stage) && (
                      <button
                        type="button"
                        onClick={() => onTransfer(l)}
                        className="btn-icon text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/30"
                        title="Transfer Lead"
                      >
                        <ArrowRightLeft size={14} />
                      </button>
                    )}
                    {canEdit && onNotALead && !l.convertedBookingId && (
                      <button
                        type="button"
                        onClick={() => onNotALead(l)}
                        className="btn-icon text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30"
                        title="Mark as Not a Lead (B2B / Personal)"
                      >
                        <UserX size={14} />
                      </button>
                    )}
                    {canDelete && (
                      <button onClick={() => onDelete(l)} className="btn-icon text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30" title="Delete Lead">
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
            <div className="h-16 bg-slate-100 dark:bg-zinc-800 rounded-xl animate-pulse" />
          </div>
        )}
        {!loading && leads.map((l) => (
          <div key={l.leadId} className="p-3.5 space-y-2 hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {showSelection && (
                  <input
                    type="checkbox"
                    checked={selectedIds.has(l.leadId)}
                    aria-label={`Select lead ${l.customerName || l.leadId}`}
                    onChange={() => onToggleSelect(l.leadId)}
                    className="mt-1 rounded text-brand-600 focus:ring-brand-500/20 border-slate-300 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onView(l)}
                    className="font-bold text-[13px] sm:text-sm text-slate-800 dark:text-zinc-100 hover:text-brand-600 dark:hover:text-brand-400 truncate max-w-full block text-left cursor-pointer"
                  >
                    {l.customerName || 'New Inquiry'}
                  </button>
                  {l.phone && (
                    <a
                      href={`tel:${l.phone}`}
                      className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline block truncate"
                    >
                      {l.phone}
                    </a>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <LeadPriorityBadge priority={l.priority} stage={l.stage} />
                {canEdit && onStageChange ? (
                  <select
                    aria-label={`Stage for ${l.customerName || l.leadId}`}
                    value={l.stage || 'New'}
                    onChange={(e) => onStageChange(l, e.target.value)}
                    className={`badge-tint ${STAGE_SELECT_STYLES[l.stage] || 'badge-lost'} !text-[11px] font-bold rounded-full px-2 py-0.5 border-0 outline-none cursor-pointer`}
                  >
                    {LEAD_STAGES.map((st) => (
                      <option key={st} value={st} className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100">
                        {st}
                      </option>
                    ))}
                  </select>
                ) : (
                  <LeadStageBadge stage={l.stage} />
                )}
              </div>
            </div>

            {/* Trip interest & metadata */}
            <div className="flex items-start justify-between gap-2 text-xs text-slate-600 dark:text-zinc-300 pt-1">
              <span className="font-medium flex-1 min-w-0 line-clamp-2 break-words">
                {l.interest || 'No destination specified'}
              </span>
              <span className="text-[11px] text-slate-400 shrink-0">
                {formatRelativeDate(l.createdAt)}
              </span>
            </div>

            {(l.departureDate || l.travelers || !isTeamMember || l.pendingTransfer) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-zinc-400">
                {l.departureDate && (
                  <span>
                    📅 Departure: <strong className="font-medium text-slate-700 dark:text-zinc-200">{formatDate(l.departureDate)}</strong>
                  </span>
                )}
                {l.travelers && (
                  <span>
                    👥 {l.travelers} {Number(l.travelers) === 1 ? 'Traveler' : 'Travelers'}
                  </span>
                )}
                {!isTeamMember && (
                  l.assignedTo?.trim() ? (
                    <span
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-zinc-300 font-medium max-w-[140px]"
                      title={`Assigned to ${l.assignedTo}`}
                    >
                      <User size={11} className="shrink-0 text-slate-400" />
                      <span className="truncate">{l.assignedTo}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold text-[10px]">
                      Unassigned
                    </span>
                  )
                )}
                {l.pendingTransfer && (
                  <span
                    className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold text-[10px]"
                    title={l.pendingTransfer.reason}
                  >
                    &#9203; &rarr; {l.pendingTransfer.toUserName || 'Open Pool'}
                  </span>
                )}
              </div>
            )}

            {/* Mobile Actions Bar — Delete separated on left to avoid accidental taps */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-50 dark:border-zinc-800/60 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {canDelete && (
                  <button
                    onClick={() => onDelete(l)}
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0 cursor-pointer"
                    title="Delete Lead"
                    aria-label="Delete Lead"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5 min-w-0">
                  {l.source && <span className="truncate">Via {l.source}</span>}
                  {l.nextFollowUpDate && <span className="shrink-0">· {getFollowUpDisplay(l.nextFollowUpDate)}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => onView(l)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                  title="View Lead"
                >
                  <Eye size={16} />
                </button>
                {l.phone && onOpenChat && (
                  <button
                    type="button"
                    onClick={() => onOpenChat(l)}
                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                    title="Open WhatsApp Chat"
                  >
                    <MessageSquare size={16} />
                  </button>
                )}
                {canEdit && onTransfer && !l.pendingTransfer && !l.convertedBookingId && !['Won', 'Lost'].includes(l.stage) && (
                  <button
                    type="button"
                    onClick={() => onTransfer(l)}
                    className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/30 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                    title="Transfer Lead"
                    aria-label="Transfer Lead"
                  >
                    <ArrowRightLeft size={16} />
                  </button>
                )}
                {canEdit && onNotALead && !l.convertedBookingId && (
                  <button
                    type="button"
                    onClick={() => onNotALead(l)}
                    className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                    title="Mark as Not a Lead (B2B / Personal)"
                  >
                    <UserX size={16} />
                  </button>
                )}
                {canEdit && (
                  <button
                    onClick={() => onEdit(l)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 transition min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                    title="Edit Lead"
                  >
                    <Edit2 size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {!loading && leads.length === 0 && (
        <EmptyState title="No leads found" message="Try adjusting your filters, or add a new lead to get started." />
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
