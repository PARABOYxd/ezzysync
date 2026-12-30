import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, FileText, Mail, MessageCircle, Search, Smartphone } from 'lucide-react';
import api from '../../api';
import { goTo } from '../../utils/useRoute';
import { usePolling } from '../../utils/usePolling';
import { Badge, buttonClass, ErrorNote, inputClass, Loading } from '../monitoring/shared';
import { errorText, leadTitle, shortTime, statusOf } from './shared';
import ChannelsPanel from './ChannelsPanel';
import LeadChat from './LeadChat';

const FILTERS = [
  ['open', 'Open'], ['waiting', 'Waiting for a reply'], ['needs', 'Needs your answer'], ['followup', 'No answer for 2 days'], ['new', 'New'], ['talking', 'Talking'], ['demo', 'Demo'],
  ['customer', 'Customers'], ['closed', 'Closed'], ['ignored', 'Not leads'],
];
const EMPTY = {
  open: 'No open leads. Website forms, WhatsApp messages and emails show up here.',
  followup: 'Nobody to remind. Leads who do not answer for 2 days show up here.',
  waiting: 'Nobody is waiting for a reply.',
};

const CHANNEL_ICONS = { whatsapp: [Smartphone, 'WhatsApp'], email: [Mail, 'Email'], '': [FileText, 'Website form'] };

function LeadRow({ lead, active }) {
  const [Icon, channel] = CHANNEL_ICONS[lead.lastChannel] || CHANNEL_ICONS[''];
  const [, label, tone] = statusOf(lead.status);
  return (
    <li>
      <a
        href={`#leads/${lead.id}`}
        aria-current={active ? 'true' : undefined}
        className={`block px-4 py-3 border-l-4 ${active ? 'border-amber-600 bg-amber-50 dark:bg-amber-500/10' : 'border-transparent hover:bg-slate-50 dark:hover:bg-zinc-800/50'}`}
      >
        <div className="flex items-center gap-2">
          <Icon size={13} aria-label={channel} className="shrink-0 text-slate-400" />
          <span className={`truncate text-sm ${lead.unread ? 'font-black' : 'font-semibold'}`}>{leadTitle(lead)}</span>
          <span className="ml-auto shrink-0 text-[11px] text-slate-500 dark:text-zinc-400">{shortTime(lead.lastMessageAt || lead.createdAt)}</span>
        </div>
        <p className="truncate text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
          {lead.lastMessage ? `${lead.lastDirection === 'outbound' ? 'You: ' : ''}${lead.lastMessage}` : `Filled the form${lead.agencyName ? ` · ${lead.agencyName}` : ''}`}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
          <Badge tone={tone}>{label}</Badge>
          {lead.needsHuman && <Badge tone="bad" icon={AlertTriangle}>Needs you</Badge>}
          {!lead.needsHuman && lead.aiDraft && <Badge>Reply ready</Badge>}
          {lead.unread > 0 && <span className="ml-auto min-w-5 px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[11px] font-bold text-center">{lead.unread}</span>}
        </div>
      </a>
    </li>
  );
}

/** The admin's own leads: from the website form, the admin's WhatsApp and Gmail. */
export default function LeadsPage({ leadId, firstFilter, onChanged }) {
  const [filter, setFilter] = useState(FILTERS.some(([id]) => id === firstFilter) ? firstFilter : 'open');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(typed.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const load = async () => {
    const run = (latest.current += 1);
    try {
      const res = await api.get('/leads', { params: { filter, search, page } });
      if (run !== latest.current) return;
      setData(res.data);
      setError('');
    } catch (err) {
      if (run === latest.current) setError(errorText(err));
    }
  };
  usePolling(load, 5000);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false; // the polling already loads the first time
    else load();
  }, [filter, search, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = () => { load(); onChanged(); };
  const pages = data?.pagination;

  return (
    <div className="space-y-4">
      {/* On a phone an open chat gets the whole screen. */}
      <div className={leadId ? 'hidden lg:block' : ''}><ChannelsPanel onChanged={changed} /></div>
      <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden h-[calc(100dvh-9rem)] lg:h-[calc(100dvh-12.5rem)] min-h-[480px]">
        {/* On a phone: the list, or the open chat. */}
        <section aria-label="Lead list" className={`${leadId ? 'hidden lg:flex' : 'flex'} flex-col h-full min-h-0 lg:border-r border-slate-200 dark:border-zinc-800`}>
          <div className="p-3 space-y-2.5 border-b border-slate-200 dark:border-zinc-800">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="search" aria-label="Search leads" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, agency, phone or message" className={`${inputClass} w-full !pl-9`} />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500 dark:text-zinc-400">Show</span>
              <select value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} className={`${inputClass} flex-1`}>
                {FILTERS.map(([id, label]) => <option key={id} value={id}>{label}{data ? ` (${data.counts[id]})` : ''}</option>)}
              </select>
            </label>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {error && <div className="p-3"><ErrorNote message={error} /></div>}
            {!data && !error && <Loading />}
            {data && !data.leads.length && <p className="p-6 text-center text-sm text-slate-500 dark:text-zinc-400">{search ? 'No lead matches your search.' : EMPTY[filter] || 'No leads here.'}</p>}
            <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
              {data?.leads.map((lead) => <LeadRow key={lead.id} lead={lead} active={lead.id === leadId} />)}
            </ul>
          </div>
          {pages?.totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 p-2.5 border-t border-slate-200 dark:border-zinc-800 text-xs">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={buttonClass}>Newer</button>
              <span>Page {page} of {pages.totalPages}</span>
              <button type="button" disabled={page >= pages.totalPages} onClick={() => setPage(page + 1)} className={buttonClass}>Older</button>
            </div>
          )}
        </section>
        <section aria-label="Chat" className={`${leadId ? 'block' : 'hidden lg:block'} h-full min-h-0 min-w-0`}>
          {leadId
            ? <LeadChat key={leadId} id={leadId} onBack={() => goTo('leads')} onChanged={changed} />
            : (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-sm text-slate-500 dark:text-zinc-400">
                <MessageCircle size={26} /> Choose a lead to read the chat and reply.
              </div>
            )}
        </section>
      </div>
    </div>
  );
}
