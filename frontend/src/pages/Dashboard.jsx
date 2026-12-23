import React, { useEffect, useState } from 'react';
import {
  ClipboardList, PlaneTakeoff, CheckCircle2, XCircle, RotateCcw, CalendarClock, Sun, Plus,
  IndianRupee, Coins, TrendingUp, Landmark, User, Users, X, ChevronDown, Sparkles, Bot, ArrowRight
} from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';
import StatCard from '../components/dashboard/StatCard.jsx';
import RecentBookingsTable from '../components/dashboard/RecentBookingsTable.jsx';
import UpcomingDepartures from '../components/dashboard/UpcomingDepartures.jsx';
import { SkeletonCard } from '../components/common/Skeleton.jsx';
import MountWhenOpened from '../components/common/MountWhenOpened.jsx';
import lazyPage from '../utils/lazyPage.js';
import * as dashboardService from '../services/dashboardService';
import { getUsers } from '../services/userService';
import { formatCurrency } from '../utils/formatters';
import { useToast } from '../hooks/useToast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useTenantWebSocket } from '../hooks/useTenantWebSocket';

const BookingFormDrawer = lazyPage(() => import('../components/booking/BookingFormDrawer.jsx'));

function BookingVolumeChart({ monthWise }) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  
  const chartData = Array.from({ length: 6 }).map((_, i) => {
    const d = new Date();
    d.setMonth(d.getMonth() - (5 - i));
    const year = d.getFullYear();
    const monthKey = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const monthName = months[d.getMonth()];
    
    const matched = (monthWise || []).find(item => item.month === monthKey);
    const count = matched ? matched.count : 0;
    
    return { name: monthName, value: count };
  });

  const width = 800;
  const height = 250;
  const padding = 35;
  const maxValue = Math.max(...chartData.map(d => d.value), 5);
  const points = chartData.map((d, i) => {
    const x = padding + (i * (width - padding * 2)) / (chartData.length - 1);
    const y = height - padding - (d.value * (height - padding * 2)) / maxValue;
    return { x, y, ...d };
  });

  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const cpX1 = points[i-1].x + (points[i].x - points[i-1].x) / 2;
    const cpY1 = points[i-1].y;
    const cpX2 = points[i-1].x + (points[i].x - points[i-1].x) / 2;
    const cpY2 = points[i].y;
    linePath += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${points[i].x} ${points[i].y}`;
  }

  const fillPath = `${linePath} L ${points[points.length-1].x} ${height - padding} L ${points[0].x} ${height - padding} Z`;

  return (
    <div className="bg-[#FBFCFD] dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-6 rounded-2xl shadow-sm flex flex-col justify-start gap-4 min-h-[350px]">
      <div>
        <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Booking Volume</h4>
        <p className="text-[10px] text-slate-400">Total bookings per month</p>
      </div>
      <div className="relative w-full flex-1 flex items-center mt-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F97316" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#F97316" stopOpacity="0" />
            </linearGradient>
            <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">
              <feDropShadow dx="0" dy="6" stdDeviation="4" floodColor="#F97316" floodOpacity="0.25" />
            </filter>
          </defs>
          {/* Horizontal Gridlines & Y-Axis Labels */}
          {Array.from({ length: 4 }).map((_, idx) => {
            const ratio = idx / 3;
            const y = height - padding - ratio * (height - padding * 2);
            const val = Math.round(ratio * maxValue);
            return (
              <g key={idx} className="opacity-50">
                <line x1={padding} y1={y} x2={width - padding} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1" />
                <text x={padding - 8} y={y + 4} textAnchor="end" className="text-[12px] font-extrabold fill-slate-400 dark:fill-zinc-500">{val}</text>
              </g>
            );
          })}
          <path d={fillPath} fill="url(#gradient)" />
          <path d={linePath} fill="none" stroke="#F97316" strokeWidth="3" strokeLinecap="round" filter="url(#shadow)" />
          {points.map((p, i) => (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r="6" fill="white" stroke="#F97316" strokeWidth="3.5" />
              <text x={p.x} y={p.y - 12} textAnchor="middle" className="text-[11px] font-bold fill-slate-700 dark:fill-zinc-300">
                {p.value}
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

function RevenueSourceChart({ bookings, amount }) {
  let totalFlights = 0;
  let totalHotels = 0;
  let totalOtherCosts = 0;

  (bookings || []).forEach(b => {
    const h = Number(b.vendorHotelCost || 0);
    const f = Number(b.vendorFlightCost || 0);
    const t = Number(b.vendorTransportCost || 0);
    const o = Number(b.vendorOtherCost || 0);
    const categorizedSum = h + f + t + o;
    const totalVendor = Number(b.vendorCost || 0);
    totalHotels += h;
    totalFlights += f;
    totalOtherCosts += t + o + Math.max(0, totalVendor - categorizedSum);
  });

  const totalCost = Math.round(totalHotels + totalFlights + totalOtherCosts);
  const denom = totalCost > 0 ? totalCost : 1;
  const totalAmount = Number(amount || 0);
  const data = [
    { name: 'Hotel Cost', value: Math.round(totalHotels), color: '#10B981' },
    { name: 'Flight Cost', value: Math.round(totalFlights), color: '#3B82F6' },
    { name: 'Other Costs', value: Math.round(totalOtherCosts), color: '#F97316' }
  ];

  const radius = 45;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;
  let accumulatedPercent = 0;

  return (
    <div className="bg-[#FBFCFD] dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-6 rounded-2xl shadow-sm flex flex-col justify-start gap-4 min-h-[350px]">
      <div>
        <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Revenue & Cost Source</h4>
        <p className="text-[10px] text-slate-400">
          Actual B2B Vendor &amp; Expense breakdown (Gross: {formatCurrency(totalAmount)})
        </p>
      </div>
      <div className="flex-1 flex items-center justify-center gap-6 mt-2">
        <div className="relative w-40 h-40 shrink-0">
          <svg viewBox="0 0 120 120" className="w-full h-full transform -rotate-90 origin-center" style={{ transformOrigin: 'center' }}>
            <circle cx="60" cy="60" r={radius} fill="none" stroke="#f8fafc" strokeWidth={strokeWidth} />
            {totalCost > 0 && data.map((item, index) => {
              const percent = (item.value || 0) / denom;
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
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[9px] text-slate-400 uppercase font-bold tracking-wider">Total Cost</span>
            <span className="text-[11px] font-black text-slate-800 dark:text-zinc-100">
              {formatCurrency(totalCost)}
            </span>
          </div>
        </div>
        <div className="space-y-2.5">
          {data.map((item, i) => (
            <div key={i} className="flex items-center gap-2.5 text-xs">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
              <div className="min-w-0">
                <p className="font-bold text-slate-700 dark:text-zinc-300 text-[12px]">{item.name}</p>
                <p className="text-[11px] text-slate-400 font-medium">{formatCurrency(item.value)}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PopularToursList({ tripWise }) {
  let tours = [];
  if (tripWise && tripWise.length > 0) {
    tours = tripWise.slice(0, 3).map(item => ({
      name: item.trip,
      count: item.count,
      revenue: item.revenue,
      profit: item.profit
    }));
  }

  return (
    <div className="bg-[#FBFCFD] dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-6 rounded-2xl shadow-sm flex flex-col justify-start gap-4 min-h-[350px]">
      <div>
        <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">Popular Trips</h4>
        <p className="text-[10px] text-slate-400">Top performant destinations booked</p>
      </div>
      <div className="flex-1 flex flex-col justify-start mt-2 space-y-3">
        {tours.length > 0 ? (
          tours.map((t, idx) => (
            <Link
              key={idx}
              to={`/bookings?search=${encodeURIComponent(t.name)}`}
              className="flex items-center gap-3 bg-slate-50/50 dark:bg-zinc-800/25 p-3 rounded-xl border border-slate-100 dark:border-zinc-800 hover:border-slate-200 dark:hover:border-zinc-700 hover:shadow-sm transition"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-slate-800 dark:text-zinc-200 truncate">{t.name}</p>
                <p className="text-[10px] text-slate-400 font-medium">{t.count} booking{t.count !== 1 ? 's' : ''} &middot; Profit: {formatCurrency(t.profit)}</p>
              </div>
              <span className="text-[11px] font-bold text-brand-600 shrink-0">{formatCurrency(t.revenue)}</span>
            </Link>
          ))
        ) : (
          <div className="text-center text-xs text-slate-400 py-10">No bookings generated yet.</div>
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
  const navigate = useNavigate();

  const isAdmin = user?.role !== 'TEAM_MEMBER';
  const isFiltered = isAdmin && selectedMember !== null;
  const [activeAiTyping, setActiveAiTyping] = useState(null);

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
        {/* Card 1: Total Booked */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              Total Booked
            </span>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-zinc-800/50 text-slate-500 dark:text-zinc-400">
              <ClipboardList size={16} />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {loading ? '...' : data?.stats.totalBookings}
            </h3>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
              <span>All-time bookings</span>
              {data?.stats.cancelledTrips > 0 && (
                <>
                  <span>&middot;</span>
                  <span className="text-rose-500 font-semibold">{data.stats.cancelledTrips} cancelled</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: 30 Days Revenue */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start">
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

        {/* Card 3: Total Revenue */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              Total Revenue
            </span>
            <div className="p-2 rounded-lg bg-blue-50/50 dark:bg-blue-950/20 text-blue-600 dark:text-blue-400">
              <Landmark size={16} />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {loading ? '...' : formatCurrency(data?.stats.totalRevenue || 0)}
            </h3>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
              <span className="text-slate-600 dark:text-zinc-400 font-semibold">Gross sales</span>
              <span>&middot;</span>
              <span>Overall booked volume</span>
            </div>
          </div>
        </div>

        {/* Card 4: Upcoming Departures */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800/80 p-3.5 sm:p-5 rounded-2xl shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between min-h-[110px] min-w-0">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">
              Upcoming Departures
            </span>
            <div className="p-2 rounded-lg bg-amber-50/50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400">
              <PlaneTakeoff size={16} />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <h3 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {loading ? '...' : data?.stats.upcomingTrips}
            </h3>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
              <span className="text-amber-600 dark:text-amber-400 font-semibold">Active schedule</span>
              <span>&middot;</span>
              <span>Confirmed departures</span>
            </div>
          </div>
        </div>
      </div>

      {/* Recent & Upcoming */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 card flex flex-col h-[410px] overflow-hidden">
          <div className="flex items-center justify-between mb-2 shrink-0">
            <h3 className="font-semibold text-slate-800 dark:text-slate-100">
              {isFiltered ? `${selectedMember}'s Recent Bookings` : !isAdmin ? 'My Recent Bookings' : 'Recent Bookings'}
            </h3>
            {data?.recentBookings?.length > 0 && (
              <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 bg-slate-100 dark:bg-zinc-800 px-2 py-0.5 rounded-full">
                {data.stats.totalBookings} total
              </span>
            )}
          </div>
          <div className="overflow-y-auto flex-1 min-h-0 pr-1">
            {loading
              ? <div className="skeleton h-40 rounded-xl mt-3" />
              : <RecentBookingsTable bookings={data?.recentBookings || []} />}
          </div>
        </div>
        <div className="card flex flex-col h-[410px] overflow-hidden">
          <div className="flex items-center justify-between mb-2 shrink-0">
            <h3 className="font-semibold text-slate-800 dark:text-slate-100">
              {isFiltered ? `${selectedMember}'s Upcoming` : !isAdmin ? 'My Upcoming Departures' : 'Upcoming Departures'}
            </h3>
            {data?.upcomingDepartures?.length > 0 && (
              <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-full">
                {data.stats.upcomingTrips} trips
              </span>
            )}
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
            Real-time charts tracking volume trends and top-performing booking channels.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <BookingVolumeChart monthWise={analyticsData?.monthWise || []} />
          <RevenueSourceChart amount={data?.stats.totalRevenue} bookings={analyticsData?.bookings || []} />
          <PopularToursList tripWise={analyticsData?.tripWise || []} />
        </div>
      </div>

      <MountWhenOpened open={addOpen}>
        <BookingFormDrawer open={addOpen} onClose={() => setAddOpen(false)} onSaved={() => load(selectedMember)} />
      </MountWhenOpened>
    </div>
  );
}
