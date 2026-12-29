import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, CheckCheck, Clock, Info, Send, Sparkles, XCircle } from 'lucide-react';
import api from '../../api';
import { usePolling } from '../../utils/usePolling';
import { Badge, buttonClass, ErrorNote, formatDateTime, inputClass, Loading } from '../monitoring/shared';
import { errorText, formatPhone, leadTitle, statusOf } from './shared';
import LeadDetails from './LeadDetails';

const TICKS = {
  sending: [Clock, 'Sending'], sent: [Check, 'Sent'], delivered: [CheckCheck, 'Delivered'], read: [CheckCheck, 'Read'],
  failed: [XCircle, 'Not sent'], unknown: [AlertTriangle, 'Not confirmed'],
};

const CHANNELS = { whatsapp: 'WhatsApp', email: 'Email' };

function Message({ message }) {
  const ours = message.direction === 'outbound';
  const [Icon, label] = TICKS[message.status] || [];
  return (
    <li className={`flex ${ours ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
        ours ? 'bg-amber-100 dark:bg-amber-900/40 rounded-br-md' : 'bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-bl-md'
      }`}
      >
        {message.channel === 'email' && message.subject && <p className="text-xs font-bold mb-1 break-words">{message.subject}</p>}
        <p className="whitespace-pre-wrap break-words">{message.text}</p>
        <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 text-[11px] text-slate-500 dark:text-zinc-400">
          <span>{CHANNELS[message.channel]}</span>
          {message.sentFrom === 'auto' ? <span>Sent by AI</span> : message.aiWritten && <span>Written by AI</span>}
          {message.sentFrom === 'phone' && <span>{message.channel === 'email' ? 'From Gmail' : 'From your phone'}</span>}
          <span>{formatDateTime(message.at)}</span>
          {ours && Icon && (
            <span className={`inline-flex items-center gap-1 ${message.status === 'failed' ? 'text-rose-700 dark:text-rose-300 font-semibold' : message.status === 'read' ? 'text-sky-700 dark:text-sky-300' : ''}`}>
              <Icon size={13} /> {label}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

/** One lead: the chat, the AI's suggestion in the reply box, and the details. */
export default function LeadChat({ id, onBack, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false); // true once you type: AI then never replaces your words
  const [picked, setPicked] = useState(''); // the channel you chose; empty follows the lead
  const [busy, setBusy] = useState(''); // '' | 'send' | 'draft'
  const [showDetails, setShowDetails] = useState(false);
  const latest = useRef(0);
  const bottom = useRef(null);
  const editedRef = useRef(false);
  editedRef.current = edited;

  const show = useCallback((next) => {
    setData(next);
    if (!editedRef.current) setText(next.lead.aiDraft);
  }, []);

  const load = async () => {
    const run = (latest.current += 1);
    try {
      const res = await api.get(`/leads/${id}`);
      if (run !== latest.current) return;
      show(res.data);
      if (res.data.lead.unread > 0) api.post(`/leads/${id}/read`).then(onChanged).catch(() => {});
    } catch (err) {
      if (run !== latest.current) return;
      if (err.response?.status === 404) setMissing(true);
      else setError(errorText(err));
    }
  };
  usePolling(() => { if (!busy) load(); }, 5000, !missing);
  useEffect(() => () => { latest.current += 1; }, []);

  const count = data?.messages.length || 0;
  useLayoutEffect(() => {
    const box = bottom.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [count]);

  /** Runs a change and shows the lead it returns. True when it worked. */
  const act = async (name, request) => {
    latest.current += 1; // drop any reload on its way: it would show the old state
    setBusy(name);
    setError('');
    try {
      const { data: next } = await request();
      latest.current += 1;
      return next;
    } catch (err) {
      setError(errorText(err));
      return null;
    } finally {
      setBusy('');
    }
  };

  const channels = data?.lead.channels || [];
  const channel = [picked, data?.lead.draftChannel, channels[0]].find((c) => channels.includes(c));
  /** An email is written differently, so an untouched AI reply is written again. */
  const pick = (next) => {
    setPicked(next);
    if (!edited && text && next !== channel) writeDraft(next);
  };
  const send = async () => {
    const next = await act('send', () => api.post(`/leads/${id}/send`, { text, channel }));
    if (!next) return load();
    setEdited(false);
    setData(next);
    setText(next.lead.aiDraft);
    return onChanged();
  };
  const writeDraft = async (wanted) => {
    const next = await act('draft', () => api.post(`/leads/${id}/draft`, { channel: wanted }));
    if (!next) return;
    setEdited(false);
    setData(next);
    setText(next.lead.aiDraft);
    onChanged();
  };
  const update = async (changes) => {
    // Not shown as busy: leaving a details box by clicking Send must still send.
    const next = await act('', () => api.patch(`/leads/${id}`, changes));
    if (!next) return false;
    show(next);
    onChanged();
    return true;
  };

  if (missing) return <div className="p-6 space-y-3 text-sm"><p>This lead was not found.</p><button type="button" onClick={onBack} className={buttonClass}>Back to leads</button></div>;
  if (!data) return error ? <div className="p-4"><ErrorNote message={error} /></div> : <Loading />;

  const { lead, messages, drafting, aiReady } = data;
  const [, statusLabel, tone] = statusOf(lead.status);
  const writing = busy === 'draft' || (drafting && !lead.aiDraft);
  const newSuggestion = edited && lead.aiDraft && lead.aiDraft !== text;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center gap-2.5 px-3 sm:px-4 py-3 border-b border-slate-200 dark:border-zinc-800">
          <button type="button" aria-label="Back to leads" onClick={onBack} className="p-1.5 -ml-1 rounded-lg lg:hidden"><ArrowLeft size={18} /></button>
          <div className="min-w-0">
            <h2 className="text-sm font-bold truncate">{leadTitle(lead)}</h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">{[lead.name && lead.agencyName, formatPhone(lead.phone), lead.city].filter(Boolean).join(' · ') || lead.email || 'Number hidden by WhatsApp'}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Badge tone={tone}>{statusLabel}</Badge>
            <button type="button" aria-label="Details" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)} className={`${buttonClass} xl:hidden`}><Info size={14} /><span className="hidden sm:inline">Details</span></button>
          </div>
        </div>

        {showDetails && <div className="xl:hidden max-h-[60%] overflow-y-auto border-b border-slate-200 dark:border-zinc-800"><LeadDetails data={data} onUpdate={update} /></div>}

        <ul ref={bottom} aria-label="Messages" className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-2.5 bg-slate-50 dark:bg-zinc-950/60">
          {messages.map((m) => <Message key={m.id} message={m} />)}
          {!messages.length && <li className="text-center text-sm text-slate-500 dark:text-zinc-400 py-10">No messages yet. Write the first one below.</li>}
        </ul>

        {error && <div className="px-3 sm:px-4 pt-3"><ErrorNote message={error} /></div>}
        {lead.status === 'ignored' ? (
          <p className="p-4 text-sm text-slate-500 dark:text-zinc-400 border-t border-slate-200 dark:border-zinc-800">Marked as not a lead. Change the status in Details to write again.</p>
        ) : (
          <div className="p-3 sm:p-4 space-y-2.5 border-t border-slate-200 dark:border-zinc-800">
            {lead.needsHuman && (
              <p className="flex items-start gap-2 text-xs rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 px-3 py-2">
                <AlertTriangle size={14} className="shrink-0 mt-px" /> <span><b>Answer this one yourself.</b> {lead.aiNote}</span>
              </p>
            )}
            {newSuggestion && (
              <button type="button" onClick={() => { setText(lead.aiDraft); setEdited(false); }} className={buttonClass}><Sparkles size={13} /> Use the AI reply instead of mine</button>
            )}
            {channels.length > 1 && (
              <div role="group" aria-label="Send by" className="flex items-center gap-1.5 text-xs">
                <span className="font-semibold text-slate-500 dark:text-zinc-400 mr-1">Send by</span>
                {channels.slice().sort().reverse().map((c) => (
                  <button key={c} type="button" aria-pressed={c === channel} disabled={Boolean(busy)} onClick={() => pick(c)} className={`${buttonClass} !py-1.5 ${c === channel ? '!border-amber-600 !text-amber-800 dark:!text-amber-300 !bg-amber-50 dark:!bg-amber-500/10' : ''}`}>{CHANNELS[c]}</button>
                ))}
              </div>
            )}
            <label className="block space-y-1.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                {writing ? <><Sparkles size={13} className="animate-pulse" /> AI is writing a reply…</> : !edited && text ? <><Sparkles size={13} /> AI reply. Check it, change it, then send.</> : 'Your reply'}
              </span>
              <textarea
                rows={4}
                maxLength={4000}
                value={text}
                disabled={busy === 'send'}
                onChange={(e) => { setText(e.target.value); setEdited(e.target.value !== ''); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && !busy) send(); }}
                placeholder="Write a message"
                className={`${inputClass} w-full !text-sm resize-y`}
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => writeDraft(channel)} disabled={Boolean(busy) || !aiReady} title={aiReady ? undefined : 'Add GEMINI_API_KEY on the admin server'} className={buttonClass}>
                <Sparkles size={13} /> {lead.aiDraft ? 'Write again' : 'Write with AI'}
              </button>
              <button type="button" onClick={send} disabled={Boolean(busy) || !text.trim() || !channel} className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed">
                <Send size={15} /> {busy === 'send' ? 'Sending…' : channel ? `Send ${channel === 'email' ? 'email' : 'on WhatsApp'}` : 'No way to write'}
              </button>
            </div>
          </div>
        )}
      </div>
      <aside aria-label="Lead details" className="hidden xl:block w-72 shrink-0 overflow-y-auto border-l border-slate-200 dark:border-zinc-800"><LeadDetails data={data} onUpdate={update} /></aside>
    </div>
  );
}
