import React, { useState, useEffect } from 'react';
import Drawer from '../common/Drawer.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import FormRow from '../ui/FormRow.jsx';
import Button from '../ui/Button.jsx';
import { Calendar, Users, IndianRupee, MapPin, User, Mail, Navigation, Home } from 'lucide-react';
import * as leadService from '../../services/leadService';
import * as quotationService from '../../services/quotationService';
import * as hotelService from '../../services/hotelService';
import { MEAL_PLAN_OPTIONS, nextDayIso } from '../../services/hotelService';
import RoomAvailabilityStrip from '../hotel/RoomAvailabilityStrip.jsx';
import { useToast } from '../../hooks/useToast.jsx';
import { quotationRef } from '../../utils/quotationRef';
import { SHARING_TYPE_OPTIONS } from '../../utils/invoiceTemplates';

export default function ConvertLeadDrawer({ open, onClose, lead, onConverted }) {
  const [form, setForm] = useState({
    departure: '',
    members: 1,
    pricePerPerson: '',
    email: '',
    interest: '',
    customerName: '',
    paid: 0,
    sourceQuotationId: '',
    pickup: '',
    sharingType: 'Double',
    sendConfirmation: false,
  });
  const [itineraries, setItineraries] = useState([]);
  const [hotels, setHotels] = useState([]);
  const [loadingItineraries, setLoadingItineraries] = useState(false);
  const [tripOther, setTripOther] = useState(false);
  const [pickupOther, setPickupOther] = useState(false);
  const [largeGroupConfirmed, setLargeGroupConfirmed] = useState(false);
  const [assignHotel, setAssignHotel] = useState(false);
  const [hotelAvail, setHotelAvail] = useState(null);
  const [hotelStay, setHotelStay] = useState({
    hotelId: '',
    roomCategory: '',
    roomsCount: 1,
    roomUnit: '',
    hotelCheckIn: '',
    hotelCheckOut: '',
    mealPlan: 'CP',
  });
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (open && lead) {
      setForm({
        departure: lead.departureDate || '',
        members: lead.travelers ? Math.max(1, Number(lead.travelers)) : 1,
        boysCount: 0,
        girlsCount: 0,
        pricePerPerson: '',
        email: lead.email || '',
        interest: lead.interest || '',
        customerName: lead.customerName || '',
        paid: 0,
        sourceQuotationId: '',
        pickup: '',
        sharingType: 'Double',
        sendConfirmation: false,
      });
      setLargeGroupConfirmed(false);
      setTripOther(false);
      setPickupOther(false);
      setAssignHotel(false);
      setHotelAvail(null);
      setHotelStay({
        hotelId: '',
        roomCategory: '',
        roomsCount: 1,
        roomUnit: '',
        hotelCheckIn: lead.departureDate || '',
        hotelCheckOut: lead.departureDate ? nextDayIso(lead.departureDate) : '',
        mealPlan: 'CP',
      });
      setLoadingItineraries(true);

      hotelService.getHotels().then((list) => setHotels(list || [])).catch(() => {});

      quotationService
        .getQuotations({ limit: 150 })
        .then((data) => {
          const list = data.quotations || data || [];
          setItineraries(list);
          if (lead?.interest) {
            // The lead's "interest" is free text typed or extracted earlier,
            // not a stored reference - this is the one place a name match is
            // unavoidable, since there is nothing else to match it against.
            // Once matched, the id itself is what carries forward from here.
            const found = list.find((q) => (q.trip_name || q.tripName) === lead.interest);
            if (!found) {
              setTripOther(true);
            } else {
              const rawOpts = found.pickupOptions || [];
              const opts = (Array.isArray(rawOpts) ? rawOpts : [])
                .map((p) => (typeof p === 'string' ? { location: p, price: null } : p))
                .filter((p) => p && (p.location || p.pickupPoint));
              setForm((prev) => ({
                ...prev,
                sourceQuotationId: quotationRef(found),
                pricePerPerson: prev.pricePerPerson || found.priceQuote || '',
                pickup: prev.pickup || (opts.length === 1 ? (opts[0].location || opts[0].pickupPoint) : '')
              }));
            }
          }
        })
        .catch(() => {})
        .finally(() => setLoadingItineraries(false));
    }
  }, [open, lead?.leadId]);

  const set = (key) => (e) => {
    let val = e.target.value;
    if (key === 'members' || key === 'boysCount' || key === 'girlsCount' || key === 'pricePerPerson' || key === 'paid') {
      const strVal = String(val ?? '').trim();
      if (strVal.startsWith('-') || (strVal !== '' && Number(strVal) < 0)) {
        val = key === 'members' ? '1' : '0';
        toast.error('Negative values are not allowed.');
      } else if (typeof val === 'string' && val.includes('-')) {
        val = val.replace(/-/g, '');
      }
      if (key === 'members') setLargeGroupConfirmed(false);
    }
    setForm((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'boysCount' || key === 'girlsCount') {
        const prevSum = Number(prev.boysCount || 0) + Number(prev.girlsCount || 0);
        const nextBoys = Number(key === 'boysCount' ? (val || 0) : (prev.boysCount || 0));
        const nextGirls = Number(key === 'girlsCount' ? (val || 0) : (prev.girlsCount || 0));
        const nextSum = nextBoys + nextGirls;
        const currMembers = Number(prev.members || 1);
        if (nextSum > 0 && (prevSum === currMembers || (prevSum === 0 && currMembers <= 1) || nextSum > currMembers)) {
          next.members = nextSum;
        }
      }
      return next;
    });
  };

  const handleTripChange = (e) => {
    const val = e.target.value;
    if (val === '__other__') {
      setTripOther(true);
      setPickupOther(true);
      setForm((prev) => ({ ...prev, interest: '', sourceQuotationId: '', pickup: '' }));
    } else {
      setTripOther(false);
      const selected = itineraries.find((q) => (q.trip_name || q.tripName) === val);
      const rawOpts = selected?.pickupOptions || [];
      const opts = (Array.isArray(rawOpts) ? rawOpts : [])
        .map((p) => (typeof p === 'string' ? { location: p, price: null } : p))
        .filter((p) => p && (p.location || p.pickupPoint));
      const matchesExisting = opts.some((p) => (p.location || p.pickupPoint) === form.pickup);
      setPickupOther(false);
      setForm((prev) => ({
        ...prev,
        interest: val,
        sourceQuotationId: quotationRef(selected),
        pricePerPerson: selected?.priceQuote ? selected.priceQuote : prev.pricePerPerson,
        pickup: matchesExisting ? prev.pickup : (opts.length === 1 ? (opts[0].location || opts[0].pickupPoint) : '')
      }));
    }
  };

  const selectedQuotation = form.sourceQuotationId
    ? itineraries.find((q) => quotationRef(q) === form.sourceQuotationId)
    : itineraries.find((q) => {
        const name = q.trip_name || q.tripName || '';
        return name && form.interest && name.toLowerCase() === form.interest.toLowerCase();
      });

  const rawPickupOptions = selectedQuotation?.pickupOptions || [];
  const pickupOptions = (Array.isArray(rawPickupOptions) ? rawPickupOptions : [])
    .map((p) => {
      if (!p) return null;
      if (typeof p === 'string') return { location: p, price: null };
      const loc = p.location || p.pickupPoint || p.name || '';
      return loc ? { location: loc, price: p.price != null && !isNaN(Number(p.price)) ? Number(p.price) : null } : null;
    })
    .filter(Boolean);

  const pickupIsCustom = pickupOther || (
    pickupOptions.length > 0 &&
    !!form.pickup &&
    !pickupOptions.some((p) => p.location.toLowerCase() === (form.pickup || '').toLowerCase())
  );

  const handlePickupChange = (e) => {
    const val = e.target.value;
    if (val === '__other__') {
      setPickupOther(true);
      setForm((prev) => ({ ...prev, pickup: '' }));
    } else {
      setPickupOther(false);
      const opt = pickupOptions.find((p) => p.location === val);
      setForm((prev) => ({
        ...prev,
        pickup: val,
        pricePerPerson: opt?.price != null ? opt.price : prev.pricePerPerson
      }));
    }
  };

  const totalAmount = Math.max(0, Number(form.members || 1)) * Math.max(0, Number(form.pricePerPerson || 0));

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    if (!form.customerName || !form.customerName.trim()) {
      toast.error('Customer name is required.');
      return;
    }
    // Email is optional - most leads arrive over WhatsApp and never give one.
    // Invoice/confirmation sends already skip the email channel gracefully
    // when it's blank and use WhatsApp instead.
    if (!form.departure) {
      toast.error('Departure date is required to create the booking.');
      return;
    }
    // Local date, not UTC - between midnight and 05:30 IST the UTC date is
    // still yesterday, which let a past departure through.
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (form.departure < today) {
      toast.error('Departure date must be in the future.');
      return;
    }
    if (Number(form.members || 0) < 1) {
      toast.error('At least 1 traveler is required.');
      return;
    }
    if (Number(form.members || 0) > 500) {
      toast.error('Maximum 500 travelers allowed per booking.');
      return;
    }
    if (Number(form.members || 0) > 50 && !largeGroupConfirmed) {
      toast.error(`Please confirm the large group size (${form.members} travelers).`);
      return;
    }
    if (form.pricePerPerson < 0) {
      toast.error('Price cannot be negative.');
      return;
    }
    if (Number(form.paid || 0) < 0) {
      toast.error('Advance paid cannot be negative.');
      return;
    }
    if (Number(form.paid || 0) > totalAmount) {
      toast.error(`Advance paid (₹${Number(form.paid).toLocaleString('en-IN')}) cannot exceed total amount (₹${totalAmount.toLocaleString('en-IN')}).`);
      return;
    }
    if (assignHotel && hotelStay.hotelId) {
      if (!hotelStay.roomCategory) {
        toast.error('Please select a Room Category for the assigned hotel.');
        return;
      }
      if (!hotelStay.hotelCheckIn || !hotelStay.hotelCheckOut || hotelStay.hotelCheckOut <= hotelStay.hotelCheckIn) {
        toast.error('Hotel check-out date must be after check-in date (at least 1 night).');
        return;
      }
      if (hotelAvail?.propertyType === 'own') {
        if (!hotelAvail.isAvailable) {
          toast.error(`${hotelAvail.hotelName} (${hotelAvail.roomType}) is full for ${hotelStay.hotelCheckIn} to ${hotelStay.hotelCheckOut}.`);
          return;
        }
        if (hotelStay.roomUnit && Array.isArray(hotelAvail.unitLabels) && hotelAvail.unitLabels.length > 0 && !hotelAvail.availableUnits?.includes(hotelStay.roomUnit)) {
          toast.error(`Room ${hotelStay.roomUnit} is already occupied for ${hotelStay.hotelCheckIn} to ${hotelStay.hotelCheckOut}.`);
          return;
        }
      }
    }

    const batchStillMatches = Boolean(
      lead.batchId &&
      String(form.departure || '').slice(0, 10) === String(lead.departureDate || '').slice(0, 10) &&
      String(form.interest || '').trim().toLowerCase() === String(lead.interest || '').trim().toLowerCase()
    );

    setSaving(true);
    try {
      await leadService.convertLeadToBooking(lead.leadId, {
        departure: form.departure,
        pickup: (form.pickup || '').trim(),
        pickupLocation: (form.pickup || '').trim(),
        members: Number(form.members || 1),
        boysCount: Math.max(0, Number(form.boysCount || 0)),
        girlsCount: Math.max(0, Number(form.girlsCount || 0)),
        pricePerPerson: Number(form.pricePerPerson || 0),
        email: form.email,
        interest: form.interest,
        trip: form.interest,
        sourceQuotationId: form.sourceQuotationId || null,
        customerName: form.customerName,
        paid: Number(form.paid || 0),
        sharingType: form.sharingType || 'Double',
        sendConfirmation: Boolean(form.sendConfirmation),
        batchId: batchStillMatches ? lead.batchId : null,
        ...(assignHotel && hotelStay.hotelId ? {
          hotelsStay: [{
            hotelId: hotelStay.hotelId,
            roomCategory: hotelStay.roomCategory,
            roomUnit: hotelStay.roomUnit || '',
            roomsCount: Math.max(1, Number(hotelStay.roomsCount || 1)),
            hotelCheckIn: hotelStay.hotelCheckIn,
            hotelCheckOut: hotelStay.hotelCheckOut,
            mealPlan: hotelStay.mealPlan || 'CP',
            hotelBookingStatus: 'Confirmed',
          }],
        } : {}),
      });
      toast.success('Lead converted to booking!');
      onConverted?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not convert lead.');
    } finally {
      setSaving(false);
    }
  };

  if (!lead) return null;

  const isBatchMatched = Boolean(
    lead.batchId &&
    String(form.departure || '').slice(0, 10) === String(lead.departureDate || '').slice(0, 10) &&
    String(form.interest || '').trim().toLowerCase() === String(lead.interest || '').trim().toLowerCase()
  );

  return (
    <Drawer open={open} onClose={onClose} title="Convert Lead to Booking">
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {lead.batchId && (
          <div
            className={`px-3 py-2 rounded-xl border text-xs font-medium ${
              isBatchMatched
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
                : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200'
            }`}
          >
            {isBatchMatched
              ? 'This lead is linked to a Tour Batch — booking will automatically join that batch roster.'
              : 'Departure date or trip changed — this booking will NOT be linked to the previous Tour Batch.'}
          </div>
        )}
        <FormRow>
          <Input label="Customer Name" icon={User} required placeholder="e.g. Rahul Kumar" value={form.customerName} onChange={set('customerName')} />
          <Input label="Email Address (Optional)" icon={Mail} type="email" hint="Only needed if you want invoices emailed" placeholder="e.g. rahul@gmail.com" value={form.email} onChange={set('email')} />
        </FormRow>

        <div className="w-full space-y-1.5">
        <Select
          label="Trip Name / Itinerary"
          value={tripOther ? '__other__' : (form.interest || '')}
          onChange={handleTripChange}
          placeholder={loadingItineraries ? 'Loading itineraries...' : 'Select an itinerary'}
          options={[
            { value: '', label: loadingItineraries ? 'Loading itineraries...' : 'Select an itinerary' },
            ...itineraries.map((q) => {
              const name = q.trip_name || q.tripName || '';
              const nights = q.itineraryDays?.length > 1 ? q.itineraryDays.length - 1 : 0;
              const dur = q.itineraryDays?.length
                ? ` (${q.itineraryDays.length}D${nights > 0 ? `/${nights}N` : ''})`
                : '';
              const price = q.priceQuote ? ` - ₹${Number(q.priceQuote).toLocaleString('en-IN')}` : '';
              return { value: name, label: `${name}${dur}${price}` };
            }).filter((o) => o.value),
            { value: '__other__', label: 'Other (Enter custom trip name)' }
          ]}
        />
          {tripOther && (
            <div className="pt-1 animate-in fade-in duration-200">
              <Input
                icon={MapPin}
                placeholder="Enter custom trip name (e.g. Bali Honeymoon Package)"
                value={form.interest}
                onChange={set('interest')}
                autoFocus
              />
            </div>
          )}
        </div>

        {/* Pickup Location Selector */}
        {pickupOptions.length > 0 ? (
          <div className="w-full space-y-1.5">
            <Select
              label="Pickup Location"
              icon={MapPin}
              value={pickupIsCustom ? '__other__' : (form.pickup || '')}
              onChange={handlePickupChange}
              options={[
                { value: '', label: 'Select pickup point' },
                ...pickupOptions.map((p) => ({
                  value: p.location,
                  label: p.price != null ? `${p.location} (₹${Number(p.price).toLocaleString('en-IN')})` : p.location
                })),
                { value: '__other__', label: 'Other (Enter custom pickup location)' }
              ]}
            />
            {pickupIsCustom && (
              <div className="pt-1 animate-in fade-in duration-200">
                <Input
                  icon={Navigation}
                  placeholder="Enter custom pickup location (e.g. Airport T3, Majnu Ka Tilla)"
                  value={form.pickup}
                  onChange={set('pickup')}
                  autoFocus
                />
              </div>
            )}
            <p className="text-[10px] text-slate-400">
              Pickup points configured on this itinerary.
            </p>
          </div>
        ) : (
          <div className="w-full space-y-1.5">
            <Input
              label="Pickup Location (Optional)"
              icon={MapPin}
              placeholder="e.g. Delhi Airport T3, Majnu Ka Tilla"
              value={form.pickup}
              onChange={set('pickup')}
            />
            <p className="text-[10px] text-slate-400">
              Enter the boarding or pickup spot for this booking.
            </p>
          </div>
        )}

        <FormRow>
          <Input
            label="Departure Date"
            icon={Calendar}
            required
            type="date"
            min={new Date().toISOString().split('T')[0]}
            value={form.departure}
            onKeyDown={(e) => {
              if (e.key !== 'Tab' && e.key !== 'Enter') {
                e.preventDefault();
              }
            }}
            onClick={(e) => {
              try { e.target.showPicker?.(); } catch (_) {}
            }}
            onChange={set('departure')}
          />
          <div className="w-full space-y-1.5">
            <Input
              label="Number of Travelers"
              icon={Users}
              type="number"
              min={1}
              max={500}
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
                <p className="font-semibold">⚠️ Large group ({form.members} travelers) — please verify.</p>
                {Number(form.members || 0) > 50 && (
                  <label className="flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={largeGroupConfirmed}
                      onChange={(e) => setLargeGroupConfirmed(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-amber-500/20 border-amber-400"
                    />
                    <span>Confirm {form.members} travelers</span>
                  </label>
                )}
              </div>
            )}
          </div>
        </FormRow>
        
        <FormRow>
          <Input
            label="Price Per Person (₹)"
            icon={IndianRupee}
            type="number"
            min={0}
            placeholder="e.g. 15000"
            value={form.pricePerPerson}
            onKeyDown={(e) => {
              if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
            }}
            onChange={set('pricePerPerson')}
          />
          <Input
            label="Advance Paid (₹)"
            icon={IndianRupee}
            type="number"
            min={0}
            max={totalAmount > 0 ? totalAmount : undefined}
            placeholder="e.g. 5000"
            value={form.paid}
            onKeyDown={(e) => {
              if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
            }}
            onChange={set('paid')}
          />
        </FormRow>

        <FormRow>
          <Select
            label="Sharing Type"
            icon={Users}
            value={form.sharingType || 'Double'}
            onChange={set('sharingType')}
            options={SHARING_TYPE_OPTIONS}
          />
          <div />
        </FormRow>

        {/* Optional Hotel & Room Assignment (syncs to Hotels calendar & availability) */}
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/40 p-3.5 space-y-3">
          <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-700 dark:text-zinc-200">
            <input
              type="checkbox"
              checked={assignHotel}
              onChange={(e) => {
                const next = e.target.checked;
                setAssignHotel(next);
                if (next && !hotelStay.hotelCheckIn && form.departure) {
                  setHotelStay((prev) => ({ ...prev, hotelCheckIn: form.departure }));
                }
              }}
              className="rounded text-brand-600 focus:ring-brand-500/20 border-slate-300"
            />
            <Home size={14} className="text-teal-600" />
            <span>Assign Hotel & Room Now (Optional)</span>
          </label>

          {assignHotel && (() => {
            const selectedHotel = hotels.find((h) => h.id === hotelStay.hotelId);
            const roomDef = (selectedHotel?.rooms_and_rates || []).find((r) => r.roomType === hotelStay.roomCategory);
            const unitLabels = Array.isArray(roomDef?.unitLabels) ? roomDef.unitLabels : [];
            return (
              <div className="space-y-3 pt-1">
                <FormRow>
                  <Select
                    label="Hotel / Property"
                    value={hotelStay.hotelId}
                    onChange={(e) => setHotelStay((p) => ({ ...p, hotelId: e.target.value, roomCategory: '', roomUnit: '' }))}
                    options={[
                      { value: '', label: 'Select hotel' },
                      ...hotels.map((h) => ({
                        value: h.id,
                        label: `${h.property_type === 'own' ? '[Own] ' : ''}${h.name}${h.city ? ` - ${h.city}` : ''}`,
                      })),
                    ]}
                  />
                  <Select
                    label="Room Category"
                    disabled={!hotelStay.hotelId}
                    value={hotelStay.roomCategory}
                    onChange={(e) => setHotelStay((p) => ({ ...p, roomCategory: e.target.value, roomUnit: '' }))}
                    options={[
                      { value: '', label: 'Select room type' },
                      ...(selectedHotel?.rooms_and_rates || [])
                        .filter((r) => r.roomType)
                        .map((r) => ({ value: r.roomType, label: `${r.roomType} (₹${Number(r.sellingPrice || 0).toLocaleString('en-IN')}/n)` })),
                    ]}
                  />
                </FormRow>
                <FormRow>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Rooms"
                      type="number"
                      min={1}
                      max={50}
                      value={hotelStay.roomsCount}
                      onChange={(e) => setHotelStay((p) => ({ ...p, roomsCount: Math.max(1, Number.parseInt(e.target.value || 1, 10) || 1) }))}
                    />
                    <Select
                      label="Meal Plan"
                      value={hotelStay.mealPlan}
                      onChange={(e) => setHotelStay((p) => ({ ...p, mealPlan: e.target.value }))}
                      options={MEAL_PLAN_OPTIONS}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      label="Check-In"
                      type="date"
                      value={hotelStay.hotelCheckIn}
                      onChange={(e) => {
                        const nextIn = e.target.value;
                        setHotelStay((p) => ({
                          ...p,
                          hotelCheckIn: nextIn,
                          hotelCheckOut: (!p.hotelCheckOut || p.hotelCheckOut <= nextIn) ? nextDayIso(nextIn) : p.hotelCheckOut,
                        }));
                      }}
                    />
                    <Input
                      label="Check-Out"
                      type="date"
                      min={nextDayIso(hotelStay.hotelCheckIn) || hotelStay.hotelCheckIn || undefined}
                      value={hotelStay.hotelCheckOut}
                      onChange={(e) => setHotelStay((p) => ({ ...p, hotelCheckOut: e.target.value }))}
                    />
                  </div>
                </FormRow>
                {unitLabels.length > 0 && (
                  <Select
                    label="Specific Room Number (Optional)"
                    value={hotelStay.roomUnit}
                    onChange={(e) => setHotelStay((p) => ({ ...p, roomUnit: e.target.value }))}
                    options={[
                      { value: '', label: 'Auto (Assign from available pool)' },
                      ...unitLabels.map((u) => ({ value: u, label: `Room ${u}` })),
                    ]}
                  />
                )}
                <RoomAvailabilityStrip
                  hotel={selectedHotel}
                  roomCategory={hotelStay.roomCategory}
                  roomUnit={hotelStay.roomUnit}
                  checkIn={hotelStay.hotelCheckIn}
                  checkOut={hotelStay.hotelCheckOut}
                  roomsCount={hotelStay.roomsCount || 1}
                  onAvailabilityChange={setHotelAvail}
                />
              </div>
            );
          })()}
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/60 border border-slate-200 dark:border-zinc-800 cursor-pointer text-xs">
          <input
            type="checkbox"
            checked={!!form.sendConfirmation}
            onChange={(e) => setForm((prev) => ({ ...prev, sendConfirmation: e.target.checked }))}
            className="mt-0.5 rounded text-brand-600 focus:ring-brand-500/20 border-slate-300"
          />
          <div>
            <span className="font-semibold text-slate-700 dark:text-zinc-200">
              Send booking confirmation (WhatsApp / Email)
            </span>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
              Confirmation message is only sent to the customer if you check this box.
            </p>
          </div>
        </label>

        <div className="text-right text-sm font-semibold text-slate-700 dark:text-zinc-300">
          Total: ₹{totalAmount.toLocaleString('en-IN')}
        </div>

        <div className="flex justify-end gap-3 pt-5 border-t border-slate-200 dark:border-zinc-800">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Converting...' : 'Create Booking'}</Button>
        </div>
      </form>
    </Drawer>
  );
}
