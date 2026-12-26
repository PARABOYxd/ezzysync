import React from 'react';
import {
  MapPin, Calendar, Navigation, Users, UserCheck, IndianRupee,
  Home, Car, Plus, Trash2,
} from 'lucide-react';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import FormRow from '../ui/FormRow.jsx';
import RoomAvailabilityStrip from '../hotel/RoomAvailabilityStrip.jsx';
import { MEAL_PLAN_OPTIONS, nextDayIso } from '../../services/hotelService';
import { formatDate } from '../../utils/formatters';
import { quotationRef } from '../../utils/quotationRef';
import { SHARING_TYPE_OPTIONS } from '../../utils/invoiceTemplates';
import {
  buildUniqueTripNames,
  findMatchingTripTitle,
  normalizePickupOptions,
  findMatchingPickup,
} from '../../utils/tripOptionMatcher';

const TRAVEL_STATUSES = ['Confirming', 'Booked', 'Completed', 'Cancelled', 'Refunded'];

const STATUS_HINTS = {
  Confirming: 'In discussions - awaiting final confirmation from customer',
  Booked: 'Confirmed booking - all details verified and payment received',
  Completed: 'Trip successfully completed',
  Cancelled: 'Booking cancelled by customer or agency',
  Refunded: 'Cancelled and the collected amount has been returned to the customer',
};

export default function TripDetailsTab({
  form,
  setForm,
  set,
  errors,
  setErrors,
  isBookedOrBeyond,
  tripOther,
  setTripOther,
  pickupOther = false,
  setPickupOther,
  quotations,
  hotels,
  batches,
  teamMembers,
  bookingId = null,
  onStayAvailabilityChange = null,
  largeGroupConfirmed = false,
  setLargeGroupConfirmed,
  showHotels = false,
  setShowHotels,
  showTransports = false,
  setShowTransports,
}) {
  const linkedHotelsCount = (form.hotelsStay || []).filter((s) => s?.hotelId).length;
  const linkedTransportsCount = (form.transports || []).filter(
    (t) => t?.vehicleType || t?.driverName || t?.vehicleNumber || t?.pickupLocation
  ).length;
  // A batch groups bookings that share a boarding window - linking one
  // keeps an existing departure if it already falls inside [start, end],
  // otherwise defaults to the batch start date.
  const handleBatchChange = (e) => {
    const bId = e.target.value;
    if (!bId) {
      setForm((prev) => ({ ...prev, batchId: '' }));
      return;
    }
    const b = batches.find((x) => x.id === bId);
    if (!b) return;
    setTripOther(false);
    const start = String(b.departureDate || '').slice(0, 10);
    const end = String(b.boardingEndDate || start).slice(0, 10);
    setForm((prev) => {
      const curr = String(prev.departure || '').slice(0, 10);
      const nextDeparture = curr && start && curr >= start && curr <= end ? curr : start;
      return { ...prev, batchId: bId, trip: b.tripName, departure: nextDeparture, sourceQuotationId: '' };
    });
    setErrors((prev) => ({ ...prev, trip: '', departure: '' }));
  };

  const selectedBatch = batches.find((x) => x.id === form.batchId) || null;
  const batchStartIso = String(selectedBatch?.departureDate || '').slice(0, 10);
  const batchEndIso = String(selectedBatch?.boardingEndDate || batchStartIso).slice(0, 10);
  const isMultiDateBatch = Boolean(selectedBatch && batchEndIso && batchStartIso && batchEndIso > batchStartIso);

  const addTransportLeg = () => {
    setForm((prev) => ({
      ...prev,
      transports: [
        ...(prev.transports || []),
        {
          vehicleType: '',
          vehicleNumber: '',
          driverName: '',
          driverPhone: '',
          pickupTime: '',
          pickupLocation: prev.pickup || '',
          dropLocation: '',
          voucherNotes: '',
        },
      ],
    }));
  };

  const removeTransportLeg = (index) => {
    setForm((prev) => {
      const next = (prev.transports || []).filter((_, i) => i !== index);
      return { ...prev, transports: next.length > 0 ? next : [{ vehicleType: '', vehicleNumber: '', driverName: '', driverPhone: '', pickupTime: '', pickupLocation: '', dropLocation: '', voucherNotes: '' }] };
    });
  };

  const updateTransportLeg = (index, field, value) => {
    setForm((prev) => {
      const next = (prev.transports || []).map((item, i) => i === index ? { ...item, [field]: value } : item);
      return { ...prev, transports: next };
    });
  };

  const addHotelStay = () => {
    setForm((prev) => ({
      ...prev,
      hotelsStay: [
        ...(prev.hotelsStay || []),
        {
          hotelId: '',
          roomCategory: '',
          roomUnit: '',
          roomsCount: 1,
          mealPlan: 'CP',
          hotelCheckIn: '',
          hotelCheckOut: '',
          hotelBookingStatus: 'Pending',
          hotelConfirmationNo: '',
        },
      ],
    }));
  };

  const removeHotelStay = (index) => {
    setForm((prev) => {
      const next = (prev.hotelsStay || []).filter((_, i) => i !== index);
      return {
        ...prev,
        hotelsStay: next.length > 0 ? next : [{
          hotelId: '', roomCategory: '', roomUnit: '', roomsCount: 1,
          mealPlan: 'CP', hotelCheckIn: '', hotelCheckOut: '', hotelBookingStatus: 'Pending', hotelConfirmationNo: '',
        }],
      };
    });
  };

  const updateHotelStay = (index, field, value) => {
    setForm((prev) => {
      const next = (prev.hotelsStay || []).map((item, i) => {
        if (i !== index) return item;
        const updated = { ...item, [field]: value };
        if (field === 'hotelId') {
          updated.roomCategory = '';
          updated.roomUnit = '';
        } else if (field === 'roomCategory') {
          updated.roomUnit = '';
        } else if (field === 'hotelCheckIn' && value) {
          const cleanIn = String(value).slice(0, 10);
          const cleanOut = String(updated.hotelCheckOut || '').slice(0, 10);
          if (!cleanOut || cleanOut <= cleanIn) {
            updated.hotelCheckOut = nextDayIso(cleanIn);
          }
        }
        return updated;
      });
      return { ...prev, hotelsStay: next };
    });
  };

  // The quotation this trip is linked to, if any - its configured pickup
  // points (each with its own price) are what the Pickup field below offers,
  // instead of always being free text disconnected from what was quoted.
  // Prefers the stored reference captured when the dropdown was used, since
  // two quotations can share a display name and a rename shouldn't break
  // an existing link; falls back to a name match only for older bookings
  // saved before that reference existed.
  const matchedQuotation = form.sourceQuotationId
    ? quotations.find((q) => quotationRef(q) === form.sourceQuotationId)
    : quotations.find((q) => {
        const name = String(q.trip_name || q.tripName || '').trim().toLowerCase();
        return name && form.trip && name === String(form.trip).trim().toLowerCase();
      });
  const pickupOptions = normalizePickupOptions(matchedQuotation?.pickupOptions);
  const matchedPickup = findMatchingPickup(form.pickup, pickupOptions);
  const pickupIsCustom = pickupOther || (
    pickupOptions.length > 0 &&
    Boolean(String(form.pickup || '').trim()) &&
    !matchedPickup
  );
  const tripOptions = buildUniqueTripNames(quotations, batches);
  const matchedTripTitle = findMatchingTripTitle(form.trip, tripOptions);

  return (
    <div className="space-y-6 animate-[fadeIn_0.2s_ease-out]">
      {/* Tour Batch / Group Selector */}
      <FormRow>
        <div className="w-full">
          <Select
            label="Tour Batches"
            icon={Users}
            hint="Linking a batch locks the trip & keeps boarding within its date window"
            value={form.batchId || ''}
            onChange={handleBatchChange}
            options={[
              { value: '', label: 'Select batch' },
              ...batches.map((b) => {
                const start = String(b.departureDate || '').slice(0, 10);
                const end = String(b.boardingEndDate || '').slice(0, 10);
                const dateLabel = end && end > start
                  ? `${formatDate(start)} – ${formatDate(end)}`
                  : formatDate(start);
                return {
                  value: b.id,
                  label: `${b.name} · ${dateLabel} (${b.confirmedSeats}/${b.totalCapacity} filled)`,
                };
              }),
            ]}
          />
        </div>
      </FormRow>

      {/* Row 1: Trip Name & No of Travelers */}
      <FormRow>
        <div className="w-full space-y-1.5">
          <Select
            label="Trip Name"
            required={isBookedOrBeyond}
            disabled={!!form.batchId}
            value={tripOther ? '__other__' : (matchedTripTitle || form.trip || '')}
            error={errors.trip && !tripOther ? errors.trip : ''}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__other__') {
                setTripOther(true);
                setPickupOther?.(false);
                setForm({ ...form, trip: '', sourceQuotationId: '' });
              } else {
                setTripOther(false);
                setPickupOther?.(false);
                const selected = quotations.find(
                  (q) => String(q.trip_name || q.tripName || '').trim().toLowerCase() === String(val).trim().toLowerCase()
                );
                const nextPickups = normalizePickupOptions(selected?.pickupOptions);
                const matchingExistingPickup = findMatchingPickup(form.pickup, nextPickups);
                setForm({
                  ...form,
                  trip: val,
                  sourceQuotationId: selected ? quotationRef(selected) : '',
                  pickup: nextPickups.length > 0
                    ? (matchingExistingPickup || (nextPickups.length === 1 ? nextPickups[0].location : ''))
                    : form.pickup,
                });
                if (errors.trip) setErrors({ ...errors, trip: '' });
              }
            }}
            options={[
              { value: '', label: 'Select an itinerary' },
              ...tripOptions.map((name) => ({ value: name, label: name })),
              { value: '__other__', label: 'Other (Custom Itinerary)' }
            ]}
          />
          {tripOther && (
            <Input
              icon={MapPin}
              disabled={!!form.batchId}
              error={errors.trip}
              placeholder="e.g. Himachal Valley Luxury Tour"
              value={form.trip}
              onChange={set('trip')}
            />
          )}
          {errors.trip && !tripOther && (
            <p className="text-xs text-red-500 mt-0.5">{errors.trip}</p>
          )}
          {!!form.batchId && (
            <p className="text-[10px] text-slate-400">Locked to the linked batch's itinerary. Unlink the batch above to edit.</p>
          )}
        </div>

        <div className="w-full space-y-1.5">
          <Input
            label="No of Travelers"
            icon={Users}
            type="number"
            min={1}
            max={500}
            error={errors.members}
            required={isBookedOrBeyond}
            hint="Total count of passengers"
            placeholder="e.g. 4"
            value={form.members}
            onKeyDown={(e) => {
              if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
            }}
            onChange={set('members')}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              label="Boys (Optional)"
              type="number"
              min={0}
              max={500}
              value={form.boysCount ?? 0}
              onKeyDown={(e) => {
                if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
              }}
              onChange={set('boysCount')}
            />
            <Input
              label="Girls (Optional)"
              type="number"
              min={0}
              max={500}
              value={form.girlsCount ?? 0}
              onKeyDown={(e) => {
                if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
              }}
              onChange={set('girlsCount')}
            />
          </div>
          {(Number(form.boysCount || 0) + Number(form.girlsCount || 0)) > 0 &&
            (Number(form.boysCount || 0) + Number(form.girlsCount || 0)) !== Number(form.members || 0) && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Boys + Girls = {Number(form.boysCount || 0) + Number(form.girlsCount || 0)} (Total Travelers: {form.members || 0})
            </p>
          )}
          {Number(form.members || 0) > 20 && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300 space-y-1.5">
              <p className="font-semibold">⚠️ Large group ({form.members} travelers) — please verify count.</p>
              {Number(form.members || 0) > 50 && setLargeGroupConfirmed && (
                <label className="flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={largeGroupConfirmed}
                    onChange={(e) => {
                      setLargeGroupConfirmed(e.target.checked);
                      if (e.target.checked && errors.members) setErrors((prev) => ({ ...prev, members: '' }));
                    }}
                    className="rounded text-amber-600 focus:ring-amber-500/20 border-amber-400"
                  />
                  <span>Confirm {form.members} travelers is intentional</span>
                </label>
              )}
            </div>
          )}
        </div>
      </FormRow>

      {/* Row 2: Pickup Location & Departure Date */}
      <FormRow>
        {pickupOptions.length > 0 ? (
          <div className="w-full space-y-1.5">
            <Select
              label="Pickup Location"
              value={pickupIsCustom ? '__other__' : (matchedPickup || form.pickup || '')}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__other__') {
                  setPickupOther?.(true);
                  setForm({ ...form, pickup: '' });
                } else {
                  setPickupOther?.(false);
                  setForm({ ...form, pickup: val });
                }
              }}
              options={[
                { value: '', label: 'Select pickup point' },
                ...pickupOptions.map((p) => ({
                  value: p.location,
                  label: p.price != null ? `${p.location} (₹${p.price})` : p.location,
                })),
                { value: '__other__', label: 'Other (Custom Location)' }
              ]}
            />
            {pickupIsCustom && (
              <Input
                icon={Navigation}
                placeholder="e.g. IGI Airport Terminal 3"
                value={form.pickup}
                onChange={set('pickup')}
              />
            )}
            <p className="text-[10px] text-slate-400">From the pickup points configured on this quotation.</p>
          </div>
        ) : (
          <Input
            label="Pickup Location"
            icon={Navigation}
            hint="Specific pickup spot details"
            placeholder="e.g. IGI Airport Terminal 3"
            value={form.pickup}
            onChange={set('pickup')}
          />
        )}
        <Input
          label="Departure Date"
          icon={Calendar}
          type="date"
          min={isMultiDateBatch ? batchStartIso : new Date().toISOString().split('T')[0]}
          max={isMultiDateBatch ? batchEndIso : undefined}
          disabled={!!form.batchId && !isMultiDateBatch}
          error={errors.departure}
          required={isBookedOrBeyond}
          hint={
            isMultiDateBatch
              ? `Allowed boarding: ${formatDate(batchStartIso)} – ${formatDate(batchEndIso)}`
              : form.batchId
                ? "Locked to the linked batch's departure date"
                : 'Travel starting date'
          }
          value={form.departure?.slice(0, 10) || ''}
          onKeyDown={(e) => {
            if (e.key !== 'Tab' && e.key !== 'Enter') {
              e.preventDefault();
            }
          }}
          onClick={(e) => {
            try { e.target.showPicker?.(); } catch (_) {}
          }}
          onChange={(e) => {
            set('departure')(e);
            const now = new Date();
            const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            if (isMultiDateBatch && e.target.value && (e.target.value < batchStartIso || e.target.value > batchEndIso)) {
              setErrors((prev) => ({ ...prev, departure: `Boarding date must be between ${formatDate(batchStartIso)} and ${formatDate(batchEndIso)}.` }));
            } else if (!isMultiDateBatch && e.target.value && e.target.value < today) {
              setErrors((prev) => ({ ...prev, departure: 'Departure date must be today or a future date.' }));
            } else {
              setErrors((prev) => ({ ...prev, departure: '' }));
            }
          }}
        />
      </FormRow>

      {/* Toggle Buttons for Optional Hotel Stay & Cab / Driver (Web & Mobile Clean UI) */}
      <div className="pt-3 border-t border-slate-100 space-y-2">
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setShowHotels?.(!showHotels)}
            className="text-xs font-bold text-teal-700 hover:text-teal-800 bg-teal-50 hover:bg-teal-100/80 border border-teal-200 rounded-xl px-4 py-2.5 flex items-center gap-1.5 shadow-sm transition active:scale-[0.98]"
          >
            <Home size={14} />
            <span>
              {showHotels
                ? 'Hide Hotel Stays'
                : linkedHotelsCount > 0
                  ? `Hotel Stays (${linkedHotelsCount})`
                  : 'Add Hotel Stay'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowTransports?.(!showTransports)}
            className="text-xs font-bold text-teal-700 hover:text-teal-800 bg-teal-50 hover:bg-teal-100/80 border border-teal-200 rounded-xl px-4 py-2.5 flex items-center gap-1.5 shadow-sm transition active:scale-[0.98]"
          >
            <Car size={14} />
            <span>
              {showTransports
                ? 'Hide Cab / Driver'
                : linkedTransportsCount > 0
                  ? `Cab & Driver (${linkedTransportsCount})`
                  : 'Add Cab / Driver'}
            </span>
          </button>
        </div>
        {!showHotels && errors.hotelsStay && (
          <p className="text-xs font-medium text-rose-600">{errors.hotelsStay}</p>
        )}
      </div>

      {/* Hotel Stays & Accommodations Repeater */}
      {showHotels && (
      <div className="pt-3 border-t border-slate-100 space-y-3 animate-[fadeIn_0.15s_ease-out]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Home size={15} className="text-teal-600" />
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Hotel Stays & Accommodations (Optional)
            </span>
          </div>
          <button
            type="button"
            onClick={addHotelStay}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-1 rounded-lg transition shadow-sm"
          >
            <Plus size={12} />
            <span>Add Stay</span>
          </button>
        </div>

        {(!form.hotelsStay || form.hotelsStay.length === 0) ? (
          <div className="p-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center">
            <p className="text-xs text-slate-500">No hotel stays added yet.</p>
            <button
              type="button"
              onClick={addHotelStay}
              className="mt-1.5 text-xs text-teal-600 font-bold hover:underline"
            >
              + Add Hotel Stay
            </button>
          </div>
        ) : (
          form.hotelsStay.map((stay, idx) => {
            const selectedHotel = hotels.find((h) => h.id === stay.hotelId);
            const roomDef = (selectedHotel?.rooms_and_rates || []).find(
              (r) => r.roomType === stay.roomCategory
            );
            const unitLabels = Array.isArray(roomDef?.unitLabels) ? roomDef.unitLabels : [];

            return (
              <div key={idx} className="p-3.5 bg-slate-50/70 rounded-2xl border border-slate-200/70 space-y-3 relative">
                <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <span>🏨 Stay #{idx + 1}</span>
                    {stay.hotelConfirmationNo && (
                      <span className="text-[10px] font-mono font-semibold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-100">
                        {stay.hotelConfirmationNo}
                      </span>
                    )}
                  </span>
                  {form.hotelsStay.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeHotelStay(idx)}
                      className="text-rose-500 hover:text-rose-700 p-1 rounded-lg hover:bg-rose-50 transition"
                      title="Remove this hotel stay"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>

                <FormRow>
                  <div className="w-full">
                    <Select
                      label="Hotel / Property"
                      icon={Home}
                      value={stay.hotelId || ''}
                      onChange={(e) => updateHotelStay(idx, 'hotelId', e.target.value)}
                      options={[
                        { value: '', label: '-- No hotel linked --' },
                        ...hotels.map((h) => ({
                          value: h.id,
                          label: `${h.property_type === 'own' ? '[Own] ' : ''}${h.name}${h.city ? ` - ${h.city}` : ''}`,
                        })),
                      ]}
                    />
                  </div>
                  <div className="w-full">
                    <Select
                      label="Room Category"
                      disabled={!stay.hotelId}
                      hint={stay.hotelId ? 'Room type for this stay' : 'Select a hotel first'}
                      value={stay.roomCategory || ''}
                      onChange={(e) => updateHotelStay(idx, 'roomCategory', e.target.value)}
                      options={[
                        { value: '', label: 'Select room type' },
                        ...(selectedHotel?.rooms_and_rates || [])
                          .filter((r) => r.roomType)
                          .map((r) => ({ value: r.roomType, label: `${r.roomType} (₹${Number(r.sellingPrice || 0).toLocaleString('en-IN')}/n)` })),
                      ]}
                    />
                  </div>
                </FormRow>

                <FormRow>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="No. of Rooms"
                      type="number"
                      min={1}
                      max={50}
                      value={stay.roomsCount || 1}
                      onChange={(e) => updateHotelStay(idx, 'roomsCount', Math.max(1, Number.parseInt(e.target.value || 1, 10) || 1))}
                    />
                    {unitLabels.length > 0 ? (
                      <Select
                        label="Room No. (Opt)"
                        value={stay.roomUnit || ''}
                        onChange={(e) => updateHotelStay(idx, 'roomUnit', e.target.value)}
                        options={[
                          { value: '', label: 'Auto (Pool)' },
                          ...unitLabels.map((u) => ({ value: u, label: `Room ${u}` })),
                        ]}
                      />
                    ) : (
                      <Select
                        label="Booking Status"
                        value={stay.hotelBookingStatus || 'Pending'}
                        onChange={(e) => updateHotelStay(idx, 'hotelBookingStatus', e.target.value)}
                        options={['Pending', 'Confirmed', 'Cancelled']}
                      />
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {unitLabels.length > 0 && (
                      <Select
                        label="Booking Status"
                        value={stay.hotelBookingStatus || 'Pending'}
                        onChange={(e) => updateHotelStay(idx, 'hotelBookingStatus', e.target.value)}
                        options={['Pending', 'Confirmed', 'Cancelled']}
                      />
                    )}
                    <div className={unitLabels.length > 0 ? '' : 'col-span-2'}>
                      <Input
                        label="Confirmation / Voucher No"
                        placeholder="e.g. Hotel's booking reference"
                        value={stay.hotelConfirmationNo || ''}
                        onChange={(e) => updateHotelStay(idx, 'hotelConfirmationNo', e.target.value)}
                      />
                    </div>
                  </div>
                </FormRow>

                <FormRow>
                  <Select
                    label="Meal Plan"
                    value={stay.mealPlan || 'CP'}
                    onChange={(e) => updateHotelStay(idx, 'mealPlan', e.target.value)}
                    options={MEAL_PLAN_OPTIONS}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Check-In Date"
                      type="date"
                      value={stay.hotelCheckIn?.slice(0, 10) || ''}
                      onChange={(e) => updateHotelStay(idx, 'hotelCheckIn', e.target.value)}
                    />
                    <Input
                      label="Check-Out Date"
                      type="date"
                      min={nextDayIso(stay.hotelCheckIn) || stay.hotelCheckIn?.slice(0, 10) || undefined}
                      value={stay.hotelCheckOut?.slice(0, 10) || ''}
                      onChange={(e) => updateHotelStay(idx, 'hotelCheckOut', e.target.value)}
                    />
                  </div>
                </FormRow>

                {stay.hotelId && stay.hotelBookingStatus !== 'Cancelled' && (() => {
                  const sIn = String(stay.hotelCheckIn || '').slice(0, 10);
                  const sOut = String(stay.hotelCheckOut || '').slice(0, 10);
                  if (sIn && sOut && sOut <= sIn) {
                    return (
                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 px-1">
                        Check-Out date must be after Check-In date (at least 1 night).
                      </p>
                    );
                  }
                  if (!sIn || !sOut) {
                    return (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 px-1">
                        Select Check-In and Check-Out dates to sync room availability &amp; hotel calendar.
                      </p>
                    );
                  }
                  return null;
                })()}

                <RoomAvailabilityStrip
                  hotel={selectedHotel}
                  roomCategory={stay.roomCategory}
                  roomUnit={stay.roomUnit}
                  checkIn={stay.hotelCheckIn}
                  checkOut={stay.hotelCheckOut}
                  roomsCount={stay.roomsCount || 1}
                  excludeBookingId={bookingId}
                  onAvailabilityChange={(info) => onStayAvailabilityChange?.(idx, info)}
                  onApplyCost={(cost) => setForm((prev) => ({ ...prev, vendorHotelCost: cost }))}
                />
              </div>
            );
          })
        )}
      </div>
      )}

      {/* Row 3: Sharing Type & Travel Status */}
      <FormRow>
        <Select
          label="Sharing Type"
          icon={Users}
          value={form.sharingType || 'Double'}
          onChange={set('sharingType')}
          options={SHARING_TYPE_OPTIONS}
        />
        <Select
          label="Travel Status"
          required
          hint={STATUS_HINTS[form.travelStatus] || 'Current travel operations stage'}
          error={errors.travelStatus}
          value={form.travelStatus}
          onChange={set('travelStatus')}
          options={TRAVEL_STATUSES}
        />
      </FormRow>

      {(form.travelStatus === 'Cancelled' || form.travelStatus === 'Refunded') && (
        <FormRow>
          <Input
            label="Amount Refunded (₹)"
            icon={IndianRupee}
            type="number"
            min={0}
            max={form.paid || 0}
            hint={`Up to ₹${form.paid || 0} collected on this booking. Leave 0 if nothing has been returned yet.`}
            value={form.refundedAmount || 0}
            onChange={set('refundedAmount')}
          />
        </FormRow>
      )}

      {/* Row 4: Assigned Team Member - picked from real accounts only, so
          assignment always matches a name that Team management, reassignment,
          and per-agent scoping can actually resolve. */}
      <FormRow>
        <div className="w-full">
          <Select
            label="Assigned Team Member"
            icon={UserCheck}
            hint="Agent managing this booking lead"
            value={form.teamMember || ''}
            onChange={(e) => setForm({ ...form, teamMember: e.target.value })}
            options={[
              { value: '', label: '-- Not Assigned --' },
              ...teamMembers.map((m) => ({ value: m.name, label: `${m.name} (${m.role})` })),
            ]}
          />
        </div>
      </FormRow>

      {/* Transport & Chauffeur Voucher Details */}
      {showTransports && (
      <div className="pt-3 border-t border-slate-100 space-y-3 animate-[fadeIn_0.15s_ease-out]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Car size={15} className="text-teal-600" />
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Transport, Vehicles & Drivers (Optional)
            </span>
          </div>
          <button
            type="button"
            onClick={addTransportLeg}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-1 rounded-lg transition shadow-sm"
          >
            <Plus size={12} />
            <span>Add Cab / Driver</span>
          </button>
        </div>

        {(!form.transports || form.transports.length === 0) ? (
          <div className="p-3 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center">
            <p className="text-xs text-slate-500">No transport/cab details added yet.</p>
            <button
              type="button"
              onClick={addTransportLeg}
              className="mt-1.5 text-xs text-teal-600 font-bold hover:underline"
            >
              + Add Vehicle / Driver
            </button>
          </div>
        ) : (
          form.transports.map((transport, idx) => (
            <div key={idx} className="p-3.5 bg-slate-50/70 rounded-2xl border border-slate-200/70 space-y-3 relative">
              <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <span>🚗 Cab / Driver #{idx + 1}</span>
                  {transport.vehicleType && (
                    <span className="text-[10px] font-semibold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-100">
                      {transport.vehicleType} {transport.vehicleNumber ? `(${transport.vehicleNumber})` : ''}
                    </span>
                  )}
                </span>
                {form.transports.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeTransportLeg(idx)}
                    className="text-rose-500 hover:text-rose-700 p-1 rounded-lg hover:bg-rose-50 transition"
                    title="Remove this vehicle"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>

              <FormRow>
                <Input
                  label="Vehicle Type / Model"
                  placeholder="e.g. Innova Crysta, Dzire, Tempo 17-str"
                  value={transport.vehicleType || ''}
                  onChange={(e) => updateTransportLeg(idx, 'vehicleType', e.target.value)}
                />
                <Input
                  label="Vehicle Number"
                  placeholder="e.g. DL 01 AB 1234"
                  value={transport.vehicleNumber || ''}
                  onChange={(e) => updateTransportLeg(idx, 'vehicleNumber', e.target.value)}
                />
              </FormRow>

              <FormRow>
                <Input
                  label="Driver Name"
                  placeholder="e.g. Rajesh Kumar"
                  value={transport.driverName || ''}
                  onChange={(e) => updateTransportLeg(idx, 'driverName', e.target.value)}
                />
                <Input
                  label="Driver Phone"
                  placeholder="e.g. +91 9876543210"
                  value={transport.driverPhone || ''}
                  onChange={(e) => updateTransportLeg(idx, 'driverPhone', e.target.value)}
                />
              </FormRow>

              <FormRow>
                <Input
                  label="Pickup Time"
                  placeholder="e.g. 06:00 AM / Flight UK-812 arrival"
                  value={transport.pickupTime || ''}
                  onChange={(e) => updateTransportLeg(idx, 'pickupTime', e.target.value)}
                />
                <Input
                  label="Pickup Spot / Location"
                  placeholder="e.g. Delhi Airport T3 Arrival Gate 4"
                  value={transport.pickupLocation || ''}
                  onChange={(e) => updateTransportLeg(idx, 'pickupLocation', e.target.value)}
                />
              </FormRow>

              <FormRow>
                <Input
                  label="Drop Location"
                  placeholder="e.g. Hotel Grand / Rishikesh Campsite"
                  value={transport.dropLocation || ''}
                  onChange={(e) => updateTransportLeg(idx, 'dropLocation', e.target.value)}
                />
                <Input
                  label="Voucher Notes / Instructions"
                  placeholder="e.g. Toll & Parking included, AC on hills"
                  value={transport.voucherNotes || ''}
                  onChange={(e) => updateTransportLeg(idx, 'voucherNotes', e.target.value)}
                />
              </FormRow>
            </div>
          ))
        )}
      </div>
      )}
    </div>
  );
}
