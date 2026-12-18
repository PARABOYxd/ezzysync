import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import * as hotelService from '../../services/hotelService';

/**
 * Shared availability, room photo preview, and seasonal rate banner used inside
 * TripDetailsTab and ConvertLeadDrawer when a hotel + room category are selected.
 */
export default function RoomAvailabilityStrip({
  hotel,
  roomCategory,
  roomUnit = '',
  checkIn,
  checkOut,
  roomsCount = 1,
  excludeBookingId = null,
  onApplyCost = null,
  onAvailabilityChange = null,
}) {
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState(null);

  const roomDef = (hotel?.rooms_and_rates || []).find(
    (r) => String(r.roomType || '').trim().toLowerCase() === String(roomCategory || '').trim().toLowerCase()
  );
  const thumbUrl = Array.isArray(roomDef?.imageUrls) && roomDef.imageUrls[0]
    ? roomDef.imageUrls[0]
    : roomDef?.imageUrl || '';

  useEffect(() => {
    const cleanIn = String(checkIn || '').slice(0, 10);
    const cleanOut = String(checkOut || '').slice(0, 10);
    if (!hotel?.id || !roomCategory || !cleanIn || !cleanOut || cleanOut <= cleanIn) {
      setInfo(null);
      onAvailabilityChange?.(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    hotelService
      .checkAvailability(hotel.id, {
        roomType: roomCategory,
        checkIn: cleanIn,
        checkOut: cleanOut,
        roomsCount: Math.max(1, Number(roomsCount || 1)),
        ...(excludeBookingId ? { excludeBookingId } : {}),
      })
      .then((res) => {
        if (cancelled) return;
        setInfo(res);
        onAvailabilityChange?.(res);
      })
      .catch(() => {
        if (!cancelled) {
          setInfo(null);
          onAvailabilityChange?.(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotel?.id, roomCategory, checkIn, checkOut, roomsCount, excludeBookingId]);

  if (!hotel?.id || !roomCategory) return null;

  return (
    <div className="space-y-2 pt-1">
      {roomDef && (
        <div className="flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 text-[11px]">
          <div className="flex items-center gap-2.5 min-w-0">
            {thumbUrl && (
              <img
                src={thumbUrl}
                alt={roomDef.roomType}
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-700 dark:text-zinc-200 truncate">
                {roomDef.roomType} · {Math.max(1, Number(roomDef.totalRooms || 1))} total room{Number(roomDef.totalRooms || 1) > 1 ? 's' : ''}
              </div>
              <div className="text-[10px] text-slate-400">
                Base Rate: ₹{Number(roomDef.sellingPrice || 0).toLocaleString('en-IN')}/n · Cost: ₹{Number(roomDef.costPrice || 0).toLocaleString('en-IN')}/n
              </div>
            </div>
          </div>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
            hotel.property_type === 'own'
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
          }`}>
            {hotel.property_type === 'own' ? 'Own Property' : 'Vendor'}
          </span>
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 px-1">
          <Loader2 size={12} className="animate-spin" /> Checking room availability & seasonal tariffs...
        </div>
      )}

      {!loading && info && (() => {
        const unitConflict = Boolean(
          roomUnit && Array.isArray(info.unitLabels) && info.unitLabels.length > 0 && !info.availableUnits?.includes(roomUnit)
        );
        const isOwn = info.propertyType === 'own';
        const isBlockedOwn = isOwn && (!info.isAvailable || unitConflict);
        const isOk = info.isAvailable && !unitConflict;

        return (
          <div
            className={`flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl border text-[11px] ${
              isOk
                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                : isBlockedOwn
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isOk ? (
                <CheckCircle2 size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle size={14} className={`shrink-0 ${isBlockedOwn ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`} />
              )}
              <span>
                {unitConflict ? (
                  <>
                    <strong>Room {roomUnit} is already occupied</strong>
                    {info.availableUnits?.length > 0
                      ? ` (Vacant: ${info.availableUnits.join(', ')})`
                      : ' (No rooms free)'}
                  </>
                ) : info.isAvailable ? (
                  `${info.availableRooms} of ${info.totalRooms} room(s) vacant`
                ) : (
                  <>
                    {isOwn ? <strong>Full (Cannot save): </strong> : ''}
                    {`Only ${info.availableRooms} of ${info.totalRooms} room(s) free (${info.occupiedRooms} occupied)`}
                  </>
                )}
                {info.rateQuote?.nights > 0 && (
                  <>
                    {' · '}
                    ₹{Number(info.rateQuote.avgSellingRate || 0).toLocaleString('en-IN')}/n ({info.rateQuote.nights}N = ₹
                    {(Number(info.rateQuote.totalRackRate || 0) * Math.max(1, Number(roomsCount || 1))).toLocaleString('en-IN')})
                  </>
                )}
                {info.rateQuote?.matchedSeasons?.length > 0 && (
                  <span className="ml-1 font-semibold">[{info.rateQuote.matchedSeasons.join(', ')}]</span>
                )}
              </span>
            </div>

            {onApplyCost && Number(info.rateQuote?.totalCost || 0) > 0 && (
              <button
                type="button"
                onClick={() => onApplyCost(Number(info.rateQuote.totalCost) * Math.max(1, Number(roomsCount || 1)))}
                className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-current/20 text-[10px] font-bold hover:opacity-80 transition cursor-pointer shrink-0"
              >
                Apply Cost (₹{(Number(info.rateQuote.totalCost) * Math.max(1, Number(roomsCount || 1))).toLocaleString('en-IN')})
              </button>
            )}
          </div>
        );
      })()}
    </div>
  );
}
