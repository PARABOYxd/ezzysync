import React, { useState, useEffect, useRef, Suspense } from 'react';
import PageLoader from '../components/common/PageLoader.jsx';
import { Outlet, useLocation, Link } from 'react-router-dom';
import Sidebar from '../components/layout/Sidebar.jsx';
import Topbar from '../components/layout/Topbar.jsx';
import NotificationBell from '../components/layout/NotificationBell.jsx';
import AccountBanner from '../components/layout/AccountBanner.jsx';
import LeadPoolButton from '../components/layout/LeadPoolButton.jsx';
import InstallAppButton from '../components/layout/InstallAppButton.jsx';
import ThemeToggle from '../components/layout/ThemeToggle.jsx';
import { Plus, Compass, Bot } from 'lucide-react';
import MountWhenOpened from '../components/common/MountWhenOpened.jsx';
import lazyPage from '../utils/lazyPage.js';

// Loaded after first paint: neither is needed to show the page.
const ProductTour = lazyPage(() => import('../components/common/ProductTour.jsx'));
const LeadFormDrawer = lazyPage(() => import('../components/lead/LeadFormDrawer.jsx'));
const PlanPickerModal = lazyPage(() => import('../components/billing/PlanPickerModal.jsx'));
const AiChoiceModal = lazyPage(() => import('../components/ai/AiChoiceModal.jsx'));
const AiWalletTopUpModal = lazyPage(() => import('../components/billing/AiWalletTopUpModal.jsx'));
import { useAuth } from '../hooks/useAuth.jsx';
import { usePlanStatus } from '../hooks/usePlanStatus.js';
import { useTenantWebSocket } from '../hooks/useTenantWebSocket.js';
import { useMobileViewport, scrollFocusedInputIntoView } from '../hooks/useMobileViewport.js';

import ImpersonationBanner from '../components/common/ImpersonationBanner.jsx';

const TITLES = {
  '/dashboard': 'Dashboard',
  '/leads': 'Leads',
  '/follow-ups': 'Follow-ups',
  '/customers': 'Customers',
  '/pipeline': 'Pipeline',
  '/bookings': 'Bookings',
  '/upcoming-trips': 'Upcoming Trips',
  '/whatsapp-chat': 'Live Chat (WhatsApp & Instagram)',
  '/tour-batches': 'Group Tours',
  '/invoices': 'Invoices',
  '/quotations': 'Quotations',
  '/profile': 'Profile',
  '/settings': 'Settings',
  '/hotels': 'Hotels & Stays',
  '/guide': 'User Guide',
  '/team': 'Team',
  '/billing': 'Billing & Analytics',
  '/expenses': 'Expenses',
};

export default function DashboardLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const location = useLocation();
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletReason, setWalletReason] = useState(null);
  const [aiChoiceOpen, setAiChoiceOpen] = useState(false);
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  // Whether access has lapsed is the server's answer, not a sum over the JWT.
  const { inGrace, graceEndsAt, lapsedPlanId, aiControl, refresh: refreshPlan } = usePlanStatus();
  const needsAiChoice = isAdmin && aiControl?.needsChoice === true;

  const [aiTypingStatus, setAiTypingStatus] = useState(null); // { chatId, customerName, phone }

  // <main> is the scroller, not the window, so the router never resets it:
  // opening a page from the bottom of another one landed at its bottom too.
  const mainRef = useRef(null);
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [location.pathname]);

  // Pin mobile/PWA shell to visualViewport height so opening the keyboard on
  // iOS/Android shrinks only the scroll/chat area without pushing Topbar/headers off-screen.
  const viewportBox = useMobileViewport();

  useTenantWebSocket((msg) => {
    // Autopilot spends credits with nobody pressing anything; re-reading the
    // plan is what puts the 80% / finished banner on screen.
    if (msg?.type === 'AI_CREDITS_ALERT') refreshPlan();
    if (msg?.type === 'WHATSAPP_AI_TYPING') {
      if (msg.typing) {
        setAiTypingStatus({
          chatId: msg.chatId,
          customerName: msg.customerName,
          phone: msg.phone,
        });
      } else {
        setAiTypingStatus(null);
      }
    }
  });

  // Auto-clear status if no stop event arrives within 25 seconds
  useEffect(() => {
    if (!aiTypingStatus) return;
    const t = setTimeout(() => setAiTypingStatus(null), 25000);
    return () => clearTimeout(t);
  }, [aiTypingStatus]);

  // Any screen can ask for the wallet: the AI meter's "Top up", Profile, and
  // the API layer when an AI call answers "no credits left".
  useEffect(() => {
    const onOpen = (e) => {
      setWalletReason(e?.detail?.reason || null);
      setWalletOpen(true);
      refreshPlan();
    };
    window.addEventListener('ai-wallet:open', onOpen);
    return () => window.removeEventListener('ai-wallet:open', onOpen);
  }, [refreshPlan]);

  // Saving or sending on a view-only account.
  useEffect(() => {
    const onReadOnly = () => {
      setPaywallOpen(true);
      refreshPlan();
    };
    window.addEventListener('plan:read-only', onReadOnly);
    return () => window.removeEventListener('plan:read-only', onReadOnly);
  }, [refreshPlan]);

  // In the days left to renew, the plan picker opens by itself once a day.
  useEffect(() => {
    if (!inGrace || !isAdmin) return;
    const key = `renew_reminder:${user?.tenantId || ''}`;
    const today = new Date().toDateString();
    if (localStorage.getItem(key) === today) return;
    localStorage.setItem(key, today);
    setPaywallOpen(true);
  }, [inGrace, isAdmin, user?.tenantId]);

  // "Keep AI on?" after buying a plan. Closed without an answer it does not
  // reopen by itself this session; the banner stays as the way back.
  useEffect(() => {
    if (!needsAiChoice) return;
    const key = `ai_choice_shown:${user?.tenantId || ''}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    setAiChoiceOpen(true);
  }, [needsAiChoice, user?.tenantId]);

  return (
    // h-dvh on desktop; visualViewport-pinned fixed box on mobile so software
    // keyboards never push the Topbar or chat header above the screen.
    <div
      style={viewportBox ? { height: `${viewportBox.height}px`, top: `${viewportBox.top}px` } : undefined}
      className={`flex ${viewportBox ? 'fixed inset-x-0' : 'h-dvh'} overflow-hidden bg-[var(--bg-page)] text-[var(--text-main)]`}
    >
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <ImpersonationBanner />
        <Topbar 
          title={TITLES[location.pathname] || (location.pathname.startsWith('/customers/') ? 'Customer Profile' : 'Dashboard')} 
          onMenuClick={() => setSidebarOpen(true)} 
          actions={
            <>
              {aiTypingStatus && (
                <Link
                  to="/whatsapp-chat"
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition shadow-xs shrink-0 animate-pulse"
                  title="Gemini AI Auto-Pilot is actively replying to a customer right now"
                >
                  <Bot size={14} className="text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden xs:inline">AI Replying:</span>
                  <span className="max-w-[85px] sm:max-w-[130px] truncate">{aiTypingStatus.customerName || aiTypingStatus.phone || 'Customer'}</span>
                  <span className="inline-flex gap-0.5 ml-0.5">
                    <span className="w-1 h-1 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-bounce [animation-delay:-0.3s]" />
                    <span className="w-1 h-1 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-bounce [animation-delay:-0.15s]" />
                    <span className="w-1 h-1 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-bounce" />
                  </span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('start-product-tour'))}
                title="Explore App Tour"
                className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-500/30 transition shadow-xs cursor-pointer shrink-0"
              >
                <Compass size={13} className="text-brand-600 dark:text-brand-400" />
                <span>Tour</span>
              </button>
              <LeadPoolButton />
              <button
                id="tour-quick-add"
                className="btn-primary flex items-center gap-1.5 h-8 px-3 text-xs shrink-0" 
                onClick={() => setAddOpen(true)}
              >
                <Plus size={14} /> <span className="hidden sm:inline">Quick Add</span>
              </button>
              <div id="tour-theme-toggle" className="inline-flex shrink-0">
                <ThemeToggle />
              </div>
              <InstallAppButton />
              <NotificationBell />
            </>
          } 
        />

        <AccountBanner onRenew={() => setPaywallOpen(true)} onChooseAi={() => setAiChoiceOpen(true)} />

        <main
          ref={mainRef}
          onFocusCapture={location.pathname === '/whatsapp-chat' ? undefined : scrollFocusedInputIntoView}
          className={`flex-1 min-h-0 w-full max-w-full ${location.pathname === '/whatsapp-chat' ? 'p-0 sm:p-2.5 md:p-3 overflow-hidden flex flex-col' : 'overflow-y-auto overscroll-contain p-3 sm:p-4 md:p-8 pb-[max(2rem,env(safe-area-inset-bottom))] scroll-pb-24 overflow-x-hidden'} bg-[var(--bg-page)]`}
        >
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <MountWhenOpened open={addOpen}>
        <LeadFormDrawer open={addOpen} onClose={() => setAddOpen(false)} />
      </MountWhenOpened>

      <MountWhenOpened open={aiChoiceOpen}>
        <AiChoiceModal open={aiChoiceOpen} onClose={() => setAiChoiceOpen(false)} />
      </MountWhenOpened>

      {/* Plan expired: the same plan picker as Profile, dismissible so the
          read-only workspace stays usable. */}
      <MountWhenOpened open={paywallOpen}>
      <PlanPickerModal
        open={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        title={lapsedPlanId ? 'Your subscription has ended' : 'Your free trial has ended'}
        subtitle={
          inGrace
            ? `AI is paused. Everything else works until ${new Date(graceEndsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, then your account becomes view-only.`
            : 'Your account is view-only and your data is safe. Everything opens again as soon as you pay.'
        }
        footer={
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPaywallOpen(false)}
              className="text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:underline cursor-pointer"
            >
              Not now
            </button>
            <button
              type="button"
              onClick={logout}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 transition cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        }
      />
      </MountWhenOpened>

      {/* AI Wallet top-up: opened by any "Top up" link, and automatically when
          an AI request comes back 429 AI_LIMIT_REACHED (services/api.js). */}
      <MountWhenOpened open={walletOpen}>
        <AiWalletTopUpModal open={walletOpen} reason={walletReason} onClose={() => setWalletOpen(false)} />
      </MountWhenOpened>

      {/* Interactive App Onboarding & Product Tour */}
      <Suspense fallback={null}>
        <ProductTour />
      </Suspense>
    </div>
  );
}
