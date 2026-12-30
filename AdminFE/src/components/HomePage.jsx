import React from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, Inbox, Mail, MessageCircle, Smartphone } from 'lucide-react';
import { Card, ErrorNote, Loading, Stat } from './monitoring/shared';

const people = (n, one, many) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** The first page: things to do on top, the numbers of the business below. */
export default function HomePage({ stats, leads, error }) {
  if (!stats && !leads) return error ? <ErrorNote message={error} /> : <Loading />;
  const counts = leads?.counts;
  const todo = [
    counts?.needs > 0 && { href: '#leads//needs', icon: AlertTriangle, title: people(counts.needs, 'lead needs your own answer', 'leads need your own answer'), note: 'AI was not sure about these.' },
    counts?.waiting > 0 && { href: '#leads//waiting', icon: MessageCircle, title: people(counts.waiting, 'lead is waiting for a reply', 'leads are waiting for a reply'), note: 'They wrote last.' },
    counts?.followup > 0 && { href: '#leads//followup', icon: Clock, title: people(counts.followup, 'lead has not answered for 2 days', 'leads have not answered for 2 days'), note: 'Send a short reminder.' },
    stats?.pendingRequests > 0 && { href: '#requests', icon: Inbox, title: people(stats.pendingRequests, 'access request to check', 'access requests to check'), note: 'Check the details, then open the account.' },
    leads && leads.whatsapp !== 'connected' && { href: '#leads', icon: Smartphone, title: 'Your WhatsApp is not connected', note: 'Connect it on the Leads page to receive and answer messages.' },
    leads?.email === 'error' && { href: '#leads', icon: Mail, title: 'Gmail is not working', note: 'New emails from leads do not arrive. See why on the Leads page.' },
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <ErrorNote message={error} />
      <Card title="Needs your attention">
        {todo.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-zinc-800 -my-1">
            {todo.map(({ href, icon: Icon, title, note }) => (
              <li key={title}>
                <a href={href} className="flex items-center gap-3 py-3 px-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-800/60">
                  <Icon size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{title}</span>
                    <span className="block text-xs text-slate-500 dark:text-zinc-400">{note}</span>
                  </span>
                  <ChevronRight size={16} className="ml-auto text-slate-400 shrink-0" />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-zinc-400"><CheckCircle2 size={17} className="text-emerald-600" /> All done. Nothing is waiting for you.</p>
        )}
      </Card>

      {counts && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold">Leads</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="New" value={counts.new} note="No conversation yet" />
            <Stat label="Talking" value={counts.talking} note="Both sides have written" />
            <Stat label="Demo" value={counts.demo} note="Asked for a demo or call" />
            <Stat label="Customers" value={counts.customer} note="Account opened" />
          </div>
        </section>
      )}

      {stats && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold">Agencies</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="All agencies" value={stats.totalAgencies} note="With an account" />
            <Stat label="Paying" value={stats.activePaid} note="On a running paid plan" />
            <Stat label="On free trial" value={stats.onTrial} note="Trial still running" />
            <Stat label="Expired or paused" value={stats.expired + stats.paused} note={`${stats.expired} expired, ${stats.paused} paused`} />
          </div>
        </section>
      )}
    </div>
  );
}
