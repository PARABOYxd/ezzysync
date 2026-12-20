import React, { useEffect, useMemo, useState } from 'react';
import { Search, Send, Check, Forward, Loader2, User } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import Button from '../ui/Button.jsx';
import { whatsappWebService } from '../../services/whatsappWebService';
import { useToast } from '../../hooks/useToast.jsx';
import { resolveChatDisplayName } from '../../utils/whatsappMessageFormatters';

export default function ForwardMessagesModal({
  open,
  onClose,
  messagesToForward = [],
  chats = [],
  onForwarded,
}) {
  const [search, setSearch] = useState('');
  const [selectedChatIds, setSelectedChatIds] = useState(() => new Set());
  const [sending, setSending] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (open) {
      setSearch('');
      setSelectedChatIds(new Set());
      setSending(false);
    }
  }, [open]);

  const forwardableChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (chats || [])
      .filter((c) => !c.isDraft && c.transport !== 'instagram')
      .filter((c) => {
        if (!q) return true;
        const name = (resolveChatDisplayName(c) || '').toLowerCase();
        const phone = String(c.phone || '').toLowerCase();
        return name.includes(q) || phone.includes(q);
      });
  }, [chats, search]);

  const toggleChat = (chatId) => {
    setSelectedChatIds((prev) => {
      const next = new Set(prev);
      if (next.has(chatId)) {
        next.delete(chatId);
      } else {
        if (next.size >= 10) {
          toast.error('You can forward to at most 10 chats at a time.');
          return prev;
        }
        next.add(chatId);
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (selectedChatIds.size === 0 || messagesToForward.length === 0) return;

    setSending(true);
    try {
      const res = await whatsappWebService.forwardMessages(
        messagesToForward.map((m) => m.id),
        Array.from(selectedChatIds)
      );
      const count = res?.forwardedCount || 0;
      const failCount = res?.failures?.length || 0;
      if (failCount > 0) {
        toast.info(`Forwarded ${count} message(s); ${failCount} recipient(s) could not receive.`);
      } else {
        toast.success(`Forwarded to ${selectedChatIds.size} chat${selectedChatIds.size === 1 ? '' : 's'}.`);
      }
      onForwarded?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not forward selected messages.');
    } finally {
      setSending(false);
    }
  };

  const msgSummary = (() => {
    if (messagesToForward.length === 0) return '';
    if (messagesToForward.length > 1) return `${messagesToForward.length} messages selected`;
    const m = messagesToForward[0];
    if (m.message_text) return m.message_text.slice(0, 90);
    if (m.message_type === 'image') return '📷 Photo';
    if (m.message_type === 'video') return '🎥 Video';
    if (m.message_type === 'audio') return '🎤 Voice Note';
    return '📄 Document / Attachment';
  })();

  return (
    <Modal open={open} onClose={() => !sending && onClose()} title="Forward message to…" size="md" zIndex="z-[70]">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-xs text-slate-600 dark:text-zinc-300 flex items-center gap-2">
          <Forward size={14} className="text-emerald-600 shrink-0" />
          <span className="truncate">{msgSummary}</span>
        </div>

        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search customer name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 dark:text-zinc-100"
          />
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200/80 dark:border-zinc-800 rounded-xl">
          {forwardableChats.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No WhatsApp conversations found.
            </div>
          ) : (
            forwardableChats.map((chat) => {
              const checked = selectedChatIds.has(chat.id);
              const name = resolveChatDisplayName(chat);
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => toggleChat(chat.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition cursor-pointer ${
                    checked
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
                      {name ? name.charAt(0).toUpperCase() : <User size={14} />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate">
                        {name || `+${chat.phone}`}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        +{chat.phone}
                        {chat.transport === 'cloud_api' ? ' · Cloud API' : ''}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition ${
                      checked
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                    }`}
                  >
                    {checked && <Check size={12} strokeWidth={3} />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
          <span className="text-xs text-slate-500">
            {selectedChatIds.size > 0
              ? `${selectedChatIds.size} chat${selectedChatIds.size === 1 ? '' : 's'} selected`
              : 'Pick 1 or more chats'}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={sending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={sending || selectedChatIds.size === 0}
              className="!bg-emerald-600 hover:!bg-emerald-700"
            >
              {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {sending ? 'Forwarding...' : `Forward${selectedChatIds.size > 0 ? ` (${selectedChatIds.size})` : ''}`}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
