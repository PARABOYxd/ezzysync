import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Search, User, AlertCircle, PlusCircle, Instagram, Bot, Clock, Pin, PinOff, MoreVertical, MailCheck, Mail } from 'lucide-react';
import { formatDate, resolveChatDisplayName } from '../../utils/whatsappMessageFormatters';
import { dueState, STAGE_STYLES } from './workspace/helpers';

/**
 * Work queues, not just a list. Each one answers a question an agent asks at
 * the start of a shift: who is waiting, which chats are mine, who did I
 * promise to call today, which leads are hot.
 */
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayIstIso() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function addDaysIso(baseIso, days) {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function chatTripOf(c) {
  return String(c?.lead_interest || c?.booking_trip || '').trim();
}

function chatDepartureIsoOf(c) {
  const raw = String(c?.lead_departure_date || c?.booking_departure || '').trim().slice(0, 10);
  return ISO_DATE_RE.test(raw) ? raw : '';
}

function isOpenStage(c) {
  return (
    !c?.is_non_lead &&
    c?.lead_stage !== 'Won' &&
    c?.lead_stage !== 'Lost' &&
    c?.lead_stage !== 'Future Plan'
  );
}

function isPastDeparture(c) {
  if (!isOpenStage(c)) return false;
  const dep = chatDepartureIsoOf(c);
  if (!dep) return false;
  return dep < todayIstIso();
}

function isSoonDeparture(c) {
  if (!isOpenStage(c)) return false;
  const dep = chatDepartureIsoOf(c);
  if (!dep) return false;
  const today = todayIstIso();
  const in7 = addDaysIso(today, 7);
  return dep >= today && dep <= in7;
}

const FILTERS = [
  { key: 'all', label: 'All', match: () => true },
  {
    key: 'waiting',
    label: 'Waiting',
    match: (c) => c.last_message_direction === 'inbound' && !c.opted_out,
  },
  { key: 'unread', label: 'Unread', match: (c) => c.unread_count > 0 || c.needs_human },
  { key: 'needs_human', label: 'Needs You', match: (c) => Boolean(c.needs_human) },
  { key: 'due', label: 'Due', match: (c) => ['overdue', 'today'].includes(dueState(c.lead_next_follow_up_date)) },
  { key: 'hot', label: 'Hot', match: (c) => c.lead_priority === 'Hot' },
  { key: 'mine', label: 'Mine', match: (c, me) => Boolean(me) && String(c.lead_assigned_to || c.assigned_to || '').trim() === me },
  { key: 'unassigned', label: 'Unassigned', match: (c) => !String(c.lead_assigned_to || c.assigned_to || '').trim() },
];

export default function ChatListPanel({
  chats,
  selectedChat,
  searchQuery,
  onSearchChange,
  sessionStatus,
  cloudApiConfigured,
  onSelectChat,
  onStartNewChat,
  typingChats = {},
  customerTypingChats = {},
  chatDrafts = {},
  currentUserName = '',
  isAdmin = false,
  teamUsers = [],
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onTogglePinChat,
  onToggleUnreadChat,
  serverCounts = null,
  activeFilters = null,
  onFiltersChange = null,
  loadingList = false,
}) {
  const [localFilters, setLocalFilters] = useState({
    filter: 'all',
    focusNoTrip: false,
    focusNoDate: false,
    focusSoon: false,
    focusPast: false,
    agentFilter: '',
  });
  const effectiveFilters = activeFilters || localFilters;
  const {
    filter = 'all',
    focusNoTrip = false,
    focusNoDate = false,
    focusSoon = false,
    focusPast = false,
    agentFilter = '',
  } = effectiveFilters;

  const updateFilters = (patchOrUpdater) => {
    const base = activeFilters || localFilters;
    const next = typeof patchOrUpdater === 'function' ? patchOrUpdater(base) : { ...base, ...patchOrUpdater };
    if (onFiltersChange) {
      onFiltersChange(next);
    } else {
      setLocalFilters(next);
    }
  };

  const [openMenuChatId, setOpenMenuChatId] = useState(null);
  const listScrollRef = useRef(null);

  useEffect(() => {
    if (!openMenuChatId) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpenMenuChatId(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openMenuChatId]);

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [filter, focusNoTrip, focusNoDate, focusSoon, focusPast, agentFilter, searchQuery]);

  const handleListScroll = (e) => {
    if (!hasMore || loadingMore || !onLoadMore) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 220) {
      onLoadMore();
    }
  };

  const agentOptions = Array.from(
    new Set(
      [
        ...(Array.isArray(teamUsers) ? teamUsers.map((u) => String(u?.name || '').trim()) : []),
        ...chats.map((c) => String(c?.lead_assigned_to || c?.assigned_to || '').trim()),
      ].filter(Boolean)
    )
  );

  // True when the search query looks like a phone number (≥8 digits)
  const isPhoneSearch = /^[\d\s+()-]{8,}$/.test(searchQuery.trim());

  const active = FILTERS.find((f) => f.key === filter) || FILTERS[0];
  const counts = serverCounts
    ? Object.fromEntries(FILTERS.map((f) => [f.key, Number(serverCounts[f.key] ?? 0)]))
    : Object.fromEntries(FILTERS.map((f) => [f.key, chats.filter((c) => f.match(c, currentUserName)).length]));
  const noTripCount = serverCounts ? Number(serverCounts.noTrip ?? 0) : chats.filter((c) => isOpenStage(c) && !chatTripOf(c)).length;
  const noDateCount = serverCounts ? Number(serverCounts.noDate ?? 0) : chats.filter((c) => isOpenStage(c) && !chatDepartureIsoOf(c)).length;
  const soonCount = serverCounts ? Number(serverCounts.soon ?? 0) : chats.filter((c) => isSoonDeparture(c)).length;
  const pastCount = serverCounts ? Number(serverCounts.past ?? 0) : chats.filter((c) => isPastDeparture(c)).length;

  let filteredChats = chats.filter((c) => {
    if (!active.match(c, currentUserName)) return false;
    if (agentFilter) {
      const owner = String(c.lead_assigned_to || c.assigned_to || '').trim();
      if (agentFilter === '__unassigned__') {
        if (owner || c.is_non_lead) return false;
      } else if (owner !== agentFilter) {
        return false;
      }
    }
    if (focusSoon && !isSoonDeparture(c)) return false;
    if (focusPast && !isPastDeparture(c)) return false;
    if (focusNoTrip && focusNoDate) {
      return isOpenStage(c) && (!chatTripOf(c) || !chatDepartureIsoOf(c));
    }
    if (focusNoTrip) return isOpenStage(c) && !chatTripOf(c);
    if (focusNoDate) return isOpenStage(c) && !chatDepartureIsoOf(c);
    return true;
  });

  if (focusSoon || focusPast) {
    filteredChats = [...filteredChats].sort((a, b) =>
      chatDepartureIsoOf(a).localeCompare(chatDepartureIsoOf(b))
    );
  }

  const hasAnyFocus = focusNoTrip || focusNoDate || focusSoon || focusPast || Boolean(agentFilter);
  const clearAllFilters = () => {
    updateFilters({
      filter: 'all',
      focusNoTrip: false,
      focusNoDate: false,
      focusSoon: false,
      focusPast: false,
      agentFilter: '',
    });
  };

  return (
    <div className="w-full md:w-80 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col shrink-0 h-full">
      {/* Search + queues */}
      <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="search"
            placeholder="Search name, phone or message…"
            aria-label="Search chats"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-slate-800 dark:text-slate-200"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5" role="tablist" aria-label="Chat filters">
          {FILTERS.map((f) => {
            const isActive = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  updateFilters((prev) => ({
                    ...prev,
                    filter: f.key,
                    agentFilter: f.key === 'mine' || f.key === 'unassigned' ? '' : prev.agentFilter,
                  }));
                }}
                title={`${f.label} (${counts[f.key]})`}
                className={`shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>{f.label}</span>
                <span className={`text-[10px] font-bold ${isActive ? 'opacity-80' : counts[f.key] && f.key !== 'all' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                  {counts[f.key]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Peak-season focus pills (combinable Agent / No Trip / No Date + 7-day departures) */}
        <div className="flex items-center gap-1 flex-wrap">
          {isAdmin && (
            <select
              aria-label="Filter chats by assigned agent"
              value={agentFilter}
              onChange={(e) => {
                const v = e.target.value;
                updateFilters((prev) => ({
                  ...prev,
                  agentFilter: v,
                  filter: v && (prev.filter === 'mine' || prev.filter === 'unassigned') ? 'all' : prev.filter,
                }));
              }}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border outline-none cursor-pointer max-w-[116px] truncate transition ${
                agentFilter
                  ? 'bg-slate-900 border-slate-900 text-white dark:bg-slate-100 dark:border-slate-100 dark:text-slate-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              <option value="" className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100">Agent: All</option>
              <option value="__unassigned__" className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100">Unassigned</option>
              {agentOptions.map((name) => (
                <option key={name} value={name} className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100">
                  {name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => updateFilters((prev) => ({ ...prev, focusNoTrip: !prev.focusNoTrip }))}
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition cursor-pointer ${
              focusNoTrip
                ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            No Trip · {noTripCount}
          </button>
          <button
            type="button"
            onClick={() => updateFilters((prev) => ({ ...prev, focusNoDate: !prev.focusNoDate }))}
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition cursor-pointer ${
              focusNoDate
                ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            No Date · {noDateCount}
          </button>
          <button
            type="button"
            onClick={() => updateFilters((prev) => ({ ...prev, focusPast: false, focusSoon: !prev.focusSoon }))}
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition cursor-pointer ${
              focusSoon
                ? 'bg-emerald-100 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-700 dark:text-emerald-300'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            Soon (7d) · {soonCount}
          </button>
          <button
            type="button"
            onClick={() => updateFilters((prev) => ({ ...prev, focusSoon: false, focusPast: !prev.focusPast }))}
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition cursor-pointer ${
              focusPast
                ? 'bg-rose-100 border-rose-300 text-rose-800 dark:bg-rose-950/50 dark:border-rose-700 dark:text-rose-300'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            Past Date · {pastCount}
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div
        ref={listScrollRef}
        onScroll={handleListScroll}
        className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60"
      >
        {loadingList && filteredChats.length === 0 ? (
          <div className="text-center py-10 px-4 text-xs text-slate-400">
            Loading conversations…
          </div>
        ) : filteredChats.length === 0 ? (
          <div className="text-center py-12 px-4 text-slate-400">
            <MessageSquare className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-700" />
            <p className="text-xs font-medium">
              {filter === 'all' && !hasAnyFocus ? 'No conversations found.' : 'No matching conversations right now.'}
            </p>
            {filter !== 'all' || hasAnyFocus ? (
              <button type="button" onClick={clearAllFilters} className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">
                Show all chats
              </button>
            ) : isPhoneSearch && (sessionStatus === 'connected' || cloudApiConfigured) ? (
              <button
                type="button"
                onClick={() => onStartNewChat(searchQuery.trim())}
                className="mt-3 flex items-center gap-1.5 mx-auto px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow transition-colors cursor-pointer"
              >
                <PlusCircle size={13} />
                Start New Chat with {searchQuery.trim()}
              </button>
            ) : (
              <p className="text-[11px] mt-1 text-slate-500">
                New WhatsApp messages appear here automatically.
              </p>
            )}
          </div>
        ) : (
          filteredChats.map((chat) => {
            const isSelected = selectedChat?.id === chat.id;
            const isIg = chat.phone?.startsWith('IG_') || chat.chat_id?.startsWith('IG_');
            const igHandle = isIg ? chat.phone.replace('IG_', '') : '';
            const due = dueState(chat.lead_next_follow_up_date);
            const stage = chat.lead_stage;

            return (
              <div
                key={chat.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectChat(chat.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectChat(chat.id);
                  }
                }}
                aria-current={isSelected ? 'true' : undefined}
                className={`group relative w-full text-left p-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                  isSelected
                    ? isIg
                      ? 'bg-pink-50/70 dark:bg-pink-950/30 border-l-4 border-pink-500'
                      : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-l-4 border-emerald-500'
                    : chat.is_pinned
                      ? 'bg-slate-50/70 dark:bg-slate-800/30 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 border-l-4 border-amber-400/70'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-l-4 border-transparent'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                    isIg
                      ? 'bg-gradient-to-tr from-pink-500 to-rose-600 text-white shadow-xs'
                      : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {(() => {
                    const displayName = resolveChatDisplayName(chat);
                    return isIg ? (
                      <Instagram className="w-4 h-4 text-white" />
                    ) : displayName ? (
                      displayName.charAt(0).toUpperCase()
                    ) : (
                      <User className="w-4 h-4" />
                    );
                  })()}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className={`flex-1 min-w-0 text-xs truncate ${chat.unread_count > 0 ? 'font-bold' : 'font-semibold'} text-slate-900 dark:text-white flex items-center gap-1`}>
                      <span className="truncate">
                        {(() => {
                          const displayName = resolveChatDisplayName(chat);
                          return isIg ? (displayName || `@${igHandle}`) : (displayName || `+${chat.phone}`);
                        })()}
                      </span>
                    </h4>
                    <div className="flex items-center gap-1 shrink-0">
                      {isAdmin && (() => {
                        const ownerName = String(chat.lead_assigned_to || chat.assigned_to || '').trim();
                        if (ownerName) {
                          const shortOwner = ownerName.split(/\s+/)[0];
                          const hasPendingTransfer = Boolean(chat.pending_transfer_id);
                          return (
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium max-w-[82px] ${
                                hasPendingTransfer
                                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                              title={
                                hasPendingTransfer
                                  ? `Assigned to ${ownerName} · Transfer pending → ${chat.pending_transfer_to_name || 'Open Pool'}`
                                  : `Assigned to ${ownerName}`
                              }
                            >
                              <User className="w-2.5 h-2.5 shrink-0 opacity-70" />
                              <span className="truncate">{shortOwner}</span>
                              {hasPendingTransfer && <span className="shrink-0">&#9203;</span>}
                            </span>
                          );
                        }
                        if (!chat.is_non_lead) {
                          return (
                            <span
                              className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[9.5px] font-semibold"
                              title="Unassigned chat/lead"
                            >
                              Unassigned
                            </span>
                          );
                        }
                        return null;
                      })()}
                      {chat.is_pinned && (
                        <Pin className="w-3 h-3 text-slate-400 rotate-45 shrink-0" title="Pinned chat" />
                      )}
                      <span className={`text-[10px] shrink-0 ${chat.unread_count > 0 ? 'text-[#25D366] font-bold' : 'text-slate-400'}`}>
                        {formatDate(chat.last_message_timestamp)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 mt-0.5">
                    {typingChats && typingChats[chat.id] ? (
                      <p className="flex-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 animate-pulse">
                        <Bot size={13} className="shrink-0" />
                        <span>AI is typing…</span>
                      </p>
                    ) : customerTypingChats && customerTypingChats[chat.id] ? (
                      <p className="flex-1 text-[11px] font-semibold italic text-[#128C7E] dark:text-[#25D366] truncate animate-pulse">
                        {customerTypingChats[chat.id] === 'recording' ? 'recording audio…' : 'typing…'}
                      </p>
                    ) : chatDrafts && chatDrafts[String(chat.id)] ? (
                      <p className="flex-1 text-[11px] truncate text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">Draft: </span>
                        <span>{chatDrafts[String(chat.id)]}</span>
                      </p>
                    ) : (
                      <p className={`flex-1 text-[11px] truncate ${chat.unread_count > 0 ? 'text-slate-800 dark:text-slate-200 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                        {chat.last_message || 'Message'}
                      </p>
                    )}
                    {chat.needs_human && (
                      <span className="shrink-0 flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 text-[10px] font-bold" title="AI escalated this chat - it needs a person">
                        <AlertCircle className="w-3 h-3" /> You
                      </span>
                    )}
                    {chat.unread_count > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#25D366] text-white text-[10px] font-bold flex items-center justify-center shrink-0 shadow-2xs">
                        {chat.unread_count}
                      </span>
                    )}
                    {(onTogglePinChat || onToggleUnreadChat) && (
                      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setOpenMenuChatId((cur) => (cur === chat.id ? null : chat.id))}
                          aria-label="Chat actions"
                          className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 opacity-75 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                        {openMenuChatId === chat.id && (
                          <>
                            <div className="fixed inset-0 z-20" onClick={() => setOpenMenuChatId(null)} />
                            <div className="absolute right-0 top-full mt-1 z-30 w-40 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-lg py-1 text-xs">
                              {onTogglePinChat && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuChatId(null);
                                    onTogglePinChat(chat);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
                                >
                                  {chat.is_pinned ? <PinOff className="w-3.5 h-3.5 text-slate-400" /> : <Pin className="w-3.5 h-3.5 text-amber-500" />}
                                  <span>{chat.is_pinned ? 'Unpin chat' : 'Pin chat to top'}</span>
                                </button>
                              )}
                              {onToggleUnreadChat && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuChatId(null);
                                    onToggleUnreadChat(chat);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
                                >
                                  {chat.unread_count > 0 ? <MailCheck className="w-3.5 h-3.5 text-emerald-600" /> : <Mail className="w-3.5 h-3.5 text-emerald-600" />}
                                  <span>{chat.unread_count > 0 ? 'Mark as read' : 'Mark as unread'}</span>
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Clean high-signal CRM context row */}
                  {(() => {
                    const trip = chatTripOf(chat);
                    const depIso = chatDepartureIsoOf(chat);
                    const depLabel = depIso ? formatDate(depIso) : '';
                    const isSoon = isSoonDeparture(chat);
                    const hasContext = Boolean(stage || trip || depLabel || isIg || due === 'overdue' || due === 'today');
                    if (!hasContext) return null;
                    return (
                      <div className="flex items-center gap-1.5 mt-1.5 min-w-0 overflow-hidden">
                        {isIg && (
                          <span className="shrink-0 px-1.5 py-0.5 text-[9px] font-extrabold rounded bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 flex items-center gap-0.5">
                            <Instagram size={9} /> IG
                          </span>
                        )}
                        {stage && (
                          <span className={`shrink-0 px-1.5 py-0.5 text-[9px] font-bold rounded border ${STAGE_STYLES[stage] || STAGE_STYLES.New}`}>
                            {stage}
                          </span>
                        )}
                        {(trip || depLabel) && (
                          <span
                            className={`flex items-center gap-1 min-w-0 text-[10px] font-medium px-1.5 py-0.5 rounded ${
                              isSoon
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 font-semibold'
                                : 'text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-800/80'
                            }`}
                            title={[trip, depLabel].filter(Boolean).join(' · ')}
                          >
                            {trip && <span className="truncate min-w-0">{trip}</span>}
                            {depLabel && (
                              <span className="shrink-0 font-semibold whitespace-nowrap">
                                {trip ? `· ${depLabel}` : depLabel}
                              </span>
                            )}
                          </span>
                        )}
                        {(due === 'overdue' || due === 'today') && (
                          <span
                            className={`shrink-0 px-1.5 py-0.5 text-[9px] font-bold rounded flex items-center gap-0.5 ml-auto ${
                              due === 'overdue'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                            }`}
                          >
                            <Clock size={9} /> {due === 'overdue' ? 'Overdue' : 'Due'}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })
        )}

        {hasMore && onLoadMore && (
          <div className="p-2.5 text-center bg-slate-50/70 dark:bg-slate-800/30">
            <button
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
              className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition disabled:opacity-50 cursor-pointer"
            >
              {loadingMore ? 'Loading chats…' : 'Load more chats'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
