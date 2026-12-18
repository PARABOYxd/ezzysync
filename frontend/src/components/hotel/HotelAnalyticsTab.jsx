import React, { useEffect, useState } from 'react';
import { BedDouble, IndianRupee, TrendingUp, Wallet } from 'lucide-react';
import Input from '../ui/Input.jsx';
import * as hotelService from '../../services/hotelService';
import { useToast } from '../../hooks/useToast.jsx';

function todayIst() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function monthBounds(offsetMonths = 0) {
  const now = new Date(`${todayIst()}T00:00:00Z`);
  now.setUTCDate(1);
  now.setUTCMonth(now.getUTCMonth() + offsetMonths);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
  return { start, end };
}

export default function HotelAnalyticsTab({ hotel }) {
  const initial = monthBounds(0);
  const [from, setFrom] = useState(initial.start);
  const [to, setTo] = useState(initial.end);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!hotel?.id || !from || !to) return;
    setLoading(true);
    hotelService
      .getAnalytics(hotel.id, { from, to })
      .then((res) => setData(res))
      .catch(() => toast.error('Could not load hotel analytics.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotel?.id, from, to]);

  const applyPreset = (preset) => {
    if (preset === 'this_month') {
      const b = monthBounds(0);
      setFrom(b.start);
      setTo(b.end);
    } else if (preset === 'last_month') {
      const b = monthBounds(-1);
      setFrom(b.start);
      setTo(b.end);
    } else if (preset === 'next_30') {
      const start = todayIst();
      const d = new Date(`${start}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 29);
      setFrom(start);
      setTo(d.toISOString().slice(0, 10));
    }
  };

  if (!hotel) return null;
  const isOwn = hotel.property_type === 'own';
  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
            { id: 'next_30', label: 'Next 30 Days' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="To" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      {loading && <div className="py-10 text-center text-xs text-slate-400">Calculating room-nights & revenue...</div>}

      {!loading && summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <span>Occupied Room-Nights</span>
                <BedDouble size={14} className="text-brand-500" />
              </div>
              <div className="text-xl font-extrabold text-slate-800 dark:text-zinc-100 mt-1">
                {summary.occupiedRoomNights}
                {isOwn && <span className="text-xs font-semibold text-slate-400"> / {summary.totalCapacityNights}</span>}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                {isOwn ? `${summary.occupancyPct}% Occupancy (${summary.daysInRange} days)` : `${summary.daysInRange}-day window`}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <span>Room Revenue</span>
                <IndianRupee size={14} className="text-sky-500" />
              </div>
              <div className="text-xl font-extrabold text-slate-800 dark:text-zinc-100 font-mono mt-1">
                ₹{Number(summary.totalRevenue || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Collected: ₹{Number(summary.collectedAmount || 0).toLocaleString('en-IN')} · Due: ₹{Number(summary.pendingAmount || 0).toLocaleString('en-IN')}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <span>{isOwn ? 'Operating Cost' : 'Vendor Cost'}</span>
                <Wallet size={14} className="text-amber-500" />
              </div>
              <div className="text-xl font-extrabold text-slate-800 dark:text-zinc-100 font-mono mt-1">
                ₹{Number(summary.totalCost || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                {isOwn ? 'Housekeeping / Operations' : 'Payable to partner hotel'}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <span>Net Profit</span>
                <TrendingUp size={14} className="text-emerald-600" />
              </div>
              <div className={`text-xl font-extrabold font-mono mt-1 ${summary.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600'}`}>
                ₹{Number(summary.netProfit || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                {summary.totalRevenue > 0
                  ? `${Math.round((summary.netProfit / summary.totalRevenue) * 100)}% margin`
                  : 'Revenue − Cost'}
              </div>
            </div>
          </div>

          {/* Channel / Source Breakdown */}
          {data.bySource?.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Breakdown by Booking Channel</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {data.bySource.map((s) => (
                  <div key={s.sourceType} className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs">
                    <div className="flex items-center justify-between font-bold text-slate-800 dark:text-zinc-100">
                      <span>{s.label}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                        {s.roomNights} nights
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400 mt-2">
                      <span>Rev: <b className="font-mono text-slate-700 dark:text-zinc-200">₹{Number(s.revenue).toLocaleString('en-IN')}</b></span>
                      <span>Profit: <b className="font-mono text-emerald-600 dark:text-emerald-400">₹{Number(s.profit).toLocaleString('en-IN')}</b></span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Room Category Breakdown */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Room Category Performance</h4>
            <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-zinc-900 text-slate-500 dark:text-zinc-400 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="px-3 py-2">Room Type</th>
                    <th className="px-3 py-2 text-right">Room-Nights</th>
                    {isOwn && <th className="px-3 py-2 text-right">Occupancy</th>}
                    <th className="px-3 py-2 text-right">Avg Rate/N</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                    <th className="px-3 py-2 text-right">Cost</th>
                    <th className="px-3 py-2 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800 bg-white dark:bg-zinc-950">
                  {(data.byRoomType || []).map((r) => (
                    <tr key={r.roomType}>
                      <td className="px-3 py-2 font-semibold text-slate-800 dark:text-zinc-100">
                        {r.roomType} <span className="text-[10px] text-slate-400 font-normal">({r.totalRooms} rooms)</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{r.occupiedNights}</td>
                      {isOwn && <td className="px-3 py-2 text-right font-mono">{r.occupancyPct}%</td>}
                      <td className="px-3 py-2 text-right font-mono">₹{Number(r.avgNightlyRate || 0).toLocaleString('en-IN')}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">₹{Number(r.revenue || 0).toLocaleString('en-IN')}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-500">₹{Number(r.cost || 0).toLocaleString('en-IN')}</td>
                      <td className={`px-3 py-2 text-right font-mono font-bold ${r.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                        ₹{Number(r.profit || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
