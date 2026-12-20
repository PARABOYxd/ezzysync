import React, { useState } from 'react';
import { X, Briefcase, FileEdit, Plane, Wallet, ListChecks, FolderOpen, Copy, Check } from 'lucide-react';
import LeadTab from './LeadTab.jsx';
import DetailsTab from './DetailsTab.jsx';
import TripTab from './TripTab.jsx';
import MoneyTab from './MoneyTab.jsx';
import TasksTab from './TasksTab.jsx';
import MediaGalleryTab from './MediaGalleryTab.jsx';
import { dueState } from './helpers';
import { resolveChatDisplayName } from '../../../utils/whatsappMessageFormatters';
import { useToast } from '../../../hooks/useToast.jsx';
import { scrollFocusedInputIntoView } from '../../../hooks/useMobileViewport.js';

const TABS = [
  { key: 'lead', label: 'Lead', icon: Briefcase },
  { key: 'details', label: 'Details', icon: FileEdit },
  { key: 'trip', label: 'Trip', icon: Plane },
  { key: 'money', label: 'Money', icon: Wallet },
  { key: 'tasks', label: 'Tasks', icon: ListChecks },
  { key: 'media', label: 'Media', icon: FolderOpen },
];

/**
 * Everything about the person in the open chat, so the agent never has to
 * leave the conversation: lead stage/owner/details, quotes and bookings,
 * payments, follow-ups and notes.
 *
 * Each tab loads its own data when it is shown, so opening a chat costs one
 * request for the visible tab rather than all of them.
 */
export default function CustomerWorkspace({ chat, onClose, activeTab, onTabChange, messages = [], ...props }) {
  const toast = useToast();
  // Kept across chats on purpose: an agent working through payments stays on Money.
  const [internalTab, setInternalTab] = useState('lead');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const tab = activeTab ?? internalTab;
  const setTab = onTabChange || setInternalTab;

  const isIg = chat?.transport === 'instagram' || String(chat?.jid || '').startsWith('ig:');
  const igHandle = isIg ? String(chat?.jid || '').replace(/^ig:/, '') || chat?.phone : '';
  const displayName = resolveChatDisplayName(chat);
  const pushName = String(chat?.push_name || '').trim();
  const showPushName = pushName && pushName !== displayName && pushName !== 'WhatsApp Contact' && pushName !== 'Guest';
  const rawPhone = chat?.phone ? `+${String(chat.phone).replace(/^\+/, '')}` : '';

  const handleCopyPhone = async () => {
    if (!rawPhone) return;
    try {
      await navigator.clipboard.writeText(rawPhone);
      setCopiedPhone(true);
      toast.success('Phone number copied');
      setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      toast.error('Could not copy phone number');
    }
  };

  const due = dueState(chat.lead_next_follow_up_date);
  const mediaCount = (props.chatMediaFiles || []).filter((m) => !m.deleted_at).length;
  const badges = {
    money: Number(chat.remaining || 0) > 0 ? '₹' : null,
    tasks: due === 'overdue' || due === 'today' ? '!' : null,
    media: mediaCount > 0 ? (mediaCount > 99 ? '99+' : String(mediaCount)) : null,
  };

  return (
    <div className="w-full h-full border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col shrink-0">
      {/* Who */}
      <div className="px-3.5 pt-3 pb-2.5 sm:px-4 sm:pt-4 sm:pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                {displayName || (isIg ? `@${igHandle}` : rawPhone || 'Guest')}
              </p>
              {showPushName && (
                <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate" title="WhatsApp profile name">
                  ~{pushName}
                </span>
              )}
            </div>
            {!isIg && rawPhone && (
              <div className="flex items-center gap-1.5 mt-0.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">{rawPhone}</p>
                <button
                  type="button"
                  onClick={handleCopyPhone}
                  className="inline-flex items-center justify-center p-1 rounded-md text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  title="Copy phone number"
                  aria-label="Copy phone number"
                >
                  {copiedPhone ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                </button>
              </div>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 -mr-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              aria-label="Close customer panel"
              title="Close details"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Customer details" className="mt-2.5 sm:mt-3 grid grid-cols-6 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                id={`ws-tab-${key}`}
                aria-selected={active}
                aria-controls="ws-panel"
                onClick={() => setTab(key)}
                className={`relative flex flex-col items-center gap-0.5 py-1.5 px-1 rounded-lg text-[10px] font-bold transition cursor-pointer min-w-0 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate w-full text-center">{label}</span>
                {badges[key] && (
                  <span className={`absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-1 rounded-full text-[8px] leading-[14px] text-white ${key === 'tasks' && due === 'overdue' ? 'bg-rose-500' : key === 'media' ? 'bg-emerald-600' : 'bg-amber-500'}`}>
                    {badges[key]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div
        id="ws-panel"
        role="tabpanel"
        aria-labelledby={`ws-tab-${tab}`}
        onFocusCapture={scrollFocusedInputIntoView}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 pb-[max(2rem,env(safe-area-inset-bottom))] scroll-pb-24"
      >
        {tab === 'lead' && <LeadTab chat={chat} onGoToTab={setTab} {...props} />}
        {tab === 'details' && <DetailsTab chat={chat} {...props} />}
        {tab === 'trip' && <TripTab chat={chat} {...props} />}
        {tab === 'money' && <MoneyTab chat={chat} {...props} />}
        {tab === 'tasks' && <TasksTab chat={chat} {...props} />}
        {tab === 'media' && <MediaGalleryTab chatMediaFiles={props.chatMediaFiles} messages={messages} onViewMedia={props.onViewMedia} />}
      </div>
    </div>
  );
}
