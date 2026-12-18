import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Calendar as CalendarIcon, BedDouble } from 'lucide-react';
import Button from '../ui/Button.jsx';

const SOURCE_STYLES = {
  crm_booking: 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-300 dark:border-sky-800',
  vendor_b2b: 'bg-purple-100 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 border-purple-300 dark:border-purple-800',
  direct_walkin: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800',
  crm_lead_hold: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800',
  blocked: 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-zinc-700',
};

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayIst() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function formatColHeader(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return {
    day: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    num: d.getUTCDate(),
    month: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
  };
}

function allocCoversNight(alloc, nightStr) {
  const aIn = String(alloc.check_in || '').slice(0, 10);
  const aOut = String(alloc.check_out || '').slice(0, 10);
  return aIn <= nightStr && aOut > nightStr;
}

/**
 * Packs allocations into N visual unit/slot rows for one room category so
 * overlapping stays appear cleanly side-by-side in separate rows without colliding.
 */
function buildCategoryRows(roomDef, categoryAllocs, days) {
  const totalRooms = Math.max(1, Number(roomDef.totalRooms || 1));
  const unitLabels = Array.isArray(roomDef.unitLabels) ? roomDef.unitLabels : [];
  const rowCount = Math.max(totalRooms, unitLabels.length);
  const rows = Array.from({ length: rowCount }, (_, i) => ({
    label: unitLabels[i] ? `Room ${unitLabels[i]}` : `Unit ${i + 1}`,
    unitValue: unitLabels[i] || '',
    allocs: [],
  }));

  const rowHasOverlap = (row, startIdx, endIdx) => {
    for (const existing of row.allocs) {
      if (existing.startIdx < endIdx && existing.endIdx > startIdx) return true;
    }
    return false;
  };

  // Place unit-pinned allocations first, then pack pool allocations into free rows
  const sorted = [...categoryAllocs].sort((a, b) => {
    const aPinned = a.room_unit ? 0 : 1;
    const bPinned = b.room_unit ? 0 : 1;
    if (aPinned !== bPinned) return aPinned - bPinned;
    return String(a.check_in).localeCompare(String(b.check_in));
  });

  const windowStart = days[0];
  const windowEnd = addDays(days[days.length - 1], 1);

  for (const a of sorted) {
    const aIn = String(a.check_in || '').slice(0, 10);
    const aOut = String(a.check_out || '').slice(0, 10);
    if (aOut <= windowStart || aIn >= windowEnd) continue;

    const startIdx = Math.max(0, days.findIndex((d) => d >= aIn));
    let endIdx = days.findIndex((d) => d >= aOut);
    if (endIdx === -1) endIdx = days.length;
    if (endIdx <= startIdx) continue;

    const countNeeded = Math.max(1, Number(a.rooms_count || 1));
    let placed = 0;

    if (a.room_unit) {
      const targetRow = rows.find((r) => r.unitValue === a.room_unit);
      if (targetRow && !rowHasOverlap(targetRow, startIdx, endIdx)) {
        targetRow.allocs.push({ alloc: a, startIdx, endIdx, isContinuation: aIn < windowStart });
        placed += 1;
      }
    }

    for (const row of rows) {
      if (placed >= countNeeded) break;
      if (!rowHasOverlap(row, startIdx, endIdx)) {
        row.allocs.push({ alloc: a, startIdx, endIdx, isContinuation: aIn < windowStart });
        placed += 1;
      }
    }

    // Overflow rows if overbooked beyond configured totalRooms
    while (placed < countNeeded) {
      const overflowRow = {
        label: `Overflow #${rows.length + 1}`,
        unitValue: '',
        allocs: [{ alloc: a, startIdx, endIdx, isContinuation: aIn < windowStart }],
      };
      rows.push(overflowRow);
      placed += 1;
    }
  }

  return rows;
}

export default function HotelCalendarTab({
  hotel,
  allocations = [],
  canEdit = false,
  onSelectVacantSlot,
  onSelectAllocation,
  onOpenNewAllocation,
}) {
  const today = todayIst();
  const [startDate, setStartDate] = useState(() => addDays(today, -1));
  const [spanDays, setSpanDays] = useState(14);

  const days = useMemo(
    () => Array.from({ length: spanDays }, (_, i) => addDays(startDate, i)),
    [startDate, spanDays]
  );

  const roomDefs = useMemo(() => {
    const configured = Array.isArray(hotel?.rooms_and_rates) ? hotel.rooms_and_rates : [];
    const known = new Set(configured.map((r) => String(r.roomType || '').toLowerCase()));
    const extras = [];
    for (const a of allocations) {
      const rt = String(a.room_type || '').trim();
      if (rt && !known.has(rt.toLowerCase())) {
        known.add(rt.toLowerCase());
        extras.push({ roomType: rt, totalRooms: 1, unitLabels: [], imageUrls: [] });
      }
    }
    return [...configured, ...extras];
  }, [hotel?.rooms_and_rates, allocations]);

  if (roomDefs.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-slate-500 space-y-2">
        <BedDouble size={26} className="mx-auto text-slate-300" />
        <p className="font-semibold text-slate-700 dark:text-zinc-200">No room categories configured yet</p>
        <p>Edit this property to add room categories (e.g. Double Sharing, Family Suite) and inventory counts.</p>
      </div>
    );
  }

  const labelForAlloc = (a) => {
    if (a.source_type === 'blocked') return a.notes || 'Blocked';
    if (a.source_type === 'vendor_b2b') return `${a.external_vendor_name || 'Vendor'}: ${a.guest_name || 'Guest'}`;
    return a.guest_name || a.formatted_booking_id || 'Booked';
  };

  return (
    <div className="space-y-3.5">
      {/* Calendar Toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setStartDate((d) => addDays(d, -7))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 cursor-pointer"
            title="Previous 7 days"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            onClick={() => setStartDate(addDays(today, -1))}
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
          >
            <CalendarIcon size={12} /> Today
          </button>
          <button
            type="button"
            onClick={() => setStartDate((d) => addDays(d, 7))}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 cursor-pointer"
            title="Next 7 days"
          >
            <ChevronRight size={15} />
          </button>
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-zinc-800 p-0.5 text-[11px] font-semibold ml-1">
            {[14, 30].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setSpanDays(n)}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                  spanDays === n
                    ? 'bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                {n}D
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-500 dark:text-zinc-400 flex-wrap">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-sky-200 border border-sky-400" /> CRM</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-purple-200 border border-purple-400" /> Vendor B2B</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-emerald-200 border border-emerald-400" /> Walk-in</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-200 border border-amber-400" /> Hold</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-slate-300 border border-slate-400" /> Blocked</span>
          </div>
          {canEdit && (
            <Button type="button" size="sm" onClick={onOpenNewAllocation}>
              <Plus size={13} /> Allocate / B2B Room
            </Button>
          )}
        </div>
      </div>

      {/* Tape Chart Grid */}
      <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto bg-white dark:bg-zinc-950">
        <div className="min-w-max">
          {/* Date Header */}
          <div className="flex border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 sticky top-0 z-10">
            <div className="w-40 sm:w-48 shrink-0 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 border-r border-slate-200 dark:border-zinc-800 sticky left-0 bg-slate-50 dark:bg-zinc-900 z-20">
              Rooms / Units
            </div>
            {days.map((d) => {
              const col = formatColHeader(d);
              const isToday = d === today;
              return (
                <div
                  key={d}
                  className={`w-16 shrink-0 py-1.5 text-center border-r border-slate-100 dark:border-zinc-800/70 last:border-r-0 ${
                    isToday ? 'bg-brand-50 dark:bg-brand-950/30 text-brand-700 dark:text-brand-300' : 'text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  <div className="text-[9px] uppercase font-bold opacity-75">{col.day}</div>
                  <div className="text-xs font-extrabold">{col.num} {col.month}</div>
                </div>
              );
            })}
          </div>

          {/* Room Categories + Unit Rows */}
          {roomDefs.map((roomDef) => {
            const targetLower = String(roomDef.roomType || '').trim().toLowerCase();
            const catAllocs = allocations.filter(
              (a) => String(a.room_type || '').trim().toLowerCase() === targetLower
            );
            const totalRooms = Math.max(1, Number(roomDef.totalRooms || 1));
            const rows = buildCategoryRows(roomDef, catAllocs, days);
            const thumb = Array.isArray(roomDef.imageUrls) && roomDef.imageUrls[0] ? roomDef.imageUrls[0] : '';

            return (
              <div key={roomDef.roomType} className="border-b border-slate-200 dark:border-zinc-800 last:border-b-0">
                {/* Category Availability Summary Row */}
                <div className="flex bg-slate-50/70 dark:bg-zinc-900/60 border-b border-slate-100 dark:border-zinc-800/80">
                  <div className="w-40 sm:w-48 shrink-0 px-3 py-2 border-r border-slate-200 dark:border-zinc-800 sticky left-0 bg-slate-50/95 dark:bg-zinc-900/95 z-10 flex items-center gap-2">
                    {thumb && (
                      <img src={thumb} alt={roomDef.roomType} className="w-7 h-7 rounded object-cover border border-slate-200 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-zinc-100 truncate">{roomDef.roomType}</div>
                      <div className="text-[10px] text-slate-400">
                        {totalRooms} room{totalRooms > 1 ? 's' : ''} · ₹{Number(roomDef.sellingPrice || 0).toLocaleString('en-IN')}/n
                      </div>
                    </div>
                  </div>
                  {days.map((d) => {
                    const occ = catAllocs
                      .filter((a) => allocCoversNight(a, d))
                      .reduce((sum, a) => sum + Math.max(1, Number(a.rooms_count || 1)), 0);
                    const free = Math.max(0, totalRooms - occ);
                    return (
                      <div
                        key={d}
                        className="w-16 shrink-0 flex items-center justify-center border-r border-slate-100 dark:border-zinc-800/60 last:border-r-0 text-[10px] font-bold"
                      >
                        <span
                          className={`px-1.5 py-0.5 rounded-full ${
                            free === 0
                              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                              : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {free === 0 ? 'Full' : `${free} free`}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Individual Room / Slot Timeline Rows */}
                {rows.map((row, rIdx) => (
                  <div key={rIdx} className="flex border-b border-slate-100/80 dark:border-zinc-800/50 last:border-b-0 h-9">
                    <div className="w-40 sm:w-48 shrink-0 px-3 flex items-center text-[11px] font-medium text-slate-500 dark:text-zinc-400 border-r border-slate-200 dark:border-zinc-800 sticky left-0 bg-white dark:bg-zinc-950 z-10">
                      <span className="truncate">{row.label}</span>
                    </div>
                    <div className="relative flex flex-1">
                      {/* Vacant clickable cells */}
                      {days.map((d) => (
                        <button
                          key={d}
                          type="button"
                          disabled={!canEdit}
                          onClick={() =>
                            canEdit &&
                            onSelectVacantSlot?.({
                              roomType: roomDef.roomType,
                              roomUnit: row.unitValue,
                              checkIn: d,
                              checkOut: addDays(d, 1),
                            })
                          }
                          title={canEdit ? `Allocate ${roomDef.roomType}${row.unitValue ? ` (${row.unitValue})` : ''} starting ${d}` : 'Vacant'}
                          className={`w-16 shrink-0 h-full border-r border-slate-100 dark:border-zinc-800/50 last:border-r-0 flex items-center justify-center text-[10px] text-transparent ${
                            canEdit ? 'hover:bg-emerald-50/70 dark:hover:bg-emerald-950/20 hover:text-emerald-600 cursor-pointer' : ''
                          } transition`}
                        >
                          +
                        </button>
                      ))}

                      {/* Occupied span bars */}
                      {row.allocs.map((seg, sIdx) => {
                        const span = Math.max(1, seg.endIdx - seg.startIdx);
                        const styleClass = SOURCE_STYLES[seg.alloc.source_type] || SOURCE_STYLES.direct_walkin;
                        return (
                          <button
                            key={`${seg.alloc.id}-${sIdx}`}
                            type="button"
                            onClick={() => onSelectAllocation?.(seg.alloc)}
                            style={{
                              left: `${seg.startIdx * 64 + 2}px`,
                              width: `${span * 64 - 4}px`,
                            }}
                            title={`${labelForAlloc(seg.alloc)} (${String(seg.alloc.check_in).slice(0, 10)} → ${String(seg.alloc.check_out).slice(0, 10)})`}
                            className={`absolute top-1 bottom-1 px-2 rounded-lg border text-[10px] font-bold truncate flex items-center justify-between gap-1 shadow-xs cursor-pointer hover:brightness-95 transition z-10 ${styleClass}`}
                          >
                            <span className="truncate">{labelForAlloc(seg.alloc)}</span>
                            {Number(seg.alloc.custom_rate_per_night || 0) > 0 && span >= 2 && (
                              <span className="font-mono text-[9px] opacity-80 shrink-0">
                                ₹{Number(seg.alloc.custom_rate_per_night).toLocaleString('en-IN')}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
