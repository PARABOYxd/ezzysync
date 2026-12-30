import React, { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import LoginModal from './components/LoginModal';
import Sidebar, { PAGES } from './components/Sidebar';
import HomePage from './components/HomePage';
import LeadsPage from './components/leads/LeadsPage';
import AccessRequestsTab from './components/AccessRequestsTab';
import RegisteredAgenciesTab from './components/RegisteredAgenciesTab';
import MonitoringTab from './components/monitoring/MonitoringTab';
import { useRoute } from './utils/useRoute';
import { usePolling } from './utils/usePolling';
import api from './api';

const THEME_KEY = 'ezzysync_master_theme';

export default function App() {
  const { user, loading: authLoading, logout } = useAuth();
  const route = useRoute();
  const page = Object.hasOwn(PAGES, route.page) ? route.page : 'home';
  const [stats, setStats] = useState(null);
  const [leads, setLeads] = useState(null);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem(THEME_KEY) === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Numbers for the menu badges and Home. One part failing must not hide the other.
  const loadNumbers = useCallback(async () => {
    const [s, l] = await Promise.allSettled([api.get('/stats'), api.get('/leads/summary')]);
    if (s.status === 'fulfilled') setStats(s.value.data.stats);
    if (l.status === 'fulfilled') setLeads(l.value.data);
    setError(s.status === 'rejected' || l.status === 'rejected' ? 'Some numbers could not be loaded. Trying again shortly.' : '');
  }, []);
  usePolling(loadNumbers, 30000, Boolean(user));

  useEffect(() => {
    if (user) loadNumbers();
    window.scrollTo(0, 0);
  }, [page, user, loadNumbers]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!user) return <LoginModal />;

  const badges = { leads: leads?.counts.waiting || 0, requests: stats?.pendingRequests || 0 };
  const { title, note } = PAGES[page];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 font-sans">
      <Sidebar
        page={page}
        badges={badges}
        user={user}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode(!darkMode)}
        onLogout={logout}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      />
      <div className="lg:pl-60">
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center gap-3 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800">
          <button type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)} className="relative p-2 -ml-2 rounded-lg text-slate-600 dark:text-zinc-300">
            <Menu size={20} />
            {badges.leads + badges.requests > 0 && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-amber-600" />}
          </button>
          <span className="font-bold">{title}</span>
        </header>
        <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-7 space-y-5">
          <div>
            <h1 className="hidden lg:block text-xl font-black tracking-tight">{title}</h1>
            <p className="text-sm text-slate-500 dark:text-zinc-400">{note}</p>
          </div>
          {page === 'home' && <HomePage stats={stats} leads={leads} error={error} />}
          {page === 'leads' && <LeadsPage leadId={route.id} firstFilter={route.filter} onChanged={loadNumbers} />}
          {page === 'requests' && <AccessRequestsTab onApproved={loadNumbers} />}
          {page === 'agencies' && <RegisteredAgenciesTab onAgencyUpdated={loadNumbers} />}
          {page === 'monitoring' && <MonitoringTab />}
        </main>
      </div>
    </div>
  );
}
