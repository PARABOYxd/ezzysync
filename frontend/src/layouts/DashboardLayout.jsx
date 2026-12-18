import React, { useState, useEffect, useRef, Suspense } from 'react';
import PageLoader from '../components/common/PageLoader.jsx';
import { Outlet, useLocation, Link } from 'react-router-dom';
import Sidebar from '../components/layout/Sidebar.jsx';
import Topbar from '../components/layout/Topbar.jsx';
import NotificationBell from '../components/layout/NotificationBell.jsx';
import LeadPoolButton from '../components/layout/LeadPoolButton.jsx';
import InstallAppButton from '../components/layout/InstallAppButton.jsx';
import ThemeToggle from '../components/layout/ThemeToggle.jsx';
import ProductTour from '../components/common/ProductTour.jsx';
import { Plus, Lock, Check, Crown, Sparkles, X, Compass, Bot } from 'lucide-react';
import LeadFormDrawer from '../components/lead/LeadFormDrawer.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { openRazorpayCheckout } from '../services/paymentService';
import { usePlanCatalog } from '../hooks/usePlanCatalog.js';
import { usePlanStatus } from '../hooks/usePlanStatus.js';
import { useTenantWebSocket } from '../hooks/useTenantWebSocket.js';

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
  const { user, logout } = useAuth();
  const toast = useToast();
  // The paywall prints whatever the server charges - see
  // backend/config/planCatalog.js.
  const { plans, loading: catalogLoading, error: catalogError } = usePlanCatalog();

  // Whether access has lapsed is the server's answer, not a sum over the JWT.
  const { isExpired, lapsedPlanId } = usePlanStatus();

  const [aiTypingStatus, setAiTypingStatus] = useState(null); // { chatId, customerName, phone }

  // <main> is the scroller, not the window, so the router never resets it:
  // opening a page from the bottom of another one landed at its bottom too.
  const mainRef = useRef(null);
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [location.pathname]);

  // Pin mobile/PWA shell to visualViewport height so opening the keyboard on
  // iOS/Android shrinks only the scroll/chat area without pushing Topbar/headers off-screen.
  const [viewportBox, setViewportBox] = useState(null);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return undefined;
    const syncViewport = () => {
      if (window.innerWidth >= 768) {
        setViewportBox(null);
        return;
      }
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      setViewportBox({
        height: Math.round(vv.height),
        top: Math.max(0, Math.round(vv.offsetTop)),
      });
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, []);

  useTenantWebSocket((msg) => {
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

  const handlePaywallPayment = (planId, planName) => {
    openRazorpayCheckout({
      planId,
      planName,
      user,
      onSuccess: (res) => {
        toast.success(res.message || 'Payment successful! Plan upgraded.');
        if (res.token && res.user) {
          localStorage.setItem('hf_token', res.token);
          localStorage.setItem('hf_user', JSON.stringify(res.user));
          window.location.reload();
        }
      },
      onError: (err) => {
        toast.error(typeof err === 'string' ? err : 'Payment could not be completed.');
      },
    });
  };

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

        {/* Top Grace Notice Banner when Trial/Subscription Expired (Non-blocking) */}
        {isExpired && (
          <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-amber-600 text-white px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-3 text-xs font-semibold shadow-md shrink-0">
            <div className="flex items-start sm:items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-black/25 text-white font-black text-[10px] uppercase tracking-wider shrink-0 mt-0.5 sm:mt-0">
                {lapsedPlanId ? 'Plan Ended' : 'Trial Ended'}
              </span>
              <span className="leading-snug">
                {lapsedPlanId
                  ? 'Your subscription has ended. AI features are paused.'
                  : 'Your 30-day free trial has ended. AI features & automation are paused.'}
                {' '}You can continue viewing your Dashboard, Bookings, Leads & Invoices.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="w-full sm:w-auto text-center px-3.5 py-1.5 bg-white text-orange-700 hover:bg-orange-50 font-extrabold rounded-lg transition shadow-xs cursor-pointer shrink-0"
            >
              {lapsedPlanId ? 'Renew Subscription ➔' : 'Upgrade Plan ➔'}
            </button>
          </div>
        )}

        <main ref={mainRef} className={`flex-1 min-h-0 w-full max-w-full ${location.pathname === '/whatsapp-chat' ? 'p-0 sm:p-2.5 md:p-3 overflow-hidden flex flex-col' : 'overflow-y-auto p-3 sm:p-4 md:p-8 overflow-x-hidden'} bg-[var(--bg-page)]`}>
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <LeadFormDrawer open={addOpen} onClose={() => setAddOpen(false)} />

      {/* Trial Expired Upgrade Modal (Dismissible, opens on Upgrade button click) */}
      {paywallOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-white dark:bg-zinc-950 rounded-2xl border border-slate-200 dark:border-zinc-800 shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[95vh] relative">
            {/* Modal Close Button */}
            <button
              type="button"
              onClick={() => setPaywallOpen(false)}
              className="absolute top-4 right-4 z-20 p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
              title="Close modal"
            >
              <X size={18} />
            </button>

            {/* Header */}
            <div className="p-6 text-center border-b border-slate-100 dark:border-zinc-800 bg-gradient-to-b from-orange-50/50 to-transparent dark:from-orange-950/20">
              <div className="w-12 h-12 rounded-2xl bg-[#F97316]/10 text-[#F97316] flex items-center justify-center mx-auto mb-3">
                <Lock size={26} />
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-zinc-100 tracking-tight">
                {lapsedPlanId ? 'Your Subscription Has Ended' : 'Upgrade to Unlock 24x7 AI & Growth Features'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-md mx-auto">
                {lapsedPlanId
                  ? 'Renew below to re-enable AI features, automated WhatsApp replies, and team collaboration.'
                  : 'Upgrade to keep AI features, automated WhatsApp replies, and team growth features active.'}
              </p>
            </div>

            {/* Plans Grid - prices and features come from the server */}
            {catalogError && (
              <div className="p-6 text-center text-sm text-rose-600 dark:text-rose-400">
                {catalogError} Please refresh the page, or contact support to renew.
              </div>
            )}

            {catalogLoading && (
              <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-52 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 animate-pulse"
                  />
                ))}
              </div>
            )}

            {!catalogLoading && !catalogError && (
              <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 overflow-y-auto">
                {plans
                  .filter((plan) => plan.purchasable)
                  .map((plan) => (
                    <div
                      key={plan.id}
                      className={`p-5 rounded-2xl flex flex-col justify-between relative ${
                        plan.highlight
                          ? 'border-2 border-[#F97316] bg-white dark:bg-zinc-900/90 shadow-lg'
                          : 'border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50'
                      }`}
                    >
                      {plan.highlight && (
                        <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#F97316] text-white text-[9px] uppercase tracking-widest font-black py-0.5 px-3 rounded-full shadow-xs">
                          Recommended
                        </span>
                      )}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-slate-900 dark:text-zinc-100 text-sm">{plan.name}</h3>
                          <span className="text-xs font-black text-slate-900 dark:text-zinc-100">
                            {plan.priceLabel} /{plan.period === 'month' ? 'mo' : plan.period}
                          </span>
                        </div>
                        {/* The paywall is a decision screen, not a spec sheet -
                            the first few lines are enough to choose between the
                            two plans, and the full list is on the Profile page. */}
                        <ul className="space-y-1.5 text-xs text-slate-600 dark:text-zinc-300">
                          {plan.features
                            .filter((f) => f.included)
                            .slice(0, 3)
                            .map((feature) => (
                              <li key={feature.label} className="flex gap-2 items-center">
                                <Check className="w-3.5 h-3.5 text-emerald-500" /> {feature.label}
                              </li>
                            ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePaywallPayment(plan.id, plan.name)}
                        className={`mt-5 w-full py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                          plan.highlight
                            ? 'bg-[#F97316] hover:bg-[#EA580C] text-white shadow-md'
                            : 'border border-slate-300 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        {lapsedPlanId === plan.id ? 'Renew' : 'Pay & Activate'} {plan.name} ({plan.priceLabel})
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/50 flex items-center justify-between">
              <span className="text-xs text-slate-500">Need help or a custom quote? Contact support.</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPaywallOpen(false)}
                  className="text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:underline cursor-pointer"
                >
                  Continue to Dashboard
                </button>
                <button
                  type="button"
                  onClick={logout}
                  className="text-xs font-semibold text-rose-600 hover:text-rose-700 transition cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive App Onboarding & Product Tour */}
      <ProductTour />
    </div>
  );
}
