import React from 'react';
import { Activity, Building2, Compass, Home, Inbox, LogOut, MessageCircle, Moon, Sun, X } from 'lucide-react';

export const PAGES = {
  home: { label: 'Home', title: 'Home', note: 'What needs you today, and how the business is doing.', icon: Home },
  leads: { label: 'Leads', title: 'Leads', note: 'People who may buy EzzySync, from the website form, WhatsApp and email.', icon: MessageCircle },
  requests: { label: 'Access requests', title: 'Access requests', note: 'Check who filled the form, then open or refuse their account.', icon: Inbox },
  agencies: { label: 'Agencies', title: 'Agencies', note: 'Every agency with an account: plan, wallet, login and status.', icon: Building2 },
  monitoring: { label: 'Monitoring', title: 'Monitoring', note: 'Servers, logs, storage, files and AI usage.', icon: Activity },
};

const GROUPS = [
  ['', ['home']],
  ['Sales', ['leads', 'requests']],
  ['Customers', ['agencies']],
  ['System', ['monitoring']],
];

/** The main menu: always there on a computer, a drawer on a phone. */
export default function Sidebar({ page, badges, user, darkMode, onToggleTheme, onLogout, open, onClose }) {
  return (
    <>
      {open && <button type="button" aria-label="Close menu" onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden" />}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-60 flex flex-col bg-white dark:bg-zinc-900 border-r border-slate-200 dark:border-zinc-800 transition-transform lg:translate-x-0 lg:visible ${
          open ? 'translate-x-0' : '-translate-x-full invisible'
        }`}
      >
        <div className="h-16 px-4 flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center">
            <Compass size={20} />
          </div>
          <div className="min-w-0">
            <div className="font-black text-base tracking-tight">EzzySync <span className="text-amber-600 dark:text-amber-400">HQ</span></div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 -mt-0.5">Master admin</div>
          </div>
          <button type="button" aria-label="Close menu" onClick={onClose} className="ml-auto p-2 rounded-lg text-slate-500 lg:hidden"><X size={18} /></button>
        </div>

        <nav aria-label="Main menu" className="flex-1 overflow-y-auto px-3 py-2 space-y-4">
          {GROUPS.map(([group, ids]) => (
            <div key={group || 'top'} className="space-y-0.5">
              {group && <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-zinc-500">{group}</div>}
              {ids.map((id) => {
                const { label, icon: Icon } = PAGES[id];
                const active = page === id;
                return (
                  <a
                    key={id}
                    href={`#${id}`}
                    onClick={onClose}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                      active
                        ? 'bg-amber-100 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300'
                        : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Icon size={17} className="shrink-0" />
                    <span className="truncate">{label}</span>
                    {badges[id] > 0 && (
                      <span className="ml-auto min-w-5 px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[11px] font-bold text-center tabular-nums">
                        {badges[id] > 99 ? '99+' : badges[id]}
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-zinc-800 space-y-2 shrink-0">
          <div className="px-1 min-w-0">
            <div className="text-xs font-bold truncate">{user?.name || 'Master Admin'}</div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">{user?.email}</div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onToggleTheme} title="Toggle theme" className="p-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800">
              {darkMode ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button type="button" onClick={onLogout} className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800">
              <LogOut size={14} /> Log out
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
