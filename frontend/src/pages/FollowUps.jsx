import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Check, Phone, PhoneOff, MessageSquare, Mail, Calendar, CalendarClock, FileText, Pencil, Search, Filter, ChevronDown, ChevronUp, RotateCcw, MapPin, Loader2 } from 'lucide-react';
import { Table, Thead, Tbody, Tr, Th, Td } from '../components/common/Table.jsx';
import Input from '../components/ui/Input.jsx';
import Select from '../components/ui/Select.jsx';
import * as followUpService from '../services/followUpService';
import * as leadService from '../services/leadService';
import * as bookingService from '../services/bookingService';
import { whatsappWebService } from '../services/whatsappWebService';
import { SkeletonTableRows } from '../components/common/Skeleton.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Pagination from '../components/common/Pagination.jsx';
import DateRangeField from '../components/common/DateRangeField.jsx';
import TeamMemberSelect from '../components/common/TeamMemberSelect.jsx';
import { useToast } from '../hooks/useToast.jsx';
import CompleteFollowUpDrawer from '../components/followup/CompleteFollowUpDrawer.jsx';
import LeadViewDrawer from '../components/lead/LeadViewDrawer.jsx';
import LeadFormDrawer from '../components/lead/LeadFormDrawer.jsx';
import ConvertLeadDrawer from '../components/lead/ConvertLeadDrawer.jsx';
import BookingFormDrawer from '../components/booking/BookingFormDrawer.jsx';
import { FollowUpStatusBadge } from '../components/common/StatusBadge.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import {
  daysUntil,
  dueLabel,
  formatDate,
  formatFollowUpTime,
  isSameLocalDay,
  localDateOffsetYmd,
  localDateTimeToIso,
  localStartOfDayIso,
} from '../utils/formatters';
import { buildWhatsAppChatNav } from '../utils/whatsappMessageFormatters';

const sanitizeTel = (phone) => String(phone || '').replace(/[^+\d]/g, '');
const SCROLL_STORAGE_KEY = 'followups:scrollPos';

const VALID_SEGMENTS = new Set(['pending', 'priority', 'new', 'no-action', 'upcoming', 'all']);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function getActivityIcon(type) {
  switch (type) {
    case 'call': return <Phone size={13} className="text-blue-600" />;
    case 'whatsapp': return <MessageSquare size={13} className="text-emerald-600" />;
    case 'email': return <Mail size={13} className="text-violet-600" />;
    case 'meeting': return <Calendar size={13} className="text-amber-600" />;
    default: return <FileText size={13} className="text-slate-500" />;
  }
}

export default function FollowUps() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const isTeamMember = user?.role === 'TEAM_MEMBER';
  const [items, setItems] = useState([]);
  const [doneItems, setDoneItems] = useState([]);
  const [doneLoaded, setDoneLoaded] = useState(false);
  const [leads, setLeads] = useState([]);
  const [confirmingBookings, setConfirmingBookings] = useState([]);
  const [queueTruncated, setQueueTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState(null);
  const completedLoadedKeyRef = useRef('');
  const allOrderRef = useRef(new Map());
  const selfUpdatedAtRef = useRef(0);
  const [assignedTo, setAssignedTo] = useState(() => searchParams.get('assignedTo') || '');
  const [localSearch, setLocalSearch] = useState(() => searchParams.get('search') || '');
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [activeFollowUp, setActiveFollowUp] = useState(null);
  const [viewingLead, setViewingLead] = useState(null);
  const [editingLead, setEditingLead] = useState(null);
  const [convertingLead, setConvertingLead] = useState(null);
  const [editingBooking, setEditingBooking] = useState(null);
  const [editLoadingId, setEditLoadingId] = useState(null);
  const [currentSegment, setCurrentSegment] = useState(() => {
    const seg = searchParams.get('segment');
    return VALID_SEGMENTS.has(seg) ? seg : 'pending';
  }); // 'pending', 'all', 'priority', 'new', 'no-action'
  const [tripInput, setTripInput] = useState(() => searchParams.get('trip') || '');
  const [tripFilter, setTripFilter] = useState(() => searchParams.get('trip') || '');
  const legacyDeparture = searchParams.get('departureDate') || '';
  const [departureFrom, setDepartureFrom] = useState(() => searchParams.get('departureFrom') || legacyDeparture);
  const [departureTo, setDepartureTo] = useState(() => searchParams.get('departureTo') || legacyDeparture);
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || '');
  const [showFilters, setShowFilters] = useState(() =>
    Boolean(
      searchParams.get('trip') ||
      searchParams.get('departureFrom') ||
      searchParams.get('departureTo') ||
      searchParams.get('departureDate') ||
      searchParams.get('status')
    )
  );
  const [page, setPage] = useState(() => Math.max(1, Number.parseInt(searchParams.get('page'), 10) || 1));
  const pageSize = 15;
  const toast = useToast();

  // Debounce search and trip filter typing before querying backend
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(localSearch);
    }, 300);
    return () => clearTimeout(timer);
  }, [localSearch]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setTripFilter(tripInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [tripInput]);

  const filterKey = `${currentSegment}|${assignedTo}|${search}|${tripFilter}|${departureFrom}|${departureTo}|${statusFilter}`;
  const prevFilterKeyRef = useRef(filterKey);
  useEffect(() => {
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      setPage(1);
    }
  }, [filterKey]);

  // Keep active Follow-ups filters and page in the URL so navigating to
  // WhatsApp or back in browser history restores the exact filtered queue.
  useEffect(() => {
    const next = new URLSearchParams();
    if (currentSegment && currentSegment !== 'pending') next.set('segment', currentSegment);
    if (assignedTo.trim()) next.set('assignedTo', assignedTo.trim());
    if (search.trim()) next.set('search', search.trim());
    if (tripFilter.trim()) next.set('trip', tripFilter.trim());
    if (departureFrom) next.set('departureFrom', departureFrom);
    if (departureTo) next.set('departureTo', departureTo);
    if (statusFilter) next.set('status', statusFilter);
    if (page > 1) next.set('page', String(page));
    setSearchParams(next, { replace: true });
  }, [currentSegment, assignedTo, search, tripFilter, departureFrom, departureTo, statusFilter, page, setSearchParams]);

  const queryKey = `${assignedTo}|${search}|${tripFilter}|${departureFrom}|${departureTo}`;

  const load = useCallback(async () => {
    setLoading(true);
    completedLoadedKeyRef.current = '';
    try {
      const todayStart = localStartOfDayIso(0);
      const [dueItems, unscheduled, completedToday] = await Promise.all([
        followUpService.getDueFollowUps({ assignedTo, search, trip: tripFilter, departureFrom, departureTo }),
        followUpService.getUnscheduled({ assignedTo, search, trip: tripFilter, departureFrom, departureTo }),
        followUpService.getCompletedFollowUps({
          assignedTo,
          search,
          trip: tripFilter,
          departureFrom,
          departureTo,
          completedSince: todayStart,
        }).catch(() => []),
      ]);
      setItems(dueItems);
      setDoneItems(completedToday || []);
      setDoneLoaded(true);
      completedLoadedKeyRef.current = queryKey;

      const doneTodayLeadIds = new Set(
        (completedToday || [])
          .filter((d) => d.source_type === 'lead' && isSameLocalDay(d.completed_at || d.created_at, 0))
          .map((d) => String(d.source_id))
      );
      const doneTodayBookingIds = new Set(
        (completedToday || [])
          .filter((d) => d.source_type === 'booking' && isSameLocalDay(d.completed_at || d.created_at, 0))
          .map((d) => String(d.source_id))
      );

      const committedLeadIds = new Set(dueItems.filter(i => i.source_type === 'lead').map(i => String(i.source_id)));
      
      const hasFutureFollowUp = (lead) => {
        const d = daysUntil(lead.nextFollowUpDate);
        return d !== null && d > 0;
      };

      const nurturing = (unscheduled.leads || []).filter(l => 
        !committedLeadIds.has(String(l.leadId)) && 
        !doneTodayLeadIds.has(String(l.leadId)) &&
        !hasFutureFollowUp(l)
      );
      nurturing.sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.createdAt).getTime();
        const timeB = new Date(b.updatedAt || b.createdAt).getTime();
        return timeA - timeB; // Oldest first
      });
      setLeads(nurturing);

      const committedBookingIds = new Set(dueItems.filter(i => i.source_type === 'booking').map(i => String(i.source_id)));
      
      const hasFutureFollowUpBooking = (b) => {
        const d = daysUntil(b.nextFollowUpDate);
        return d !== null && d > 0;
      };
      
      const nurturingBookings = (unscheduled.bookings || []).filter(b => 
        !committedBookingIds.has(String(b.bookingId)) && 
        !doneTodayBookingIds.has(String(b.bookingId)) &&
        !hasFutureFollowUpBooking(b)
      );
      nurturingBookings.sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.createdAt).getTime();
        const timeB = new Date(b.updatedAt || b.createdAt).getTime();
        return timeA - timeB; // Oldest first
      });
      setConfirmingBookings(nurturingBookings);
      setQueueTruncated(Boolean(unscheduled.truncated));
    } catch (err) {
      toast.error('Could not load follow-up queues.');
    } finally {
      setLoading(false);
    }
  }, [assignedTo, search, tripFilter, departureFrom, departureTo]);

  useEffect(() => {
    load();
  }, [load]);

  // Keep in sync when follow-ups are added/completed/rescheduled from WhatsApp Live Chat,
  // Leads, Bookings, or another window tab (skipping our own immediate optimistic events).
  useEffect(() => {
    const handleExternalUpdate = () => {
      if (Date.now() - selfUpdatedAtRef.current < 1500) return;
      completedLoadedKeyRef.current = '';
      load();
    };
    window.addEventListener('followups:updated', handleExternalUpdate);
    window.addEventListener('focus', handleExternalUpdate);
    return () => {
      window.removeEventListener('followups:updated', handleExternalUpdate);
      window.removeEventListener('focus', handleExternalUpdate);
    };
  }, [load]);

  // Lazy-load today's completed items only when the "All" tab is active.
  useEffect(() => {
    if (currentSegment !== 'all') return;
    if (completedLoadedKeyRef.current === queryKey) return;
    let active = true;
    followUpService
      .getCompletedFollowUps({
        assignedTo,
        search,
        trip: tripFilter,
        departureFrom,
        departureTo,
        completedSince: localStartOfDayIso(0),
      })
      .then((completedItems) => {
        if (!active) return;
        setDoneItems(completedItems || []);
        setDoneLoaded(true);
        completedLoadedKeyRef.current = queryKey;
      })
      .catch(() => {
        if (active) toast.error('Could not load completed follow-ups.');
      });
    return () => {
      active = false;
    };
  }, [currentSegment, queryKey, assignedTo, search, tripFilter, departureFrom, departureTo, toast]);

  const getIdleDays = (lead) => {
    const lastActive = new Date(lead.updatedAt || lead.createdAt);
    const diffTime = Math.abs(new Date() - lastActive);
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  const { rows, tabCounts, allRows } = useMemo(() => {
    // Map future scheduled follow-ups by entity so "Follow-up Done" rows in
    // "All" can display when the next follow-up is scheduled (at most 1 per entity).
    const nextScheduledBySource = new Map();
    const committedBySource = new Map();
    for (const item of items) {
      const k = `${item.source_type}:${item.source_id}`;
      const existing = committedBySource.get(k);
      if (!existing || String(item.created_at || '') > String(existing.created_at || '')) {
        committedBySource.set(k, item);
      }
      const existingDate = nextScheduledBySource.get(k);
      if (!existingDate || String(item.next_follow_up_date) < String(existingDate)) {
        nextScheduledBySource.set(k, item.next_follow_up_date);
      }
    }

    const committedRows = Array.from(committedBySource.values()).map(item => {
      const days = daysUntil(item.next_follow_up_date);
      const isToday = days === 0;
      const isPendingOverdue = days !== null && days < 0;
      const isUpcoming = days !== null && days > 0;

      return {
        id: `committed-${item.id}`,
        originalId: item.id,
        type: 'committed',
        customerName: item.customer_name,
        sourceType: item.source_type,
        sourceId: item.source_id,
        chatId: item.chat_id || null,
        note: item.note,
        activityType: item.activity_type,
        assignedTo: item.assigned_to,
        dueDate: item.next_follow_up_date,
        overdue: isPendingOverdue,
        isToday,
        isUpcoming,
        idleDays: null,
        noAction: false,
        phone: item.customer_phone,
        email: item.customer_email,
        interest: item.interest || '',
        departureDate: item.departure_date || '',
        travelers: item.travelers || null,
        stage: item.source_status || null,
        status: 'Scheduled',
      };
    });

    const nurturingRows = leads.map(lead => {
      const createdToday = isSameLocalDay(lead.createdAt, 0);
      return {
        id: `nurture-${lead.leadId}`,
        originalId: lead.leadId,
        type: 'nurture',
        customerName: lead.customerName,
        sourceType: 'lead',
        sourceId: lead.leadId,
        chatId: null,
        note: createdToday && lead.stage === 'New' ? 'New inquiry — initial follow-up' : 'No follow-up set yet',
        activityType: 'call',
        assignedTo: lead.assignedTo,
        dueDate: null,
        overdue: false,
        isToday: false,
        isUpcoming: false,
        createdToday,
        idleDays: getIdleDays(lead),
        noAction: !createdToday,
        phone: lead.phone,
        email: lead.email,
        interest: lead.interest || '',
        departureDate: lead.departureDate || '',
        travelers: lead.travelers || null,
        stage: lead.stage,
        status: (lead.followUpCount || 0) > 1 ? 'Followup' : (lead.stage === 'New' ? 'New' : 'Followup'),
      };
    });

    const confirmingRows = confirmingBookings.map(b => ({
      id: `confirming-${b.bookingId}`,
      originalId: b.bookingId,
      type: 'nurture-booking',
      customerName: b.customerName,
      sourceType: 'booking',
      sourceId: b.bookingId,
      chatId: null,
      note: 'Confirming check-in',
      activityType: 'call',
      assignedTo: b.teamMember,
      dueDate: null,
      overdue: false,
      isToday: false,
      isUpcoming: false,
      createdToday: isSameLocalDay(b.createdAt, 0),
      idleDays: getIdleDays(b),
      noAction: !isSameLocalDay(b.createdAt, 0),
      phone: b.phone,
      email: b.email,
      interest: b.trip || '',
      departureDate: b.departure || '',
      travelers: b.members || null,
      stage: b.travelStatus,
      status: 'Confirming',
    }));

    // Keep at most 1 completed-today row per entity (the latest one today).
    const doneBySource = new Map();
    for (const item of doneItems) {
      if (!isSameLocalDay(item.completed_at || item.created_at, 0)) continue;
      const k = `${item.source_type}:${item.source_id}`;
      const prevDone = doneBySource.get(k);
      const itemTs = new Date(item.completed_at || item.created_at || 0).getTime();
      const prevTs = prevDone ? new Date(prevDone.completed_at || prevDone.created_at || 0).getTime() : -1;
      if (!prevDone || itemTs >= prevTs) {
        doneBySource.set(k, item);
      }
    }

    const doneRows = Array.from(doneBySource.values())
      .map(item => {
        const nextScheduled = nextScheduledBySource.get(`${item.source_type}:${item.source_id}`) || null;
        return {
          id: `done-${item.id}`,
          originalId: item.id,
          type: 'done',
          customerName: item.customer_name,
          sourceType: item.source_type,
          sourceId: item.source_id,
          chatId: item.chat_id || null,
          note: item.note,
          activityType: item.activity_type,
          assignedTo: item.assigned_to,
          dueDate: null,
          nextScheduledDate: nextScheduled,
          overdue: false,
          isToday: false,
          isUpcoming: false,
          idleDays: null,
          noAction: false,
          phone: item.customer_phone,
          email: item.customer_email,
          interest: item.interest || '',
          departureDate: item.departure_date || '',
          travelers: item.travelers || null,
          stage: item.source_status || null,
          status: 'Follow-up Done',
          completedAt: item.completed_at || item.created_at,
        };
      });

    const matchesFilters = (list) => {
      let result = list;
      if (departureFrom || departureTo) {
        result = result.filter((r) => {
          const dep = r.departureDate ? String(r.departureDate).slice(0, 10) : '';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dep)) return false;
          if (departureFrom && dep < departureFrom) return false;
          if (departureTo && dep > departureTo) return false;
          return true;
        });
      }
      if (tripFilter && tripFilter.trim()) {
        const t = tripFilter.trim().toLowerCase();
        result = result.filter(r => (r.interest || '').toLowerCase().includes(t));
      }
      if (statusFilter && statusFilter.trim()) {
        const s = statusFilter.trim().toLowerCase();
        result = result.filter(r => (r.status || '').toLowerCase() === s);
      }
      if (assignedTo && assignedTo.trim()) {
        const a = assignedTo.trim().toLowerCase();
        if (a === '__unassigned__' || a === 'unassigned') {
          result = result.filter(r => !String(r.assignedTo || '').trim());
        } else {
          result = result.filter(r => (r.assignedTo || '').toLowerCase().includes(a));
        }
      }
      const q = search.trim().toLowerCase();
      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        result = result.filter(r => {
          const customer = (r.customerName || '').toLowerCase();
          const phone = (r.phone || '').replace(/\D/g, '');
          const rawPhone = (r.phone || '').toLowerCase();
          const assigned = (r.assignedTo || '').toLowerCase();
          const note = (r.note || '').toLowerCase();
          const interest = (r.interest || '').toLowerCase();
          const haystack = `${customer} ${rawPhone} ${phone} ${assigned} ${note} ${interest}`;
          if (haystack.includes(q)) return true;
          if (tokens.every(t => haystack.includes(t))) return true;
          return tokens.some(t => t.length >= 3 && (customer.includes(t) || assigned.includes(t) || phone.includes(t) || interest.includes(t)));
        });
      }
      return result;
    };

    const filteredCommitted = matchesFilters(committedRows);
    const filteredNurture = matchesFilters(nurturingRows);
    const filteredConfirming = matchesFilters(confirmingRows);
    const filteredDone = matchesFilters(doneRows);

    // Priority = Overdue + Scheduled Today (strictly NOT tomorrow/future)
    const priorityRows = filteredCommitted.filter(r => r.overdue || r.isToday);
    // Upcoming = Scheduled for tomorrow or later
    const upcomingRows = filteredCommitted.filter(r => r.isUpcoming);
    // New Leads = Leads created TODAY still in New stage
    const newLeadRows = filteredNurture.filter(r => r.createdToday && r.stage === 'New');
    // No Action Taken = Older idle leads (> 1 day / prior days) + older confirming bookings
    const noActionRows = [
      ...filteredNurture.filter(r => !r.createdToday),
      ...filteredConfirming.filter(r => !r.createdToday),
    ];
    // Pending = Today's remaining work ONLY (Overdue + Today scheduled + Today New + Idle/Unscheduled), 1 row per entity
    const pendingByEntity = new Map();
    for (const r of [...priorityRows, ...filteredNurture, ...filteredConfirming]) {
      const k = `${r.sourceType}:${r.sourceId}`;
      if (!pendingByEntity.has(k)) pendingByEntity.set(k, r);
    }
    const pendingRows = Array.from(pendingByEntity.values());

    // All = everything (1 row per entity): today's pending work, then what was completed today, then upcoming.
    // Preserves initial entity order so updating/marking Done/No Answer never moves rows to the bottom.
    const allByEntity = new Map(pendingByEntity);
    for (const r of filteredDone) {
      const k = `${r.sourceType}:${r.sourceId}`;
      if (!allByEntity.has(k)) allByEntity.set(k, r);
    }
    for (const r of upcomingRows) {
      const k = `${r.sourceType}:${r.sourceId}`;
      if (!allByEntity.has(k)) allByEntity.set(k, r);
    }
    const orderMap = allOrderRef.current;
    const allRows = Array.from(allByEntity.entries())
      .map(([key, row], naturalIdx) => ({
        row,
        rank: orderMap.has(key) ? orderMap.get(key) : 1_000_000 + naturalIdx,
      }))
      .sort((a, b) => a.rank - b.rank)
      .map((entry) => entry.row);

    let segmentRows = pendingRows;
    if (currentSegment === 'priority') segmentRows = priorityRows;
    else if (currentSegment === 'new') segmentRows = newLeadRows;
    else if (currentSegment === 'no-action') segmentRows = noActionRows;
    else if (currentSegment === 'upcoming') segmentRows = upcomingRows;
    else if (currentSegment === 'all') segmentRows = allRows;

    return {
      rows: segmentRows,
      allRows,
      tabCounts: {
        pending: pendingRows.length,
        priority: priorityRows.length,
        new: newLeadRows.length,
        'no-action': noActionRows.length,
        upcoming: upcomingRows.length,
        all: doneLoaded ? allRows.length : null,
      },
    };
  }, [
    items, leads, confirmingBookings, doneItems, doneLoaded,
    currentSegment, departureFrom, departureTo, tripFilter, statusFilter, assignedTo, search,
  ]);

  useEffect(() => {
    allOrderRef.current.clear();
  }, [queryKey, statusFilter]);

  useEffect(() => {
    const orderMap = allOrderRef.current;
    for (const r of allRows) {
      const key = `${r.sourceType}:${r.sourceId}`;
      if (!orderMap.has(key)) {
        orderMap.set(key, orderMap.size);
      }
    }
  }, [allRows]);

  const totalCount = rows.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const pagedRows = rows.slice((page - 1) * pageSize, page * pageSize);

  const applyFollowUpUpdate = useCallback(({ isReschedule = false, completedId, followUpMeta, createdFollowUp, payload, closed = false, outcomeNote = '' }) => {
    selfUpdatedAtRef.current = Date.now();
    const completedItem = completedId ? items.find((i) => i.id === completedId) : null;
    const nextDate = !closed ? (createdFollowUp?.next_follow_up_date || payload?.nextFollowUpDate) : null;

    // If the server response didn't include a real UUID id for a newly
    // scheduled follow-up, refresh cleanly from the server instead of
    // storing a synthetic non-UUID id that would fail on a subsequent action.
    if (nextDate && !createdFollowUp?.id) {
      load();
      return;
    }

    const isClosedStage = followUpMeta?.stage === 'Won' || followUpMeta?.stage === 'Lost';

    setItems((prev) => {
      let next = completedId ? prev.filter((i) => i.id !== completedId) : [...prev];
      if (followUpMeta?.source_id && (isClosedStage || closed || (nextDate && createdFollowUp?.id))) {
        next = next.filter((i) => !(i.source_type === followUpMeta.source_type && String(i.source_id) === String(followUpMeta.source_id)));
      }
      if (!closed && !isClosedStage && nextDate && followUpMeta && createdFollowUp?.id) {
        next.push({
          id: createdFollowUp.id,
          note: createdFollowUp.note || payload?.note || '',
          activity_type: createdFollowUp.activity_type || payload?.activityType || 'call',
          next_follow_up_date: nextDate,
          created_by: createdFollowUp.created_by || user?.name || '',
          created_at: createdFollowUp.created_at || new Date().toISOString(),
          status: 'pending',
          source_type: followUpMeta.source_type,
          source_id: followUpMeta.source_id,
          chat_id: followUpMeta.chat_id || null,
          customer_name: followUpMeta.customer_name,
          customer_phone: followUpMeta.customer_phone || '',
          customer_email: followUpMeta.customer_email || '',
          assigned_to: payload?.assignedTo || followUpMeta.assigned_to || '',
          interest: followUpMeta.interest || '',
          departure_date: followUpMeta.departure_date || '',
          travelers: followUpMeta.travelers || null,
          source_status: followUpMeta.stage || followUpMeta.source_status || '',
        });
      }
      next.sort((a, b) => String(a.next_follow_up_date || '').localeCompare(String(b.next_follow_up_date || '')));
      return next;
    });

    if (followUpMeta?.source_type === 'lead') {
      setLeads((prev) => prev.filter((l) => String(l.leadId) !== String(followUpMeta.source_id)));
    } else if (followUpMeta?.source_type === 'booking') {
      setConfirmingBookings((prev) => prev.filter((b) => String(b.bookingId) !== String(followUpMeta.source_id)));
    }

    if (followUpMeta && !isReschedule) {
      const doneEntry = completedItem
        ? {
            ...completedItem,
            note: outcomeNote ? `${completedItem.note}\n\nOutcome Summary:\n${outcomeNote}` : completedItem.note,
            interest: followUpMeta.interest ?? completedItem.interest,
            departure_date: followUpMeta.departure_date ?? completedItem.departure_date,
            travelers: followUpMeta.travelers ?? completedItem.travelers,
            status: 'done',
            completed_at: new Date().toISOString(),
          }
        : {
            id: `done-local-${Date.now()}`,
            note: outcomeNote || followUpMeta.note || 'Follow-up completed',
            activity_type: payload?.activityType || 'call',
            next_follow_up_date: nextDate || null,
            created_by: user?.name || '',
            created_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
            status: 'done',
            source_type: followUpMeta.source_type,
            source_id: followUpMeta.source_id,
            chat_id: followUpMeta.chat_id || null,
            customer_name: followUpMeta.customer_name,
            customer_phone: followUpMeta.customer_phone || '',
            customer_email: followUpMeta.customer_email || '',
            assigned_to: followUpMeta.assigned_to || '',
            interest: followUpMeta.interest || '',
            departure_date: followUpMeta.departure_date || '',
            travelers: followUpMeta.travelers || null,
            source_status: followUpMeta.stage || '',
          };
      setDoneItems((prev) => [
        doneEntry,
        ...prev.filter((d) => !(d.source_type === followUpMeta.source_type && String(d.source_id) === String(followUpMeta.source_id))),
      ]);
    }
  }, [items, doneLoaded, user?.name, load]);

  const handleDoneClick = (row, { isReschedule = false } = {}) => {
    if (!isReschedule && row.type === 'committed') {
      const originalItem = items.find(i => i.id === row.originalId);
      setActiveFollowUp(originalItem);
    } else {
      const activePendingFollowUp = items.find(
        (i) =>
          (row.type === 'committed' && i.id === row.originalId) ||
          (i.source_type === row.sourceType && String(i.source_id) === String(row.sourceId))
      ) || null;
      setActiveFollowUp({
        id: null,
        isReschedule,
        activePendingFollowUp,
        customer_name: row.customerName,
        note: row.type === 'nurture-booking' ? 'Confirming check-in' : (row.note || 'Follow-up check-in'),
        assigned_to: row.assignedTo,
        source_type: row.sourceType,
        source_id: row.sourceId,
        chat_id: row.chatId || null,
        customer_phone: row.phone,
        customer_email: row.email,
        interest: row.interest || '',
        departure_date: row.departureDate || '',
        travelers: row.travelers || null,
        source_status: row.stage || '',
      });
    }
  };

  const handleRetryTomorrow = async (row) => {
    if (retryingId) return;
    const isRealUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (row.sourceType === 'chat' && !isRealUuid.test(String(row.chatId || ''))) {
      toast.error('This WhatsApp chat thread is no longer active; please follow up from Leads or start a new chat.');
      return;
    }

    setRetryingId(row.id);
    try {
      const tomorrowIso = localDateTimeToIso(localDateOffsetYmd(1), '');
      if (row.type === 'committed' && isRealUuid.test(String(row.originalId || ''))) {
        await followUpService.markFollowUpDone(row.originalId, {
          outcomeNote: 'No answer — retry scheduled for tomorrow',
        });
      }

      const payload = {
        note: 'No answer — retry tomorrow',
        activityType: 'call',
        nextFollowUpDate: tomorrowIso,
        assignedTo: row.assignedTo || '',
      };

      let createdRes;
      if (row.sourceType === 'booking' || row.type === 'nurture-booking') {
        createdRes = await bookingService.addFollowUp(row.sourceId, payload);
      } else if (row.sourceType === 'chat') {
        createdRes = await whatsappWebService.addChatFollowUp(row.chatId, payload);
      } else {
        createdRes = await leadService.addLeadFollowUp(row.sourceId, payload);
      }

      const createdFollowUp = createdRes?.followUp || (createdRes?.id ? createdRes : null);

      applyFollowUpUpdate({
        completedId: row.type === 'committed' ? row.originalId : null,
        followUpMeta: {
          source_type: row.sourceType,
          source_id: row.sourceId,
          chat_id: row.chatId || null,
          customer_name: row.customerName,
          customer_phone: row.phone,
          customer_email: row.email,
          assigned_to: row.assignedTo,
          interest: row.interest,
          departure_date: row.departureDate,
          travelers: row.travelers,
          stage: row.stage,
        },
        createdFollowUp,
        payload,
        outcomeNote: 'No answer — retry scheduled for tomorrow',
      });

      selfUpdatedAtRef.current = Date.now();
      window.dispatchEvent(new Event('followups:updated'));
      toast.success(`No answer logged — ${row.customerName} rescheduled for tomorrow.`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not reschedule follow-up.');
    } finally {
      setRetryingId(null);
    }
  };

  // Opens the edit drawer inline, right here on the Follow-ups page,
  // instead of navigating to /leads or /bookings - row data from the
  // consolidated table is partial (esp. for committed rows), so fetch the
  // full record by id first.
  const saveScrollBeforeWhatsApp = useCallback(() => {
    try {
      sessionStorage.setItem(
        SCROLL_STORAGE_KEY,
        JSON.stringify({
          search: location.search,
          y: window.scrollY || window.pageYOffset || 0,
          at: Date.now(),
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [location.search]);

  useEffect(() => {
    if (loading) return;
    try {
      const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || Date.now() - Number(saved.at || 0) > 15 * 60 * 1000) {
        sessionStorage.removeItem(SCROLL_STORAGE_KEY);
        return;
      }
      if (saved.search !== location.search) return;
      sessionStorage.removeItem(SCROLL_STORAGE_KEY);
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: Number(saved.y || 0), behavior: 'instant' });
      });
    } catch {
      // ignore storage errors
    }
  }, [loading, rows.length, location.search]);

  const handleEditClick = async (row) => {
    if (row.sourceType === 'chat') {
      if (row.phone) {
        saveScrollBeforeWhatsApp();
        const { to, state } = buildWhatsAppChatNav(row.phone, location, { returnLabel: 'Follow-ups' });
        navigate(to, { state });
      }
      return;
    }
    setEditLoadingId(row.id);
    try {
      if (row.sourceType === 'booking' || row.type === 'nurture-booking') {
        const booking = await bookingService.getBooking(row.sourceId);
        setEditingBooking(booking);
      } else {
        const lead = await leadService.getLead(row.sourceId);
        setEditingLead(lead);
      }
    } catch {
      toast.error('Could not load details to edit.');
    } finally {
      setEditLoadingId(null);
    }
  };

  const renderCustomer = (row) => (
    <div className="min-w-0 max-w-[135px]">
      {row.sourceType === 'lead' ? (
        <button
          type="button"
          onClick={() => setViewingLead({ leadId: row.sourceId, customerName: row.customerName })}
          className="block max-w-full truncate text-left text-slate-800 dark:text-zinc-200 font-semibold hover:text-brand-600 dark:hover:text-brand-400 hover:underline cursor-pointer"
          title={`View timeline for ${row.customerName}`}
        >
          {row.customerName}
        </button>
      ) : (
        <p className="truncate text-slate-800 dark:text-zinc-200 font-semibold" title={row.customerName}>
          {row.customerName}
        </p>
      )}
      <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
        {row.phone || '-'}
      </p>
    </div>
  );

  const badge = 'badge-tint inline-block px-2 py-0.5 text-[10px] font-bold rounded border';
  const TONE = {
    rose: 'bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 border-rose-100 dark:border-rose-900/50',
    amber: 'bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-100 dark:border-amber-900/50',
    blue: 'bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-400 border-sky-100 dark:border-sky-900/50',
    slate: 'bg-slate-50 dark:bg-zinc-800/50 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700/50',
    emerald: 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-900/50',
  };

  const renderDue = (row) => {
    if (row.type === 'done') {
      if (row.nextScheduledDate) {
        const timeText = formatFollowUpTime(row.nextScheduledDate);
        return (
          <span className={`${badge} ${TONE.emerald}`} title={formatDate(row.nextScheduledDate)}>
            Next: {dueLabel(row.nextScheduledDate)}{timeText ? ` · ${timeText}` : ` · ${formatDate(row.nextScheduledDate)}`}
          </span>
        );
      }
      const doneTime = row.completedAt
        ? new Date(row.completedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
        : '';
      return <span className={`${badge} ${TONE.emerald}`}>Done{doneTime ? ` · ${doneTime}` : ''}</span>;
    }
    if (row.dueDate) {
      const tone = row.overdue ? TONE.rose : row.isToday ? TONE.amber : TONE.blue;
      const timeText = formatFollowUpTime(row.dueDate);
      return (
        <span className={`${badge} ${tone}`} title={formatDate(row.dueDate)}>
          {dueLabel(row.dueDate)}{timeText ? ` · ${timeText}` : ` · ${formatDate(row.dueDate)}`}
        </span>
      );
    }
    const tone = row.idleDays >= 5 ? TONE.rose : row.idleDays >= 2 ? TONE.amber : TONE.slate;
    return (
      <span className={`${badge} ${tone}`}>
        {row.idleDays === 0 ? 'Added today' : `Idle ${plural(row.idleDays, 'day')}`}
      </span>
    );
  };

  const iconBtn = 'p-1.5 rounded-lg transition shrink-0 cursor-pointer';
  const renderActions = (row, { compact = true } = {}) => {
    const telNumber = sanitizeTel(row.phone);
    const isBusy = retryingId === row.id || editLoadingId === row.id;
    return (
      <div className={`flex items-center gap-1.5 ${compact ? 'justify-end flex-nowrap whitespace-nowrap' : 'flex-wrap justify-end'}`}>
        {telNumber && (
          <a
            href={`tel:${telNumber}`}
            title={`Call ${row.customerName}`}
            aria-label={`Call ${row.customerName}`}
            className={`${iconBtn} bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-400`}
          >
            <Phone size={14} />
          </a>
        )}
        {row.phone && (
          <button
            type="button"
            title="Open in WhatsApp Live Chat"
            aria-label="Open in WhatsApp Live Chat"
            onClick={() => {
              saveScrollBeforeWhatsApp();
              const { to, state } = buildWhatsAppChatNav(row.phone, location, { returnLabel: 'Follow-ups' });
              navigate(to, { state });
            }}
            className={`${iconBtn} bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400`}
          >
            <MessageSquare size={14} />
          </button>
        )}
        {row.sourceType !== 'chat' && (
          <button
            type="button"
            title={row.sourceType === 'booking' ? 'Edit Booking' : 'Edit Lead'}
            aria-label={row.sourceType === 'booking' ? 'Edit Booking' : 'Edit Lead'}
            disabled={editLoadingId === row.id}
            onClick={() => handleEditClick(row)}
            className={`${iconBtn} bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-300 disabled:opacity-50`}
          >
            {editLoadingId === row.id ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />}
          </button>
        )}
        {row.type !== 'done' && (
          <button
            type="button"
            title="Reschedule Follow-up"
            aria-label="Reschedule Follow-up"
            disabled={isBusy}
            onClick={() => handleDoneClick(row, { isReschedule: true })}
            className={`${iconBtn} bg-violet-50 text-violet-600 hover:bg-violet-100 dark:bg-violet-950/40 dark:text-violet-300 disabled:opacity-50`}
          >
            <CalendarClock size={14} />
          </button>
        )}
        {row.type !== 'done' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleRetryTomorrow(row)}
            title="Mark as No Answer & reschedule follow-up for tomorrow"
            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-900/50 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {retryingId === row.id ? <Loader2 size={11} className="animate-spin" /> : <PhoneOff size={11} />}
            <span>No Answer</span>
          </button>
        )}
        {row.type !== 'done' ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleDoneClick(row)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-[#F97316] text-white hover:bg-[#ea580c] shrink-0 shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <Check size={12} /> Done
          </button>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleDoneClick(row, { isReschedule: true })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <CalendarClock size={12} /> Reschedule
          </button>
        )}
      </div>
    );
  };

  const handleDrawerRefresh = useCallback(() => {
    selfUpdatedAtRef.current = Date.now();
    completedLoadedKeyRef.current = '';
    load();
    window.dispatchEvent(new Event('followups:updated'));
  }, [load]);

  return (
    <div className="space-y-5 select-none">
      {/* Top Controls: Universal Search, Staff Filter & Single Tab Bar */}
      <div className="flex flex-col xl:flex-row gap-3 justify-between items-start xl:items-center">
        <div className="flex flex-wrap items-center gap-2.5 w-full xl:w-auto">
          {/* Universal Search Bar */}
          <div className="w-full sm:w-64">
            <Input 
              icon={Search}
              placeholder="Search customer, phone, staff, trip…" 
              value={localSearch} 
              onChange={(e) => setLocalSearch(e.target.value)} 
            />
          </div>
          {/* Staff Filter for Admins */}
          {!isTeamMember && (
            <div className="w-full sm:w-44">
              <TeamMemberSelect
                allowUnassigned
                value={assignedTo}
                onChange={(name) => setAssignedTo(name)}
                className="w-full"
                inputClassName="h-9 min-h-[36px] text-xs py-0 bg-white dark:bg-zinc-800"
              />
            </div>
          )}

          {/* Toggle Advanced Filters Button */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              className={`h-9 px-3 text-xs rounded-xl border font-medium flex items-center gap-1.5 transition cursor-pointer ${
                showFilters || tripInput || departureFrom || departureTo || statusFilter
                  ? 'bg-[#FFF7ED] border-[#FFEDD5] text-[#F97316] dark:bg-orange-950/30 dark:border-orange-900/50 dark:text-orange-300 shadow-xs'
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300'
              }`}
              title="Toggle filters for departure date, trip name, status"
            >
              <Filter size={13} className={tripInput || departureFrom || departureTo || statusFilter ? 'text-[#F97316]' : 'text-slate-400'} />
              <span>Filters</span>
              {(tripInput || departureFrom || departureTo || statusFilter) && (
                <span className="w-4 h-4 rounded-full bg-[#F97316] text-white text-[10px] font-bold flex items-center justify-center">
                  {[Boolean(tripInput), Boolean(departureFrom || departureTo), Boolean(statusFilter)].filter(Boolean).length}
                </span>
              )}
              {showFilters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            {(tripInput || departureFrom || departureTo || statusFilter) && (
              <button
                type="button"
                onClick={() => {
                  setTripInput('');
                  setTripFilter('');
                  setDepartureFrom('');
                  setDepartureTo('');
                  setStatusFilter('');
                }}
                className="h-9 px-2 text-xs text-slate-500 hover:text-slate-700 dark:text-zinc-400 flex items-center gap-1 cursor-pointer"
                title="Clear advanced filters"
              >
                <RotateCcw size={12} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-zinc-800/60 border border-slate-200/50 dark:border-zinc-800/40 overflow-x-auto no-scrollbar w-full xl:w-auto max-w-full">
          {[
            { id: 'pending', label: 'Pending' },
            { id: 'priority', label: 'Priority' },
            { id: 'new', label: 'New Leads' },
            { id: 'no-action', label: 'No Action Taken' },
            { id: 'upcoming', label: 'Upcoming' },
            { id: 'all', label: 'All' },
          ].map((tab) => {
            const count = tabCounts[tab.id];
            const isActive = currentSegment === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setCurrentSegment(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-zinc-900 text-[#F97316] shadow-xs'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-zinc-300'
                }`}
              >
                <span>{tab.label}</span>
                {!loading && count !== null && count !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                      isActive
                        ? 'bg-[#FFF7ED] text-[#F97316] dark:bg-orange-950/40 dark:text-orange-300'
                        : 'bg-slate-200/70 text-slate-600 dark:bg-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Advanced Filter Panel for Trip, Departure Date, Status */}
      {showFilters && (
        <div className="p-3.5 bg-slate-50 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-xl flex flex-wrap items-end gap-3 animate-fade-in shadow-xs">
          <div className="w-48">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Trip Name</label>
            <Input 
              icon={MapPin}
              placeholder="e.g. Manali, Kasol…"
              value={tripInput} 
              onChange={(e) => setTripInput(e.target.value)} 
            />
          </div>

          <DateRangeField
            label="Departure Date"
            from={departureFrom}
            to={departureTo}
            compact={false}
            onFromChange={(e) => setDepartureFrom(e.target.value)}
            onToChange={(e) => setDepartureTo(e.target.value)}
            onClear={() => {
              setDepartureFrom('');
              setDepartureTo('');
            }}
          />

          <div className="w-40">
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Status</label>
            <Select 
              aria-label="Follow-up status"
              value={statusFilter} 
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: '', label: 'All Statuses' },
                { value: 'Scheduled', label: 'Scheduled' },
                { value: 'New', label: 'New' },
                { value: 'Followup', label: 'Followup' },
                { value: 'Confirming', label: 'Confirming' },
                { value: 'Follow-up Done', label: 'Follow-up Done' }
              ]} 
            />
          </div>

          {(tripInput || departureFrom || departureTo || statusFilter) && (
            <button
              type="button"
              onClick={() => {
                setTripInput('');
                setTripFilter('');
                setDepartureFrom('');
                setDepartureTo('');
                setStatusFilter('');
              }}
              className="btn-secondary h-9 px-3 text-xs gap-1 self-end"
            >
              <RotateCcw size={12} /> Clear
            </button>
          )}
        </div>
      )}

      {/* Unified list: a table on desktop, cards on a phone (the table's
          Done button sat off-screen at 390px, and this is the page agents
          open on their phones between calls). */}
      <div className="card p-0 overflow-hidden">
        <div className="hidden md:block">
          <Table>
            <Thead>
              <Th className="px-2 py-2.5">Customer</Th>
              <Th className="px-2 py-2.5">Interest</Th>
              <Th className="px-2 py-2.5">Note / Action</Th>
              {!isTeamMember && <Th className="px-2 py-2.5">Owner</Th>}
              <Th className="px-2 py-2.5">Status</Th>
              <Th className="px-2 py-2.5">Due</Th>
              <Th className="px-2 py-2.5 text-right">Actions</Th>
            </Thead>
            <Tbody>
              {loading && <SkeletonTableRows rows={6} cols={isTeamMember ? 6 : 7} />}
              {!loading && pagedRows.map((row) => (
                <Tr key={row.id}>
                  <Td className="px-2 py-2.5">{renderCustomer(row)}</Td>
                  <Td className="px-2 py-2.5 text-slate-500 dark:text-zinc-400 max-w-[135px]">
                    <span className="block truncate font-medium text-slate-700 dark:text-zinc-300" title={row.interest || ''}>
                      {row.interest || '-'}
                    </span>
                    {(row.departureDate || row.travelers) && (
                      <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                        {row.departureDate && <span>📅 {row.departureDate.slice(0, 10)}</span>}
                        {row.travelers && <span>👥 {row.travelers} pax</span>}
                      </div>
                    )}
                  </Td>
                  <Td className="px-2 py-2.5 text-slate-500 dark:text-zinc-400 whitespace-normal max-w-[155px]">
                    <span className="flex items-start gap-1.5">
                      <span className="mt-0.5 shrink-0">{getActivityIcon(row.activityType)}</span>
                      <span className="line-clamp-2 text-xs" title={row.note}>{row.note}</span>
                    </span>
                  </Td>
                  {!isTeamMember && (
                    <Td className="px-2 py-2.5 text-slate-500 dark:text-zinc-400 max-w-[85px]">
                      <span className="block truncate text-xs" title={row.assignedTo || ''}>{row.assignedTo || '-'}</span>
                    </Td>
                  )}
                  <Td className="px-2 py-2.5"><FollowUpStatusBadge status={row.status} /></Td>
                  <Td className="px-2 py-2.5 whitespace-nowrap">{renderDue(row)}</Td>
                  <Td className="px-2 py-2.5">{renderActions(row, { compact: true })}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </div>

        <div className="block md:hidden divide-y divide-slate-100 dark:divide-zinc-800">
          {loading && <p className="p-4 text-sm text-slate-400">Loading follow-ups…</p>}
          {!loading && pagedRows.map((row) => {
            const telNumber = sanitizeTel(row.phone);
            const isBusy = retryingId === row.id || editLoadingId === row.id;
            return (
              <div key={row.id} className="p-3.5 space-y-2">
                {/* Row 1: Customer Name/Phone + Due Badge */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">{renderCustomer(row)}</div>
                  <div className="shrink-0">{renderDue(row)}</div>
                </div>

                {/* Row 2: Single clean meta line (Trip · Date · Pax) */}
                {(row.interest || row.departureDate || row.travelers) && (
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400 min-w-0">
                    {row.interest && (
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-zinc-200 truncate min-w-0">
                        <MapPin size={11} className="text-slate-400 shrink-0" />
                        <span className="truncate">{row.interest}</span>
                      </span>
                    )}
                    {row.departureDate && (
                      <span className="shrink-0 text-slate-400">· {formatDate(row.departureDate)}</span>
                    )}
                    {row.travelers && (
                      <span className="shrink-0 text-slate-400">· {row.travelers} pax</span>
                    )}
                  </div>
                )}

                {/* Row 3: Note + Status/Owner */}
                <div className="flex items-start justify-between gap-2 text-xs">
                  <p className="flex items-start gap-1.5 text-slate-600 dark:text-zinc-300 min-w-0 flex-1">
                    <span className="mt-0.5 shrink-0">{getActivityIcon(row.activityType)}</span>
                    <span className="line-clamp-2">{row.note}</span>
                  </p>
                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    <FollowUpStatusBadge status={row.status} />
                    {!isTeamMember && row.assignedTo && (
                      <span className="text-[10px] text-slate-400 truncate max-w-[90px]">{row.assignedTo}</span>
                    )}
                  </div>
                </div>

                {/* Row 4: Left Quick Icons | Right Primary Actions */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100/80 dark:border-zinc-800/80">
                  <div className="flex items-center gap-1.5">
                    {telNumber && (
                      <a
                        href={`tel:${telNumber}`}
                        title={`Call ${row.customerName}`}
                        aria-label={`Call ${row.customerName}`}
                        className={`${iconBtn} bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-400`}
                      >
                        <Phone size={14} />
                      </a>
                    )}
                    {row.phone && (
                      <button
                        type="button"
                        title="Open in WhatsApp Live Chat"
                        aria-label="Open in WhatsApp Live Chat"
                        onClick={() => {
                          saveScrollBeforeWhatsApp();
                          const { to, state } = buildWhatsAppChatNav(row.phone, location, { returnLabel: 'Follow-ups' });
                          navigate(to, { state });
                        }}
                        className={`${iconBtn} bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400`}
                      >
                        <MessageSquare size={14} />
                      </button>
                    )}
                    {row.sourceType !== 'chat' && (
                      <button
                        type="button"
                        title={row.sourceType === 'booking' ? 'Edit Booking' : 'Edit Lead'}
                        aria-label={row.sourceType === 'booking' ? 'Edit Booking' : 'Edit Lead'}
                        disabled={editLoadingId === row.id}
                        onClick={() => handleEditClick(row)}
                        className={`${iconBtn} bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-300 disabled:opacity-50`}
                      >
                        {editLoadingId === row.id ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />}
                      </button>
                    )}
                    {row.type !== 'done' && (
                      <button
                        type="button"
                        title="Reschedule Follow-up"
                        aria-label="Reschedule Follow-up"
                        disabled={isBusy}
                        onClick={() => handleDoneClick(row, { isReschedule: true })}
                        className={`${iconBtn} bg-violet-50 text-violet-600 hover:bg-violet-100 dark:bg-violet-950/40 dark:text-violet-300 disabled:opacity-50`}
                      >
                        <CalendarClock size={14} />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {row.type !== 'done' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRetryTomorrow(row)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-900/50 shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        {retryingId === row.id ? <Loader2 size={11} className="animate-spin" /> : <PhoneOff size={11} />}
                        <span>No Answer</span>
                      </button>
                    )}
                    {row.type !== 'done' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDoneClick(row)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#F97316] text-white hover:bg-[#ea580c] shrink-0 shadow-sm disabled:opacity-50 cursor-pointer"
                      >
                        <Check size={12} /> Done
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDoneClick(row, { isReschedule: true })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-zinc-800 dark:text-zinc-200 shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <CalendarClock size={11} /> Reschedule
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {!loading && rows.length === 0 && (
          <EmptyState title="No follow-ups found" message="All caught up for this filter segment!" />
        )}
      </div>

      {!loading && queueTruncated && (
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          This list is very long, so some customers are not shown. Use the filters to narrow it down.
        </p>
      )}

      {!loading && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          totalCount={totalCount}
          limit={pageSize}
          itemName="follow-ups"
          onPageChange={setPage}
          className="mt-4 bg-white dark:bg-zinc-900 p-4 rounded-xl border border-slate-100 dark:border-zinc-800 shadow-sm"
        />
      )}

      <CompleteFollowUpDrawer
        open={!!activeFollowUp}
        onClose={() => setActiveFollowUp(null)}
        followUp={activeFollowUp}
        onCompleted={applyFollowUpUpdate}
        onConvert={(l) => setConvertingLead(l)}
      />

      <LeadViewDrawer
        open={!!viewingLead}
        lead={viewingLead}
        onClose={() => setViewingLead(null)}
        onRefresh={handleDrawerRefresh}
        onEdit={(l) => {
          setViewingLead(null);
          setEditingLead(l);
        }}
      />

      <LeadFormDrawer
        open={!!editingLead}
        lead={editingLead}
        onClose={() => setEditingLead(null)}
        onSaved={handleDrawerRefresh}
        onConvert={(l) => setConvertingLead(l)}
      />

      <ConvertLeadDrawer
        open={!!convertingLead}
        lead={convertingLead}
        onClose={() => setConvertingLead(null)}
        onConverted={handleDrawerRefresh}
      />

      <BookingFormDrawer
        open={!!editingBooking}
        booking={editingBooking}
        onClose={() => setEditingBooking(null)}
        onSaved={handleDrawerRefresh}
      />
    </div>
  );
}
