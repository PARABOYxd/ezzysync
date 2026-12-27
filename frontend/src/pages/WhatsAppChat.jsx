import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams, useLocation, useNavigate, Link } from 'react-router-dom';
import { Bot, QrCode } from 'lucide-react';
import { whatsappWebService } from '../services/whatsappWebService';
import * as settingsService from '../services/settingsService';
import * as quotationService from '../services/quotationService';
import * as bookingService from '../services/bookingService';
import * as leadService from '../services/leadService';
import { useToast } from '../hooks/useToast.jsx';
import { usePlanStatus } from '../hooks/usePlanStatus.js';
import { useAuth } from '../hooks/useAuth.jsx';
import WhatsAppQRModal from '../components/whatsapp/WhatsAppQRModal.jsx';
import AttachmentPreviewModal from '../components/whatsapp/AttachmentPreviewModal.jsx';
import ForwardMessagesModal from '../components/whatsapp/ForwardMessagesModal.jsx';
import { mediaTypeOf, mediaNameOf, resolveChatDisplayName } from '../utils/whatsappMessageFormatters';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import ChatListPanel from '../components/whatsapp/ChatListPanel.jsx';
import ChatThread from '../components/whatsapp/ChatThread.jsx';
import CustomerWorkspace from '../components/whatsapp/workspace/CustomerWorkspace.jsx';
import LeadQuickControls from '../components/whatsapp/workspace/LeadQuickControls.jsx';
import { buildReminderText, phoneKey } from '../components/whatsapp/workspace/helpers';
import ItineraryShareModal from '../components/whatsapp/ItineraryShareModal.jsx';
import StartChatModal from '../components/whatsapp/StartChatModal.jsx';
import ConvertLeadDrawer from '../components/lead/ConvertLeadDrawer.jsx';
import LeadTransferModal from '../components/lead/LeadTransferModal.jsx';
import QuotationFormModal from '../components/quotation/QuotationFormModal.jsx';
import { getUsers } from '../services/userService';
import { mergeLatestPage, prependOlderPage, threadKey } from '../utils/chatThreadMerge';
import { useTenantWebSocket } from '../hooks/useTenantWebSocket.js';
import { useMobileViewport } from '../hooks/useMobileViewport.js';

// Messages per page. Polls fetch only this newest page; older ones load on demand.
const PAGE_SIZE = 50;
// Chats per inbox page; scrolling/Load More appends subsequent offsets beyond 100/200+.
const CHAT_PAGE_SIZE = 100;
const DEFAULT_CHAT_FILTERS = {
  filter: 'all',
  focusNoTrip: false,
  focusNoDate: false,
  focusSoon: false,
  focusPast: false,
  agentFilter: '',
};
const buildChatFilterKey = (search = '', f = DEFAULT_CHAT_FILTERS) =>
  `${search || ''}||${f.filter || 'all'}||${Boolean(f.focusNoTrip)}||${Boolean(f.focusNoDate)}||${Boolean(f.focusSoon)}||${Boolean(f.focusPast)}||${f.agentFilter || ''}`;
// Realtime WebSocket events handle instant messages, delivery ticks, and typing;
// polling serves purely as a lightweight background sync fallback.
const POLL_MS = 10000;
const STATUS_EVERY_TICKS = 2; // 20s
const OVERVIEW_EVERY_TICKS = 6; // 60s

// WhatsApp itself caps a multi-attachment send; the backend enforces the same
// number, this is only so the UI can stop the agent before the upload.
const MAX_ATTACHMENTS = 8;

// Matches multer's per-file limit on the server. Checked here too so an
// oversized file is rejected before it is uploaded, rather than after.
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

/** Why handing a chat to the AI did not produce a reply straight away. */
const CATCH_UP_MESSAGE = {
  autopilot_off: 'This chat is set to AI, but Autopilot is OFF, so AI will not reply. Turn it on in Settings → AI Control.',
  customer_not_waiting: 'AI is on for this chat. It will reply the next time the customer writes.',
  no_messages: 'AI is on for this chat. It will reply once the customer writes.',
  needs_human: 'AI read the conversation and decided this one needs you - it has handed it back.',
  not_connected: 'AI is on, but WhatsApp is not connected right now, so it could not reply.',
  already_replying: 'AI is already writing a reply on this chat.',
  in_progress: 'AI is on for this chat and is writing a reply now. It will appear here in a moment.',
  no_reply: 'AI is on, but it had nothing to add to the last message.',
  default: 'AI is on for this chat, but it could not send a reply just now.',
};

export default function WhatsAppChat() {
  const toast = useToast();
  // Needed to tell this agent's own messages apart from a colleague's.
  const { user } = useAuth();
  const { aiControl } = usePlanStatus();
  const autopilotOn = aiControl?.autopilotActive === true;
  // Settings is an admin page, so a member sees the status without the link.
  const canOpenSettings = (user?.role || 'ADMIN') === 'ADMIN';
  const MasterAiTag = canOpenSettings ? Link : 'div';
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const phoneParam = searchParams.get('phone');
  const openItineraryParam = searchParams.get('openItinerary');
  const [returnTarget, setReturnTarget] = useState(() =>
    location.state?.returnTo
      ? { to: location.state.returnTo, label: location.state.returnLabel || 'Back' }
      : null
  );

  useEffect(() => {
    if (location.state?.returnTo) {
      setReturnTarget({
        to: location.state.returnTo,
        label: location.state.returnLabel || 'Back',
      });
    }
  }, [location.state]);

  const [session, setSession] = useState({
    status: 'disconnected',
    phoneNumber: '',
    aiAutopilotEnabled: false,
    // Only a live socket can deliver. The stored status alone used to show
    // "Connected" while every send failed.
    canSend: false,
  });
  // "Start New Chat" used to require a live QR socket (session.status ===
  // 'connected'), even for a tenant that only ever configured Cloud API and
  // has no QR session at all - the button simply never appeared for them,
  // with nothing on screen explaining why. Cloud API needs no socket, just
  const [overview, setOverview] = useState(null);
  const [cloudApiConfigured, setCloudApiConfigured] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);

  const refreshOverview = () => {
    whatsappWebService.getConnectionOverview()
      .then((o) => {
        setOverview(o);
        setCloudReady(Boolean(o?.cloud?.healthy));
      })
      .catch(() => setCloudReady(false));
  };

  useEffect(() => {
    settingsService.getSettings()
      .then((s) => setCloudApiConfigured(!!s.whatsappPhoneNumberId))
      .catch(() => {});
    refreshOverview();
  }, []);
  const [chats, setChats] = useState([]);
  const chatsRef = useRef([]);
  const [chatCounts, setChatCounts] = useState(null);
  const [hasMoreChats, setHasMoreChats] = useState(false);
  const hasMoreChatsRef = useRef(false);
  const [loadingMoreChats, setLoadingMoreChats] = useState(false);
  const loadingMoreRef = useRef(false);
  const [loadingChatList, setLoadingChatList] = useState(false);
  const [chatFilters, setChatFilters] = useState(DEFAULT_CHAT_FILTERS);
  const chatFiltersRef = useRef(DEFAULT_CHAT_FILTERS);
  const searchDebounceRef = useRef(null);
  const [selectedChat, setSelectedChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const chatMessagesCacheRef = useRef({}); // { [chatId]: { chat, window, messages, hasMore } }
  const latestChatReqRef = useRef(null);
  const [inputText, setInputTextState] = useState('');
  const [chatDrafts, setChatDrafts] = useState({}); // { [draftKey]: string }
  const chatDraftsRef = useRef({});
  const activeDraftKeyRef = useRef(null);
  const activePhoneRef = useRef(null);
  const inputTextRef = useRef('');

  const setInputText = (nextOrUpdater) => {
    const nextValue = typeof nextOrUpdater === 'function' ? nextOrUpdater(inputTextRef.current) : nextOrUpdater;
    const str = String(nextValue ?? '');
    inputTextRef.current = str;
    setInputTextState(str);
    const key = activeDraftKeyRef.current;
    if (key) {
      if (str.trim()) {
        chatDraftsRef.current[key] = str;
      } else {
        delete chatDraftsRef.current[key];
      }
      setChatDrafts((prev) => {
        const had = prev[key] || '';
        const next = str.trim() ? str : '';
        if (had === next) return prev;
        const copy = { ...prev };
        if (next) copy[key] = next;
        else delete copy[key];
        return copy;
      });
    }
  };

  const [replyingTo, setReplyingTo] = useState(null);
  const [forwardTargets, setForwardTargets] = useState([]);
  const [searchQuery, setSearchQueryState] = useState('');
  // The 10-second refresh and the socket handler outlive the render they were
  // made in, so they read the search from here. Reading the state gave them the
  // empty search the page opened with, and the list jumped back to all chats.
  const searchQueryRef = useRef('');
  const chatListReqRef = useRef({ sent: 0, shown: 0 });
  const setSearchQuery = (value) => {
    searchQueryRef.current = value;
    setSearchQueryState(value);
  };

  const activeDraftKey = selectedChat?.id
    ? String(selectedChat.id)
    : selectedChat?.phone
      ? `phone:${selectedChat.phone}`
      : null;

  useEffect(() => {
    const prevKey = activeDraftKeyRef.current;
    const prevPhone = activePhoneRef.current;
    const nextPhone = selectedChat?.phone || null;

    if (activeDraftKey !== prevKey) {
      activeDraftKeyRef.current = activeDraftKey;
      activePhoneRef.current = nextPhone;

      const savedDraft = activeDraftKey ? (chatDraftsRef.current[activeDraftKey] || '') : '';
      inputTextRef.current = savedDraft;
      setInputTextState(savedDraft);
      setReplyingTo(null);
      if (prevPhone && nextPhone && prevPhone !== nextPhone) {
        clearAttachment();
      } else if (!nextPhone && prevPhone) {
        clearAttachment();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDraftKey, selectedChat?.phone]);
  const [sending, setSending] = useState(false);
  // File and its preview URL live together. They used to be two separate
  // states kept in step by an effect, which meant that for one render after
  // adding or removing a file the arrays were different lengths - the preview
  // showed the wrong file, and a revoked URL could still be on screen.
  const [attachments, setAttachments] = useState([]); // [{ id, file, url }]
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  // What WhatsApp will accept in the open chat right now. Null for QR-linked
  // numbers, which have no 24-hour rule - see whatsappWindowService.
  const [chatWindow, setChatWindow] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [sendingTemplateId, setSendingTemplateId] = useState(null);
  const [itineraryModalOpen, setItineraryModalOpen] = useState(false);
  const [itineraryTab, setItineraryTab] = useState('catalog'); // 'catalog' | 'custom'
  const [catalogQuotations, setCatalogQuotations] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [sendingQuotationId, setSendingQuotationId] = useState(null);
  const [sendingActionType, setSendingActionType] = useState(null); // 'link' | 'pdf'
  const [itineraryForm, setItineraryForm] = useState({ tripName: '', itineraryText: '' });
  const [sendingItinerary, setSendingItinerary] = useState(false);
  const [togglingAi, setTogglingAi] = useState(false);
  const [quickReplies, setQuickReplies] = useState([]);
  const [viewingMedia, setViewingMedia] = useState(null); // a message already in the thread
  const [attachmentPreviewOpen, setAttachmentPreviewOpen] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  // null = this agent cannot list the team (the owner picker becomes read-only).
  const [teamUsers, setTeamUsers] = useState(null);
  // Snapshot taken when "New quote" is clicked. The form resets whenever this
  // object changes, and the page re-renders on every poll - so it must not be
  // rebuilt from selectedChat on each render, or typing would be wiped.
  const [newQuotePrefill, setNewQuotePrefill] = useState(null);
  // Bumped after a change the Trip tab should re-read (a new quote).
  const [workspaceRefresh, setWorkspaceRefresh] = useState(0);
  const [startChatModal, setStartChatModal] = useState(false);
  const [startChatPhone, setStartChatPhone] = useState('');
  const [startChatMsg, setStartChatMsg] = useState('');
  const [startingChat, setStartingChat] = useState(false);
  const [sendingVoucherType, setSendingVoucherType] = useState(null);
  const [sendingReminderType, setSendingReminderType] = useState(null);
  const [convertLeadOpen, setConvertLeadOpen] = useState(false);
  const [transferLeadTarget, setTransferLeadTarget] = useState(null);
  const [leadToConvert, setLeadToConvert] = useState(null);
  const [loadingLeadToConvert, setLoadingLeadToConvert] = useState(false);
  const [creatingLead, setCreatingLead] = useState(false);
  const [mobileView, setMobileView] = useState('list'); // 'list' | 'chat' | 'info'
  const [workspaceTab, setWorkspaceTab] = useState('lead');
  const [wideDetailsOpen, setWideDetailsOpen] = useState(true);
  const [compactDrawerOpen, setCompactDrawerOpen] = useState(false);
  const [isWideScreen, setIsWideScreen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1280 : true));
  const [isMobileScreen, setIsMobileScreen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 768 : false));
  const [typingChats, setTypingChats] = useState({}); // { [chatId]: boolean }
  const [customerTypingChats, setCustomerTypingChats] = useState({}); // { [chatId]: 'composing' | 'recording' }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingChat, setDeletingChat] = useState(false);
  const [notALeadTarget, setNotALeadTarget] = useState(null);
  const [markingNotALead, setMarkingNotALead] = useState(false);
  const viewportBox = useMobileViewport();

  const isSelectedIg = selectedChat?.phone?.startsWith('IG_') || selectedChat?.chat_id?.startsWith('IG_');
  const selectedIgHandle = isSelectedIg ? selectedChat?.phone?.replace('IG_', '') : '';

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectedChatRef = useRef(selectedChat);
  const messagesRef = useRef(messages);
  const customerTypingTimersRef = useRef({});

  useEffect(() => {
    const syncBreakpoints = () => {
      setIsWideScreen(window.innerWidth >= 1280);
      setIsMobileScreen(window.innerWidth < 768);
    };
    syncBreakpoints();
    window.addEventListener('resize', syncBreakpoints);
    return () => {
      window.removeEventListener('resize', syncBreakpoints);
      Object.values(customerTypingTimersRef.current).forEach((t) => clearTimeout(t));
      customerTypingTimersRef.current = {};
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);

  const isInfoOpen = isMobileScreen
    ? mobileView === 'info'
    : isWideScreen
      ? wideDetailsOpen
      : compactDrawerOpen;

  const toggleInfoPanel = () => {
    if (isMobileScreen) {
      setMobileView((v) => (v === 'info' ? 'chat' : 'info'));
    } else if (isWideScreen) {
      setWideDetailsOpen((v) => !v);
    } else {
      setCompactDrawerOpen((v) => !v);
    }
  };

  const closeInfoPanel = () => {
    if (isMobileScreen) {
      setMobileView('chat');
    } else if (isWideScreen) {
      setWideDetailsOpen(false);
    } else {
      setCompactDrawerOpen(false);
    }
  };

  useEffect(() => {
    selectedChatRef.current = selectedChat;
  }, [selectedChat]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useTenantWebSocket((msg) => {
    if (msg?.type === 'WHATSAPP_AI_TYPING') {
      setTypingChats((prev) => ({
        ...prev,
        [msg.chatId]: Boolean(msg.typing),
      }));

      if (msg.typing && selectedChatRef.current?.id === msg.chatId) {
        setTimeout(scrollToBottom, 60);
      }
    } else if (msg?.type === 'WHATSAPP_CUSTOMER_TYPING') {
      const eventChatId = msg.chatId;
      if (!eventChatId) return;
      if (customerTypingTimersRef.current[eventChatId]) {
        clearTimeout(customerTypingTimersRef.current[eventChatId]);
        delete customerTypingTimersRef.current[eventChatId];
      }
      if (msg.presence === 'composing' || msg.presence === 'recording') {
        setCustomerTypingChats((prev) => ({ ...prev, [eventChatId]: msg.presence }));
        customerTypingTimersRef.current[eventChatId] = setTimeout(() => {
          setCustomerTypingChats((prev) => {
            if (!prev[eventChatId]) return prev;
            const next = { ...prev };
            delete next[eventChatId];
            return next;
          });
          delete customerTypingTimersRef.current[eventChatId];
        }, 8000);
      } else {
        setCustomerTypingChats((prev) => {
          if (!prev[eventChatId]) return prev;
          const next = { ...prev };
          delete next[eventChatId];
          return next;
        });
      }
    } else if (msg?.type === 'WHATSAPP_MESSAGE_STATUS') {
      if (msg.messageId && msg.status) {
        setMessages((prev) =>
          prev.map((m) => (m.message_id === msg.messageId ? { ...m, status: msg.status } : m))
        );
      }
    } else if (msg?.type === 'WHATSAPP_MESSAGE_EDITED') {
      setMessages((prev) =>
        prev.map((m) =>
          (msg.id && m.id === msg.id) || (msg.messageId && m.message_id === msg.messageId)
            ? {
                ...m,
                message_text: msg.messageText ?? m.message_text,
                edited_at: msg.editedAt || new Date().toISOString(),
              }
            : m
        )
      );
      loadChats();
    } else if (msg?.type === 'WHATSAPP_MESSAGE_DELETED') {
      setMessages((prev) =>
        prev.map((m) =>
          (msg.id && m.id === msg.id) || (msg.messageId && m.message_id === msg.messageId)
            ? {
                ...m,
                deleted_at: msg.deletedAt || new Date().toISOString(),
                message_text: '',
                media_url: null,
                media_filename: null,
              }
            : m
        )
      );
      loadChats();
    } else if (msg?.type === 'WHATSAPP_MESSAGE_RECEIVED') {
      const eventChatId = msg.chatId || msg.chat?.id;
      if (eventChatId && msg.message?.direction !== 'out' && msg.message?.direction !== 'internal') {
        if (customerTypingTimersRef.current[eventChatId]) {
          clearTimeout(customerTypingTimersRef.current[eventChatId]);
          delete customerTypingTimersRef.current[eventChatId];
        }
        setCustomerTypingChats((prev) => {
          if (!prev[eventChatId]) return prev;
          const next = { ...prev };
          delete next[eventChatId];
          return next;
        });
      }
      if (msg.message?.direction !== 'internal') {
        loadChats();
      }
      if (selectedChatRef.current?.id && eventChatId && String(selectedChatRef.current.id) === String(eventChatId)) {
        if (msg.message?.id && (!msg.message.media_url || /^https?:\/\//i.test(msg.message.media_url))) {
          setMessages((prev) => mergeLatestPage(prev, [msg.message]));
          setTimeout(scrollToBottom, 50);
        }
        whatsappWebService.getChatMessages(eventChatId, { limit: PAGE_SIZE }).then((data) => {
          if (data?.messages && String(selectedChatRef.current?.id) === String(eventChatId)) {
            setMessages((prev) => mergeLatestPage(prev, data.messages));
            if (data.chat) setSelectedChat(data.chat);
          }
        }).catch(() => {});
      } else if (!selectedChatRef.current?.id && selectedChatRef.current?.phone) {
        refreshChatContext();
      }
    } else if (
      msg?.type === 'WHATSAPP_CHAT_ASSIGNED' ||
      msg?.type === 'WHATSAPP_CHATS_UPDATED' ||
      msg?.type === 'LEAD_CREATED' ||
      msg?.type === 'LEAD_UPDATED'
    ) {
      loadChats();
      const eventChatId = msg.chatId || msg.chat?.id;
      const matchesOpenChat =
        (selectedChatRef.current?.id && eventChatId && String(selectedChatRef.current.id) === String(eventChatId)) ||
        (msg.leadId &&
          (selectedChatRef.current?.lead_uuid === msg.leadId || selectedChatRef.current?.formatted_lead_id === msg.leadCode));
      if (matchesOpenChat) {
        refreshChatContext();
      }
      if (
        msg?.type === 'WHATSAPP_CHAT_ASSIGNED' &&
        msg?.assignedTo &&
        user?.name &&
        msg.assignedTo.trim().toLowerCase() === user.name.trim().toLowerCase()
      ) {
        toast.info(`A WhatsApp chat (${msg.customerName || 'Customer'}) was assigned to you.`);
      }
    }
  });

  const loadStatus = async () => {
    try {
      const data = await whatsappWebService.getStatus();
      setSession(data);
    } catch {
      // ignore - the poller will retry
    }
  };

  const applyChatsState = (updaterOrList) => {
    setChats((prev) => {
      const next = typeof updaterOrList === 'function' ? updaterOrList(prev) : updaterOrList;
      chatsRef.current = next;
      return next;
    });
  };

  const applyHasMore = (flag) => {
    const boolFlag = Boolean(flag);
    hasMoreChatsRef.current = boolFlag;
    setHasMoreChats(boolFlag);
  };

  const loadChats = async ({ replace = false, searchOverride, filtersOverride } = {}) => {
    const search = searchOverride !== undefined ? searchOverride : searchQueryRef.current;
    const filters = filtersOverride || chatFiltersRef.current;
    const reqKey = buildChatFilterKey(search, filters);
    const reqNo = ++chatListReqRef.current.sent;
    if (replace) setLoadingChatList(true);
    try {
      const data = await whatsappWebService.listChats({
        search,
        ...filters,
        limit: CHAT_PAGE_SIZE,
        offset: 0,
        includeCounts: true,
      });
      // A slower answer for an older search/filter/refresh must not replace this one.
      const activeKey = buildChatFilterKey(searchQueryRef.current, chatFiltersRef.current);
      if (reqKey !== activeKey || reqNo < chatListReqRef.current.shown) return;
      chatListReqRef.current.shown = reqNo;
      if (data.counts) setChatCounts(data.counts);

      const incoming = data.chats || [];
      const incomingHasMore = Boolean(data.hasMore);
      if (replace || !incomingHasMore || chatsRef.current.length <= CHAT_PAGE_SIZE) {
        applyChatsState(incoming);
        applyHasMore(incomingHasMore);
      } else {
        // Keep scrolled chats beyond the first page intact while refreshing page 1 + counts.
        applyChatsState((prev) => {
          const headIds = new Set(incoming.map((c) => c.id));
          return [...incoming, ...prev.filter((c) => !headIds.has(c.id))];
        });
      }
    } catch {
      // ignore - the poller will retry
    } finally {
      if (replace) setLoadingChatList(false);
    }
  };

  const handleLoadMoreChats = async () => {
    if (loadingMoreRef.current || !hasMoreChatsRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMoreChats(true);
    const search = searchQueryRef.current;
    const filters = chatFiltersRef.current;
    const startKey = buildChatFilterKey(search, filters);
    const offset = chatsRef.current.length;
    try {
      const data = await whatsappWebService.listChats({
        search,
        ...filters,
        limit: CHAT_PAGE_SIZE,
        offset,
        includeCounts: false,
      });
      const activeKey = buildChatFilterKey(searchQueryRef.current, chatFiltersRef.current);
      if (startKey !== activeKey) return;
      const batch = data.chats || [];
      applyChatsState((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        const appended = batch.filter((c) => !seen.has(c.id));
        return appended.length ? [...prev, ...appended] : prev;
      });
      applyHasMore(Boolean(data.hasMore));
    } catch {
      // ignore - user can scroll/click again
    } finally {
      loadingMoreRef.current = false;
      setLoadingMoreChats(false);
    }
  };

  const handleFiltersChange = (nextFilters) => {
    chatFiltersRef.current = nextFilters;
    setChatFilters(nextFilters);
    applyHasMore(false);
    loadChats({ replace: true, filtersOverride: nextFilters });
  };

  // Fetched the first time a closed window is seen, not on every page load -
  // most agencies are on the QR path and will never need these.
  useEffect(() => {
    if (!chatWindow?.applies || chatWindow.isOpen || templates.length) return;
    whatsappWebService
      .listTemplates()
      .then((d) => setTemplates(d.templates || []))
      .catch(() => {});
  }, [chatWindow, templates.length]);

  const isQrConnected = session.status === 'connected';
  const isCloudConnected = Boolean(overview?.cloud?.healthy || cloudReady);
  const channelType = isCloudConnected && !isQrConnected
    ? 'Cloud API'
    : (isQrConnected ? 'QR Web' : (overview?.cloud?.configured || cloudApiConfigured ? 'Cloud API' : 'QR Web'));
  const isConnected = isQrConnected || isCloudConnected;
  const connectedNumber = isQrConnected
    ? (session.phoneNumber ? `+${session.phoneNumber.replace(/^\+/, '')}` : '')
    : (overview?.cloud?.displayPhoneNumber || overview?.cloud?.number || '');

  const ensureWhatsappConnected = () => {
    if (isConnected) return true;
    toast.error('WhatsApp is disconnected. Connect QR Web or Cloud API before sending.');
    return false;
  };

  const ensureRealChatId = async () => {
    if (selectedChat?.id) return selectedChat.id;
    if (!selectedChat?.phone) return null;
    const res = await whatsappWebService.startChat(selectedChat.phone, '', { createIfMissing: true });
    return res?.chatId || null;
  };

  const applyDraftSelection = (draftChat, windowInfo = null) => {
    // A thread still loading for the previous chat must not take the screen back.
    latestChatReqRef.current = `draft:${draftChat?.phone}`;
    setLoadingThread(false);
    setSelectedChat(draftChat);
    setChatWindow(windowInfo || null);
    setMessages([]);
    setHasMoreMessages(false);
    setMobileView('chat');
  };

  const handleSendTemplate = async (template) => {
    if (sendingTemplateId || !selectedChat) return;
    if (!ensureWhatsappConnected()) return;
    setSendingTemplateId(template.id);
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      await whatsappWebService.sendTemplate(chatId, template.id);
      await loadChatMessages(chatId);
      toast.success('Message sent. The chat re-opens as soon as they reply.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send that message.');
    } finally {
      setSendingTemplateId(null);
    }
  };

  const loadChatMessages = async (chatId, { optimisticSwitch = false } = {}) => {
    latestChatReqRef.current = chatId;
    if (optimisticSwitch) {
      const cached = chatMessagesCacheRef.current[chatId];
      const listChat = chats.find((c) => c.id === chatId);
      if (cached) {
        setSelectedChat(cached.chat || listChat || { id: chatId });
        setChatWindow(cached.window || null);
        setMessages(cached.messages || []);
        setHasMoreMessages(Boolean(cached.hasMore));
        setLoadingThread(false);
      } else {
        if (listChat) setSelectedChat(listChat);
        setChatWindow(null);
        setMessages([]);
        setHasMoreMessages(false);
        setLoadingThread(true);
      }
      applyChatsState((prev) => prev.map((c) => (c.id === chatId ? { ...c, unread_count: 0 } : c)));
      setMobileView('chat');
    }

    try {
      const data = await whatsappWebService.getChatMessages(chatId, { limit: PAGE_SIZE });
      chatMessagesCacheRef.current[chatId] = {
        chat: data.chat,
        window: data.window || null,
        messages: data.messages || [],
        hasMore: Boolean(data.hasMore),
      };
      // Ignore stale responses if the user switched to another chat mid-flight.
      if (latestChatReqRef.current && latestChatReqRef.current !== chatId) return;
      setSelectedChat(data.chat);
      setChatWindow(data.window || null);
      setMessages(data.messages || []);
      setHasMoreMessages(Boolean(data.hasMore));
      setMobileView('chat');
      // Refresh chats to clear unread badge
      loadChats();
    } catch {
      // ignore - the poller will retry
    } finally {
      if (!latestChatReqRef.current || latestChatReqRef.current === chatId) {
        setLoadingThread(false);
        setTimeout(scrollToBottom, 100);
      }
    }
  };

  /** Older page, prepended above what is on screen. */
  const loadEarlierMessages = async () => {
    const chatId = selectedChatRef.current?.id;
    const oldest = messagesRef.current[0];
    if (!chatId || !oldest || loadingEarlier) return;
    setLoadingEarlier(true);
    try {
      const data = await whatsappWebService.getChatMessages(chatId, { limit: PAGE_SIZE, before: oldest.id });
      if (selectedChatRef.current?.id !== chatId) return;
      setMessages((prev) => prependOlderPage(prev, data.messages || []));
      setHasMoreMessages(Boolean(data.hasMore));
    } catch {
      toast.error('Could not load earlier messages.');
    } finally {
      setLoadingEarlier(false);
    }
  };

  /**
   * Re-reads the open chat's CRM context (lead stage, owner, booking totals)
   * after an edit in the side panel, without reloading the thread. One
   * message is the cheapest way to get the context the endpoint returns.
   */
  const refreshChatContext = async () => {
    const current = selectedChatRef.current;
    const chatId = current?.id;
    if (chatId) {
      try {
        const data = await whatsappWebService.getChatMessages(chatId, { limit: 1 });
        if (data?.chat && selectedChatRef.current?.id === chatId) {
          setSelectedChat((prev) => (prev ? { ...prev, ...data.chat } : data.chat));
        }
      } catch {
        // the next poll will catch up
      }
      setWorkspaceRefresh((n) => n + 1);
      loadChats();
      return;
    }

    if (current?.phone) {
      try {
        const res = await whatsappWebService.startChat(current.phone, '');
        if (selectedChatRef.current?.phone !== current.phone) return;
        if (res?.chatId) {
          await loadChatMessages(res.chatId);
        } else if (res?.draftChat) {
          setSelectedChat(res.draftChat);
          setChatWindow(res.window || null);
        }
      } catch {
        // ignore transient refresh failure on draft chat
      }
      setWorkspaceRefresh((n) => n + 1);
    }
  };

  // Auto-open existing chat or transient draft (nothing created in DB until a message is sent)
  useEffect(() => {
    if (!phoneParam) return;
    const cleanPhone = phoneParam.trim();
    if (!cleanPhone) return;

    whatsappWebService
      .startChat(cleanPhone, '')
      .then(async (res) => {
        if (res?.chatId) {
          await loadChats();
          await loadChatMessages(res.chatId);
        } else if (res?.draftChat) {
          applyDraftSelection(res.draftChat, res.window);
        }
        // Lets a "Share Itinerary" link elsewhere in the app (e.g. a booking
        // row) land directly on the modal instead of just the bare chat.
        if (openItineraryParam && (res?.chatId || res?.draftChat)) {
          handleOpenItineraryModal();
        }
        if (res?.chatId || res?.draftChat) {
          setSearchParams({}, { replace: true });
        }
      })
      .catch((err) => {
        toast.error(err.response?.data?.message || 'Could not open chat for this phone number.');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phoneParam]);

  useEffect(() => {
    loadStatus();
    loadChats();
    whatsappWebService
      .listQuickReplies()
      .then((d) => setQuickReplies(d.quickReplies || []))
      .catch(() => {});
    getUsers().then(setTeamUsers).catch(() => setTeamUsers(null));

    let ticks = 0;
    const tick = ({ full = false } = {}) => {
      // A background tab polled every 3 seconds for as long as it stayed
      // open - the bulk of this page's traffic. It catches up on return.
      if (document.hidden) return;
      ticks += 1;
      if (full || ticks % STATUS_EVERY_TICKS === 0) loadStatus();
      if (full || ticks % OVERVIEW_EVERY_TICKS === 0) refreshOverview();
      loadChats();
      const currentChatId = selectedChatRef.current?.id;
      if (currentChatId) {
        whatsappWebService
          .getChatMessages(currentChatId, { limit: PAGE_SIZE })
          .then((data) => {
            // The agent may have opened a different conversation while this
            // request was in flight. Without this check its messages were
            // written into whichever chat is open now, so the thread showed
            // someone else's conversation until the next poll corrected it.
            if (selectedChatRef.current?.id !== currentChatId) return;

            if (data?.chat && data.chat.id === currentChatId) {
              setSelectedChat((prev) => (prev ? { ...prev, ...data.chat } : data.chat));
              setChatWindow(data.window || null);
            }
            // Only the newest page is fetched; older pages the agent loaded stay.
            const merged = mergeLatestPage(messagesRef.current, data?.messages || []);
            if (threadKey(merged) !== threadKey(messagesRef.current)) {
              setMessages(merged);
            }
          })
          .catch(() => {});
      }
    };

    const interval = setInterval(tick, POLL_MS);
    // Back on the tab: everything may be stale, so refresh all of it once.
    const onVisible = () => { if (!document.hidden) tick({ full: true }); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow the conversation only when a new message lands at the bottom -
  // not when an older page is prepended above, which would yank the agent
  // away from what they scrolled up to read.
  const lastMessage = messages.length ? messages[messages.length - 1] : null;
  const lastMessageId = lastMessage ? lastMessage.id : null;
  // The customer spoke last, so the next message is ours to send.
  const waitingSince = lastMessage?.direction === 'inbound' ? lastMessage.message_timestamp : null;
  useEffect(() => {
    if (lastMessageId) scrollToBottom();
  }, [lastMessageId]);

  // Blob URLs are created and released alongside the file they belong to, in
  // the handlers below. The only thing left for an effect is the final sweep
  // on unmount - navigating away mid-compose would otherwise leak every staged
  // blob for the life of the tab.
  //
  // The ref mirrors state so that cleanup can run once, on unmount, without
  // re-subscribing on every change - which is what would revoke a live URL out
  // from under the preview that is still showing it.
  const attachmentsRef = useRef([]);
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    return () => attachmentsRef.current.forEach((a) => URL.revokeObjectURL(a.url));
  }, []);

  const chatMediaFiles = useMemo(() => {
    return (messages || []).filter((m) => m && m.media_url);
  }, [messages]);

  const galleryPhotos = useMemo(() => {
    return (messages || [])
      .filter((m) => {
        if (!m || m.deleted_at || !m.media_url) return false;
        const mt = mediaTypeOf(m);
        return (
          m.message_type === 'image' ||
          m.message_type === 'video' ||
          mt.startsWith('image/') ||
          mt.startsWith('video/')
        );
      })
      .map((m) => {
        const mt = mediaTypeOf(m);
        return {
          id: m.id,
          url: m.media_url,
          fileName: mediaNameOf(m),
          mimeType: mt,
          isVideo: m.message_type === 'video' || mt.startsWith('video/'),
          raw: m,
        };
      });
  }, [messages]);

  useEffect(() => {
    if (!loadingThread && selectedChat?.id) {
      chatMessagesCacheRef.current[selectedChat.id] = {
        chat: selectedChat,
        window: chatWindow,
        messages,
        hasMore: hasMoreMessages,
      };
    }
  }, [loadingThread, selectedChat, chatWindow, messages, hasMoreMessages]);

  /**
   * Sends the composer's contents. Returns whether it succeeded so the preview
   * can stay open on failure - closing it would hide the very attachments the
   * agent needs to retry, while the files are in fact still staged.
   */
  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (sending) return false;
    if ((!inputText.trim() && !attachments.length) || !selectedChat) return false;
    if (!ensureWhatsappConnected()) return false;

    setSending(true);
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      const isVoiceNote = attachments.length === 1 && Boolean(attachments[0]?.isVoiceNote);
      await whatsappWebService.sendMessage(
        chatId,
        inputText.trim(),
        attachments.map((a) => a.file),
        {
          isVoiceNote,
          replyToMessageId: replyingTo?.message_id || replyingTo?.id || null,
        }
      );
      setInputText('');
      setReplyingTo(null);
      clearAttachment();
      await loadChatMessages(chatId);
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send the message. Please try again.');
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleAddInternalNote = async (noteText) => {
    const trimmed = String(noteText || '').trim();
    if (!trimmed || !selectedChat) return false;
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      const res = await whatsappWebService.addInternalNote(chatId, trimmed);
      if (res?.message) {
        setMessages((prev) => mergeLatestPage(prev, [res.message]));
        setTimeout(scrollToBottom, 40);
      }
      setInputText('');
      toast.success('Internal team note saved.');
      return true;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save internal note.');
      return false;
    }
  };

  const handleTogglePinChat = async (chat) => {
    if (!chat?.id) return;
    const nextPinned = !chat.is_pinned;
    try {
      await whatsappWebService.pinChat(chat.id, nextPinned);
      toast.success(nextPinned ? 'Chat pinned to top.' : 'Chat unpinned.');
      loadChats();
    } catch {
      toast.error('Could not update pin status.');
    }
  };

  const handleToggleUnreadChat = async (chat) => {
    if (!chat?.id) return;
    const nextUnread = chat.unread_count > 0 ? 0 : 1;
    try {
      await whatsappWebService.markChatUnread(chat.id, nextUnread);
      applyChatsState((prev) => prev.map((c) => (c.id === chat.id ? { ...c, unread_count: nextUnread } : c)));
      loadChats();
    } catch {
      toast.error('Could not update unread status.');
    }
  };

  const handleDeleteMessages = async (msgsToDelete = [], forEveryone = true) => {
    if (!selectedChat?.id || !msgsToDelete.length) return;
    try {
      await whatsappWebService.deleteMessages(
        selectedChat.id,
        msgsToDelete.map((m) => m.id),
        { forEveryone }
      );
      const deletedSet = new Set(msgsToDelete.map((m) => m.id));
      const nowIso = new Date().toISOString();
      setMessages((prev) =>
        prev.map((m) => (deletedSet.has(m.id) ? { ...m, deleted_at: nowIso, message_text: '', media_url: null } : m))
      );
      if (replyingTo && deletedSet.has(replyingTo.id)) setReplyingTo(null);
      toast.success(msgsToDelete.length === 1 ? 'Message deleted.' : `${msgsToDelete.length} messages deleted.`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete messages.');
    }
  };

  const handleEditMessage = async (msg, nextText) => {
    if (!selectedChat?.id || !msg?.id) return;
    try {
      const res = await whatsappWebService.editMessage(selectedChat.id, msg.id, nextText);
      const updated = res?.message;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                message_text: updated?.message_text ?? nextText,
                edited_at: updated?.edited_at || new Date().toISOString(),
              }
            : m
        )
      );
      loadChats();
      toast.success('Message updated.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not edit message.');
      throw err;
    }
  };

  const handleToggleChatAi = async () => {
    // Guarded because the takeover can send a real WhatsApp message; a double
    // click used to mean the customer got the same reply twice.
    if (!selectedChat?.id || togglingAi) return;
    const chatId = selectedChat.id;
    const newStatus = !selectedChat.ai_enabled;
    // The agent may open another chat meanwhile; never pull them back.
    const stillOpen = () => String(selectedChatRef.current?.id) === String(chatId);
    // Only a refresh: when it fails, the switch itself has still worked.
    const refreshThread = async () => {
      const data = await whatsappWebService.getChatMessages(chatId, { limit: PAGE_SIZE }).catch(() => null);
      if (stillOpen()) {
        if (data?.chat) setSelectedChat(data.chat);
        if (data?.messages) setMessages(data.messages);
      }
      loadChats();
      return data?.chat;
    };
    setTogglingAi(true);
    try {
      const res = await whatsappWebService.toggleChatAi(chatId, newStatus);
      if (stillOpen()) {
        setSelectedChat((prev) => ({ ...prev, ai_enabled: newStatus, needs_human: newStatus ? false : prev.needs_human }));
      }
      await refreshThread();

      if (res?.catchUp?.sent) {
        toast.success('AI read the conversation and replied.');
      } else if (!newStatus) {
        toast.success('Switched to Human Mode. You are replying to this chat now.');
      } else {
        toast.info(CATCH_UP_MESSAGE[res?.catchUp?.reason] || CATCH_UP_MESSAGE.default);
      }
    } catch (err) {
      // No answer is not a "no": look at what the server actually saved.
      const chat = err.response ? null : await refreshThread();
      if (chat && Boolean(chat.ai_enabled) === newStatus) {
        toast.success(newStatus ? 'AI is on for this chat.' : 'Switched to Human Mode. You are replying to this chat now.');
      } else {
        toast.error(err.response?.data?.message || 'Could not change the AI setting for this chat. Please check your internet and try again.');
      }
    } finally {
      setTogglingAi(false);
    }
  };


  const handleSendChatVoucher = async (type) => {
    const bookingId = selectedChat?.formatted_booking_id || selectedChat?.booking_uuid || selectedChat?.booking_id;
    if (!bookingId) {
      toast.error('No booking linked to this conversation.');
      return;
    }
    if (!ensureWhatsappConnected()) return;
    setSendingVoucherType(type);
    try {
      const res = await bookingService.sendVoucherToWhatsApp(bookingId, { type });
      if (res.sentToWhatsApp) {
        toast.success(`Official ${type === 'hotel' ? 'Hotel' : 'Transport'} Voucher PDF dispatched to ${resolveChatDisplayName(selectedChat) || 'customer'}!`);
      } else if (res.whatsappError) {
        toast.error(res.whatsappError);
      } else {
        toast.success('Voucher PDF generated and ready.');
      }
      const chatId = selectedChat?.id || (await ensureRealChatId());
      if (chatId) {
        await loadChatMessages(chatId);
      } else {
        loadChats();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send voucher via WhatsApp.');
    } finally {
      setSendingVoucherType(null);
    }
  };

  // Reuses ConvertLeadDrawer instead of a separate form - same conversion
  // endpoint, same pre-fill logic, just launched from the chat instead of
  // the Leads pipeline. Needs the full lead record (departure date, email,
  // travelers, interest) which the chat list join doesn't carry, so it's
  // fetched fresh by the formatted lead id already attached to the chat.
  const handleOpenCreateBooking = async (leadOverride = null) => {
    if (leadOverride && leadOverride.leadId) {
      setLeadToConvert(leadOverride);
      setConvertLeadOpen(true);
      return;
    }
    if (!selectedChat?.formatted_lead_id) return;
    setLoadingLeadToConvert(true);
    try {
      const lead = await leadService.getLead(selectedChat.formatted_lead_id);
      setLeadToConvert(lead);
      setConvertLeadOpen(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not load this lead.');
    } finally {
      setLoadingLeadToConvert(false);
    }
  };

  const handleCreateLead = async () => {
    if (!selectedChat) return null;
    setCreatingLead(true);
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) return null;
      const res = await whatsappWebService.createLeadFromChat(chatId);
      if (res?.chat) {
        setSelectedChat(res.chat);
        applyChatsState((prev) => prev.map((c) => (c.id === res.chat.id ? { ...c, ...res.chat } : c)));
      }
      toast.success('CRM Lead created and linked successfully!');
      await loadChats();
      setWorkspaceRefresh((n) => n + 1);
      return res?.chat || null;
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to create lead');
      return null;
    } finally {
      setCreatingLead(false);
    }
  };

  const clearAttachment = () => {
    attachments.forEach((a) => URL.revokeObjectURL(a.url));
    setAttachments([]);
    setActiveFileIndex(0);
    setAttachmentPreviewOpen(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /** Drops one file, keeping the preview on a valid index. */
  const removeFileAt = (index) => {
    const target = attachments[index];
    if (!target) return;

    URL.revokeObjectURL(target.url);
    const next = attachments.filter((_, i) => i !== index);

    // Computed outside the state updater on purpose. React may call an updater
    // more than once (StrictMode does, in development), so an updater has to be
    // pure - side effects like these belong here, where they run once.
    setAttachments(next);
    setActiveFileIndex((cur) => Math.max(0, Math.min(cur, next.length - 1)));

    if (!next.length) {
      setAttachmentPreviewOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  /**
   * Stages a picked batch.
   *
   * Everything is checked here rather than after the upload: the count cap,
   * the per-file size the backend enforces, and duplicates - picking the same
   * file twice would otherwise send the customer two copies of it.
   */
  const addFiles = (picked, { isVoiceNote = false, openPreview = true } = {}) => {
    const incoming = Array.from(picked || []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!incoming.length) return;

    const problems = [];
    const accepted = [];
    let room = MAX_ATTACHMENTS - attachments.length;

    for (const file of incoming) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        problems.push(`${file.name} is ${Math.round(file.size / (1024 * 1024))}MB - too large.`);
        continue;
      }
      if (file.size === 0) {
        problems.push(`${file.name} is empty.`);
        continue;
      }
      const isDuplicate =
        attachments.some((a) => a.file.name === file.name && a.file.size === file.size) ||
        accepted.some((a) => a.file.name === file.name && a.file.size === file.size);
      if (isDuplicate) {
        problems.push(`${file.name} is already attached.`);
        continue;
      }
      if (room <= 0) {
        problems.push(`${file.name} was skipped - only ${MAX_ATTACHMENTS} files can be sent at once.`);
        continue;
      }

      accepted.push({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        url: URL.createObjectURL(file),
        isVoiceNote: Boolean(isVoiceNote),
      });
      room -= 1;
    }

    if (accepted.length) {
      setAttachments((prev) => [...prev, ...accepted]);
      if (openPreview) setAttachmentPreviewOpen(true);
    }
    if (problems.length) {
      toast.error(problems.join(' '));
    }
  };

  const formatDaysToText = (q) => {
    let text = '';
    if (q.priceQuote > 0) {
      text += `Price Quote: ₹${Number(q.priceQuote).toLocaleString('en-IN')}\n\n`;
    }
    if (q.itineraryDays && q.itineraryDays.length > 0) {
      text += q.itineraryDays
        .map((d, idx) => {
          const dayNum = d.day || d.dayNumber || idx + 1;
          const title = d.title ? `Day ${dayNum}: ${d.title}` : `Day ${dayNum}`;
          const desc = d.description ? `\n${d.description}` : '';
          return `${title}${desc}`;
        })
        .join('\n\n');
    }
    if (q.highlights && q.highlights.length > 0) {
      text += '\n\n## Trip Highlights\n' + q.highlights.map((h) => `- ${h}`).join('\n');
    }
    if (q.inclusions && q.inclusions.length > 0) {
      text += '\n\n## Inclusions\n' + q.inclusions.map((inc) => `- ${inc}`).join('\n');
    }
    return text.trim();
  };

  const loadCatalogQuotations = async () => {
    setLoadingCatalog(true);
    try {
      const data = await quotationService.getQuotations({ limit: 150 });
      setCatalogQuotations(data.quotations || []);
    } catch (err) {
      console.error('Failed to load catalog quotations', err);
    } finally {
      setLoadingCatalog(false);
    }
  };

  const handleOpenItineraryModal = () => {
    setItineraryModalOpen(true);
    setItineraryTab('catalog');
    loadCatalogQuotations();
  };

  const buildItineraryQuoteMessage = (q, pricing = null, includeClosing = false) => {
    const link = `${window.location.origin}/quote-preview/${q.id}`;
    const daysLen = Array.isArray(q.itineraryDays) ? q.itineraryDays.length : 0;
    const nights = daysLen > 1 ? daysLen - 1 : 0;
    const duration = daysLen > 0 ? ` (${daysLen}D / ${nights}N)` : '';

    let msg = `Hi ${resolveChatDisplayName(selectedChat) || 'there'}! Here is the customized travel itinerary for *${q.tripName}*${duration} ✈️\n\n`;
    msg += `🌐 *Interactive Itinerary Link:*\n${link}\n`;

    if (pricing && pricing.perPerson > 0 && pricing.pax >= 1) {
      if (pricing.pickupLocation) {
        msg += `\n📍 *Pickup:* ${pricing.pickupLocation}`;
      }
      msg += `\n💰 *Package Quote (${pricing.pax} ${pricing.pax === 1 ? 'person' : 'persons'}):* ₹${Number(pricing.perPerson).toLocaleString('en-IN')}/person × ${pricing.pax} = *₹${Number(pricing.total).toLocaleString('en-IN')}*`;
    } else if (q.priceQuote > 0) {
      msg += `\n💰 *Price Quote:* ₹${Number(q.priceQuote).toLocaleString('en-IN')}`;
    }

    if (q.highlights && q.highlights.length > 0) {
      msg += `\n\n✨ *Key Highlights:*\n` + q.highlights.slice(0, 4).map((h) => `• ${h}`).join('\n');
    }
    if (includeClosing) {
      msg += `\n\nFeel free to review and let us know if you'd like any customizations!`;
    }
    return msg;
  };

  const handleSendExistingLink = async (q, pricing = null) => {
    if (!selectedChat) return;
    if (!ensureWhatsappConnected()) return;
    setSendingQuotationId(q.id || q.quotationId);
    setSendingActionType('link');
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      const msg = buildItineraryQuoteMessage(q, pricing, true);
      await whatsappWebService.sendMessage(chatId, msg);
      toast.success(`Itinerary quote for "${q.tripName}" sent to WhatsApp!`);
      setItineraryModalOpen(false);
      await loadChatMessages(chatId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send the itinerary link.');
    } finally {
      setSendingQuotationId(null);
      setSendingActionType(null);
    }
  };

  const handleSendStayPhotos = async ({ hotelId, photoUrls, caption }) => {
    if (!selectedChat) return;
    if (!ensureWhatsappConnected()) return;
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      await whatsappWebService.sendStayPhotos(chatId, { hotelId, photoUrls, caption });
      toast.success(`Sent ${photoUrls.length} stay photo${photoUrls.length > 1 ? 's' : ''} to WhatsApp!`);
      setItineraryModalOpen(false);
      await loadChatMessages(chatId);
      loadChats();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send stay photos.');
    }
  };

  const handleInsertExistingLink = (q, pricing = null) => {
    const msg = buildItineraryQuoteMessage(q, pricing, false);
    setInputText((prev) => (prev.trim() ? `${prev}\n\n${msg}` : msg));
    toast.success('Itinerary quote and link pasted into chat composer!');
    setItineraryModalOpen(false);
  };

  const handleSendExistingPdf = async (q) => {
    if (!selectedChat) return;
    if (!ensureWhatsappConnected()) return;
    const formattedText = formatDaysToText(q);
    if (!formattedText && !q.brochurePdfUrl) {
      toast.error('This itinerary has no uploaded PDF or day-by-day details to send.');
      return;
    }
    setSendingQuotationId(q.id || q.quotationId);
    setSendingActionType('pdf');
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      await whatsappWebService.sendItineraryPdf(chatId, q.tripName, formattedText || '', q.id);
      const sentUploaded = Boolean(q.brochurePdfUrl && (q.sharePreference === 'uploaded_pdf' || !formattedText));
      toast.success(
        sentUploaded
          ? `Uploaded PDF brochure for "${q.tripName}" sent!`
          : `Itinerary PDF for "${q.tripName}" generated & sent!`
      );
      setItineraryModalOpen(false);
      await loadChatMessages(chatId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send the itinerary PDF.');
    } finally {
      setSendingQuotationId(null);
      setSendingActionType(null);
    }
  };

  const handleCustomizeExisting = (q) => {
    setItineraryForm({
      tripName: q.tripName || '',
      itineraryText: formatDaysToText(q) || '',
    });
    setItineraryTab('custom');
  };

  const handleSendItinerary = async (e) => {
    e.preventDefault();
    if (!itineraryForm.tripName || !itineraryForm.itineraryText || !selectedChat) return;
    if (!ensureWhatsappConnected()) return;

    setSendingItinerary(true);
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      await whatsappWebService.sendItineraryPdf(
        chatId,
        itineraryForm.tripName,
        itineraryForm.itineraryText
      );
      setItineraryModalOpen(false);
      setItineraryForm({ tripName: '', itineraryText: '' });
      await loadChatMessages(chatId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send the itinerary PDF.');
    } finally {
      setSendingItinerary(false);
    }
  };

  const handleStartChat = async (e) => {
    e.preventDefault();
    if (!startChatPhone.trim()) return;
    if (startChatMsg.trim() && !ensureWhatsappConnected()) return;
    setStartingChat(true);
    try {
      const res = await whatsappWebService.startChat(startChatPhone.trim(), startChatMsg.trim());
      setStartChatModal(false);
      setSearchQuery('');
      if (res?.chatId) {
        await loadChats({ replace: true, searchOverride: '' });
        await loadChatMessages(res.chatId);
      } else if (res?.draftChat) {
        applyDraftSelection(res.draftChat, res.window);
        loadChats({ replace: true, searchOverride: '' }); // the search was cleared, so bring the full list back
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not start new chat. Make sure WhatsApp is connected.');
    } finally {
      setStartingChat(false);
    }
  };

  const handleSendReminder = async (type) => {
    if (!selectedChat) return;
    if (!ensureWhatsappConnected()) return;
    setSendingReminderType(type);
    try {
      const chatId = await ensureRealChatId();
      if (!chatId) throw new Error('Could not initialize conversation.');
      // Same text the Money tab previews, so what the agent read is what goes.
      await whatsappWebService.sendMessage(chatId, buildReminderText(type, selectedChat));
      toast.success('Reminder sent successfully!');
      await loadChatMessages(chatId);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send reminder.');
    } finally {
      setSendingReminderType(null);
    }
  };

  const handleConfirmDeleteChat = async () => {
    if (!deleteTarget?.id || deletingChat) return;
    setDeletingChat(true);
    try {
      const deletedId = deleteTarget.id;
      await whatsappWebService.deleteChat(deletedId);
      applyChatsState((prev) => prev.filter((c) => c.id !== deletedId));
      loadChats();
      if (selectedChatRef.current?.id === deletedId) {
        setSelectedChat(null);
        setMessages([]);
        setChatWindow(null);
        setHasMoreMessages(false);
        setMobileView('list');
      }
      setDeleteTarget(null);
      window.dispatchEvent(new Event('followups:updated'));
      toast.success('Chat deleted from Live Chat.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete this chat.');
    } finally {
      setDeletingChat(false);
    }
  };

  const handleConfirmMarkNotALead = async () => {
    if (!notALeadTarget?.formatted_lead_id || markingNotALead) return;
    setMarkingNotALead(true);
    try {
      await leadService.markNotALead(notALeadTarget.formatted_lead_id);
      toast.success('Marked as Not a Lead. WhatsApp chat stays intact.');
      const targetId = notALeadTarget.id;
      setNotALeadTarget(null);
      window.dispatchEvent(new Event('followups:updated'));
      await Promise.all([loadChats(), loadChatMessages(targetId)]);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not mark as Not a Lead.');
    } finally {
      setMarkingNotALead(false);
    }
  };

  return (
    <div className="flex flex-col h-full flex-1 min-h-0 bg-white dark:bg-slate-950 rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 dark:border-slate-800 overflow-hidden relative shadow-xs">
      {/* Top Banner: WhatsApp Channel Info & Master AI Status (hidden on mobile once connected so chats get full height) */}
      <div className={`${isConnected ? 'hidden md:flex' : 'flex'} items-center justify-between px-2 sm:px-5 py-1.5 sm:py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-1.5 sm:gap-2`}>
        {/* Left: WhatsApp Type & Connection Status */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {/* Provider Badge */}
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-bold uppercase tracking-wide bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 shrink-0">
            {channelType === 'Cloud API' ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                Cloud API
              </>
            ) : (
              <>
                <QrCode className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                QR Web
              </>
            )}
          </span>

          {/* Connection Status Indicator */}
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
              }`}
            />
            <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
              {isConnected ? (
                <span>Connected {connectedNumber ? `(${connectedNumber})` : ''}</span>
              ) : (
                <span className="text-rose-600 dark:text-rose-400">Disconnected</span>
              )}
            </span>
          </div>

          {/* Quick Connect / Disconnect Action for QR */}
          {channelType === 'QR Web' && (
            isQrConnected ? (
              <button
                type="button"
                onClick={() => whatsappWebService.disconnect().then(() => { loadStatus(); refreshOverview(); })}
                className="text-[11px] text-rose-500 hover:text-rose-600 dark:hover:text-rose-400 font-medium shrink-0 cursor-pointer underline ml-1"
                title="Disconnect QR session"
              >
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsQrModalOpen(true)}
                aria-label="Scan QR to connect"
                title="Scan QR to connect"
                className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 rounded-md border border-emerald-300 dark:border-emerald-800 transition-colors shrink-0 cursor-pointer"
              >
                Scan QR
              </button>
            )
          )}
        </div>

        {/* Right: Master AI Status (Read-only status with link to Settings) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <MasterAiTag
            {...(canOpenSettings ? { to: '/settings?tab=ai' } : {})}
            title={canOpenSettings ? 'Whether AI may reply by itself. Click to change it in Settings.' : 'Whether AI may reply by itself. Your admin decides this.'}
            className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition"
          >
            <Bot className={`w-3.5 h-3.5 ${autopilotOn ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Autopilot:</span>
            <span
              className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                autopilotOn
                  ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-400'
              }`}
            >
              {autopilotOn ? 'ON' : 'OFF'}
            </span>
          </MasterAiTag>
        </div>
      </div>

      {/* Main 3-Column WhatsApp Layout with Mobile View Switcher */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Left Column: Chat List */}
        <div className={`w-full md:w-72 xl:w-80 md:shrink-0 h-full flex flex-col ${mobileView === 'list' ? 'flex' : 'hidden md:flex'}`}>
          <ChatListPanel
            chats={chats}
            selectedChat={selectedChat}
            searchQuery={searchQuery}
            onSearchChange={(value) => {
              setSearchQuery(value);
              if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
              if (!value) {
                loadChats({ replace: true, searchOverride: '' });
              } else {
                searchDebounceRef.current = setTimeout(() => {
                  loadChats({ replace: true, searchOverride: value });
                }, 180);
              }
            }}
            sessionStatus={session.status}
            cloudApiConfigured={cloudApiConfigured}
            onSelectChat={(id) => {
              setReturnTarget(null);
              loadChatMessages(id, { optimisticSwitch: selectedChat?.id !== id });
            }}
            onStartNewChat={(phone) => {
              setStartChatPhone(phone);
              setStartChatMsg('');
              setStartChatModal(true);
            }}
            typingChats={typingChats}
            customerTypingChats={customerTypingChats}
            chatDrafts={chatDrafts}
            currentUserName={user?.name || ''}
            isAdmin={user?.role !== 'TEAM_MEMBER'}
            teamUsers={teamUsers || []}
            hasMore={hasMoreChats}
            loadingMore={loadingMoreChats}
            onLoadMore={handleLoadMoreChats}
            onTogglePinChat={handleTogglePinChat}
            onToggleUnreadChat={handleToggleUnreadChat}
            serverCounts={chatCounts}
            activeFilters={chatFilters}
            onFiltersChange={handleFiltersChange}
            loadingList={loadingChatList}
          />
        </div>

        {/* Center Column: Active Chat Thread */}
        <div className={`flex-1 min-h-0 min-w-0 flex flex-col bg-slate-100 dark:bg-slate-950/80 h-full overflow-hidden ${mobileView === 'chat' ? 'flex' : 'hidden md:flex'}`}>
          <ChatThread
            selectedChat={selectedChat}
            messages={messages}
            loadingThread={loadingThread}
            isAiTyping={Boolean(selectedChat?.id && typingChats[selectedChat.id])}
            customerTyping={selectedChat?.id ? (customerTypingChats[selectedChat.id] || null) : null}
            user={user}
            isSelectedIg={isSelectedIg}
            selectedIgHandle={selectedIgHandle}
            chatWindow={chatWindow}
            session={session}
            attachments={attachments}
            addFiles={addFiles}
            clearAttachment={clearAttachment}
            fileInputRef={fileInputRef}
            inputText={inputText}
            setInputText={setInputText}
            templates={templates}
            sendingTemplateId={sendingTemplateId}
            onSendTemplate={handleSendTemplate}
            quickReplies={quickReplies}
            sending={sending}
            onSendMessage={handleSendMessage}
            togglingAi={togglingAi}
            onToggleChatAi={handleToggleChatAi}
            onOpenItineraryModal={handleOpenItineraryModal}
            onViewMedia={setViewingMedia}
            onOpenQrModal={() => setIsQrModalOpen(true)}
            onOpenAttachmentPreview={() => setAttachmentPreviewOpen(true)}
            messagesEndRef={messagesEndRef}
            onBack={() => (returnTarget ? navigate(returnTarget.to) : setMobileView('list'))}
            backTarget={returnTarget}
            onOpenInfo={toggleInfoPanel}
            isInfoOpen={isInfoOpen}
            headerExtra={
              <LeadQuickControls
                chat={selectedChat}
                users={teamUsers}
                onChanged={refreshChatContext}
                onCreateLead={handleCreateLead}
                creatingLead={creatingLead}
                onConvertToWon={() => handleOpenCreateBooking()}
                onTransferLead={() => setTransferLeadTarget(selectedChat)}
              />
            }
            hasMore={hasMoreMessages}
            loadingEarlier={loadingEarlier}
            onLoadEarlier={loadEarlierMessages}
            replyingTo={replyingTo}
            onSetReplyingTo={setReplyingTo}
            onForwardMessages={(msgs) => setForwardTargets(msgs || [])}
            onDeleteMessages={handleDeleteMessages}
            onEditMessage={handleEditMessage}
            onAddInternalNote={handleAddInternalNote}
          />
        </div>

        {/* Backdrop for tablet/medium slide-over drawer */}
        {selectedChat && !isMobileScreen && !isWideScreen && isInfoOpen && (
          <div
            className="fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={closeInfoPanel}
          />
        )}

        {/* Right Column / Responsive Drawer: everything about this customer, without leaving the chat */}
        {selectedChat && isInfoOpen && (
          <div
            style={!isWideScreen && viewportBox ? { height: `${viewportBox.height}px`, top: `${viewportBox.top}px`, bottom: 'auto' } : undefined}
            className={
              isMobileScreen
                ? `fixed ${viewportBox ? 'inset-x-0' : 'inset-0'} z-40 bg-white dark:bg-slate-900 flex flex-col overflow-hidden`
                : !isWideScreen
                  ? `fixed ${viewportBox ? 'top-0' : 'inset-y-0'} right-0 z-40 w-80 sm:w-96 max-w-full bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden`
                  : 'static flex w-80 shrink-0 h-full'
            }
          >
            <CustomerWorkspace
              chat={selectedChat}
              messages={messages}
              activeTab={workspaceTab}
              onTabChange={setWorkspaceTab}
              users={teamUsers}
              onChanged={refreshChatContext}
              onPaymentRecorded={refreshChatContext}
              refreshToken={workspaceRefresh}
              chatMediaFiles={chatMediaFiles}
              waitingSince={waitingSince}
              sendingVoucherType={sendingVoucherType}
              onSendVoucher={handleSendChatVoucher}
              sendingReminderType={sendingReminderType}
              onSendReminder={handleSendReminder}
              onViewMedia={setViewingMedia}
              onCreateBooking={handleOpenCreateBooking}
              creatingBooking={loadingLeadToConvert}
              onConvertToWon={() => handleOpenCreateBooking()}
              onTransferLead={() => setTransferLeadTarget(selectedChat)}
              onCreateLead={handleCreateLead}
              creatingLead={creatingLead}
              onShareQuote={handleSendExistingLink}
              sharingQuoteId={sendingQuotationId}
              onNewQuote={() => setNewQuotePrefill({
                tripName: selectedChat.lead_interest || '',
                customerName: resolveChatDisplayName(selectedChat) || '',
                // The lead's own spelling of the number, so the quote joins the
                // same customer record as the lead instead of creating a twin.
                phone: selectedChat.lead_phone || phoneKey(selectedChat.phone),
              })}
              onClose={closeInfoPanel}
              onDeleteChat={(chat) => setDeleteTarget(chat)}
              deletingChat={deletingChat}
              onMarkNotALead={(chat) => setNotALeadTarget(chat)}
              markingNotALead={markingNotALead}
            />
          </div>
        )}
      </div>

      <ConvertLeadDrawer
        open={convertLeadOpen}
        onClose={() => setConvertLeadOpen(false)}
        lead={leadToConvert}
        onConverted={() => {
          if (selectedChat) {
            loadChatMessages(selectedChat.id);
          }
          loadChats();
          setWorkspaceRefresh((n) => n + 1);
        }}
      />

      <LeadTransferModal
        open={!!transferLeadTarget}
        lead={transferLeadTarget}
        onClose={() => setTransferLeadTarget(null)}
        onTransferred={() => {
          refreshChatContext();
          loadChats();
          setWorkspaceRefresh((n) => n + 1);
        }}
      />

      {/* A quote started from a chat is already addressed to that customer,
          so it shows up in their Trip tab and can be sent straight back. */}
      <QuotationFormModal
        open={Boolean(newQuotePrefill)}
        onClose={() => setNewQuotePrefill(null)}
        onSaved={() => setWorkspaceRefresh((n) => n + 1)}
        quotation={newQuotePrefill}
      />

      <AttachmentPreviewModal
        open={attachmentPreviewOpen && attachments.length > 0}
        mode="compose"
        attachments={attachments}
        activeIndex={activeFileIndex}
        onActiveIndexChange={setActiveFileIndex}
        onRemoveFile={removeFileAt}
        onAddFiles={() => fileInputRef.current?.click()}
        maxFiles={MAX_ATTACHMENTS}
        caption={inputText}
        onCaptionChange={setInputText}
        sending={sending}
        onSend={async () => {
          const sent = await handleSendMessage();
          // clearAttachment() already closes the preview on success; leaving
          // it open on failure keeps the retry in front of the agent.
          if (sent) setAttachmentPreviewOpen(false);
        }}
        onDiscardAll={clearAttachment}
        onClose={() => setAttachmentPreviewOpen(false)}
      />

      <AttachmentPreviewModal
        open={!!viewingMedia}
        mode="view"
        url={viewingMedia?.media_url}
        fileName={mediaNameOf(viewingMedia)}
        mimeType={mediaTypeOf(viewingMedia)}
        galleryItems={
          viewingMedia &&
          (viewingMedia.message_type === 'image' ||
            viewingMedia.message_type === 'video' ||
            mediaTypeOf(viewingMedia).startsWith('image/') ||
            mediaTypeOf(viewingMedia).startsWith('video/'))
            ? galleryPhotos
            : []
        }
        activeMediaId={viewingMedia?.id || null}
        onSelectGalleryItem={(item) => {
          if (item?.raw) setViewingMedia(item.raw);
        }}
        onClose={() => setViewingMedia(null)}
      />

      <WhatsAppQRModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        onConnected={(data) => {
          setSession(data);
          refreshOverview();
          loadChats();
        }}
      />

      {itineraryModalOpen && (
        <ItineraryShareModal
          open={itineraryModalOpen}
          onClose={() => setItineraryModalOpen(false)}
          selectedChat={selectedChat}
          itineraryTab={itineraryTab}
          setItineraryTab={setItineraryTab}
          catalogQuotations={catalogQuotations}
          loadingCatalog={loadingCatalog}
          catalogSearch={catalogSearch}
          setCatalogSearch={setCatalogSearch}
          sendingQuotationId={sendingQuotationId}
          sendingActionType={sendingActionType}
          onSendExistingLink={handleSendExistingLink}
          onSendExistingPdf={handleSendExistingPdf}
          onInsertExistingLink={handleInsertExistingLink}
          onCustomizeExisting={handleCustomizeExisting}
          itineraryForm={itineraryForm}
          setItineraryForm={setItineraryForm}
          sendingItinerary={sendingItinerary}
          onSendItinerary={handleSendItinerary}
          onSendStayPhotos={handleSendStayPhotos}
        />
      )}

      <StartChatModal
        open={startChatModal}
        onClose={() => setStartChatModal(false)}
        phone={startChatPhone}
        setPhone={setStartChatPhone}
        message={startChatMsg}
        setMessage={setStartChatMsg}
        onSubmit={handleStartChat}
        starting={startingChat}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deletingChat && setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteChat}
        loading={deletingChat}
        title="Delete Chat?"
        message={`Delete this conversation with "${resolveChatDisplayName(deleteTarget) || (deleteTarget?.phone ? `+${deleteTarget.phone}` : 'this contact')}" from Live Chat?\n\nIts CRM message history will be removed. Your linked Lead/Booking and phone WhatsApp history remain intact.`}
        confirmText="Delete Chat"
      />

      <ConfirmDialog
        open={Boolean(notALeadTarget)}
        onClose={() => !markingNotALead && setNotALeadTarget(null)}
        onConfirm={handleConfirmMarkNotALead}
        loading={markingNotALead}
        title="Mark as Not a Lead?"
        message={`Remove "${resolveChatDisplayName(notALeadTarget) || (notALeadTarget?.phone ? `+${notALeadTarget.phone}` : 'this contact')}" from Leads & Follow-ups? Its WhatsApp conversation stays intact, and you can add it back anytime.`}
        confirmText="Mark Not a Lead"
      />

      <ForwardMessagesModal
        open={forwardTargets.length > 0}
        onClose={() => setForwardTargets([])}
        messagesToForward={forwardTargets}
        chats={chats}
        onForwarded={() => {
          loadChats();
          if (selectedChat?.id) loadChatMessages(selectedChat.id);
        }}
      />
    </div>
  );
}
