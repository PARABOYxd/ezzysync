import React, { Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import ProtectedRoute from './components/layout/ProtectedRoute.jsx';
import RequireAdmin from './components/common/RequireAdmin.jsx';
import RequirePermission from './components/common/RequirePermission.jsx';
import RequireSuperAdmin from './components/common/RequireSuperAdmin.jsx';
import DashboardLayout from './layouts/DashboardLayout.jsx';
import SuperAdminLayout from './layouts/SuperAdminLayout.jsx';
import PageLoader from './components/common/PageLoader.jsx';
import lazyPage, { clearSwCachesAndReload, isChunkLoadError } from './utils/lazyPage.js';
import { scrollFocusedInputIntoView } from './hooks/useMobileViewport.js';

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const isStaleChunk = isChunkLoadError(this.state.error);
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-zinc-950 p-6">
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 text-center space-y-4 shadow-sm">
          <h2 className="text-lg font-bold text-slate-800 dark:text-zinc-100">
            {isStaleChunk ? 'New App Update Available' : 'Something went wrong'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {isStaleChunk
              ? 'A newer version of EzzySync was just deployed. Tap below to refresh with the latest files.'
              : 'The page hit an unexpected error. Refreshing usually fixes it right away.'}
          </p>
          <button
            type="button"
            onClick={() => clearSwCachesAndReload()}
            className="btn-primary w-full justify-center"
          >
            Refresh Page
          </button>
        </div>
      </div>
    );
  }
}

// Loaded up front: the two pages nearly every visit starts on.
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';

// Every other page is its own file, fetched the first time it is opened -
// the app used to ship as one 1.1 MB script, charts and PDF code included,
// before the login screen could even paint.
const SuperAdmin = lazyPage(() => import('./pages/SuperAdmin.jsx'));
const AdminLogin = lazyPage(() => import('./pages/AdminLogin.jsx'));
const Register = lazyPage(() => import('./pages/Register.jsx'));
const ForgotPassword = lazyPage(() => import('./pages/ForgotPassword.jsx'));
const ResetPassword = lazyPage(() => import('./pages/ResetPassword.jsx'));
const GoogleCallback = lazyPage(() => import('./pages/GoogleCallback.jsx'));
const Bookings = lazyPage(() => import('./pages/Bookings.jsx'));
const UpcomingTrips = lazyPage(() => import('./pages/UpcomingTrips.jsx'));
const WhatsAppChat = lazyPage(() => import('./pages/WhatsAppChat.jsx'));
const Leads = lazyPage(() => import('./pages/Leads.jsx'));
const Pipeline = lazyPage(() => import('./pages/Pipeline.jsx'));
const FollowUps = lazyPage(() => import('./pages/FollowUps.jsx'));
const Invoices = lazyPage(() => import('./pages/Invoices.jsx'));
const Quotations = lazyPage(() => import('./pages/Quotations.jsx'));
const QuotationPreview = lazyPage(() => import('./pages/QuotationPreview.jsx'));
const Profile = lazyPage(() => import('./pages/Profile.jsx'));
const Settings = lazyPage(() => import('./pages/Settings.jsx'));
const Team = lazyPage(() => import('./pages/Team.jsx'));
const Customers = lazyPage(() => import('./pages/Customers.jsx'));
const CustomerProfile = lazyPage(() => import('./pages/CustomerProfile.jsx'));
const Hotels = lazyPage(() => import('./pages/Hotels.jsx'));
const TourBatches = lazyPage(() => import('./pages/TourBatches.jsx'));
const HelpGuide = lazyPage(() => import('./pages/HelpGuide.jsx'));
const NotFound = lazyPage(() => import('./pages/NotFound.jsx'));
const BillingAnalytics = lazyPage(() => import('./pages/BillingAnalytics.jsx'));
const Expenses = lazyPage(() => import('./pages/Expenses.jsx'));

const ROUTE_TITLES = {
  '/login': 'Sign in',
  '/register': 'Register Agency',
  '/forgot-password': 'Forgot Password',
  '/reset-password': 'Reset Password',
  '/admin/login': 'Master Admin Login',
  '/admin': 'Master Console',
  '/dashboard': 'Dashboard',
  '/leads': 'Leads',
  '/pipeline': 'Pipeline',
  '/follow-ups': 'Follow-ups',
  '/bookings': 'Bookings',
  '/upcoming-trips': 'Upcoming Trips',
  '/whatsapp-chat': 'WhatsApp Live Chat',
  '/tour-batches': 'Group Tours',
  '/invoices': 'Invoices',
  '/quotations': 'Quotations & Itineraries',
  '/profile': 'Profile',
  '/settings': 'Settings',
  '/hotels': 'Hotels & Stays',
  '/guide': 'User Guide',
  '/team': 'Team',
  '/customers': 'Customers',
  '/billing': 'Billing & Analytics',
  '/expenses': 'Expenses',
};

function RouteTitleSync() {
  const { pathname } = useLocation();
  useEffect(() => {
    let title = ROUTE_TITLES[pathname];
    if (!title) {
      if (pathname.startsWith('/customers/')) title = 'Customer Profile';
      else if (pathname.startsWith('/quote-preview/')) title = 'Itinerary Quote';
      else title = 'Travel CRM';
    }
    document.title = `${title} — EzzySync`;
  }, [pathname]);
  return null;
}

function MobileKeyboardSync() {
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const sync = () => {
      if (typeof document === 'undefined') return;
      if (vv && window.innerWidth < 768) {
        document.documentElement.style.setProperty('--app-vvh', `${Math.round(vv.height)}px`);
        document.documentElement.style.setProperty('--app-vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      } else {
        document.documentElement.style.removeProperty('--app-vvh');
        document.documentElement.style.removeProperty('--app-vv-top');
      }
    };
    const onFocusIn = (e) => scrollFocusedInputIntoView(e);

    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);
  return null;
}

export default function App() {
  return (
    <>
      <RouteTitleSync />
      <MobileKeyboardSync />
      {/* Pages inside the CRM layout suspend inside the layout's own boundary,
          so the sidebar stays put; this one covers the standalone pages. */}
      <AppErrorBoundary>
      <Suspense fallback={<PageLoader fullScreen />}>
      <Routes>
        {/* The only unauthenticated entry point into the app */}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/auth/google/callback" element={<GoogleCallback />} />
        <Route path="/quote-preview/:uuid" element={<QuotationPreview />} />

      {/* Everything below requires a valid session - no page is reachable without auth */}
      <Route
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/leads" element={<RequirePermission module="leads"><Leads /></RequirePermission>} />
        <Route path="/pipeline" element={<RequirePermission module="leads"><Pipeline /></RequirePermission>} />
        <Route path="/follow-ups" element={<RequirePermission module="followUps"><FollowUps /></RequirePermission>} />
        <Route path="/bookings" element={<RequirePermission module="bookings"><Bookings /></RequirePermission>} />
        <Route path="/upcoming-trips" element={<RequirePermission module="bookings"><UpcomingTrips /></RequirePermission>} />
        <Route path="/whatsapp-chat" element={<RequirePermission module="bookings"><WhatsAppChat /></RequirePermission>} />
        <Route path="/tour-batches" element={<RequirePermission module="tourBatches"><TourBatches /></RequirePermission>} />
        <Route path="/invoices" element={<RequirePermission module="invoices"><Invoices /></RequirePermission>} />
        <Route path="/quotations" element={<RequirePermission module="quotations"><Quotations /></RequirePermission>} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/settings" element={<RequireAdmin><Settings /></RequireAdmin>} />
        <Route path="/hotels" element={<RequirePermission module="hotels"><Hotels /></RequirePermission>} />
        <Route path="/guide" element={<HelpGuide />} />
        <Route path="/team" element={<Team />} />
        <Route path="/customers" element={<RequirePermission module="customers"><Customers /></RequirePermission>} />
        <Route path="/customers/:id" element={<RequirePermission module="customers"><CustomerProfile /></RequirePermission>} />
        <Route path="/billing" element={<RequirePermission module="billing"><BillingAnalytics /></RequirePermission>} />
        <Route path="/expenses" element={<RequirePermission module="expenses"><Expenses /></RequirePermission>} />
      </Route>

        {/* Dedicated EzzySync Company Master Admin Portal (Standalone, outside agency CRM) */}
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route
          path="/admin"
          element={
            <RequireSuperAdmin>
              <SuperAdminLayout>
                <SuperAdmin />
              </SuperAdminLayout>
            </RequireSuperAdmin>
          }
        />
        <Route path="/super-admin" element={<Navigate to="/admin" replace />} />

        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </AppErrorBoundary>
      <Analytics />
    </>
  );
}
