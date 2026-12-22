import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { buildWhatsAppChatNav } from '../utils/whatsappMessageFormatters';
import { Plus, List, LayoutGrid, Phone, Mail, UserCheck, Upload, Download, Send, History, AlertTriangle, Loader2, UserX } from 'lucide-react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import LeadFilters from '../components/lead/LeadFilters.jsx';
import LeadTable from '../components/lead/LeadTable.jsx';
import LeadFormDrawer from '../components/lead/LeadFormDrawer.jsx';
import LeadViewDrawer from '../components/lead/LeadViewDrawer.jsx';
import ConvertLeadDrawer from '../components/lead/ConvertLeadDrawer.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import ImportLeadsDrawer from '../components/lead/ImportLeadsDrawer.jsx';
import BroadcastLeadsDrawer from '../components/lead/BroadcastLeadsDrawer.jsx';
import BroadcastHistoryDrawer from '../components/lead/BroadcastHistoryDrawer.jsx';
import NotALeadDrawer from '../components/lead/NotALeadDrawer.jsx';
import LeadTransferModal from '../components/lead/LeadTransferModal.jsx';
import Pagination from '../components/common/Pagination.jsx';
import { LeadPriorityBadge } from '../components/common/StatusBadge.jsx';
import * as leadService from '../services/leadService';
import PipelineLoadMore from '../components/lead/PipelineLoadMore.jsx';
import useLeadPipeline from '../hooks/useLeadPipeline';
import { useToast } from '../hooks/useToast.jsx';
import { usePermission } from '../hooks/usePermission.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { resolveWebSocketUrl } from '../hooks/useTenantWebSocket';

const STAGES = ['New', 'Contacted', 'Qualified', 'Negotiating', 'Future Plan', 'Won', 'Lost'];

const STAGE_HEADER_STYLES = {
  New: 'bg-blue-50/50 dark:bg-zinc-900 text-blue-700 dark:text-blue-400 border-blue-100 dark:border-zinc-800',
  Contacted: 'bg-indigo-50/50 dark:bg-zinc-900 text-indigo-700 dark:text-indigo-400 border-indigo-100 dark:border-zinc-800',
  Qualified: 'bg-amber-50/50 dark:bg-zinc-900 text-amber-700 dark:text-amber-400 border-amber-100 dark:border-zinc-800',
  Negotiating: 'bg-[#FFF7ED] dark:bg-zinc-900 text-[#F97316] border-[#FFEDD5] dark:border-zinc-800',
  'Future Plan': 'bg-sky-50/50 dark:bg-zinc-900 text-sky-700 dark:text-sky-400 border-sky-100 dark:border-zinc-800',
  Won: 'bg-emerald-50/50 dark:bg-zinc-900 text-emerald-700 dark:text-emerald-400 border-emerald-100 dark:border-zinc-800',
  Lost: 'bg-red-50/50 dark:bg-zinc-900 text-red-700 dark:text-red-400 border-red-100 dark:border-zinc-800',
};

const ALLOWED_PAGE_SIZES = [5, 10, 20, 50, 100];
const MAX_BROADCAST_SELECT = 200;

function normalizePageSize(raw) {
  const n = Number.parseInt(raw, 10);
  return ALLOWED_PAGE_SIZES.includes(n) ? n : 10;
}

export default function Leads() {
  const { user } = useAuth();
  const isTeamMember = user?.role === 'TEAM_MEMBER';
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [viewMode, setViewMode] = useState(localStorage.getItem('leads_view_mode') || 'table');
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(() => {
    const legacyDep = searchParams.get('departureDate') || '';
    return {
      search: searchParams.get('search') || '',
      stage: searchParams.get('stage') || '',
      departureFrom: searchParams.get('departureFrom') || legacyDep,
      departureTo: searchParams.get('departureTo') || legacyDep,
      tripName: searchParams.get('tripName') || '',
      missingTrip: searchParams.get('missingTrip') === '1' ? '1' : '',
      missingDate: searchParams.get('missingDate') === '1' ? '1' : '',
      departureWindow: searchParams.get('departureWindow') || '',
      priority: searchParams.get('priority') || '',
      assignedTo: searchParams.get('assignedTo') || '',
      createdFrom: searchParams.get('createdFrom') || '',
      createdTo: searchParams.get('createdTo') || '',
      sort: searchParams.get('sort') || 'newest',
      page: Math.max(1, Number.parseInt(searchParams.get('page'), 10) || 1),
      limit: normalizePageSize(searchParams.get('limit')),
    };
  });

  useEffect(() => {
    const next = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (k === 'limit' && v === 10) return;
      if (k === 'page' && v === 1) return;
      if (k === 'sort' && v === 'newest') return;
      if (v !== '' && v !== null && v !== undefined) next.set(k, String(v));
    });
    setSearchParams(next, { replace: true });
  }, [filters, setSearchParams]);

  const [pagination, setPagination] = useState({ totalCount: 0, totalPages: 1, currentPage: 1, limit: 10 });

  const [formOpen, setFormOpen] = useState(false);
  const [editingLead, setEditingLead] = useState(null);
  const [savedNewDraft, setSavedNewDraft] = useState(null);
  const [viewingLead, setViewingLead] = useState(null);
  const [transferTarget, setTransferTarget] = useState(null);
  const [convertingLead, setConvertingLead] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Sync external URL navigation (e.g. ?search=LD-123&edit=LD-123) without fighting local filters
  useEffect(() => {
    const urlSearch = searchParams.get('search') || '';
    const editId = searchParams.get('edit');
    if (urlSearch && urlSearch !== filters.search) {
      setFilters((prev) => ({ ...prev, search: urlSearch, page: 1 }));
    }
    if (editId) {
      leadService.getLead(editId)
        .then((l) => {
          if (l) {
            setEditingLead(l);
            setFormOpen(true);
          }
        })
        .catch(() => {});
      const cleaned = new URLSearchParams(searchParams);
      cleaned.delete('edit');
      setSearchParams(cleaned, { replace: true });
    }
  }, [location.search]);

  const socketRef = useRef(null);

  const [importOpen, setImportOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastHistoryOpen, setBroadcastHistoryOpen] = useState(false);
  const [notALeadDrawerOpen, setNotALeadDrawerOpen] = useState(false);
  const [notALeadCount, setNotALeadCount] = useState(0);
  const [notALeadTarget, setNotALeadTarget] = useState(null);
  const [markingNotALead, setMarkingNotALead] = useState(false);
  const [selectedMap, setSelectedMap] = useState(() => new Map());
  const [selectingAllMatching, setSelectingAllMatching] = useState(false);
  const [selectionWarning, setSelectionWarning] = useState('');
  const [broadcastQuota, setBroadcastQuota] = useState(null);

  const toast = useToast();

  const refreshQuota = useCallback(() => {
    leadService.getBroadcastQuota().then(setBroadcastQuota).catch(() => {});
  }, []);

  const refreshNotALeadCount = useCallback(() => {
    leadService.getNotALeads().then((rows) => setNotALeadCount(Array.isArray(rows) ? rows.length : 0)).catch(() => {});
  }, []);

  useEffect(() => {
    refreshQuota();
    refreshNotALeadCount();
  }, [refreshQuota, refreshNotALeadCount]);

  const selectedIds = useMemo(() => new Set(selectedMap.keys()), [selectedMap]);
  const selectedLeads = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);

  const dailyLimit = broadcastQuota?.dailyLimit ?? 200;
  const remainingToday = broadcastQuota?.remainingToday ?? dailyLimit;
  const effectiveCap = Math.min(MAX_BROADCAST_SELECT, Math.max(remainingToday, 0));

  const clearSelection = useCallback(() => {
    setSelectedMap(new Map());
    setSelectionWarning('');
  }, []);

  const toggleSelect = (leadId) => {
    setSelectionWarning('');
    const row = leads.find((l) => l.leadId === leadId);
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(leadId)) {
        next.delete(leadId);
        return next;
      }
      if (next.size >= MAX_BROADCAST_SELECT) {
        toast.error(`You can select up to ${MAX_BROADCAST_SELECT} leads per broadcast.`);
        return prev;
      }
      next.set(leadId, row || { leadId, customerName: '', phone: '' });
      return next;
    });
  };

  const toggleSelectAll = (ids, select) => {
    setSelectionWarning('');
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (!select) {
        ids.forEach((id) => next.delete(id));
        return next;
      }
      let hitLimit = false;
      for (const id of ids) {
        if (next.has(id)) continue;
        if (next.size >= MAX_BROADCAST_SELECT) {
          hitLimit = true;
          break;
        }
        const row = leads.find((l) => l.leadId === id);
        next.set(id, row || { leadId: id, customerName: '', phone: '' });
      }
      if (hitLimit) {
        setSelectionWarning(`Selection capped at ${MAX_BROADCAST_SELECT} leads per broadcast.`);
      }
      return next;
    });
  };

  const handleSelectAllMatching = async () => {
    if (selectingAllMatching) return;
    setSelectingAllMatching(true);
    try {
      const cap = effectiveCap > 0 ? effectiveCap : MAX_BROADCAST_SELECT;
      const data = await leadService.getBroadcastCandidates({ ...filters, cap });
      const candidates = data?.leads || [];
      if (candidates.length === 0) {
        toast.error('No matching leads have a valid phone number.');
        return;
      }
      const next = new Map();
      for (const item of candidates) {
        next.set(item.leadId, item);
      }
      setSelectedMap(next);

      const notes = [];
      if ((data.totalMatched || 0) > candidates.length) {
        notes.push(`${data.totalMatched} leads matched — first ${candidates.length} unique leads selected (limit ${MAX_BROADCAST_SELECT}/batch, ${remainingToday} remaining today).`);
      }
      if ((data.duplicatesRemoved || 0) > 0) {
        notes.push(`${data.duplicatesRemoved} duplicate phone number${data.duplicatesRemoved === 1 ? '' : 's'} skipped.`);
      }
      if ((data.missingPhoneSkipped || 0) > 0) {
        notes.push(`${data.missingPhoneSkipped} without valid phone skipped.`);
      }
      setSelectionWarning(notes.join(' '));
      toast.success(`Selected ${candidates.length} unique lead${candidates.length === 1 ? '' : 's'}.`);
    } catch {
      toast.error('Could not load matching leads.');
    } finally {
      setSelectingAllMatching(false);
    }
  };

  const handleExportCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      const exportParams = {};
      if (viewMode === 'table') {
        Object.entries(filters).forEach(([k, v]) => {
          if (k === 'page' || k === 'limit') return;
          if (v !== '' && v !== null && v !== undefined) exportParams[k] = v;
        });
      }
      const blob = await leadService.exportLeadsCSV(exportParams);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      const isFiltered = Object.keys(exportParams).some((k) => k !== 'sort');
      a.href = url;
      a.download = isFiltered ? `leads-filtered-${today}.csv` : `leads-${today}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(isFiltered ? 'Filtered leads exported.' : 'All leads exported.');
    } catch {
      toast.error('Could not export leads.');
    } finally {
      setExportingCsv(false);
    }
  };

  const changeViewMode = (mode) => {
    setViewMode(mode);
    localStorage.setItem('leads_view_mode', mode);
  };

  const isPipeline = viewMode === 'pipeline';
  // Loads itself when the Kanban view opens.
  const board = useLeadPipeline({ enabled: isPipeline });

  const loadTable = useCallback(() => {
    if (isPipeline) return;
    setLoading(true);
    leadService
      .getLeads(filters)
      .then((data) => {
        setLeads(data.leads || []);
        setPagination(data.pagination || { totalCount: 0, totalPages: 1, currentPage: 1, limit: 10 });
      })
      .catch(() => toast.error('Could not load leads.'))
      .finally(() => setLoading(false));
  }, [filters, isPipeline]);

  useEffect(loadTable, [loadTable]);

  const load = isPipeline ? board.reload : loadTable;

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // WebSocket Connection - only reconnects if tenant changes, not on filter updates
  useEffect(() => {
    const handlePoolClaimed = () => loadRef.current?.();
    window.addEventListener('lead-pool:claimed', handlePoolClaimed);
    window.addEventListener('lead-transfers:updated', handlePoolClaimed);

    const wsUrl = resolveWebSocketUrl();
    const socket = new WebSocket(wsUrl);
    socketRef.current = socket;

    socket.onopen = () => {
      if (user?.tenantId) {
        socket.send(JSON.stringify({ type: 'join', tenantId: user.tenantId }));
      }
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'LEAD_POOL_UPDATED' || data.type === 'LEAD_CREATED' || data.type === 'LEAD_UPDATED') {
          loadRef.current?.(); // Refresh the list
        } else if (data.type === 'BROADCAST_UPDATED') {
          refreshQuota();
        }
      } catch (err) {
        console.error('Error parsing WS message', err);
      }
    };

    return () => {
      window.removeEventListener('lead-pool:claimed', handlePoolClaimed);
      window.removeEventListener('lead-transfers:updated', handlePoolClaimed);
      socket.close();
    };
  }, [user?.tenantId]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await leadService.deleteLead(deleteTarget.leadId);
      toast.success('Lead deleted.');
      setDeleteTarget(null);
      window.dispatchEvent(new Event('followups:updated'));
      load();
    } catch {
      toast.error('Could not delete lead.');
    } finally {
      setDeleting(false);
    }
  };

  const handleMarkNotALead = async () => {
    if (!notALeadTarget) return;
    setMarkingNotALead(true);
    try {
      await leadService.markNotALead(notALeadTarget.leadId);
      toast.success('Marked as Not a Lead. WhatsApp chat stays intact.');
      if (viewingLead?.leadId === notALeadTarget.leadId) setViewingLead(null);
      setNotALeadTarget(null);
      window.dispatchEvent(new Event('followups:updated'));
      refreshNotALeadCount();
      load();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not mark as Not a Lead.');
    } finally {
      setMarkingNotALead(false);
    }
  };

  const handleDragEnd = async (result) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;

    const newStage = destination.droppableId;
    const lead = board.leads.find((l) => l.leadId === draggableId);
    if (!lead) return;

    // Optimistic update
    board.moveLead(draggableId, source.droppableId, newStage);

    if (newStage === 'Won' && !lead.convertedBookingId) {
      setConvertingLead({ ...lead, stage: newStage, originalStage: source.droppableId });
      return;
    }

    try {
      await leadService.updateLeadStage(draggableId, newStage);
    } catch (err) {
      toast.error('Could not update lead stage.');
      // Rollback optimistic update
      board.moveLead(draggableId, newStage, source.droppableId);
    }
  };

  const columns = STAGES.reduce((acc, stage) => {
    acc[stage] = board.leads.filter((l) => l.stage === stage);
    return acc;
  }, {});

  const canCreate = usePermission('leads', 'create');
  const handleFiltersChange = (newFilters) => {
    clearSelection();
    setFilters({ ...newFilters, page: 1 });
  };

  const handleOpenChat = (lead) => {
    if (!lead?.phone) {
      toast.error('This lead has no phone number on file.');
      return;
    }
    const { to, state } = buildWhatsAppChatNav(lead.phone, location, { returnLabel: 'Leads' });
    navigate(to, { state });
  };

  const handleQuickStageChange = async (lead, newStage) => {
    if (!lead || lead.stage === newStage) return;
    const prevStage = lead.stage;

    if (newStage === 'Won' && !lead.convertedBookingId) {
      setConvertingLead({ ...lead, stage: newStage, originalStage: prevStage });
      return;
    }

    setLeads((prev) => prev.map((l) => (l.leadId === lead.leadId ? { ...l, stage: newStage } : l)));
    try {
      await leadService.updateLeadStage(lead.leadId, newStage);
      toast.success(`Stage updated to ${newStage}.`);
    } catch {
      setLeads((prev) => prev.map((l) => (l.leadId === lead.leadId ? { ...l, stage: prevStage } : l)));
      toast.error('Could not update lead stage.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100 flex items-center gap-2">
            <span>Leads</span>
            <span className="text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 font-semibold px-2 py-0.5 rounded-full">
              {isPipeline ? board.total : pagination.totalCount}
            </span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 relative">
          {/* Segmented control for List / Pipeline */}
          <div className="flex items-center bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-slate-200 dark:border-zinc-700">
            <button 
              onClick={() => changeViewMode('table')} 
              className={`p-1.5 rounded-md flex items-center gap-1.5 text-xs font-semibold transition ${
                viewMode === 'table' ? 'bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 shadow-xs' : 'text-slate-400 dark:text-zinc-500 hover:text-slate-600'
              }`}
            >
              <List size={14} />
              <span>Table</span>
            </button>
            <button 
              onClick={() => changeViewMode('pipeline')} 
              className={`p-1.5 rounded-md flex items-center gap-1.5 text-xs font-semibold transition ${
                viewMode === 'pipeline' ? 'bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 shadow-xs' : 'text-slate-400 dark:text-zinc-500 hover:text-slate-600'
              }`}
            >
              <LayoutGrid size={14} />
              <span>Kanban</span>
            </button>
          </div>

          {canCreate && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setImportOpen(true)}
              title="Bring your old leads in from an Excel or CSV file"
            >
              <Upload size={16} /> Import
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={handleExportCsv}
            disabled={exportingCsv}
            title="Export all matching leads to CSV"
          >
            {exportingCsv ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span className="hidden sm:inline">{exportingCsv ? 'Exporting...' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setNotALeadDrawerOpen(true)}
            title="View & restore contacts marked as Not a Lead"
          >
            <UserX size={16} />
            <span className="hidden sm:inline">Not a Lead</span>
            {notALeadCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-zinc-700 text-slate-700 dark:text-zinc-200">
                {notALeadCount}
              </span>
            )}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setBroadcastHistoryOpen(true)} aria-label="Broadcast History" title="Broadcast History">
            <History size={16} /> <span className="hidden sm:inline">Broadcast History</span>
          </button>
          {canCreate && (
            <button className="btn-primary" onClick={() => { setEditingLead(null); setSavedNewDraft(null); setFormOpen(true); }}>
              <Plus size={16} /> Add Lead
            </button>
          )}
        </div>
      </div>

      {viewMode === 'table' ? (
        <>
          <div className="flex items-center justify-between">
            <LeadFilters filters={filters} onChange={handleFiltersChange} />
          </div>

          {selectedIds.size > 0 && (
            <div className="bg-brand-50 dark:bg-brand-950/20 border border-brand-200 dark:border-brand-800 rounded-xl px-4 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-brand-700 dark:text-brand-300">
                    {selectedIds.size} / {MAX_BROADCAST_SELECT} selected
                  </span>
                  <span className="text-slate-500 dark:text-zinc-400">
                    &middot; {Math.max(0, MAX_BROADCAST_SELECT - selectedIds.size)} batch slots left
                    {broadcastQuota && (
                      <>
                        {' '}&middot; Daily limit:{' '}
                        <strong className={remainingToday === 0 ? 'text-rose-600' : 'text-slate-700 dark:text-zinc-200'}>
                          {remainingToday} / {dailyLimit} left today
                        </strong>
                      </>
                    )}
                  </span>
                  {pagination.totalCount > selectedIds.size && selectedIds.size < MAX_BROADCAST_SELECT && (
                    <button
                      type="button"
                      disabled={selectingAllMatching}
                      onClick={handleSelectAllMatching}
                      className="inline-flex items-center gap-1 font-bold text-brand-700 dark:text-brand-300 underline hover:text-brand-800 disabled:opacity-50 cursor-pointer"
                    >
                      {selectingAllMatching && <Loader2 size={12} className="animate-spin" />}
                      {pagination.totalCount > MAX_BROADCAST_SELECT
                        ? `Select first ${effectiveCap || MAX_BROADCAST_SELECT} matching (of ${pagination.totalCount})`
                        : `Select all ${pagination.totalCount} matching leads`}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={clearSelection} className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer">
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setBroadcastOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                  >
                    <Send size={13} /> Message Selected
                  </button>
                </div>
              </div>
              {selectionWarning && (
                <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-2">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>{selectionWarning}</span>
                </div>
              )}
            </div>
          )}

          <LeadTable
            leads={leads}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            loading={loading}
            onView={setViewingLead}
            onEdit={(l) => { setEditingLead(l); setFormOpen(true); }}
            onDelete={setDeleteTarget}
            onNotALead={setNotALeadTarget}
            onTransfer={setTransferTarget}
            onOpenChat={handleOpenChat}
            onStageChange={handleQuickStageChange}
          />

          {!loading && (
            <Pagination
              currentPage={filters.page}
              totalPages={pagination.totalPages}
              totalCount={pagination.totalCount}
              limit={filters.limit}
              itemName="leads"
              pageSizeOptions={ALLOWED_PAGE_SIZES}
              onPageChange={(p) => setFilters((prev) => ({ ...prev, page: p }))}
              onLimitChange={(nextLimit) => setFilters((prev) => ({ ...prev, limit: nextLimit, page: 1 }))}
              className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
            />
          )}
        </>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-400 dark:text-zinc-500 font-medium">Drag cards between columns to change enquiry stages. Dropping into "Won" initiates bookings.</p>
          
          {board.loading ? (
            <div className="skeleton h-96 rounded-2xl" />
          ) : (
            <DragDropContext onDragEnd={handleDragEnd}>
              <div className="flex flex-row overflow-x-auto gap-4 items-start pb-4 w-full no-scrollbar">
                {STAGES.map((stage) => (
                  <Droppable droppableId={stage} key={stage}>
                    {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.droppableProps}
                        className={`rounded-2xl border p-2 min-h-[480px] w-[240px] shrink-0 transition-colors ${STAGE_HEADER_STYLES[stage]} ${snapshot.isDraggingOver ? 'ring-2 ring-brand-400' : ''}`}
                      >
                        <div className="flex items-center justify-between px-2 py-1.5 mb-2">
                          <h4 className="text-xs font-bold uppercase tracking-wide">{stage}</h4>
                          <span className="text-xs font-semibold bg-white/70 dark:bg-zinc-800/80 rounded-full px-2 py-0.5">{board.counts[stage] || 0}</span>
                        </div>
                        <div className="space-y-2">
                          {columns[stage].map((lead, index) => (
                            <Draggable draggableId={lead.leadId} index={index} key={lead.leadId}>
                              {(dragProvided, dragSnapshot) => (
                                <div
                                  ref={dragProvided.innerRef}
                                  {...dragProvided.draggableProps}
                                  {...dragProvided.dragHandleProps}
                                  onClick={() => setViewingLead(lead)}
                                  className={`bg-white dark:bg-zinc-900 rounded-xl border border-slate-200 dark:border-zinc-800 p-3 shadow-sm cursor-pointer hover:shadow-md transition select-none ${dragSnapshot.isDragging ? 'shadow-lg rotate-1' : ''}`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <p className="font-semibold text-slate-800 dark:text-zinc-100 text-[13px] sm:text-sm truncate">{lead.customerName || 'New Inquiry'}</p>
                                    <LeadPriorityBadge priority={lead.priority} stage={lead.stage} />
                                  </div>
                                  <p className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">{lead.interest || 'General inquiry'}</p>
                                  {(lead.departureDate || lead.travelers) && (
                                    <div className="flex items-center gap-2 mt-1 text-[10px] text-brand-600 dark:text-brand-400 font-medium">
                                      {lead.departureDate && <span>📅 {lead.departureDate}</span>}
                                      {lead.travelers && <span>👥 {lead.travelers} pax</span>}
                                    </div>
                                  )}
                                  <div className="flex items-center gap-2 mt-2 text-[10px] text-slate-400 dark:text-zinc-500">
                                    <span className="flex items-center gap-1"><Phone size={10} /> {lead.phone}</span>
                                  </div>
                                  {!isTeamMember && lead.assignedTo && (
                                    <div className="flex items-center gap-1 mt-1.5 text-[10px] text-slate-500 dark:text-zinc-400">
                                      <UserCheck size={10} /> {lead.assignedTo}
                                    </div>
                                  )}
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {provided.placeholder}
                          <PipelineLoadMore
                            stage={stage}
                            shown={columns[stage].length}
                            total={board.counts[stage] || 0}
                            loading={board.loadingStage === stage}
                            onLoadMore={board.loadMore}
                          />
                        </div>
                      </div>
                    )}
                  </Droppable>
                ))}
              </div>
            </DragDropContext>
          )}
        </div>
      )}

      <ImportLeadsDrawer open={importOpen} onClose={() => setImportOpen(false)} onImported={load} />
      <LeadFormDrawer
        open={formOpen}
        lead={editingLead}
        savedDraft={savedNewDraft}
        onRestoreDraft={() => {
          setEditingLead(null);
          setFormOpen(true);
        }}
        onOpenExistingLead={(existingLead, draftForm) => {
          setSavedNewDraft(draftForm);
          setEditingLead(existingLead);
          setFilters((prev) => ({ ...prev, search: existingLead.leadId, page: 1 }));
          setFormOpen(true);
        }}
        onClose={() => {
          setFormOpen(false);
          setSavedNewDraft(null);
        }}
        onSaved={() => {
          setSavedNewDraft(null);
          load();
        }}
        onConvert={setConvertingLead}
      />
      <LeadViewDrawer
        open={!!viewingLead}
        lead={viewingLead}
        onClose={() => setViewingLead(null)}
        onRefresh={load}
        onNotALead={setNotALeadTarget}
        onTransfer={(l) => {
          setViewingLead(null);
          setTransferTarget(l);
        }}
        onEdit={(l) => {
          setViewingLead(null);
          setEditingLead(l);
          setFormOpen(true);
        }}
      />
      <LeadTransferModal
        open={!!transferTarget}
        lead={transferTarget}
        onClose={() => setTransferTarget(null)}
        onTransferred={load}
      />
      <ConvertLeadDrawer 
        open={!!convertingLead} 
        lead={convertingLead} 
        onClose={() => {
          if (convertingLead && convertingLead.originalStage) {
            // The Kanban moved the card before the form opened; the table did not.
            if (isPipeline) board.moveLead(convertingLead.leadId, convertingLead.stage, convertingLead.originalStage);
          }
          setConvertingLead(null);
        }} 
        onConverted={() => {
          setConvertingLead(null);
          load();
        }} 
      />
      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete lead?"
        message={`This will remove "${deleteTarget?.customerName || deleteTarget?.phone || 'this contact'}"'s lead from the active pipeline.`}
      />
      <ConfirmDialog
        open={!!notALeadTarget}
        onClose={() => !markingNotALead && setNotALeadTarget(null)}
        onConfirm={handleMarkNotALead}
        loading={markingNotALead}
        title="Mark as Not a Lead?"
        message={`Remove "${notALeadTarget?.customerName || notALeadTarget?.phone || 'this contact'}" from Leads & Follow-ups? Its WhatsApp conversation stays intact, and you can restore it anytime from Not a Lead.`}
        confirmText="Mark Not a Lead"
      />
      <NotALeadDrawer
        open={notALeadDrawerOpen}
        onClose={() => setNotALeadDrawerOpen(false)}
        onRestored={() => {
          refreshNotALeadCount();
          load();
          window.dispatchEvent(new Event('followups:updated'));
        }}
      />
      <BroadcastLeadsDrawer
        open={broadcastOpen}
        onClose={() => setBroadcastOpen(false)}
        leads={selectedLeads}
        onSent={() => {
          clearSelection();
          refreshQuota();
        }}
        onOpenHistory={() => {
          setBroadcastOpen(false);
          setBroadcastHistoryOpen(true);
        }}
      />
      <BroadcastHistoryDrawer open={broadcastHistoryOpen} onClose={() => setBroadcastHistoryOpen(false)} />
    </div>
  );
}
