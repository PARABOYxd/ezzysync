import React, { useEffect, useMemo, useState } from 'react';
import {
  PlaneTakeoff, User, X, Sparkles, Bot, ArrowRight, ArrowUpRight,
  Wallet, TrendingUp, Target, Award, MapPin
} from 'lucide-react';
import { Link } from 'react-router-dom';
import TripConversionCard from '../components/dashboard/TripConversionCard.jsx';
import UpcomingDepartures from '../components/dashboard/UpcomingDepartures.jsx';
import MountWhenOpened from '../components/common/MountWhenOpened.jsx';
import lazyPage from '../utils/lazyPage.js';
import * as dashboardService from '../services/dashboardService';
import { getUsers } from '../services/userService';
import { formatCurrency, getLocalTodayIso } from '../utils/formatters';
import { useToast } from '../hooks/useToast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useTenantWebSocket } from '../hooks/useTenantWebSocket';

const BookingFormDrawer = lazyPage(() => import('../components/booking/BookingFormDrawer.jsx'));

function formatCompactInr(val) {
  const n = Number(val || 0);
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${Math.round(n)}`;
}

function countUnpaidSoonDepartures(departures = []) {
  const today = getLocalTodayIso();
  const [ty, tm, td] = today.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return departures.filter((d) => {
    const dep = String(d?.departure || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dep)) return false;
    const [dy, dm, dd] = dep.split('-').map(Number);
    const diffDays = Math.round((Date.UTC(dy, dm - 1, dd) - todayUtc) / 86400000);
    if (diffDays < 0 || diffDays > 7) return false;
    if (d.type === 'batch') return Number(d.batch?.remaining || 0) > 0;
    const b = d.booking || d;
    const rem = Number(b?.remaining ?? (Number(b?.totalAmount || 0) - Number(b?.paid || 0)));
    return rem > 0;
  }).length;
}

function BookingTrendChart({ monthWise }) {
  const [metric, setMetric] = useState('count'); // 'count' | 'revenue'
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const now = new Date();
  const chartData = Array.from({ length: 6 }).map((_, i) => {
    // Anchor on day 1 so the 29th-31st of a month never rolls shorter months forward.
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    const year = d.getFullYear();
    const monthKey = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const monthName = months[d.getMonth()];

    const matched = (monthWise || []).find((item) => item.month === monthKey);
    const value = metric === 'revenue'
      ? Number(matched?.revenue || 0)
      : Number(matched?.count || 0);

    return { name: monthName, value };
  });

  const width = 800;
  const height = 240;
  const padding = 42;
  const defaultFloor = metric === 'revenue' ? 10000 : 5;
  const maxValue = Math.max(...chartData.map((d) => d.value), defaultFloor);
  const points = chartData.map((d, i) => {
    const x = padding + (i * (width - padding * 2)) / (chartData.length - 1);
    const y = height - padding - (d.value * (height - padding * 2)) / maxValue;
    return { x, y, ...d };
  });

  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const cpX1 = points[i - 1].x + (points[i].x - points[i - 1].x) / 2;
    const cpY1 = points[i - 1].y;
    const cpX2 = points[i - 1].x + (points[i].x - points[i - 1].x) / 2;
    const cpY2 = points[i].y;
    linePath += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${points[i].x} ${points[i].y}`;
  }

  const fillPath = `${linePath} L ${points[points.length - 1].x} ${height - padding} L ${points[0].x} ${height - padding} Z`;

  return (
    <div className="bg-[#FBFCFD] dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-6 rounded-2xl shadow-sm flex flex-col justify-start gap-4 min-h-[350px]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
            {metric === 'revenue' ? 'Revenue Trend (6M)' : 'Booking Volume (6M)'}
          </h4>
          <p className="text-[10px] text-slate-400">
            {metric === 'revenue' ? 'Monthly departure revenue' : 'Total bookings per departure month'}
          </p>
        </div>
        <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-800 p-0.5 border border-slate-200/70 dark:border-zinc-700/70 shrink-0">
          <button
            type="button"
            onClick={() => setMetric('count')}
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
              metric === 'count'
                ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-zinc-400'
            }`}
          >
            Bookings
          </button>
          <button
            type="button"
            onClick={() => setMetric('revenue')}
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
              metric === 'revenue'
                ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-zinc-400'
            }`}
          >
            Revenue
          </button>
        </div>
      </div>
      <div className="relative w-full flex-1 flex items-center mt-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="dashboardTrendGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F97316" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#F97316" stopOpacity="0" />
            </linearGradient>
            <filter id="dashboardTrendShadow" x="-10%" y="-10%" width="120%" height="130%">
              <feDropShadow dx="0" dy="6" stdDeviation="4" floodColor="#F97316" floodOpacity="0.25" />
            </filter>
          </defs>
          {Array.from({ length: 4 }).map((_, idx) => {
            const ratio = idx / 3;
            const y = height - padding - ratio * (height - padding * 2);
            const rawVal = Math.round(ratio * maxValue);
            const label = metric === 'revenue' ? formatCompactInr(rawVal) : rawVal;
            return (
              <g key={idx} className="opacity-60">
                <line x1={padding} y1={y} x2={width - padding} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1" />
                <text x={padding - 8} y={y + 4} textAnchor="end" className="text-[12px] font-extrabold fill-slate-400 dark:fill-zinc-500">
                  {label}
                </text>
              </g>
            );
          })}
          <path d={fillPath} fill="url(#dashboardTrendGrad)" />
          <path d={linePath} fill="none" stroke="#F97316" strokeWidth="3" strokeLinecap="round" filter="url(#dashboardTrendShadow)" />
          {points.map((p, i) => (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r="6" fill="white" stroke="#F97316" strokeWidth="3.5" />
              <text x={p.x} y={p.y - 12} textAnchor="middle" className="text-[11px] font-bold fill-slate-700 dark:fill-zinc-300">
                {metric === 'revenue' ? formatCompactInr(p.value) : p.value}
              </text>
              <text x={p.x} y={height + 5} textAnchor="middle" className="text-[16px] font-extrabold fill-slate-500 dark:fill-zinc-400">
                {p.name}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

function CollectionProfitChart({ grossRevenue, collected, pendingBalance, totalCost, netProfit }) {
  const gross = Math.max(0, Number(grossRevenue || 0));
  const paid = Math.max(0, Number(collected || 0));
  const due = Math.max(0, Number(pendingBalance || 0));
  const cost = Math.max(0, Number(totalCost || 0));
  const profit = Number(netProfit || 0);

  const marginPct = gross > 0 ? Math.round((profit / gross) * 1000) / 10 : 0;
  const collectedPct = gross > 0 ? Math.min(100, Math.round((paid / gross) * 100)) : 0;

  const positiveProfit = Math.max(0, profit);
  const splitDenom = positiveProfit + cost;
  const segments = [
    { name: 'Net Profit', value: positiveProfit, color: '#10B981' },
    { name: 'Vendor & Expenses', value: cost, color: '#F97316' },
  ];

  const radius = 45;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;
  let accumulatedPercent = 0;

  return (
    <div className="bg-[#FBFCFD] dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-6 rounded-2xl shadow-sm flex flex-col justify-between gap-4 min-h-[350px]">
      <div>
        <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Collection &amp; Profit Breakdown</h4>
        <p className="text-[10px] text-slate-400">
          Gross: {formatCurrency(gross)} &middot; Cost vs Net Profit &amp; Payment Collection
        </p>
      </div>

      <div className="flex items-center justify-center gap-5 my-auto">
        <div className="relative w-36 h-36 shrink-0">
          <svg viewBox="0 0 120 120" className="w-full h-full transform -rotate-90 origin-center" style={{ transformOrigin: 'center' }}>
            <circle cx="60" cy="60" r={radius} fill="none" stroke="#e2e8f0" className="dark:stroke-zinc-800" strokeWidth={strokeWidth} />
            {splitDenom > 0 && segments.map((item, index) => {
              const percent = item.value / splitDenom;
              if (percent <= 0) return null;
              const strokeDashoffset = -accumulatedPercent * circumference;
              accumulatedPercent += percent;
              return (
                <circle
                  key={index}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${percent * circumference} ${circumference}`}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <span className="text-[9px] text-slate-400 uppercase font-bold tracking-wider">Margin</span>
            <span className={`text-sm font-black ${profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
              {marginPct}%
            </span>
          </div>
        </div>

        <div className="space-y-2.5 min-w-0">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-slate-700 dark:text-zinc-300 text-[11px]">Net Profit</p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-semibold">{formatCurrency(profit)}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-slate-700 dark:text-zinc-300 text-[11px]">Vendor &amp; Expenses</p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-semibold">{formatCurrency(cost)}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-slate-700 dark:text-zinc-300 text-[11px]">Pending Due</p>
              <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">{formatCurrency(due)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-600 dark:text-zinc-300">
            Collected: {formatCurrency(paid)} ({collectedPct}%)
          </span>
          <span className="font-semibold text-amber-600 dark:text-amber-400">
            Due: {formatCurrency(due)}
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-amber-100 dark:bg-amber-950/40 overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-500"
            style={{ width: `${collectedPct}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function PopularAndTeamCard({ tripWise = [], teamWise = [], isAdmin = false }) {
  const canShowTeam = isAdmin && teamWise.length > 0;
  const [tab, setTab] = useState('trips'); // 'trips' | 'team'
  const effectiveTab = canShowTeam ? tab : 'trips';

  const tours = (tripWise || []).slice(0, 4).map((item) => ({
    name: item.trip,
    count: item.count,
    revenue: item.revenue,
    profit: item.profit,
  }));

  const members = (teamWise || []).slice(0, 4).map((item) => {
    const leads = Number(item.leads || 0);
    const closed = Number(item.bookingsClosed || 0);
    const convPct = leads > 0 ? Math.round((closed / leads) * 100) : 0;
    return {
      name: item.teamMember || 'Unassigned',
      leads,
      closed,
      convPct,
      revenue: Number(item.revenue || 0),
      profit: Number(item.profit || 0),
    };
  });

  return (
    <div className="bg-[#FBFCFD] dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-6 rounded-2xl shadow-sm flex flex-col justify-start gap-4 min-h-[350px]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
            {effectiveTab === 'team' ? 'Team Leaderboard' : 'Popular Trips'}
          </h4>
          <p className="text-[10px] text-slate-400">
            {effectiveTab === 'team' ? 'Top performers by closed revenue' : 'Top performing destinations booked'}
          </p>
        </div>
        {canShowTeam && (
          <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-800 p-0.5 border border-slate-200/70 dark:border-zinc-700/70 shrink-0">
            <button
              type="button"
              onClick={() => setTab('trips')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                effectiveTab === 'trips'
                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              <MapPin size={10} />
              Trips
            </button>
            <button
              type="button"
              onClick={() => setTab('team')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                effectiveTab === 'team'
                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              <Award size={10} />
              Team
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 flex flex-col justify-start mt-1 space-y-2.5">
        {effectiveTab === 'trips' ? (
          tours.length > 0 ? (
            tours.map((t, idx) => (
              <Link
                key={idx}
                to={`/bookings?search=${encodeURIComponent(t.name)}`}
                className="flex items-center gap-3 bg-slate-50/50 dark:bg-zinc-800/25 p-3 rounded-xl border border-slate-100 dark:border-zinc-800 hover:border-slate-200 dark:hover:border-zinc-700 hover:shadow-sm transition"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-slate-800 dark:text-zinc-200 truncate">{t.name}</p>
                  <p className="text-[10px] text-slate-400 font-medium">
                    {t.count} booking{t.count !== 1 ? 's' : ''} &middot; Profit: {formatCurrency(t.profit)}
                  </p>
                </div>
                <span className="text-[11px] font-bold text-brand-600 shrink-0">{formatCurrency(t.revenue)}</span>
              </Link>
            ))
          ) : (
            <div className="text-center text-xs text-slate-400 py-10">No bookings generated yet.</div>
          )
        ) : (
          members.map((m, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 bg-slate-50/50 dark:bg-zinc-800/25 p-3 rounded-xl border border-slate-100 dark:border-zinc-800"
            >
              <span className="w-6 h-6 rounded-full bg-brand-50 dark:bg-brand-950/30 text-brand-600 dark:text-brand-400 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                #{idx + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-slate-800 dark:text-zinc-200 truncate">{m.name}</p>
                <p className="text-[10px] text-slate-400 font-medium">
                  {m.closed} booked &middot; {m.leads} leads{m.leads > 0 ? ` (${m.convPct}%)` : ''}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] font-bold text-brand-600">{formatCurrency(m.revenue)}</p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                  Profit {formatCurrency(m.profit)}
                </p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [teamMembers, setTeamMembers] = useState([]);
  const [selectedMember, setSelectedMember] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const toast = useToast();

  const isAdmin = user?.role !== 'TEAM_MEMBER';
  const isFiltered = isAdmin && selectedMember !== null;
  const [activeAiTyping, setActiveAiTyping] = useState(null);

  const financialTotals = useMemo(() => {
    const grossRevenue = Number(data?.stats?.totalRevenue || 0);
    const totalPaid = Number(data?.stats?.totalPaid || 0);
    const pendingBalance = Number(
      data?.stats?.pendingBalance ?? Math.max(0, grossRevenue - totalPaid)
    );
    const bookingsList = analyticsData?.bookings;
    const hasLedgerAnalytics = Array.isArray(bookingsList);
    const totalCost = hasLedgerAnalytics
      ? bookingsList.reduce((sum, b) => sum + Number(b.vendorCost || 0), 0)
      : Number(data?.stats?.totalCost || 0);
    const netProfit = hasLedgerAnalytics
      ? bookingsList.reduce((sum, b) => sum + Number(b.netProfit || 0), 0)
      : Number(data?.stats?.totalProfit || 0);
    const marginPct = grossRevenue > 0 ? Math.round((netProfit / grossRevenue) * 1000) / 10 : 0;
    return { grossRevenue, totalPaid, pendingBalance, totalCost, netProfit, marginPct };
  }, [data?.stats, analyticsData?.bookings]);

  const unpaidSoonCount = useMemo(
    () => countUnpaidSoonDepartures(data?.upcomingDepartures || []),
    [data?.upcomingDepartures]
  );

  const leadSummary = data?.leadConversion?.summary || {
    totalLeads: 0,
    wonLeads: 0,
    activeLeads: 0,
    lostLeads: 0,
    conversionPct: 0,
  };

  useTenantWebSocket((msg) => {
    if (msg.event === 'WHATSAPP_AI_TYPING') {
      const { phone, customerName, chatId, typing } = msg.data || {};
      if (typing) {
        setActiveAiTyping({ phone, customerName, chatId, timestamp: Date.now() });
      } else {
        setActiveAiTyping(null);
      }
    }
  });

  useEffect(() => {
    if (!activeAiTyping) return;
    const timer = setTimeout(() => {
      setActiveAiTyping(null);
    }, 25000);
    return () => clearTimeout(timer);
  }, [activeAiTyping]);

  const load = (member) => {
    setLoading(true);
    const targetMember = member !== undefined ? member : selectedMember;
    const hasBillingAccess = user?.role !== 'TEAM_MEMBER' || user?.permissions?.billing?.read;

    dashboardService.getDashboard(targetMember)
      .then((dbData) => {
        setData(dbData);
        // Only fetch billing analytics when the user has access; team members without
        // the billing.read permission would get a 403 and crash the whole dashboard.
        if (hasBillingAccess) {
          return dashboardService.getBillingAnalytics({ member: targetMember })
            .then((analyticData) => setAnalyticsData(analyticData))
            .catch(() => {}); // analytics failure is non-critical — silently ignore
        }
      })
      .catch(() => toast.error('Could not load dashboard data.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (user) {
      load(null);
      if (isAdmin) {
        getUsers()
          .then((users) => setTeamMembers(users.filter((u) => u.name)))
          .catch(() => {});
      }
    }
    // Not `user` itself: the session check swaps in an equal copy just after
    // the page opens, and that used to load everything a second time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.tenantId, user?.email, user?.role, user?.permissions?.billing?.read]);

  const handleMemberChange = (memberName) => {
    setSelectedMember(memberName);
    load(memberName);
  };

  const clearFilter = () => {
    setSelectedMember(null);
    load(null);
  };

  return (
    <div className="space-y-6">

      {/* ── TEAM MEMBER: Personal Welcome Banner ── */}
      {!isAdmin && (
        <div className="bg-gradient-to-r from-brand-50/60 to-indigo-50/30 dark:from-brand-900/30 dark:to-indigo-900/10 border border-brand-100/70 dark:border-brand-900/50 rounded-2xl p-5 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-brand-100 dark:bg-brand-900/40 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
            <User size={24} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
              Welcome back, {user?.name}! 👋
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Here's your personal performance summary — your bookings, revenue and upcoming trips.
            </p>
          </div>
        </div>
      )}

      {/* ── ADMIN: 3-step onboarding + filter row ── */}
      {/* Only until the first booking exists - after that it is just a card
          pushing the real numbers below the fold (a whole phone screen). */}
      {isAdmin && !loading && Number(data?.stats?.totalBookings || 0) === 0 && (
        <div className="flex flex-col gap-3">

          {/* 3-step onboarding card */}
          <div className="bg-gradient-to-r from-brand-50/50 to-orange-50/30 dark:from-brand-900/30 dark:to-orange-900/10 border border-brand-100/70 dark:border-brand-900/50 rounded-2xl p-5 shadow-sm">
            <h3 className="text-[14px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 mb-3">
              <span className="text-[15px]">💡</span> Welcome to EzzySync! Let's get started in 3 simple steps:
            </h3>
            <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 dark:text-slate-400">
              <li className="flex items-start gap-2 bg-white/70 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50">
                <span className="w-5 h-5 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">1</span>
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-200 mb-0.5">Add Your First Booking</p>
                  <p className="text-slate-500 dark:text-slate-400 leading-normal">Click "+ Quick Add" to register your client's travel details.</p>
                </div>
              </li>
              <li className="flex items-start gap-2 bg-white/70 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50">
                <span className="w-5 h-5 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">2</span>
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-200 mb-0.5">Manage Leads & Itineraries</p>
                  <p className="text-slate-500 dark:text-slate-400 leading-normal">Track your sales pipeline and generate beautiful custom itineraries in seconds.</p>
                </div>
              </li>
              <li className="flex items-start gap-2 bg-white/70 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50">
                <span className="w-5 h-5 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">3</span>
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-200 mb-0.5">Automatic Invoices</p>
                  <p className="text-slate-500 dark:text-slate-400 leading-normal">Invoices are auto-generated — just share them! Configure auto-sharing in Settings.</p>
                </div>
              </li>
            </ol>
          </div>



        </div>
      )}

      {/* Filtered Member Banner */}
      {isFiltered && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-50 dark:bg-brand-900/20 border border-brand-100 dark:border-brand-900/40">
          <User size={14} className="text-brand-500" />
          <p className="text-xs font-medium text-brand-700 dark:text-brand-300">
            Showing data for <span className="font-bold">{selectedMember}</span> only
          </p>
          <button onClick={clearFilter} className="ml-auto text-brand-500 hover:text-brand-700">
            <X size={13} />
          </button>
        </div>
      )}

      {/* ── LIVE AI ACTIVITY BANNER ── */}
      {activeAiTyping && (
        <div className="bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/5 border border-emerald-500/30 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-4 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Bot size={22} className="animate-spin text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Live AI Assistant Replying</span>
                <span className="inline-flex gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Generating smart response for <span className="text-emerald-600 dark:text-emerald-400 font-bold">{activeAiTyping.customerName || activeAiTyping.phone}</span> on WhatsApp...
              </p>
            </div>
          </div>
          <Link
            to={activeAiTyping.chatId ? `/whatsapp-chat?chatId=${activeAiTyping.chatId}` : '/whatsapp-chat'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shadow-sm transition shrink-0"
          >
            <span>Open Chat</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {/* ── ENTERPRISE-GRADE KPI METRIC GRID ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
        {/* Card 1: Pending Balance Due */}
        <Link
          to="/bookings?paymentStatus=unpaid"
          className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md hover:border-amber-300/80 dark:hover:border-amber-800/70 transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0 group"
        >
          <div className="flex justify-between items-start gap-2">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              Pending Balance Due
            </span>
            <div className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 group-hover:bg-amber-100 dark:group-hover:bg-amber-900/40 transition">
              <Wallet size={16} />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-1.5">
              <span>{loading ? '...' : formatCurrency(financialTotals.pendingBalance)}</span>
              {!loading && financialTotals.pendingBalance > 0 && (
                <ArrowUpRight size={15} className="text-amber-500 opacity-0 group-hover:opacity-100 transition shrink-0" />
              )}
            </h3>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium truncate">
              <span className={data?.stats?.unpaidBookingsCount > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                {data?.stats?.unpaidBookingsCount || 0} unpaid booking{data?.stats?.unpaidBookingsCount === 1 ? '' : 's'}
              </span>
              <span>&middot;</span>
              <span className="truncate">Gross {formatCurrency(financialTotals.grossRevenue)}</span>
            </div>
          </div>
        </Link>

        {/* Card 2: 30 Days Revenue */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              30 Days Revenue
            </span>
            <div className="p-2 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400">
              <Sparkles size={16} />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {loading ? '...' : formatCurrency(data?.stats.revenue30Days || 0)}
            </h3>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
              {data?.stats.revenue30DaysChangePct != null && (
                <>
                  <span className={`font-semibold ${data.stats.revenue30DaysChangePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {data.stats.revenue30DaysChangePct >= 0 ? '+' : ''}{data.stats.revenue30DaysChangePct}%
                  </span>
                  <span>vs previous 30 days</span>
                </>
              )}
              {data?.stats.revenue30DaysChangePct == null && <span>Last 30 days sales</span>}
            </div>
          </div>
        </div>

        {/* Card 3: Net Profit (Margin %) */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              Net Profit
            </span>
            <div className="p-2 rounded-lg bg-blue-50/50 dark:bg-blue-950/20 text-blue-600 dark:text-blue-400">
              <TrendingUp size={16} />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                {loading ? '...' : formatCurrency(financialTotals.netProfit)}
              </h3>
              {!loading && (
                <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                  financialTotals.netProfit >= 0
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                }`}>
                  {financialTotals.marginPct}% margin
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium truncate">
              <span>Cost {formatCurrency(financialTotals.totalCost)}</span>
              <span>&middot;</span>
              <span>{data?.stats?.totalBookings || 0} bookings</span>
            </div>
          </div>
        </div>

        {/* Card 4: Lead Conversion Rate + Upcoming Departures badge */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              Lead Conversion
            </span>
            <Link
              to="/upcoming-trips"
              title="View upcoming departures"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 text-[10px] font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 transition shrink-0"
            >
              <PlaneTakeoff size={11} />
              <span>{loading ? '...' : (data?.stats.upcomingTrips ?? 0)} departures</span>
            </Link>
          </div>
          <div className="mt-2 space-y-1">
            <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <span>{loading ? '...' : `${leadSummary.conversionPct}%`}</span>
              <Target size={15} className="text-brand-500 shrink-0" />
            </h3>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium truncate">
              <span className="text-slate-700 dark:text-zinc-300 font-semibold">
                {leadSummary.wonLeads} / {leadSummary.totalLeads} booked
              </span>
              {leadSummary.activeLeads > 0 && (
                <>
                  <span>&middot;</span>
                  <span>{leadSummary.activeLeads} active</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Middle Row: Trip & Source Conversion + Upcoming Departures */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <TripConversionCard
          leadConversion={data?.leadConversion}
          tripWise={analyticsData?.tripWise || []}
          loading={loading}
          isFiltered={isFiltered}
          selectedMember={selectedMember}
          isAdmin={isAdmin}
        />
        <div className="card flex flex-col h-[410px] overflow-hidden">
          <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
            <h3 className="font-semibold text-slate-800 dark:text-slate-100 truncate">
              {isFiltered ? `${selectedMember}'s Upcoming` : !isAdmin ? 'My Upcoming Departures' : 'Upcoming Departures'}
            </h3>
            <div className="flex items-center gap-1.5 shrink-0">
              {unpaidSoonCount > 0 && (
                <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 px-2 py-0.5 rounded-full">
                  {unpaidSoonCount} unpaid soon
                </span>
              )}
              {data?.upcomingDepartures?.length > 0 && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-full">
                  {data.stats.upcomingTrips} trips
                </span>
              )}
            </div>
          </div>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {loading
              ? <div className="skeleton h-40 rounded-xl mt-3" />
              : <UpcomingDepartures departures={data?.upcomingDepartures || []} total={data?.stats.upcomingTrips} />}
          </div>
        </div>
      </div>

      {/* Analytics Overview Section */}
      <div className="space-y-3">
        <div>
          <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles size={14} className="text-brand-500" />
            <span>Analytics Overview</span>
          </h4>
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            6-month departure trends, collection vs profit breakdown, and top performers.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <BookingTrendChart monthWise={analyticsData?.monthWise || []} />
          <CollectionProfitChart
            grossRevenue={financialTotals.grossRevenue}
            collected={financialTotals.totalPaid}
            pendingBalance={financialTotals.pendingBalance}
            totalCost={financialTotals.totalCost}
            netProfit={financialTotals.netProfit}
          />
          <PopularAndTeamCard
            tripWise={analyticsData?.tripWise || []}
            teamWise={analyticsData?.teamWise || []}
            isAdmin={isAdmin && !isFiltered}
          />
        </div>
      </div>

      <MountWhenOpened open={addOpen}>
        <BookingFormDrawer open={addOpen} onClose={() => setAddOpen(false)} onSaved={() => load(selectedMember)} />
      </MountWhenOpened>
    </div>
  );
}
