import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ArrowUpRight, Compass, Share2 } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';

function getConversionTone(pct, wonLeads) {
  if (wonLeads === 0) {
    return {
      bar: 'bg-slate-300 dark:bg-zinc-600',
      badge: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400',
    };
  }
  if (pct >= 30) {
    return {
      bar: 'bg-emerald-500',
      badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    };
  }
  if (pct >= 15) {
    return {
      bar: 'bg-brand-500',
      badge: 'bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300',
    };
  }
  return {
    bar: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  };
}

export default function TripConversionCard({
  leadConversion,
  tripWise = [],
  loading = false,
  isFiltered = false,
  selectedMember = null,
  isAdmin = true,
}) {
  const [activeTab, setActiveTab] = useState('trip'); // 'trip' | 'source'

  const summary = leadConversion?.summary || {
    totalLeads: 0,
    wonLeads: 0,
    lostLeads: 0,
    activeLeads: 0,
    conversionPct: 0,
  };

  const tripRevenueMap = useMemo(() => {
    const map = new Map();
    (tripWise || []).forEach((item) => {
      const key = String(item.trip || '').trim().toLowerCase();
      if (key) map.set(key, Number(item.revenue || 0));
    });
    return map;
  }, [tripWise]);

  const rows = useMemo(() => {
    if (activeTab === 'source') {
      return (leadConversion?.bySource || []).map((item) => ({
        key: item.source,
        label: item.source,
        totalLeads: item.totalLeads,
        wonLeads: item.wonLeads,
        activeLeads: item.activeLeads,
        lostLeads: item.lostLeads,
        conversionPct: item.conversionPct,
        revenue: null,
        link: `/leads?search=${encodeURIComponent(item.source)}`,
      }));
    }
    return (leadConversion?.byTrip || []).map((item) => {
      const normKey = String(item.trip || '').trim().toLowerCase();
      const revenue = tripRevenueMap.get(normKey) ?? null;
      return {
        key: item.trip,
        label: item.trip,
        totalLeads: item.totalLeads,
        wonLeads: item.wonLeads,
        activeLeads: item.activeLeads,
        lostLeads: item.lostLeads,
        conversionPct: item.conversionPct,
        revenue,
        link: item.trip && item.trip !== 'Unspecified'
          ? `/leads?search=${encodeURIComponent(item.trip)}`
          : '/leads',
      };
    });
  }, [activeTab, leadConversion, tripRevenueMap]);

  const titlePrefix = isFiltered
    ? `${selectedMember}'s `
    : !isAdmin
      ? 'My '
      : '';

  return (
    <div className="lg:col-span-2 card flex flex-col h-[410px] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-slate-800 dark:text-slate-100 truncate">
              {titlePrefix}Lead-to-Booking Conversion
            </h3>
            {summary.totalLeads > 0 && (
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-full whitespace-nowrap">
                {summary.conversionPct}% overall ({summary.wonLeads}/{summary.totalLeads})
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5">
            {activeTab === 'trip'
              ? 'Which trip inquiries convert best into confirmed bookings'
              : 'Which acquisition channels convert best into bookings'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-zinc-800 p-0.5 border border-slate-200/70 dark:border-zinc-700/70">
            <button
              type="button"
              onClick={() => setActiveTab('trip')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                activeTab === 'trip'
                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-700 dark:hover:text-zinc-200'
              }`}
            >
              <Compass size={12} />
              <span>By Trip</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('source')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                activeTab === 'source'
                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-700 dark:hover:text-zinc-200'
              }`}
            >
              <Share2 size={12} />
              <span>By Source</span>
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-y-auto flex-1 min-h-0 pr-1 space-y-2.5">
        {loading ? (
          <div className="space-y-3 mt-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="skeleton h-14 rounded-xl" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-zinc-800 text-slate-400 flex items-center justify-center mb-2.5">
              <BarChart3 size={20} />
            </div>
            <p className="text-sm font-semibold text-slate-700 dark:text-zinc-200">
              No lead conversion data yet
            </p>
            <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1 max-w-xs">
              Add or capture leads with a trip interest to track which trips and channels convert best.
            </p>
            <Link
              to="/leads"
              className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              <span>Go to Leads</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>
        ) : (
          rows.map((row) => {
            const tone = getConversionTone(row.conversionPct, row.wonLeads);
            const barWidth = Math.min(100, Math.max(row.conversionPct, row.wonLeads > 0 ? 4 : 0));
            return (
              <Link
                key={row.key}
                to={row.link}
                className="block p-3 rounded-xl border border-slate-100 dark:border-zinc-800/80 bg-slate-50/40 dark:bg-zinc-800/20 hover:border-slate-200 dark:hover:border-zinc-700 hover:shadow-xs transition group"
              >
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-zinc-100 truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition"
                      title={row.label}
                    >
                      {row.label}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      <span>
                        <strong className="text-slate-700 dark:text-zinc-200">{row.wonLeads}</strong> / {row.totalLeads} booked
                      </span>
                      {row.activeLeads > 0 && (
                        <>
                          <span>&middot;</span>
                          <span>{row.activeLeads} active</span>
                        </>
                      )}
                      {row.revenue !== null && row.revenue > 0 && (
                        <>
                          <span>&middot;</span>
                          <span className="font-semibold text-slate-700 dark:text-zinc-300">
                            {formatCurrency(row.revenue)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full shrink-0 ${tone.badge}`}>
                    {row.conversionPct}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200/70 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${tone.bar}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
