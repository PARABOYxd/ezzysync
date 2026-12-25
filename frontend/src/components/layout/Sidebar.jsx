import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, CalendarCheck, FileText, User, Settings, LogOut, Compass, X, Users, Map, Contact2, Kanban, ListTodo, Building2, HelpCircle, Layers, PieChart, Wallet, MessageSquare, BookUser, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.jsx';
import { getFeatures } from '../../services/featureService';
import { usePlanStatus } from '../../hooks/usePlanStatus.js';

export default function Sidebar({ open, onClose }) {
  const { logout, user } = useAuth();
  const features = getFeatures();

  // Plain helper (not a hook) reusing the already-loaded user object -
  // .filter() callbacks can't call hooks themselves.
  const canRead = (moduleKey, action = 'read') => {
    if (!moduleKey) return true;
    if (user?.role === 'ADMIN') return true;
    return !!user?.permissions?.[moduleKey]?.[action];
  };

  const mainLinks = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/leads', label: 'Leads', icon: Contact2, module: 'leads' },
    { to: '/follow-ups', label: 'Follow-ups', icon: ListTodo, module: 'followUps' },
    { to: '/customers', label: 'Customers', icon: BookUser, module: 'customers' },
  ].filter(link => !link.module || canRead(link.module));

  const salesLinks = [
    { to: '/bookings', label: 'Bookings', icon: CalendarCheck, module: 'bookings' },
    { to: '/upcoming-trips', label: 'Upcoming Booked Trip', icon: Compass, module: 'bookings' },
    { to: '/whatsapp-chat', label: features.instagram ? 'Live Chat (WA & IG)' : 'WhatsApp Live Chat', icon: MessageSquare, module: 'bookings' },
    { to: '/tour-batches', label: 'Group Tours', icon: Layers, module: 'tourBatches' },
    { to: '/quotations', label: 'Itineraries & Quotes', icon: Map, module: 'quotations' },
  ].filter(link => canRead(link.module, link.action || 'read'));

  const billingLinks = [
    { to: '/billing', label: 'Billing & Analytics', icon: PieChart, role: 'ADMIN', module: 'billing' },
    { to: '/expenses', label: 'Expenses', icon: Wallet, module: 'expenses' },
    { to: '/invoices', label: 'Invoices', icon: FileText, module: 'invoices' },
  ]
    .filter(link => !link.role || link.role === (user?.role || 'ADMIN'))
    .filter(link => canRead(link.module));

  const settingsLinks = [
    { to: '/team', label: 'Team', icon: Users, role: 'ADMIN' },
    { to: '/profile', label: 'Profile', icon: User },
    { to: '/hotels', label: 'Hotels', icon: Building2, module: 'hotels' },
    { to: '/guide', label: 'User Guide 📖', icon: HelpCircle },
    { to: '/settings', label: 'Settings', icon: Settings, role: 'ADMIN' },
  ]
    .filter(link => !link.role || link.role === (user?.role || 'ADMIN'))
    .filter(link => !link.module || canRead(link.module));

  // A member may have no page at all in a section; skip its heading too.
  const renderSection = (title, links) => links.length > 0 && (
    <div className="space-y-1">
      <h3 className="px-3 text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest mb-1.5 mt-4">
        {title}
      </h3>
      {links.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          onClick={onClose}
          className={({ isActive }) =>
            `flex items-center gap-3 px-3 h-10 sm:h-9 rounded-lg text-[13.5px] sm:text-[13px] font-medium transition select-none relative ${
              isActive 
                ? 'bg-[#FFF7ED] dark:bg-zinc-900 text-[#F97316] font-semibold border-l-2 border-[#F97316] rounded-l-none' 
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800/40 hover:text-slate-900 dark:hover:text-zinc-100'
            }`
          }
        >
          <Icon size={16} className="shrink-0" />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </div>
  );

  // Plan state is the server's answer (/plans/me), not the JWT's plan id.
  const { plan, limits, usage, isExpired: isLocked, inGrace, isTrial, trialDaysLeft, expiresAt, lapsedPlanId } = usePlanStatus();
  const isExpired = isLocked || inGrace;
  const monthlyCredits = Number(limits?.aiActionsPerMonth ?? 0);
  const creditsLeft = Math.max(0, monthlyCredits - Number(usage?.aiActions ?? 0)) + Number(usage?.aiWalletCredits ?? 0);
  const creditsLine = limits?.canUseAi && monthlyCredits > 0 ? (
    <p className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1.5 tabular-nums">
      {creditsLeft.toLocaleString('en-IN')} AI credits left
    </p>
  ) : null;
  const trialLeft = Math.max(0, Number(trialDaysLeft ?? 0));

  // When the paid period ends. From the server, since the JWT has no expiry
  // date in it and would be stale the moment the plan is renewed.
  const expiryDate = expiresAt ? new Date(expiresAt) : null;
  const renewalDate = expiryDate
    ? expiryDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  const daysUntilRenewal = expiryDate
    ? Math.max(0, Math.ceil((expiryDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  // Lock body scroll when mobile sidebar is open
  React.useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      {open && (
        <div 
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] z-40 md:hidden transition-opacity animate-fade-in" 
          onClick={onClose} 
          aria-hidden="true"
        />
      )}
      <aside
        id="tour-sidebar"
        className={`fixed md:sticky top-0 z-50 md:z-20 h-dvh w-[270px] max-w-[85vw] md:w-[240px] bg-[#FBFCFD] dark:bg-zinc-950 border-r border-[var(--border)] flex flex-col shadow-2xl md:shadow-none
        transition-transform duration-250 ease-out ${open ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
      >
        {/* Logo Area */}
        <div className="flex items-center justify-between px-5 h-[56px] border-b border-[var(--border)] shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#F97316] text-white flex items-center justify-center shadow-xs">
              <Compass size={16} />
            </div>
            <span className="font-bold text-slate-800 dark:text-zinc-100 text-sm tracking-tight">EzzySync</span>
          </div>
          <button
            className="md:hidden p-2 -mr-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
            onClick={onClose}
            aria-label="Close sidebar navigation"
            title="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Group list */}
        <nav className="flex-1 px-2.5 py-2 overflow-y-auto space-y-1 overscroll-contain">
          {renderSection('Main', mainLinks)}
          {renderSection('Sales', salesLinks)}
          {renderSection('Billing', billingLinks)}
          {renderSection('Settings', settingsLinks)}

          <div className="pt-2 px-1">
            <button
              type="button"
              id="tour-user-guide"
              onClick={() => {
                onClose?.();
                window.dispatchEvent(new CustomEvent('start-product-tour'));
              }}
              className="flex items-center gap-3 px-3 h-9 rounded-lg text-[13px] font-semibold text-slate-600 dark:text-zinc-400 hover:bg-brand-50/70 hover:text-brand-600 dark:hover:bg-zinc-800/60 dark:hover:text-brand-400 transition select-none w-full text-left cursor-pointer"
              title="Launch interactive product tour"
            >
              <Compass size={16} className="text-brand-600 shrink-0" />
              <span className="truncate">Product Tour 🚀</span>
            </button>
          </div>
        </nav>

        {/* Plan card, from the server's plan status (never the JWT's plan id,
            which goes stale the moment a plan lapses or is renewed). Nothing
            shows until the status is known, so a paid plan never flashes as
            "Trial expired". */}
        {plan && (isTrial || isExpired) && (
          <div className={`mx-2.5 mb-2 p-2.5 rounded-xl border shadow-xs ${
            isExpired
              ? 'bg-gradient-to-br from-rose-50 to-red-50 dark:from-rose-950/40 dark:to-zinc-900 border-rose-200 dark:border-rose-900/60'
              : 'bg-gradient-to-br from-emerald-50/80 to-amber-50/80 dark:from-zinc-900 dark:to-zinc-800 border-emerald-200/70 dark:border-zinc-700/70'
          }`}>
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className={`text-[11px] font-bold ${isExpired ? 'text-rose-900 dark:text-rose-300' : 'text-emerald-900 dark:text-emerald-300'}`}>
                {isExpired ? (lapsedPlanId ? 'Plan ended' : 'Trial ended') : 'Free trial'}
              </span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                isExpired
                  ? 'bg-rose-200 text-rose-900 dark:bg-rose-900 dark:text-rose-100'
                  : trialLeft <= 3
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-200'
                    : 'bg-emerald-200/90 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200'
              }`}>
                {isExpired ? 'Expired' : `${trialLeft} ${trialLeft === 1 ? 'day' : 'days'} left`}
              </span>
            </div>
            {creditsLine}
            <p className="text-[10px] text-slate-600 dark:text-zinc-400 mb-2 leading-tight">
              {isExpired
                ? inGrace
                  ? 'AI is paused. Renew before your account becomes view-only.'
                  : 'View-only. Your data is safe; renew to open everything.'
                : 'Every feature is unlocked during your trial.'}
            </p>
            <NavLink
              to={isExpired ? '/profile?upgrade=1' : '/profile'}
              onClick={onClose}
              className="block w-full text-center py-1 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-[11px] font-semibold transition shadow-xs"
            >
              {isExpired ? (lapsedPlanId ? 'Renew plan' : 'Choose a plan') : 'View plan'}
            </NavLink>
          </div>
        )}

        {plan && !isTrial && !isExpired && (
          <div className="mx-2.5 mb-2 p-2.5 rounded-xl border shadow-xs bg-gradient-to-br from-emerald-50/80 to-sky-50/80 dark:from-zinc-900 dark:to-zinc-800 border-emerald-200/70 dark:border-zinc-700/70">
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300 truncate" title={plan.name}>
                {plan.name}
              </span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                daysUntilRenewal !== null && daysUntilRenewal <= 5
                  ? 'bg-amber-200 text-amber-900 dark:bg-amber-900/70 dark:text-amber-100'
                  : 'bg-emerald-200/90 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200'
              }`}>
                {daysUntilRenewal === null
                  ? 'Active'
                  : daysUntilRenewal === 0
                  ? 'Ends today'
                  : `${daysUntilRenewal} ${daysUntilRenewal === 1 ? 'day' : 'days'} left`}
              </span>
            </div>
            {creditsLine}
            <p className="text-[10px] text-slate-600 dark:text-zinc-400 mb-2 leading-tight">
              {renewalDate ? `Paid until ${renewalDate}. Renew from Profile to keep it going.` : 'Every feature included.'}
            </p>
            <NavLink
              to="/profile"
              onClick={onClose}
              className="block w-full text-center py-1 rounded-lg bg-white/70 dark:bg-zinc-900/70 hover:bg-white dark:hover:bg-zinc-900 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-zinc-700 text-[11px] font-semibold transition"
            >
              View plan
            </NavLink>
          </div>
        )}

        {/* User Account Section */}
        <div className="p-3 border-t border-[var(--border)]">
          <div className="px-3 py-2 mb-1.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300 truncate">{user?.companyName || 'EzzySync Company'}</p>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500 truncate font-mono">{user?.email}</p>
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 h-9 rounded-lg text-[13px] font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 transition"
          >
            <LogOut size={16} />
            Logout
          </button>
        </div>
      </aside>
    </>
  );
}
