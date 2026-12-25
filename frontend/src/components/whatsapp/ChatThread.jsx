import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Bot,
  User,
  Send,
  Paperclip,
  Check,
  CheckCheck,
  Sparkles,
  FileText,
  AlertCircle,
  ExternalLink,
  Wand2,
  Loader2,
  Smile,
  Compass,
  Instagram,
  X,
  ArrowLeft,
  Info,
  Mic,
  Square,
  Volume2,
  ChevronDown,
  Reply,
  Forward,
  Copy,
  Trash2,
  CheckSquare,
  Ban,
  Upload,
  Search,
  ChevronUp,
  ArrowDown,
  Lock,
  Play,
  Pencil,
} from 'lucide-react';
import Modal from '../common/Modal.jsx';
import Button from '../ui/Button.jsx';
import { whatsappWebService } from '../../services/whatsappWebService';
import { downloadMediaFile } from '../../utils/downloadMedia.js';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';
import AiUsageMeter from '../common/AiUsageMeter.jsx';
import { useToast } from '../../hooks/useToast.jsx';
import {
  formatTime,
  formatDayLabel,
  startsNewDay,
  mediaTypeOf,
  mediaNameOf,
  formatFileSize,
  formatWindowRemaining,
  resolveChatDisplayName,
} from '../../utils/whatsappMessageFormatters';

// What the AI button offers. 'suggest' writes from scratch; the rest rework
// what the agent already typed, so they only make sense with a draft.
const AI_ACTIONS = [
  { mode: 'suggest', label: 'Suggest a reply', hint: 'Write the next message for me', needsDraft: false },
  { mode: 'improve', label: 'Fix & improve', hint: 'Grammar, spelling and tone', needsDraft: true },
  { mode: 'shorten', label: 'Make it shorter', hint: 'Cut it to the essentials', needsDraft: true },
  { mode: 'friendly', label: 'Make it warmer', hint: 'Friendlier, more personal', needsDraft: true },
  { mode: 'professional', label: 'Make it formal', hint: 'Polished, no emojis', needsDraft: true },
  { mode: 'hinglish', label: 'Write in Hinglish', hint: 'Casual Hindi-English mix', needsDraft: true },
];

const EMOJIS = [
  '😊','😃','😍','🙏','👍','👌','🙌','🎉','✨','🔥',
  '❤️','😅','😉','🤝','💯','✅','⭐','😎','🥳','🤗',
  '✈️','🏖️','🏔️','🗺️','🧳','🚗','🏨','📅','💰','📞',
];

/**
 * What is *actually* happening on this chat, as opposed to what the per-chat
 * switch alone suggests. Autopilot needs the master switch AND the chat
 * switch, so a chat can read "AI Auto-Pilot" while nothing sends - which is
 * exactly the state that looks like a silent failure.
 */
const getAiState = (chat, aiControl) => {
  if (!chat) return null;
  if (chat.needs_human) return 'escalated';
  if (!chat.ai_enabled) return 'human';
  // Settings > AI Control (or an ended plan) stops AI in every chat.
  if (aiControl && !aiControl.autopilotActive) return 'paused';
  return 'ai';
};

const AI_STATE_UI = {
  ai: {
    label: 'AI Auto-Pilot',
    title: 'AI is replying automatically. Click to take over.',
    className: 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
  },
  paused: {
    label: 'AI is off',
    title: 'This chat is set to AI, but Autopilot is off in Settings → AI Control, so AI is not replying. Reply yourself.',
    className: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700',
  },
  human: {
    label: 'Human Mode',
    title: 'You are replying. Click to hand this chat to AI.',
    className: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  escalated: {
    label: 'Needs You',
    title: 'AI stepped back on this chat. Reply yourself to clear it.',
    className: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  },
};

const isVisualMediaMessage = (msg) =>
  Boolean(
    msg &&
      !msg.deleted_at &&
      msg.media_url &&
      msg.direction !== 'internal' &&
      msg.sender !== 'internal_note' &&
      (msg.message_type === 'image' ||
        msg.message_type === 'video' ||
        mediaTypeOf(msg).startsWith('image/') ||
        mediaTypeOf(msg).startsWith('video/'))
  );

const isAlbumCandidate = (msg) =>
  isVisualMediaMessage(msg) && !msg.reply_to_message_id && !msg.quoted_text;

/**
 * Groups 2+ consecutive photo/video messages from the same sender within 2 minutes
 * into a single WhatsApp-style 2x2 media album bubble.
 */
function groupThreadEntries(messages = []) {
  const entries = [];
  let bucket = [];

  const flush = () => {
    if (bucket.length === 0) return;
    if (bucket.length === 1) {
      entries.push({ kind: 'single', msg: bucket[0] });
    } else {
      const captioned = bucket.find((m) => String(m.message_text || '').trim());
      entries.push({
        kind: 'album',
        id: `album_${bucket[0].id}`,
        items: bucket,
        msg: captioned || bucket[bucket.length - 1],
        lastMsg: bucket[bucket.length - 1],
      });
    }
    bucket = [];
  };

  for (const msg of messages) {
    if (!isAlbumCandidate(msg)) {
      flush();
      entries.push({ kind: 'single', msg });
      continue;
    }

    if (bucket.length === 0) {
      bucket.push(msg);
      continue;
    }

    const prev = bucket[bucket.length - 1];
    const sameSender =
      prev.direction === msg.direction &&
      prev.sender === msg.sender &&
      (prev.user_id || null) === (msg.user_id || null) &&
      Boolean(prev.is_forwarded) === Boolean(msg.is_forwarded);
    const prevTime = new Date(prev.message_timestamp || 0).getTime();
    const curTime = new Date(msg.message_timestamp || 0).getTime();
    const closeInTime = Number.isFinite(prevTime) && Number.isFinite(curTime) && Math.abs(curTime - prevTime) <= 120000;
    const prevHasText = bucket.some((m) => Boolean(String(m.message_text || '').trim()));
    const curHasText = Boolean(String(msg.message_text || '').trim());

    if (sameSender && closeInTime && !(prevHasText && curHasText)) {
      bucket.push(msg);
    } else {
      flush();
      bucket.push(msg);
    }
  }
  flush();
  return entries;
}

export default function ChatThread({
  selectedChat,
  messages,
  loadingThread = false,
  isAiTyping = false,
  customerTyping = null,
  user,
  isSelectedIg,
  selectedIgHandle,
  chatWindow,
  session,
  attachments,
  addFiles,
  clearAttachment,
  fileInputRef,
  inputText,
  setInputText,
  templates,
  sendingTemplateId,
  onSendTemplate,
  quickReplies,
  sending,
  onSendMessage,
  togglingAi,
  onToggleChatAi,
  onOpenItineraryModal,
  onViewMedia,
  onOpenQrModal,
  onOpenAttachmentPreview,
  messagesEndRef,
  onBack,
  backTarget = null,
  onOpenInfo,
  isInfoOpen = false,
  headerExtra = null,
  hasMore = false,
  loadingEarlier = false,
  onLoadEarlier,
  replyingTo = null,
  onSetReplyingTo,
  onForwardMessages,
  onDeleteMessages,
  onEditMessage,
  onAddInternalNote,
}) {
  const toast = useToast();
  const { aiControl, limits: planLimits, usage: planUsage, refresh: refreshPlan } = usePlanStatus();
  const scrollBoxRef = useRef(null);
  const formRef = useRef(null);
  const composerRef = useRef(null);
  // Height before an older page is prepended, so the view can stay on the
  // message the agent was reading instead of jumping.
  const heightBeforeLoadRef = useRef(null);

  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 128);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 128 ? 'auto' : 'hidden';
  }, [inputText, selectedChat?.id]);

  useLayoutEffect(() => {
    const box = scrollBoxRef.current;
    if (box && heightBeforeLoadRef.current !== null && !loadingEarlier) {
      box.scrollTop += box.scrollHeight - heightBeforeLoadRef.current;
      heightBeforeLoadRef.current = null;
    }
  }, [messages, loadingEarlier]);

  // Voice-note recording state (browser MediaRecorder -> stages audio File into composer)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef(null);

  // Message context actions, multi-select, reply highlight, delete & edit modals & drag-drop
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState(() => new Set());
  const [actionMenu, setActionMenu] = useState(null); // { msg, x, y, isMobileSheet }
  const [deleteTargetMsgs, setDeleteTargetMsgs] = useState([]);
  const [deletingMsgs, setDeletingMsgs] = useState(false);
  const [editTargetMsg, setEditTargetMsg] = useState(null);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [stickyDateLabel, setStickyDateLabel] = useState('');
  const [showStickyDate, setShowStickyDate] = useState(false);
  const stickyDateTimerRef = useRef(null);
  const [internalNoteMode, setInternalNoteMode] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const dragDepthRef = useRef(0);
  const touchStateRef = useRef({ timer: null, startX: 0, startY: 0, msgId: null, swipingMsgId: null });
  const msgNodeMapRef = useRef(new Map());

  useEffect(() => {
    setSelectMode(false);
    setSelectedMsgIds(new Set());
    setActionMenu(null);
    setDeleteTargetMsgs([]);
    setEditTargetMsg(null);
    setEditText('');
    setChatSearchOpen(false);
    setChatSearchQuery('');
    setActiveMatchIdx(0);
    setShowScrollBottom(false);
    setStickyDateLabel('');
    setShowStickyDate(false);
    clearTimeout(stickyDateTimerRef.current);
    setInternalNoteMode(false);
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
  }, [selectedChat?.id]);

  useEffect(() => {
    if (!actionMenu) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setActionMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actionMenu]);

  const toggleSelectItems = (items) => {
    const valid = (Array.isArray(items) ? items : [items]).filter((m) => m && !m.deleted_at);
    if (!valid.length) return;
    setSelectedMsgIds((prev) => {
      const next = new Set(prev);
      const allSelected = valid.every((m) => next.has(m.id));
      valid.forEach((m) => {
        if (allSelected) next.delete(m.id);
        else next.add(m.id);
      });
      return next;
    });
  };

  const toggleSelectMsg = (msg) => toggleSelectItems([msg]);

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedMsgIds(new Set());
  };

  const openBubbleMenu = (e, msg, isMobileSheet = false, albumItems = null) => {
    if (!msg || msg.deleted_at) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget?.getBoundingClientRect?.();
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const rawX = e.clientX || (rect ? rect.right - 160 : vw / 2 - 90);
    const rawY = e.clientY || (rect ? rect.bottom + 4 : vh / 2);
    setActionMenu({
      msg,
      items: Array.isArray(albumItems) && albumItems.length ? albumItems : [msg],
      x: Math.max(12, Math.min(rawX, vw - 205)),
      y: Math.max(12, Math.min(rawY, vh - 240)),
      isMobileSheet: isMobileSheet || vw < 640,
    });
  };

  const threadEntries = useMemo(() => groupThreadEntries(messages), [messages]);

  const handleCopyMessages = async (msgsToCopy) => {
    const text = (Array.isArray(msgsToCopy) ? msgsToCopy : [msgsToCopy])
      .map((m) => String(m?.message_text || '').trim())
      .filter(Boolean)
      .join('\n\n');
    if (!text) {
      toast.info('Selected message has no text to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied to clipboard.');
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  };

  const triggerReplyTo = (msg) => {
    if (!msg || msg.deleted_at || msg.direction === 'internal' || msg.sender === 'internal_note') return;
    onSetReplyingTo?.(msg);
    setActionMenu(null);
    setTimeout(() => composerRef.current?.focus(), 40);
  };

  const scrollToMessageRef = (whatsappMsgId) => {
    if (!whatsappMsgId) return;
    const target = messages.find((m) => m.message_id === whatsappMsgId || m.id === whatsappMsgId);
    if (!target) {
      toast.info('Original message is older — load earlier messages to view it.');
      return;
    }
    const el = msgNodeMapRef.current.get(target.id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(target.id);
      setTimeout(() => setHighlightedMsgId((cur) => (cur === target.id ? null : cur)), 1600);
    }
  };

  const selectedMessagesList = messages.filter((m) => selectedMsgIds.has(m.id) && !m.deleted_at);
  const forwardableSelectedMessages = selectedMessagesList.filter(
    (m) => m.direction !== 'internal' && m.sender !== 'internal_note'
  );
  const canDeleteForEveryone =
    deleteTargetMsgs.length > 0 &&
    !isSelectedIg &&
    selectedChat?.transport !== 'cloud_api' &&
    deleteTargetMsgs.every(
      (m) => m.direction === 'outbound' && m.sender !== 'internal_note' && Boolean(m.message_id)
    );

  const canEditMessage = (m) => {
    if (!m || m.deleted_at) return false;
    if (isSelectedIg || selectedChat?.transport === 'cloud_api') return false;
    if (m.direction !== 'outbound' || m.sender === 'internal_note' || !m.message_id) return false;
    if (m.media_url || (m.message_type && m.message_type !== 'text')) return false;
    const sentMs = m.message_timestamp ? new Date(m.message_timestamp).getTime() : 0;
    return sentMs > 0 && Date.now() - sentMs <= 15 * 60 * 1000;
  };

  const handleComposerSubmit = async (e) => {
    e?.preventDefault();
    if (internalNoteMode) {
      if (savingNote || !inputText.trim() || !onAddInternalNote) return;
      setSavingNote(true);
      try {
        await onAddInternalNote(inputText.trim());
      } finally {
        setSavingNote(false);
      }
      return;
    }
    onSendMessage?.(e);
  };

  const searchMatches = React.useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return messages.filter((m) => !m.deleted_at && String(m.message_text || '').toLowerCase().includes(q));
  }, [messages, chatSearchQuery]);

  const jumpToSearchMatch = (idx) => {
    if (!searchMatches.length) return;
    const wrapped = ((idx % searchMatches.length) + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(wrapped);
    const target = searchMatches[wrapped];
    const el = msgNodeMapRef.current.get(target.id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(target.id);
      setTimeout(() => setHighlightedMsgId((cur) => (cur === target.id ? null : cur)), 1400);
    }
  };

  useEffect(() => {
    if (searchMatches.length > 0) {
      setActiveMatchIdx(searchMatches.length - 1);
      const target = searchMatches[searchMatches.length - 1];
      const el = msgNodeMapRef.current.get(target.id);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      setActiveMatchIdx(0);
    }
  }, [chatSearchQuery, searchMatches.length]);

  const highlightSearchFragment = (fragment, keyPrefix) => {
    const q = chatSearchQuery.trim();
    if (!q || !chatSearchOpen) return fragment;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = String(fragment).split(new RegExp(`(${escaped})`, 'gi'));
    return parts.map((part, i) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark key={`${keyPrefix}-${i}`} className="bg-amber-200 dark:bg-amber-500/40 text-inherit rounded px-0.5">
          {part}
        </mark>
      ) : (
        <React.Fragment key={`${keyPrefix}-${i}`}>{part}</React.Fragment>
      )
    );
  };

  const renderHighlightedText = (text) => {
    const raw = String(text || '');
    const urlPattern = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
    const segments = raw.split(urlPattern);
    return segments.map((seg, idx) => {
      if (!seg) return null;
      if (/^(https?:\/\/|www\.)/i.test(seg)) {
        const trailingMatch = seg.match(/([.,!?;:)\]]+)$/);
        const trailing = trailingMatch ? trailingMatch[1] : '';
        const cleanUrl = trailing ? seg.slice(0, -trailing.length) : seg;
        const href = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
        return (
          <React.Fragment key={`url-${idx}`}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="underline underline-offset-2 text-sky-700 dark:text-sky-300 hover:text-sky-800 dark:hover:text-sky-200 break-all cursor-pointer"
            >
              {highlightSearchFragment(cleanUrl, `link-${idx}`)}
            </a>
            {trailing}
          </React.Fragment>
        );
      }
      return <React.Fragment key={`txt-${idx}`}>{highlightSearchFragment(seg, `txt-${idx}`)}</React.Fragment>;
    });
  };

  const handleThreadScroll = () => {
    const box = scrollBoxRef.current;
    if (!box) return;
    const distFromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
    setShowScrollBottom(distFromBottom > 180);

    const boxTop = box.getBoundingClientRect().top;
    const dayNodes = box.querySelectorAll('[data-day-label]');
    let currentDay = '';
    for (const node of dayNodes) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > boxTop + 14) {
        currentDay = node.getAttribute('data-day-label') || '';
        break;
      }
    }
    if (!currentDay && dayNodes.length > 0) {
      currentDay = dayNodes[dayNodes.length - 1].getAttribute('data-day-label') || '';
    }
    if (currentDay) {
      setStickyDateLabel(currentDay);
      setShowStickyDate(true);
      clearTimeout(stickyDateTimerRef.current);
      stickyDateTimerRef.current = setTimeout(() => {
        setShowStickyDate(false);
      }, 1400);
    }
  };

  const scrollToLatest = () => {
    messagesEndRef?.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleConfirmDelete = async (forEveryone) => {
    if (!deleteTargetMsgs.length || !onDeleteMessages) return;
    setDeletingMsgs(true);
    try {
      await onDeleteMessages(deleteTargetMsgs, Boolean(forEveryone && canDeleteForEveryone));
      setDeleteTargetMsgs([]);
      exitSelectMode();
    } finally {
      setDeletingMsgs(false);
    }
  };

  const handleConfirmEdit = async (e) => {
    e?.preventDefault();
    const trimmed = editText.trim();
    if (!editTargetMsg || !trimmed || !onEditMessage || savingEdit) return;
    if (trimmed === String(editTargetMsg.message_text || '').trim()) {
      setEditTargetMsg(null);
      return;
    }
    setSavingEdit(true);
    try {
      await onEditMessage(editTargetMsg, trimmed);
      setEditTargetMsg(null);
      setEditText('');
    } catch {
      // toast shown by parent handler
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTouchStartBubble = (e, msg) => {
    if (selectMode || msg.deleted_at) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    clearTimeout(touchStateRef.current.timer);
    touchStateRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      msgId: msg.id,
      timer: setTimeout(() => {
        if (navigator.vibrate) navigator.vibrate(15);
        setSelectMode(true);
        setSelectedMsgIds(new Set([msg.id]));
      }, 430),
    };
  };

  const handleTouchMoveBubble = (e) => {
    const touch = e.touches?.[0];
    if (!touch) return;
    const dx = Math.abs(touch.clientX - touchStateRef.current.startX);
    const dy = Math.abs(touch.clientY - touchStateRef.current.startY);
    if (dx > 10 || dy > 10) {
      clearTimeout(touchStateRef.current.timer);
    }
  };

  const handleTouchEndBubble = (e, msg) => {
    clearTimeout(touchStateRef.current.timer);
    if (selectMode || msg.deleted_at) return;
    const touch = e.changedTouches?.[0];
    if (!touch) return;
    const dx = touch.clientX - touchStateRef.current.startX;
    const dy = Math.abs(touch.clientY - touchStateRef.current.startY);
    // Swipe right > 55px with minimal vertical drift -> quick WhatsApp Reply
    if (dx > 55 && dy < 28) {
      triggerReplyTo(msg);
    }
  };

  const handleComposerPaste = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = items
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter(Boolean);
    const directFiles = pastedFiles.length ? pastedFiles : Array.from(e.clipboardData?.files || []);
    if (directFiles.length > 0 && addFiles) {
      e.preventDefault();
      addFiles(directFiles, { openPreview: true });
    }
  };

  const handleContainerDragEnter = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleContainerDragLeave = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFile(false);
  };

  const handleContainerDrop = (e) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length > 0 && addFiles) {
      addFiles(dropped, { openPreview: true });
    }
  };
  const recorderChunksRef = useRef([]);
  const recorderStreamRef = useRef(null);
  const recorderTimerRef = useRef(null);
  const discardRecordingRef = useRef(false);

  const stopRecordingTracks = () => {
    if (recorderTimerRef.current) {
      clearInterval(recorderTimerRef.current);
      recorderTimerRef.current = null;
    }
    recorderStreamRef.current?.getTracks?.().forEach((t) => t.stop());
    recorderStreamRef.current = null;
  };

  useEffect(() => {
    return () => {
      discardRecordingRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop(); } catch { /* ignore */ }
      }
      stopRecordingTracks();
    };
  }, []);

  useEffect(() => {
    // Switching threads while recording cancels the active take cleanly.
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = true;
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
    stopRecordingTracks();
    setIsRecording(false);
    setRecordingSeconds(0);
  }, [selectedChat?.id]);

  const pickAudioMime = () => {
    if (typeof window === 'undefined' || !window.MediaRecorder?.isTypeSupported) return '';
    // Prefer OGG Opus natively (Firefox), then WebM Opus (Chrome/Edge -> remuxed on backend to OGG Opus),
    // then MP4/AAC (Safari).
    const candidates = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    return candidates.find((type) => window.MediaRecorder.isTypeSupported(type)) || '';
  };

  const startVoiceRecording = async () => {
    if (isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined') {
      toast.error('Voice recording is not supported in this browser. Attach an audio file instead.');
      return;
    }
    const chosenMime = pickAudioMime();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorderStreamRef.current = stream;
      recorderChunksRef.current = [];
      discardRecordingRef.current = false;

      const recorder = chosenMime
        ? new window.MediaRecorder(stream, { mimeType: chosenMime })
        : new window.MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recorderChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const wasDiscarded = discardRecordingRef.current;
        const mime = recorder.mimeType || chosenMime || 'audio/ogg';
        const chunks = recorderChunksRef.current;
        recorderChunksRef.current = [];
        recorderRef.current = null;
        stopRecordingTracks();
        setIsRecording(false);
        setRecordingSeconds(0);

        if (wasDiscarded || !chunks.length) return;
        const baseMime = mime.split(';')[0].trim().toLowerCase();
        const ext = baseMime.includes('ogg') ? '.ogg' : baseMime.includes('mp4') ? '.m4a' : '.webm';
        const blob = new Blob(chunks, { type: mime });
        const voiceFile = new File([blob], `voice-note-${Date.now()}${ext}`, { type: mime });
        addFiles([voiceFile], { isVoiceNote: true, openPreview: false });
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);
      recorderTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      stopRecordingTracks();
      toast.error(err?.name === 'NotAllowedError'
        ? 'Microphone permission denied. Allow mic access in browser settings.'
        : 'Could not access microphone.');
    }
  };

  const stopVoiceRecording = (discard = false) => {
    discardRecordingRef.current = discard;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopRecordingTracks();
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  };

  const formatTimer = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  const handleLoadEarlier = () => {
    if (!onLoadEarlier || loadingEarlier) return;
    heightBeforeLoadRef.current = scrollBoxRef.current?.scrollHeight ?? null;
    onLoadEarlier();
  };
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [quickReplyQuery, setQuickReplyQuery] = useState(null); // null = popup closed

  /**
   * Watches the composer for a "/shortcut" being typed.
   *
   * Only a slash at the very start opens the picker - mid-sentence slashes
   * (dates, "and/or", URLs) are left alone.
   */
  const handleComposerChange = (value) => {
    setInputText(value);
    const match = /^\/([a-zA-Z0-9_-]*)$/.exec(value);
    setQuickReplyQuery(match ? match[1].toLowerCase() : null);
  };

  const applyQuickReply = (reply) => {
    const customerName = resolveChatDisplayName(selectedChat);
    const firstName = customerName ? customerName.split(/\s+/)[0] : '';
    const trip = (selectedChat?.lead_interest || selectedChat?.booking_trip || '').trim();
    const rawPax = selectedChat?.lead_travelers || selectedChat?.booking_members;
    const pax = rawPax ? String(rawPax) : '';
    const date = (selectedChat?.lead_departure_date || selectedChat?.booking_departure || '').trim();
    const company = (user?.companyName || user?.agencyName || user?.tenantName || '').trim();

    const vars = {
      name: firstName || customerName || 'there',
      fullname: customerName || 'there',
      customer_name: customerName || 'there',
      trip,
      pax,
      date,
      agent_name: (selectedChat?.lead_assigned_to || user?.name || '').trim() || 'our team',
      company: company || 'our team',
    };

    const filled = String(reply.message || '').replace(/\{\{?\s*([a-zA-Z_]+)\s*\}?\}/g, (match, rawKey) => {
      const key = rawKey.toLowerCase();
      if (!(key in vars)) return match;
      return vars[key] ? vars[key] : match;
    });

    setInputText(filled);
    setQuickReplyQuery(null);
    composerRef.current?.focus();
  };

  const matchingQuickReplies =
    quickReplyQuery === null
      ? []
      : quickReplies.filter((q) => q.shortcut.startsWith(quickReplyQuery));

  const insertEmoji = (emoji) => {
    setInputText((prev) => prev + emoji);
    setEmojiOpen(false);
    composerRef.current?.focus();
  };

  /**
   * Asks the AI for a draft and drops it into the composer. Nothing is sent -
   * the agent still reads it, edits it and presses Send, which is the whole
   * point of assist mode as opposed to autopilot.
   */
  const handleAiDraft = async (mode) => {
    if (!selectedChat || aiDrafting) return;
    if (!selectedChat.id) {
      setAiMenuOpen(false);
      toast.info('Send a first message (or use / quick replies) before using AI assist.');
      return;
    }
    setAiMenuOpen(false);
    setAiDrafting(true);
    try {
      const { suggestion } = await whatsappWebService.aiSuggest(selectedChat.id, {
        mode,
        draft: inputText.trim(),
      });
      if (suggestion) setInputText(suggestion);
    } catch (err) {
      toast.error(err.response?.data?.message || 'AI could not draft a reply. Please try again.');
    } finally {
      setAiDrafting(false);
      refreshPlan();
    }
  };

  if (!selectedChat) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
        <MessageSquare className="w-12 h-12 text-slate-300 dark:text-slate-700 mb-3" />
        <h3 className="text-base font-semibold text-slate-700 dark:text-slate-300">No Chat Selected</h3>
        <p className="text-xs text-slate-500 max-w-sm mt-1">
          Select a conversation from the left to view message history, chat live, or send travel itineraries.
        </p>
      </div>
    );
  }

  const displayName = resolveChatDisplayName(selectedChat);

  return (
    <div
      className="flex-1 min-h-0 min-w-0 flex flex-col h-full w-full overflow-hidden relative"
      onDragEnter={handleContainerDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
    >
      {isDraggingFile && (
        <div className="absolute inset-0 z-40 bg-emerald-950/35 backdrop-blur-[2px] border-2 border-dashed border-emerald-400 m-2 rounded-2xl flex flex-col items-center justify-center pointer-events-none">
          <div className="px-5 py-4 rounded-2xl bg-white dark:bg-slate-900 shadow-xl border border-emerald-200 dark:border-emerald-800 text-center space-y-1.5">
            <Upload className="w-7 h-7 text-emerald-600 mx-auto" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Drop photos, PDFs or videos here</p>
            <p className="text-xs text-slate-500">Preview opens before sending</p>
          </div>
        </div>
      )}
      {/* Chat Thread Header */}
      <div className="px-2.5 sm:px-6 py-2 sm:py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 sm:gap-4 shadow-xs shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className={`${
                backTarget
                  ? 'flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  : 'md:hidden p-1.5 -ml-1 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center'
              } transition shrink-0 cursor-pointer text-xs font-semibold`}
              aria-label={backTarget ? `Back to ${backTarget.label}` : 'Back to chats'}
              title={backTarget ? `Back to ${backTarget.label}` : 'Back to conversation list'}
            >
              <ArrowLeft size={backTarget ? 15 : 18} />
              {backTarget && <span className="hidden sm:inline">{backTarget.label}</span>}
            </button>
          )}
          <div
            onClick={onOpenInfo}
            className={`w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-full flex items-center justify-center font-bold text-xs sm:text-sm cursor-pointer md:cursor-default ${
              isSelectedIg
                ? 'bg-gradient-to-tr from-pink-500 to-rose-600 text-white'
                : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {isSelectedIg ? (
              <Instagram className="w-3.5 h-3.5 text-white" />
            ) : displayName ? (
              displayName.charAt(0).toUpperCase()
            ) : (
              <User className="w-3.5 h-3.5" />
            )}
          </div>
          <div className="min-w-0 flex-1 cursor-pointer md:cursor-default" onClick={onOpenInfo}>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 min-w-0">
              <span className="truncate">{displayName || (isSelectedIg ? `@${selectedIgHandle}` : `+${selectedChat.phone}`)}</span>
              {isSelectedIg && (
                <span className="text-[9px] sm:text-[10px] font-extrabold bg-pink-100 text-pink-700 px-1.5 py-0.5 rounded-full border border-pink-200 flex items-center gap-0.5 shrink-0">
                  <Instagram size={9} /> <span className="hidden sm:inline">Instagram</span> Direct
                </span>
              )}
            </h3>
            {/* Stage and owner sit on the name's second line, not beside it:
                beside it they squeezed a long name out of the header entirely. */}
            {headerExtra && !isAiTyping && !customerTyping && (
              <div className="hidden lg:flex mt-1" onClick={(e) => e.stopPropagation()}>{headerExtra}</div>
            )}
            {isAiTyping ? (
              <p className="text-[10px] sm:text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 truncate animate-pulse">
                <Sparkles size={11} className="shrink-0 animate-spin" />
                <span>AI Auto-Pilot is replying...</span>
              </p>
            ) : customerTyping && (
              <p className="text-[10px] sm:text-[11px] font-bold text-[#128C7E] dark:text-[#25D366] truncate animate-pulse">
                {customerTyping === 'recording' ? 'recording audio…' : 'typing…'}
              </p>
            )}
          </div>
        </div>

        {/* Per-Chat Actions */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Search inside current chat */}
          <button
            type="button"
            onClick={() => {
              setChatSearchOpen((prev) => {
                if (prev) setChatSearchQuery('');
                return !prev;
              });
            }}
            className={`p-1.5 rounded-lg transition cursor-pointer flex items-center justify-center shrink-0 ${
              chatSearchOpen
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Search messages in this chat"
            aria-label="Search in chat"
          >
            <Search size={16} />
          </button>

          {/* Customer Details / 360° Toggle Button */}
          {onOpenInfo && (
            <button
              type="button"
              onClick={onOpenInfo}
              className={`p-1.5 rounded-lg transition cursor-pointer flex items-center justify-center shrink-0 ${
                isInfoOpen
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isInfoOpen ? 'Hide customer details' : 'Show customer details'}
              aria-label="Toggle customer details"
            >
              <Info size={17} />
            </button>
          )}

          {/* Human Takeover / Per-chat AI Toggle */}
          <button
            type="button"
            onClick={onToggleChatAi}
            disabled={togglingAi || !selectedChat?.id}
            title={!selectedChat?.id ? 'Available once the first message is sent' : AI_STATE_UI[getAiState(selectedChat, aiControl)].title}
            className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors shadow-xs whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer shrink-0 ${AI_STATE_UI[getAiState(selectedChat, aiControl)].className}`}
          >
            <Bot className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{AI_STATE_UI[getAiState(selectedChat, aiControl)].label}</span>
            <span className="sm:hidden">{!selectedChat.ai_enabled ? 'Human' : getAiState(selectedChat, aiControl) === 'paused' ? 'AI off' : 'AI'}</span>
          </button>

          {/* Send Itinerary button */}
          <button
            type="button"
            onClick={onOpenItineraryModal}
            className="flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shadow-xs whitespace-nowrap cursor-pointer shrink-0"
            title="Share Itinerary (Select Existing or Create Custom PDF)"
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Itinerary</span>
          </button>
        </div>
      </div>

      {/* Inline In-Chat Search Bar */}
      {chatSearchOpen && (
        <div className="shrink-0 px-3 sm:px-5 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            placeholder="Search in conversation..."
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchMatches.length > 0) {
                e.preventDefault();
                jumpToSearchMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
              } else if (e.key === 'Escape') {
                setChatSearchOpen(false);
                setChatSearchQuery('');
              }
            }}
            className="flex-1 min-w-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
          {chatSearchQuery.trim() && (
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
              {searchMatches.length === 0 ? '0 / 0' : `${activeMatchIdx + 1} / ${searchMatches.length}`}
            </span>
          )}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={searchMatches.length === 0}
              onClick={() => jumpToSearchMatch(activeMatchIdx - 1)}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-slate-600 dark:text-slate-300 cursor-pointer"
              title="Previous match"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={searchMatches.length === 0}
              onClick={() => jumpToSearchMatch(activeMatchIdx + 1)}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-slate-600 dark:text-slate-300 cursor-pointer"
              title="Next match"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setChatSearchOpen(false);
              setChatSearchQuery('');
            }}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
            title="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Messages Stream */}
      {getAiState(selectedChat, aiControl) === 'escalated' && (
        <div className="mx-6 mt-4 px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          <div className="text-xs text-rose-700 dark:text-rose-300">
            <p className="font-semibold">AI stepped back — this one needs you.</p>
            <p className="mt-0.5 text-rose-600/90 dark:text-rose-400/90">
              The customer is waiting for your answer. Autopilot is off for this chat; replying below clears this.
            </p>
          </div>
        </div>
      )}

      <div className="relative flex-1 min-h-0 flex flex-col">
        {/* WhatsApp-style floating date pill while scrolling */}
        <div
          className={`pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-20 transition-opacity duration-200 ${
            showStickyDate && stickyDateLabel ? 'opacity-100' : 'opacity-0'
          }`}
          aria-hidden="true"
        >
          <span className="px-3 py-1 rounded-full bg-white/95 dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 text-[10px] font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wide shadow-md backdrop-blur-xs whitespace-nowrap">
            {stickyDateLabel}
          </span>
        </div>

        <div
          ref={scrollBoxRef}
          onScroll={handleThreadScroll}
          style={{
            backgroundImage: 'radial-gradient(rgba(15, 23, 42, 0.045) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
          }}
          className="flex-1 min-h-0 px-3 sm:px-6 py-3 sm:py-5 overflow-y-auto space-y-2 bg-[#EFEAE2] dark:bg-[#0B141A] [transform:translateZ(0)]"
        >
        {loadingThread && messages.length === 0 && (
          <div className="space-y-3 py-4 animate-pulse">
            <div className="flex justify-start">
              <div className="h-10 w-44 rounded-2xl rounded-bl-xs bg-white/80 dark:bg-slate-800/80 shadow-xs" />
            </div>
            <div className="flex justify-end">
              <div className="h-12 w-56 rounded-2xl rounded-br-xs bg-[#D9FDD3]/80 dark:bg-[#005C4B]/50 shadow-xs" />
            </div>
            <div className="flex justify-start">
              <div className="h-16 w-64 rounded-2xl rounded-bl-xs bg-white/80 dark:bg-slate-800/80 shadow-xs" />
            </div>
            <div className="flex justify-end">
              <div className="h-9 w-36 rounded-2xl rounded-br-xs bg-[#D9FDD3]/80 dark:bg-[#005C4B]/50 shadow-xs" />
            </div>
          </div>
        )}
        {selectedChat?.isDraft && messages.length === 0 && !loadingThread && (
          <div className="flex justify-center pt-4 pb-2">
            <span className="px-3.5 py-1.5 rounded-full bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400 shadow-xs text-center">
              Send a message, voice note, or itinerary to start this WhatsApp chat
            </span>
          </div>
        )}
        {hasMore && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={handleLoadEarlier}
              disabled={loadingEarlier}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-xs disabled:opacity-60 cursor-pointer"
            >
              {loadingEarlier && <Loader2 className="w-3 h-3 animate-spin" />}
              {loadingEarlier ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {threadEntries.map((entry, index) => {
          const isAlbum = entry.kind === 'album';
          const msg = entry.msg;
          const groupItems = isAlbum ? entry.items : [msg];
          const timeMsg = isAlbum ? entry.lastMsg : msg;
          const prevEntry = threadEntries[index - 1];
          const prevRefMsg = prevEntry ? (prevEntry.kind === 'album' ? prevEntry.lastMsg : prevEntry.msg) : null;
          const isInternalNote = msg.direction === 'internal' || msg.sender === 'internal_note';
          const isOutbound = msg.direction === 'outbound';
          const newDay = startsNewDay(timeMsg, prevRefMsg);
          const isSelected = groupItems.every((m) => selectedMsgIds.has(m.id));
          const isDeleted = !isAlbum && Boolean(msg.deleted_at);
          const isHighlighted = groupItems.some((m) => highlightedMsgId === m.id);
          const singleMime = mediaTypeOf(msg);
          const isSingleImage = !isAlbum && !isDeleted && Boolean(msg.media_url) && (msg.message_type === 'image' || singleMime.startsWith('image/'));
          const isSingleVideo = !isAlbum && !isDeleted && Boolean(msg.media_url) && (msg.message_type === 'video' || singleMime.startsWith('video/'));
          const isTightMediaBubble = !isDeleted && (isAlbum || isSingleImage || isSingleVideo);
          const hasMediaCaption = Boolean(msg.message_text && String(msg.message_text).trim());
          const overlayTimestampOnMedia = !isDeleted && !isInternalNote && !hasMediaCaption && (isAlbum || isSingleImage);
          const showEditedBadge = groupItems.some((m) => Boolean(m.edited_at));

          const renderTicks = (overlay = false) => {
            if (!isOutbound || isInternalNote) return null;
            if (timeMsg.status === 'read') {
              return <CheckCheck className={`w-3.5 h-3.5 ${overlay ? 'text-[#53BDEB]' : 'text-[#0095F6] dark:text-[#53BDEB]'}`} />;
            }
            if (timeMsg.status === 'delivered') {
              return <CheckCheck className={`w-3.5 h-3.5 ${overlay ? 'text-white/90' : 'text-slate-500 dark:text-emerald-200/80'}`} />;
            }
            return <Check className={`w-3.5 h-3.5 ${overlay ? 'text-white/90' : 'text-slate-500 dark:text-emerald-200/80'}`} />;
          };

          return (
            <React.Fragment key={entry.id || msg.id}>
              {newDay && (
                <div className="flex justify-center my-3">
                  <span className="px-3 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                    {formatDayLabel(timeMsg.message_timestamp)}
                  </span>
                </div>
              )}
            <div
              data-day-label={formatDayLabel(timeMsg.message_timestamp)}
              ref={(el) => {
                groupItems.forEach((item) => {
                  if (el) msgNodeMapRef.current.set(item.id, el);
                  else msgNodeMapRef.current.delete(item.id);
                });
              }}
              onClick={() => {
                if (selectMode && !isDeleted) toggleSelectItems(groupItems);
              }}
              className={`flex items-center gap-2 rounded-xl transition-colors ${
                selectMode ? 'cursor-pointer py-0.5 px-1' : ''
              } ${
                isSelected ? 'bg-emerald-500/12 dark:bg-emerald-500/15' : ''
              } ${
                isHighlighted ? 'ring-2 ring-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40' : ''
              } ${isInternalNote ? 'justify-center' : isOutbound ? 'justify-end' : 'justify-start'}`}
            >
              {selectMode && (
                <div
                  className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition mr-auto ${
                    isDeleted
                      ? 'opacity-30 border-slate-300 dark:border-slate-700'
                      : isSelected
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                </div>
              )}

              <div
                onContextMenu={(e) => {
                  if (!selectMode && !isDeleted) openBubbleMenu(e, msg, false, isAlbum ? groupItems : null);
                }}
                onTouchStart={(e) => handleTouchStartBubble(e, msg)}
                onTouchMove={handleTouchMoveBubble}
                onTouchEnd={(e) => handleTouchEndBubble(e, msg)}
                className={`group relative ${isAlbum ? 'max-w-[85%] sm:max-w-[300px]' : 'max-w-[80%] sm:max-w-md'} min-w-[96px] rounded-2xl ${
                  isTightMediaBubble ? 'p-1' : (!isDeleted && !selectMode ? 'pl-3 pr-8 py-2' : 'px-3 py-2')
                } shadow-sm text-xs leading-relaxed break-words ${
                  isDeleted
                    ? 'bg-white/80 dark:bg-[#202C33]/70 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700 italic'
                    : isInternalNote
                      ? 'bg-amber-50/95 dark:bg-amber-950/55 text-amber-950 dark:text-amber-100 border border-amber-300/90 dark:border-amber-700/70'
                      : isOutbound
                        ? 'bg-[#D9FDD3] text-slate-900 dark:bg-[#005C4B] dark:text-white border border-emerald-200/70 dark:border-transparent rounded-br-xs'
                        : 'bg-white dark:bg-[#202C33] text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/60 rounded-bl-xs'
                }`}
              >
                {/* WhatsApp-style Hover Dropdown Arrow (Desktop + touch tap) */}
                {!selectMode && !isDeleted && (
                  <button
                    type="button"
                    onClick={(e) => openBubbleMenu(e, msg, false, isAlbum ? groupItems : null)}
                    aria-label="Message options"
                    className={`absolute top-1.5 right-1.5 z-10 w-5 h-5 rounded-full flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition cursor-pointer ${
                      isInternalNote
                        ? 'bg-amber-100/90 hover:bg-amber-200 text-amber-800 dark:bg-amber-900/80 dark:hover:bg-amber-800 dark:text-amber-100'
                        : isOutbound
                          ? 'bg-[#c5f3bd]/90 hover:bg-[#b5ebac] text-emerald-900 dark:bg-[#02473a]/90 dark:hover:bg-[#02382e] dark:text-emerald-100'
                          : 'bg-slate-100/90 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                )}

                {isDeleted ? (
                  <div className="flex items-center gap-1.5 py-0.5 pr-1 text-[11px]">
                    <Ban className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span>{isOutbound ? 'You deleted this message' : isInternalNote ? 'Internal note deleted' : 'This message was deleted'}</span>
                  </div>
                ) : (
                  <>
                {/* Internal Whisper Note Header Tag */}
                {isInternalNote && (
                  <div className="flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-300 mb-0.5 pr-6">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>
                      Internal Note ·{' '}
                      {msg.agent_name
                        ? msg.user_id === user?.userId
                          ? `${msg.agent_name} (You)`
                          : msg.agent_name
                        : 'Team'}
                    </span>
                  </div>
                )}

                {/* Sender tag for outbound */}
                {isOutbound && !isInternalNote && (
                  <div className={`flex items-center gap-1 text-[10px] font-semibold text-emerald-800/80 dark:text-emerald-200/90 mb-0.5 pr-6 ${isTightMediaBubble ? 'px-2 pt-1' : ''}`}>
                    {msg.sender === 'ai_bot' ? <Bot className="w-3 h-3" /> : <User className="w-3 h-3" />}
                    <span>
                      {msg.sender === 'ai_bot'
                        ? 'Gemini AI Auto-Pilot'
                        : msg.agent_name
                        ? msg.user_id === user?.userId
                          ? `${msg.agent_name} (You)`
                          : msg.agent_name
                        : 'Agent'}
                    </span>
                  </div>
                )}

                {/* Forwarded Tag */}
                {msg.is_forwarded && (
                  <div className={`flex items-center gap-1 text-[10px] italic mb-1 ${isTightMediaBubble ? 'px-2 pt-0.5' : ''} ${isOutbound ? 'text-emerald-800/75 dark:text-emerald-200/80' : 'text-slate-400'}`}>
                    <Forward className="w-3 h-3" />
                    <span>Forwarded</span>
                  </div>
                )}

                {/* Quoted Reply Block */}
                {(msg.reply_to_message_id || msg.quoted_text) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      if (selectMode) return;
                      e.stopPropagation();
                      scrollToMessageRef(msg.reply_to_message_id);
                    }}
                    className={`w-full text-left mb-1 px-2.5 py-1.5 rounded-xl border-l-4 transition cursor-pointer ${
                      isOutbound
                        ? 'bg-black/5 hover:bg-black/10 border-emerald-600 text-slate-800 dark:bg-black/25 dark:hover:bg-black/30 dark:border-emerald-300 dark:text-emerald-50'
                        : 'bg-slate-100 dark:bg-slate-800/80 border-emerald-500 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70'
                    }`}
                  >
                    <div className={`text-[10px] font-bold truncate ${isOutbound ? 'text-emerald-700 dark:text-emerald-300' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {msg.quoted_sender || 'Replied message'}
                    </div>
                    <div className="text-[11px] opacity-90 line-clamp-2 break-words">
                      {msg.quoted_text || 'Message'}
                    </div>
                  </button>
                )}

                {isAlbum ? (
                  <div className={`relative w-[236px] sm:w-[276px] ${hasMediaCaption ? 'mb-1' : 'mb-0'}`}>
                    <div className="grid grid-cols-2 gap-0.5 rounded-xl overflow-hidden">
                      {groupItems.slice(0, 4).map((item, imgIdx) => {
                        const extraCount = groupItems.length - 4;
                        const isThreeLast = groupItems.length === 3 && imgIdx === 2;
                        const showMoreOverlay = imgIdx === 3 && extraCount > 0;
                        const isTileVideo =
                          item.message_type === 'video' || mediaTypeOf(item).startsWith('video/');
                        const videoThumbSrc =
                          isTileVideo && item.media_url && !item.media_url.includes('#')
                            ? `${item.media_url}#t=0.1`
                            : item.media_url;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={(e) => {
                              if (selectMode) return;
                              e.stopPropagation();
                              onViewMedia(item);
                            }}
                            className={`relative block overflow-hidden bg-slate-900/15 group/tile focus:outline-none ${
                              isThreeLast ? 'col-span-2 aspect-[2/1]' : 'aspect-square'
                            }`}
                            title={isTileVideo ? 'Play video in gallery' : 'Open media gallery'}
                          >
                            {isTileVideo ? (
                              <video
                                src={videoThumbSrc}
                                muted
                                playsInline
                                preload="metadata"
                                className="w-full h-full object-cover pointer-events-none transition-transform duration-200 group-hover/tile:scale-[1.03]"
                              />
                            ) : (
                              <img
                                src={item.media_url}
                                alt={item.message_text || `Media ${imgIdx + 1}`}
                                className="w-full h-full object-cover transition-transform duration-200 group-hover/tile:scale-[1.03]"
                                loading="lazy"
                              />
                            )}
                            {isTileVideo && !showMoreOverlay && (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                                <span className="w-9 h-9 rounded-full bg-slate-950/70 text-white flex items-center justify-center shadow-md">
                                  <Play className="w-4 h-4 fill-white ml-0.5" />
                                </span>
                              </span>
                            )}
                            {showMoreOverlay && (
                              <span className="absolute inset-0 bg-slate-950/60 flex items-center justify-center text-white text-lg font-extrabold tracking-tight">
                                +{extraCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {overlayTimestampOnMedia && (
                      <div className="pointer-events-none absolute bottom-1.5 right-1.5 z-20 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-[2px] text-[10px] text-white shadow-xs">
                        {showEditedBadge && <span className="opacity-85">Edited</span>}
                        <span>{formatTime(timeMsg.message_timestamp)}</span>
                        {renderTicks(true)}
                      </div>
                    )}
                  </div>
                ) : msg.media_url && (
                  <div className={isTightMediaBubble ? (hasMediaCaption ? 'mb-1 w-full' : 'mb-0 w-full') : 'mb-1.5 w-full'}>
                    {msg.message_type === 'audio' || mediaTypeOf(msg).startsWith('audio/') ? (
                      <div className="py-1 min-w-[230px] space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold opacity-80">
                          <span>Voice Note / Audio</span>
                          {msg.media_url && (
                            <button
                              type="button"
                              onClick={() => downloadMediaFile(msg.media_url, mediaNameOf(msg))}
                              className="underline hover:opacity-100 cursor-pointer"
                            >
                              Download
                            </button>
                          )}
                        </div>
                        <audio controls src={msg.media_url} className="w-full h-9" preload="metadata">
                          Your browser does not support audio playback.
                        </audio>
                      </div>
                    ) : isSingleVideo ? (
                      <div className="relative rounded-xl overflow-hidden max-h-60 w-[236px] sm:w-[276px] bg-black/15">
                        <video
                          src={msg.media_url}
                          className="w-full max-h-60 object-cover rounded-xl"
                          controls
                          preload="metadata"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          if (selectMode) return;
                          e.stopPropagation();
                          onViewMedia(msg);
                        }}
                        className="block w-full text-left"
                        title="Open attachment"
                      >
                        {isSingleImage ? (
                          <div className="relative rounded-xl overflow-hidden w-[228px] sm:w-[268px] bg-black/5">
                            <img
                              src={msg.media_url}
                              alt={msg.message_text || 'Attachment'}
                              className="block max-h-64 w-full object-cover"
                              loading="lazy"
                            />
                            {overlayTimestampOnMedia && (
                              <div className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-[2px] text-[10px] text-white shadow-xs">
                                {showEditedBadge && <span className="opacity-85">Edited</span>}
                                <span>{formatTime(timeMsg.message_timestamp)}</span>
                                {renderTicks(true)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
                              isOutbound
                                ? 'bg-white/70 border-emerald-300/70 text-slate-800 hover:bg-white dark:bg-white/15 dark:border-white/20 dark:text-white dark:hover:bg-white/20'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700/60'
                            }`}
                          >
                            <FileText className="w-4 h-4 shrink-0" />
                            <span className="truncate underline underline-offset-2 text-xs font-medium">
                              {mediaNameOf(msg)}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 opacity-60 ml-auto shrink-0" />
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {msg.message_text && (
                  <div className={`whitespace-pre-wrap break-words ${isTightMediaBubble ? 'px-2 pt-1' : ''}`}>{renderHighlightedText(msg.message_text)}</div>
                )}

                {/* Status & Timestamp */}
                {!overlayTimestampOnMedia && (
                  <div
                    className={`flex items-center justify-end gap-1 text-[10px] mt-0.5 ${isTightMediaBubble ? 'px-2 pb-1' : ''} ${
                      isInternalNote
                        ? 'text-amber-700/80 dark:text-amber-300/80'
                        : isOutbound
                          ? 'text-slate-500 dark:text-emerald-100/80'
                          : 'text-slate-400'
                    }`}
                  >
                    {showEditedBadge && <span className="opacity-75">Edited ·</span>}
                    <span>{isInternalNote ? `Private · ${formatTime(timeMsg.message_timestamp)}` : formatTime(timeMsg.message_timestamp)}</span>
                    {renderTicks(false)}
                  </div>
                )}
                  </>
                )}
              </div>
            </div>
            </React.Fragment>
          );
        })}
        {/* Live AI Typing Indicator Bubble */}
        {isAiTyping && (
          <div className="flex items-end gap-2 justify-start my-2 animate-fade-in">
            <div className="w-7 h-7 rounded-full bg-emerald-600 flex items-center justify-center text-white shrink-0 shadow-xs">
              <Bot className="w-3.5 h-3.5 animate-pulse" />
            </div>
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl rounded-bl-xs px-3.5 py-2 flex items-center gap-2 shadow-xs">
              <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400 animate-spin" />
                <span>AI Auto-Pilot is replying</span>
                <span className="inline-flex gap-1 items-center ml-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-bounce" />
                </span>
              </span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Floating Scroll-to-Bottom Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToLatest}
          title="Scroll to latest message"
          aria-label="Scroll to latest message"
          className="absolute right-4 sm:right-6 bottom-20 z-20 w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 shadow-lg hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-center transition cursor-pointer"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}

      {/* Attachment bar. The full-screen preview is the real check -
          this row just shows what is staged and opens it. */}
      {attachments.length > 0 && (
        <div className="px-4 pt-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
          {attachments.length === 1 && attachments[0].file.type?.startsWith('audio/') ? (
            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70">
              <span className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Volume2 className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {attachments[0].isVoiceNote ? 'Recorded Voice Note' : attachments[0].file.name}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">
                    {formatFileSize(attachments[0].file.size)}
                  </span>
                </div>
                <audio controls src={attachments[0].url} className="w-full h-8" preload="metadata" />
              </div>
              <button
                type="button"
                onClick={clearAttachment}
                title="Discard audio"
                className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            /* A row of two real buttons rather than one nested inside
                the other: a <button> inside a <button> is invalid HTML
                and left the remove control unreachable by keyboard. */
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={onOpenAttachmentPreview}
                className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                title="Preview attachments"
              >
                <span className="flex -space-x-2 shrink-0">
                  {attachments.slice(0, 3).map((a) =>
                    a.file.type?.startsWith('image/') ? (
                      <img
                        key={a.id}
                        src={a.url}
                        alt=""
                        className="w-10 h-10 rounded-lg object-cover border-2 border-white dark:border-slate-800"
                      />
                    ) : (
                      <span
                        key={a.id}
                        className="w-10 h-10 rounded-lg bg-white dark:bg-slate-900 border-2 border-white dark:border-slate-800 ring-1 ring-slate-200 dark:ring-slate-700 flex items-center justify-center"
                      >
                        <FileText className="w-4 h-4 text-slate-400" />
                      </span>
                    )
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {attachments.length === 1
                      ? attachments[0].file.name
                      : `${attachments.length} attachments`}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                    {formatFileSize(attachments.reduce((sum, a) => sum + a.file.size, 0))} · Click to preview
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={clearAttachment}
                title={attachments.length === 1 ? 'Remove attachment' : 'Remove all attachments'}
                className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Only show escalation banner when AI explicitly handed off to human */}
      {selectedChat && session?.aiAutopilotEnabled && selectedChat.needs_human && (
        <div className="mx-2 sm:mx-4 my-1.5 px-3 py-1.5 rounded-lg bg-rose-50/95 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] text-rose-800 dark:text-rose-300 shrink-0">
          <span className="flex items-center gap-1.5 truncate">
            <Bot className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="truncate">AI requested human help on this chat.</span>
          </span>
          <button
            type="button"
            onClick={onToggleChatAi}
            disabled={togglingAi}
            className="shrink-0 px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] transition disabled:opacity-60 cursor-pointer"
          >
            {togglingAi ? '...' : 'Resume AI'}
          </button>
        </div>
      )}

      {/* Cloud API 24h window notices */}
      {chatWindow?.applies && !chatWindow.isOpen && (
        <div className="mx-2 sm:mx-4 my-1.5 px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-start gap-2 text-[10px] sm:text-[11px] text-blue-800 dark:text-blue-300 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span className="flex-1">
            <strong>Customer hasn&apos;t replied in 24 hours.</strong>{' '}
            WhatsApp allows only ready-made templates until they reply.
          </span>
        </div>
      )}

      {chatWindow?.applies && chatWindow.isOpen && chatWindow.secondsRemaining < 4 * 3600 && (
        <div className="mx-2 sm:mx-4 my-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-[10px] sm:text-[11px] text-amber-700 dark:text-amber-300 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>
            Free replies end in {formatWindowRemaining(chatWindow.secondsRemaining)}.
          </span>
        </div>
      )}

      {/* The QR socket being down doesn't affect a Cloud API chat at
          all - this banner used to show (and disable Send) on every
          chat whenever the QR session was disconnected, regardless
          of which transport that particular chat actually uses. */}
      {!session.canSend && selectedChat?.transport !== 'cloud_api' && (
        <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1">
            {session.status === 'connecting'
              ? 'Reconnecting to WhatsApp — sending will work again in a moment.'
              : 'WhatsApp is not connected, so messages cannot be sent.'}
          </span>
          {session.status !== 'connecting' && (
            <button
              type="button"
              onClick={onOpenQrModal}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition-colors"
            >
              Scan QR
            </button>
          )}
        </div>
      )}

      {/* With the window shut, WhatsApp will not deliver anything the
          agent types, so the composer is replaced rather than left
          there to fail. Each of these carries quick-reply buttons: a
          tap counts as a customer message, which is what re-opens the
          conversation. */}
      {chatWindow?.applies && !chatWindow.isOpen ? (
        <div className="px-4 pb-4 pt-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Send a ready-made message to re-open this chat
          </p>

          {templates.length === 0 ? (
            <p className="text-xs text-slate-400">Loading your messages…</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto">
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={!!sendingTemplateId}
                  onClick={() => onSendTemplate(tpl)}
                  className="text-left p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-600 disabled:opacity-50 transition-colors"
                >
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {sendingTemplateId === tpl.id ? 'Sending…' : tpl.name.replace(/_/g, ' ')}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                    {tpl.body}
                  </span>
                  {Array.isArray(tpl.buttons) && tpl.buttons.length > 0 && (
                    <span className="flex flex-wrap gap-1 mt-1.5">
                      {tpl.buttons.map((label) => (
                        <span
                          key={label}
                          className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                        >
                          {label}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : selectMode ? (
      <div className="shrink-0 px-3 sm:px-5 py-2.5 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={exitSelectMode}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            title="Cancel selection"
          >
            <X className="w-4 h-4" />
          </button>
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 tabular-nums">
            {selectedMessagesList.length} selected
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            disabled={selectedMessagesList.length === 0 || !selectedMessagesList.some((m) => m.message_text)}
            onClick={() => handleCopyMessages(selectedMessagesList)}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Copy</span>
          </button>
          {!isSelectedIg && (
            <button
              type="button"
              disabled={forwardableSelectedMessages.length === 0}
              onClick={() => {
                if (forwardableSelectedMessages.length > 0) {
                  onForwardMessages?.(forwardableSelectedMessages);
                  exitSelectMode();
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold transition cursor-pointer shadow-xs"
            >
              <Forward className="w-3.5 h-3.5" />
              <span>Forward</span>
            </button>
          )}
          <button
            type="button"
            disabled={selectedMessagesList.length === 0}
            onClick={() => {
              setDeleteTargetMsgs(selectedMessagesList);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-100 disabled:opacity-40 text-xs font-semibold transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Delete</span>
          </button>
        </div>
      </div>
      ) : (
      <>
      {/* Quoted Reply Preview Bar above Composer */}
      {replyingTo && (
        <div className="shrink-0 px-3 sm:px-4 pt-2 pb-1 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border-l-4 border-emerald-500">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 truncate">
                Replying to{' '}
                {replyingTo.direction === 'outbound'
                  ? (replyingTo.sender === 'ai_bot' ? 'AI Auto-Pilot' : 'You')
                  : (resolveChatDisplayName(selectedChat) || `+${selectedChat?.phone}`)}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                {replyingTo.message_text ||
                  (replyingTo.message_type === 'image'
                    ? '📷 Photo'
                    : replyingTo.message_type === 'video'
                      ? '🎥 Video'
                      : replyingTo.message_type === 'audio'
                        ? '🎤 Voice Note'
                        : '📄 Document')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSetReplyingTo?.(null)}
              aria-label="Cancel reply"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Composer Mode Toggle: Public WhatsApp vs Private Team Note */}
      {onAddInternalNote && (
        <div className={`shrink-0 px-2 sm:px-4 pt-1.5 pb-1 bg-white dark:bg-slate-900 ${(attachments.length || replyingTo) ? '' : 'border-t border-slate-200 dark:border-slate-800'} flex items-center justify-between gap-2`}>
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setInternalNoteMode(false)}
              className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                !internalNoteMode
                  ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              WhatsApp
            </button>
            <button
              type="button"
              onClick={() => {
                setInternalNoteMode(true);
                setQuickReplyQuery(null);
                setEmojiOpen(false);
                setAiMenuOpen(false);
                if (replyingTo) onSetReplyingTo?.(null);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                internalNoteMode
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300'
              }`}
            >
              <Lock className="w-3 h-3" />
              <span>Internal Note</span>
            </button>
          </div>
          {internalNoteMode && (
            <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300 truncate">
              Team-only · Never sent to customer
            </span>
          )}
        </div>
      )}

      {/* Message Input Box */}
      <form ref={formRef} onSubmit={handleComposerSubmit} className={`shrink-0 px-2 sm:px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-3 ${(attachments.length || replyingTo || onAddInternalNote) ? 'pt-1' : 'pt-2 sm:pt-3 border-t border-slate-200 dark:border-slate-800'} bg-white dark:bg-slate-900 flex items-end gap-1 sm:gap-2`}>
        {!internalNoteMode && (
          <>
            <input
              type="file"
              ref={fileInputRef}
              multiple
              onChange={(e) => addFiles(e.target.files)}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`p-2 sm:p-2.5 rounded-xl border transition-colors shrink-0 ${
                attachments.length
                  ? 'bg-emerald-50 text-emerald-600 border-emerald-300'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
              }`}
              title="Attach Image / PDF / Audio / Video"
            >
              <Paperclip className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            {!isSelectedIg && (
              isRecording ? (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                    {formatTimer(recordingSeconds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => stopVoiceRecording(false)}
                    title="Stop recording & preview"
                    className="p-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stopVoiceRecording(true)}
                    title="Cancel recording"
                    className="p-1 rounded-lg text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startVoiceRecording}
                  disabled={sending || (!session.canSend && selectedChat?.transport !== 'cloud_api')}
                  title="Record Voice Note"
                  className="p-2 sm:p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-emerald-600 hover:border-emerald-300 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              )
            )}
          </>
        )}


        <div className="relative flex-1 min-w-0">
          {/* Quick reply picker. Anchored above the composer so it does
              not push the thread around as it opens and closes. */}
          {quickReplyQuery !== null && (
            <div className="absolute bottom-full left-0 right-0 mb-2 max-h-56 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg z-20">
              <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                Quick replies
              </div>
              {matchingQuickReplies.length === 0 ? (
                <div className="px-3 py-3 text-[11px] text-slate-500">
                  {quickReplies.length === 0
                    ? 'No quick replies saved yet. Add them in Settings.'
                    : `No shortcut matches "/${quickReplyQuery}".`}
                </div>
              ) : (
                matchingQuickReplies.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => applyQuickReply(q)}
                    className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors border-b border-slate-50 dark:border-slate-800/60 last:border-0"
                  >
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">/{q.shortcut}</span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-400 truncate">{q.message}</span>
                  </button>
                ))
              )}
            </div>
          )}

          <textarea
            ref={composerRef}
            rows={1}
            enterKeyHint="enter"
            placeholder={
              internalNoteMode
                ? 'Write a private team note (never sent to customer)...'
                : 'Message or /quick reply...'
            }
            value={inputText}
            onFocus={() => {
              setTimeout(() => {
                if (!showScrollBottom) scrollToLatest();
              }, 140);
            }}
            onChange={(e) => {
              if (internalNoteMode) {
                setInputText(e.target.value);
              } else {
                handleComposerChange(e.target.value);
              }
            }}
            onPaste={internalNoteMode ? undefined : handleComposerPaste}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuickReplyQuery(null);
                if (replyingTo) onSetReplyingTo?.(null);
                return;
              }
              if (e.key !== 'Enter' || e.nativeEvent?.isComposing) return;
              // Enter picks the top match instead of sending "/price"
              // to the customer as literal text.
              if (!internalNoteMode && matchingQuickReplies.length > 0) {
                e.preventDefault();
                applyQuickReply(matchingQuickReplies[0]);
                return;
              }
              // On mobile virtual keyboards, Return should insert a newline like native WhatsApp
              // (users tap the Send button); on desktop/laptop, Enter sends and Shift+Enter adds a newline.
              const isMobileTouch = typeof window !== 'undefined' && (
                (window.matchMedia?.('(pointer: coarse)')?.matches && !window.matchMedia?.('(pointer: fine)')?.matches)
                || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
              );
              if (!isMobileTouch && !e.shiftKey) {
                e.preventDefault();
                if (internalNoteMode) {
                  if (!savingNote && inputText.trim()) formRef.current?.requestSubmit();
                } else if (!sending && (session.canSend || selectedChat?.transport === 'cloud_api') && (inputText.trim() || attachments.length)) {
                  formRef.current?.requestSubmit();
                }
              }
            }}
            className={`block w-full px-3 sm:px-4 py-2 md:py-2.5 text-[13px] md:text-xs placeholder:text-xs placeholder:leading-normal leading-snug rounded-xl border focus:outline-none focus:ring-2 text-slate-800 dark:text-slate-200 resize-none max-h-32 overflow-y-hidden ${
              internalNoteMode
                ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 focus:ring-amber-500'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
            }`}
          />
        </div>

        {/* Emoji & AI actions only in WhatsApp mode */}
        {!internalNoteMode && (
          <>
            {/* Emoji picker (desktop; mobile keyboards include native emoji picker) */}
            <div className="relative shrink-0 hidden sm:block">
              {emojiOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setEmojiOpen(false)} />
                  <div className="absolute bottom-full right-0 mb-2 z-20 w-64 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg">
                    <div className="grid grid-cols-10 gap-0.5">
                      {EMOJIS.map((e) => (
                        <button
                          key={e}
                          type="button"
                          onClick={() => insertEmoji(e)}
                          className="w-6 h-6 flex items-center justify-center text-base leading-none rounded hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => { setEmojiOpen((v) => !v); setAiMenuOpen(false); }}
                title="Insert emoji"
                className="p-2 sm:p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500 hover:border-amber-300 transition-colors shrink-0"
              >
                <Smile className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>

            {/* AI actions. A menu rather than one guessed action - the
                agent decides what should happen to what they wrote. */}
            <div className="relative shrink-0">
              {aiMenuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setAiMenuOpen(false)} />
                  <div className="absolute bottom-full right-0 mb-2 z-20 w-60 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">AI assist</span>
                      <AiUsageMeter compact limits={planLimits} usage={planUsage} />
                    </div>
                    {AI_ACTIONS.map((a) => {
                      const blocked = a.needsDraft && !inputText.trim();
                      return (
                        <button
                          key={a.mode}
                          type="button"
                          disabled={blocked}
                          onClick={() => handleAiDraft(a.mode)}
                          title={blocked ? 'Type a message first' : a.hint}
                          className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors border-b border-slate-50 dark:border-slate-800/60 last:border-0"
                        >
                          <span className="block text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                            {a.label}
                          </span>
                          <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                            {a.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => { setAiMenuOpen((v) => !v); setEmojiOpen(false); }}
                disabled={aiDrafting}
                className="p-2 sm:p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 disabled:opacity-50 transition-colors shrink-0"
                title="AI assist"
              >
                {aiDrafting ? (
                  <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                ) : inputText.trim() ? (
                  <Wand2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                )}
              </button>
            </div>
          </>
        )}

        {internalNoteMode ? (
          <button
            type="submit"
            disabled={savingNote || !inputText.trim()}
            title="Save private team note"
            className="px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition-all shrink-0 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{savingNote ? 'Saving...' : 'Save Note'}</span>
          </button>
        ) : (
          <button
            type="submit"
            disabled={sending || (!session.canSend && selectedChat?.transport !== 'cloud_api') || (!inputText.trim() && !attachments.length)}
            title={(session.canSend || selectedChat?.transport === 'cloud_api') ? 'Send' : 'WhatsApp is not connected right now'}
            className="px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </button>
        )}
      </form>
      </>
      )}

      {/* WhatsApp Bubble Action Menu (Desktop Popover + Mobile Bottom Sheet) */}
      {actionMenu && (
        <>
          <div className="fixed inset-0 z-50 bg-black/25 sm:bg-transparent" onClick={() => setActionMenu(null)} />
          <div
            style={
              actionMenu.isMobileSheet
                ? undefined
                : { left: `${actionMenu.x}px`, top: `${actionMenu.y}px` }
            }
            className={
              actionMenu.isMobileSheet
                ? 'fixed inset-x-3 bottom-3 z-[55] bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-2 space-y-1 animate-in fade-in duration-150'
                : 'fixed z-[55] w-48 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl shadow-xl py-1.5 text-xs animate-in fade-in duration-100'
            }
          >
            {actionMenu.isMobileSheet && (
              <div className="px-3 py-1.5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Message Actions</span>
                <button type="button" onClick={() => setActionMenu(null)} className="p-1 text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            {actionMenu.msg.direction !== 'internal' && actionMenu.msg.sender !== 'internal_note' && (
              <button
                type="button"
                onClick={() => triggerReplyTo(actionMenu.msg)}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 sm:py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-lg sm:rounded-none transition cursor-pointer"
              >
                <Reply className="w-4 h-4 text-emerald-600" />
                <span>Reply</span>
              </button>
            )}
            {!isSelectedIg && actionMenu.msg.direction !== 'internal' && actionMenu.msg.sender !== 'internal_note' && (
              <button
                type="button"
                onClick={() => {
                  const targets = actionMenu.items || [actionMenu.msg];
                  setActionMenu(null);
                  onForwardMessages?.(targets);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 sm:py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-lg sm:rounded-none transition cursor-pointer"
              >
                <Forward className="w-4 h-4 text-sky-600" />
                <span>{actionMenu.items?.length > 1 ? `Forward (${actionMenu.items.length})` : 'Forward'}</span>
              </button>
            )}
            {actionMenu.msg.message_text && (
              <button
                type="button"
                onClick={() => {
                  const target = actionMenu.msg;
                  setActionMenu(null);
                  handleCopyMessages([target]);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 sm:py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-lg sm:rounded-none transition cursor-pointer"
              >
                <Copy className="w-4 h-4 text-slate-500" />
                <span>Copy text</span>
              </button>
            )}
            {(!actionMenu.items || actionMenu.items.length === 1) && canEditMessage(actionMenu.msg) && onEditMessage && (
              <button
                type="button"
                onClick={() => {
                  const target = actionMenu.msg;
                  setActionMenu(null);
                  setEditTargetMsg(target);
                  setEditText(target.message_text || '');
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 sm:py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-lg sm:rounded-none transition cursor-pointer"
              >
                <Pencil className="w-4 h-4 text-emerald-600" />
                <span>Edit</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const targets = actionMenu.items || [actionMenu.msg];
                setActionMenu(null);
                setSelectMode(true);
                setSelectedMsgIds(new Set(targets.map((t) => t.id)));
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 sm:py-2 text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-lg sm:rounded-none transition cursor-pointer"
            >
              <CheckSquare className="w-4 h-4 text-indigo-500" />
              <span>Select messages</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const targets = actionMenu.items || [actionMenu.msg];
                setActionMenu(null);
                setDeleteTargetMsgs(targets);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2.5 sm:py-2 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg sm:rounded-none transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>{actionMenu.items?.length > 1 ? `Delete (${actionMenu.items.length})` : 'Delete'}</span>
            </button>
          </div>
        </>
      )}

      {/* Delete Confirmation Modal (WhatsApp-style clear action buttons) */}
      <Modal
        open={deleteTargetMsgs.length > 0}
        onClose={() => !deletingMsgs && setDeleteTargetMsgs([])}
        title={`Delete ${deleteTargetMsgs.length === 1 ? 'message' : `${deleteTargetMsgs.length} messages`}?`}
        size="sm"
        zIndex="z-[70]"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-zinc-300">
            {canDeleteForEveryone
              ? 'You can delete these messages for everyone on WhatsApp, or remove them from CRM only.'
              : deleteTargetMsgs.length > 1 && deleteTargetMsgs.some((m) => m.direction === 'outbound')
                ? 'Customer messages cannot be deleted for everyone, so these selected messages can only be deleted for you in CRM.'
                : 'This removes the selected message from CRM chat history for your team.'}
          </p>
          <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
            {canDeleteForEveryone && (
              <Button
                type="button"
                onClick={() => handleConfirmDelete(true)}
                disabled={deletingMsgs}
                className="w-full justify-center !bg-rose-600 hover:!bg-rose-700"
              >
                {deletingMsgs ? 'Deleting...' : 'Delete for everyone'}
              </Button>
            )}
            <Button
              type="button"
              variant={canDeleteForEveryone ? 'outline' : 'primary'}
              onClick={() => handleConfirmDelete(false)}
              disabled={deletingMsgs}
              className={`w-full justify-center ${
                canDeleteForEveryone
                  ? '!border-rose-200 !text-rose-600 hover:!bg-rose-50 dark:!border-rose-800 dark:!text-rose-400 dark:hover:!bg-rose-950/30'
                  : '!bg-rose-600 hover:!bg-rose-700'
              }`}
            >
              {deletingMsgs ? 'Deleting...' : 'Delete for me'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteTargetMsgs([])}
              disabled={deletingMsgs}
              className="w-full justify-center"
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Message Modal */}
      <Modal
        open={Boolean(editTargetMsg)}
        onClose={() => !savingEdit && setEditTargetMsg(null)}
        title="Edit message"
        size="sm"
        zIndex="z-[70]"
      >
        <form onSubmit={handleConfirmEdit} className="space-y-3">
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            rows={4}
            autoFocus
            placeholder="Edit your message..."
            className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
          />
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            Updates your message on the customer&apos;s WhatsApp as well (supported within 15 minutes of sending).
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
            <Button type="button" variant="ghost" onClick={() => setEditTargetMsg(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={savingEdit || !editText.trim()}
              className="!bg-emerald-600 hover:!bg-emerald-700"
            >
              {savingEdit ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
