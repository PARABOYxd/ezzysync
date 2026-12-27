import React, { useEffect, useRef, useState } from 'react';
import Drawer from '../common/Drawer.jsx';
import Button from '../ui/Button.jsx';
import * as bookingService from '../../services/bookingService';
import * as userService from '../../services/userService';
import * as quotationService from '../../services/quotationService';
import * as hotelService from '../../services/hotelService';
import * as batchService from '../../services/batchService';
import * as expenseService from '../../services/expenseService';
import { validateBookingForm } from '../../utils/bookingFormValidation';
import { isValidEmail, isValidPhone } from '../../utils/validators';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';
import { useAuth } from '../../hooks/useAuth.jsx';
import { usePermission } from '../../hooks/usePermission.js';
import {
  User, MapPin, IndianRupee, Check, ChevronRight, ChevronLeft,
} from 'lucide-react';
import AiAutofillPanel from './AiAutofillPanel.jsx';
import CustomerInfoTab from './CustomerInfoTab.jsx';
import TripDetailsTab from './TripDetailsTab.jsx';
import FinancialsTab from './FinancialsTab.jsx';
import { quotationRef } from '../../utils/quotationRef';
import {
  buildUniqueTripNames,
  findMatchingTripTitle,
  normalizePickupOptions,
  findMatchingPickup,
} from '../../utils/tripOptionMatcher';

const emptyForm = {
  bookingType: 'own',
  b2bPartnerName: '',
  b2bPartnerPhone: '',
  guestCollectAmount: 0,
  guestCollectedAmount: 0,
  customerName: '', email: '', phone: '', emergencyContact: '', trip: '', departure: '',
  pickup: '', members: 1, boysCount: 0, girlsCount: 0, pricePerPerson: '', paid: 0, teamMember: '', travelStatus: 'Confirming',
  paymentStatus: 'Pending', notes: '', refundedAmount: 0,
  vendorHotelCost: 0, vendorFlightCost: 0, vendorTransportCost: 0, vendorOtherCost: 0,
  hotelId: '', roomCategory: '', hotelBookingStatus: 'Pending', hotelConfirmationNo: '', sourceQuotationId: '',
  batchId: '', costTemplateId: '',
  mealPlan: 'CP', hotelCheckIn: '', hotelCheckOut: '',
  vehicleType: '', driverName: '', driverPhone: '', vehicleNumber: '',
  pickupTime: '', pickupLocation: '', dropLocation: '', voucherNotes: '',
  transports: [],
  hotelsStay: [],
  sendConfirmation: false,
};

export default function BookingFormDrawer({ open, onClose, onSaved, booking }) {
  const { user } = useAuth();
  const isEdit = !!booking;
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('customer'); // 'customer', 'trip', 'financials'
  const toast = useToast();
  const confirm = useConfirm();

  // Team members & B2B partners state
  const [teamMembers, setTeamMembers] = useState([]);
  const [b2bPartners, setB2bPartners] = useState([]);

  // Trip & Pickup dropdowns — other = manual entry
  const [tripOther, setTripOther] = useState(false);
  const [pickupOther, setPickupOther] = useState(false);
  const userTouchedTripRef = useRef(false);
  const userTouchedPickupRef = useRef(false);

  // Lists for dropdown selectors
  const [quotations, setQuotations] = useState([]);
  const [hotels, setHotels] = useState([]);
  const [batches, setBatches] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [showCosting, setShowCosting] = useState(false);
  const [showHotels, setShowHotels] = useState(false);
  const [showTransports, setShowTransports] = useState(false);
  const [showPayments, setShowPayments] = useState(false);
  const [stayAvailability, setStayAvailability] = useState({});

  useEffect(() => {
    if (!open) return;
    let alive = true;
    userTouchedTripRef.current = false;
    userTouchedPickupRef.current = false;
    setTripOther(false);
    setPickupOther(false);

    Promise.allSettled([
      quotationService.getQuotations({ limit: 100 }),
      batchService.getBatches(),
    ]).then(([quotesRes, batchesRes]) => {
      if (!alive) return;
      const quoteList = quotesRes.status === 'fulfilled'
        ? (quotesRes.value?.quotations || quotesRes.value || [])
        : [];
      const batchList = batchesRes.status === 'fulfilled' ? (batchesRes.value || []) : [];
      setQuotations(quoteList);
      setBatches(batchList);

      // Clear stale batchId if the previously linked group batch was deleted
      if (booking?.batchId && !batchList.some((x) => x.id === booking.batchId)) {
        setForm((prev) => (prev.batchId === booking.batchId ? { ...prev, batchId: '' } : prev));
      }

      // If editing, prefer the stored quotation reference over a name match;
      // otherwise match case-insensitively across quotations + batches so valid
      // trips stay selected in the dropdown instead of falling into "Other".
      if (booking?.trip && !userTouchedTripRef.current) {
        const refMatch = booking.sourceQuotationId
          ? quoteList.find((q) => quotationRef(q) === booking.sourceQuotationId)
          : null;
        const allTripNames = buildUniqueTripNames(quoteList, batchList);
        const titleMatch = findMatchingTripTitle(booking.trip, allTripNames);
        const matchedQuote = refMatch || quoteList.find(
          (q) => String(q.trip_name || q.tripName || '').trim().toLowerCase() === String(booking.trip).trim().toLowerCase()
        );

        if (!refMatch && !titleMatch) {
          setTripOther(true);
        } else if (titleMatch && titleMatch !== booking.trip && !refMatch) {
          setForm((prev) => ({ ...prev, trip: titleMatch }));
        }

        if (booking?.pickup && !userTouchedPickupRef.current && matchedQuote) {
          const normPickups = normalizePickupOptions(matchedQuote.pickupOptions);
          const matchedPickup = findMatchingPickup(booking.pickup, normPickups);
          if (normPickups.length > 0 && !matchedPickup) {
            setPickupOther(true);
          } else if (matchedPickup && matchedPickup !== booking.pickup) {
            setForm((prev) => ({ ...prev, pickup: matchedPickup }));
          }
        }
      }
    });

    hotelService.getHotels().then((data) => {
      if (alive) setHotels(data || []);
    }).catch(() => { });

    if (user?.role === 'ADMIN') {
      expenseService.listTemplates().then((data) => {
        if (alive) setTemplates(data || []);
      }).catch(() => { });
    }

    return () => { alive = false; };
  }, [open, user?.role, booking?.bookingId, booking?.batchId, booking?.trip, booking?.pickup, booking?.sourceQuotationId]);

  useEffect(() => {
    if (open) {
      const rawTransports = (Array.isArray(booking?.transports) && booking.transports.length > 0)
        ? booking.transports
        : [{
            vehicleType: booking?.vehicleType || '',
            vehicleNumber: booking?.vehicleNumber || '',
            driverName: booking?.driverName || '',
            driverPhone: booking?.driverPhone || '',
            pickupTime: booking?.pickupTime || '',
            pickupLocation: booking?.pickupLocation || booking?.pickup || '',
            dropLocation: booking?.dropLocation || '',
            voucherNotes: booking?.voucherNotes || '',
          }];

      const rawHotelsStay = (Array.isArray(booking?.hotelsStay) && booking.hotelsStay.length > 0)
        ? booking.hotelsStay
        : (booking?.hotelId ? [{
            hotelId: booking.hotelId || '',
            roomCategory: booking.roomCategory || '',
            mealPlan: booking.mealPlan || 'CP',
            hotelCheckIn: booking.hotelCheckIn ? (typeof booking.hotelCheckIn === 'string' ? booking.hotelCheckIn.slice(0, 10) : '') : '',
            hotelCheckOut: booking.hotelCheckOut ? (typeof booking.hotelCheckOut === 'string' ? booking.hotelCheckOut.slice(0, 10) : '') : '',
            hotelBookingStatus: booking.hotelBookingStatus || 'Pending',
            hotelConfirmationNo: booking.hotelConfirmationNo || '',
          }] : [{
            hotelId: '',
            roomCategory: '',
            mealPlan: 'CP',
            hotelCheckIn: '',
            hotelCheckOut: '',
            hotelBookingStatus: 'Pending',
            hotelConfirmationNo: '',
          }]);

      const initialForm = booking
        ? { ...emptyForm, ...booking, transports: rawTransports, hotelsStay: rawHotelsStay }
        : { ...emptyForm, transports: rawTransports, hotelsStay: rawHotelsStay };

      setForm(initialForm);
      setErrors({});
      setStayAvailability({});
      setLargeGroupConfirmed(false);
      setActiveTab('customer');
      setShowHotels(false);
      setShowTransports(false);
      setShowPayments(false);

      if (booking && (
        Number(booking.vendorHotelCost) > 0 ||
        Number(booking.vendorFlightCost) > 0 ||
        Number(booking.vendorTransportCost) > 0 ||
        Number(booking.vendorOtherCost) > 0 ||
        booking.costTemplateId
      )) {
        setShowCosting(true);
      } else {
        setShowCosting(false);
      }
    }
  }, [open, booking]);

  // Fetch team members & B2B partner suggestions when modal opens
  useEffect(() => {
    if (open) {
      userService.getUsers().then((users) => {
        setTeamMembers(users || []);
      }).catch(() => { });
      bookingService.getB2bPartners().then((partners) => {
        setB2bPartners(partners || []);
      }).catch(() => { });
    }
  }, [open]);

  const totalAmount = Math.max(0, Number(form.members || 0)) * Math.max(0, Number(form.pricePerPerson || 0));
  const remaining = Math.max(totalAmount - Math.max(0, Number(form.paid || 0)), 0);
  const canEditPhone = usePermission('bookings', 'editPhone');
  const [largeGroupConfirmed, setLargeGroupConfirmed] = useState(false);

  const NON_NEGATIVE_FIELDS = new Set([
    'members', 'boysCount', 'girlsCount', 'pricePerPerson', 'paid',
    'guestCollectAmount', 'guestCollectedAmount',
    'vendorHotelCost', 'vendorFlightCost', 'vendorTransportCost', 'vendorOtherCost',
  ]);

  const set = (key) => (e) => {
    let val = e.target.value;
    let negativeRejected = false;
    if (key === 'phone' || key === 'emergencyContact' || key === 'b2bPartnerPhone') {
      val = val.replace(/[^0-9+\-\s()]/g, '');
    } else if (NON_NEGATIVE_FIELDS.has(key)) {
      const strVal = String(val ?? '').trim();
      if (strVal.startsWith('-') || (strVal !== '' && Number(strVal) < 0)) {
        val = key === 'members' ? '1' : '0';
        negativeRejected = true;
      } else if (typeof val === 'string' && val.includes('-')) {
        val = val.replace(/-/g, '');
      }
      if (key === 'members') setLargeGroupConfirmed(false);
    }

    setForm((prev) => {
      const updated = { ...prev, [key]: val };
      if (key === 'boysCount' || key === 'girlsCount') {
        const prevSum = Number(prev.boysCount || 0) + Number(prev.girlsCount || 0);
        const nextBoys = Number(key === 'boysCount' ? (val || 0) : (prev.boysCount || 0));
        const nextGirls = Number(key === 'girlsCount' ? (val || 0) : (prev.girlsCount || 0));
        const nextSum = nextBoys + nextGirls;
        const currMembers = Number(prev.members || 1);
        if (nextSum > 0 && (prevSum === currMembers || (prevSum === 0 && currMembers <= 1) || nextSum > currMembers)) {
          updated.members = nextSum;
        }
      }
      if ((key === 'members' || updated.members !== prev.members) && prev.costTemplateId) {
        const t = templates.find((x) => x.id === prev.costTemplateId);
        if (t) {
          const pax = Number(updated.members || 1);
          updated.vendorHotelCost = Number(t.hotel_cost_per_pax || 0) * pax;
          updated.vendorFlightCost = Number(t.flight_cost_per_pax || 0) * pax;
          updated.vendorTransportCost = Number(t.transport_cost_per_pax || 0) * pax;
          updated.vendorOtherCost = Number(t.other_cost_per_pax || 0) * pax;
        }
      }

      // Auto-calculate Payment Status
      if (key === 'paid' || key === 'pricePerPerson' || key === 'members' || updated.members !== prev.members) {
        const membersCount = Math.max(0, Number(updated.members || 1));
        const priceVal = Math.max(0, Number(key === 'pricePerPerson' ? val : updated.pricePerPerson || 0));
        const paidVal = Math.max(0, Number(key === 'paid' ? val : updated.paid || 0));
        const calculatedTotal = priceVal * membersCount;

        if (paidVal <= 0) {
          updated.paymentStatus = 'Pending';
        } else if (paidVal >= calculatedTotal) {
          updated.paymentStatus = 'Paid';
        } else {
          updated.paymentStatus = 'Partial';
        }
      }
      return updated;
    });

    if (negativeRejected) {
      setErrors((prev) => ({ ...prev, [key]: 'Negative values are not allowed.' }));
    } else if (errors[key]) {
      setErrors({ ...errors, [key]: '' });
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      if (e.target.tagName === 'TEXTAREA') return;
      e.preventDefault();
      if (activeTab === 'customer') {
        setActiveTab('trip');
      } else if (activeTab === 'trip') {
        setActiveTab('financials');
      }
    }
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    if (activeTab !== 'financials') {
      if (activeTab === 'customer') {
        setActiveTab('trip');
      } else if (activeTab === 'trip') {
        setActiveTab('financials');
      }
      return;
    }
    const activeLinkedBatch = form.batchId ? (batches.find((x) => x.id === form.batchId && !x.deleted) || null) : null;
    const validationErrors = validateBookingForm(form, {
      isEdit,
      previousStatus: booking?.travelStatus,
      stayAvailability,
      selectedBatch: activeLinkedBatch,
    });
    if (Number(form.members || 0) > 50 && !largeGroupConfirmed) {
      validationErrors.members = `Confirm large group size (${form.members} travelers) below before saving.`;
    }
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      // Direct user to the first tab with an error
      if (validationErrors.customerName || validationErrors.email || validationErrors.phone || validationErrors.b2bPartnerName) {
        setActiveTab('customer');
      } else if (validationErrors.trip || validationErrors.departure || validationErrors.members || validationErrors.hotelsStay) {
        if (validationErrors.hotelsStay) setShowHotels(true);
        setActiveTab('trip');
      } else {
        setActiveTab('financials');
      }
      toast.error(Object.values(validationErrors)[0] || 'Please fix validation errors on the form before saving.');
      return;
    }

    // Warn before saving if linking/expanding a booking overbooks its selected tour batch
    const isTerminal = form.travelStatus === 'Cancelled' || form.travelStatus === 'Refunded';
    const linkedBatchObj = form.batchId ? batches.find((x) => x.id === form.batchId && !x.deleted) : null;
    if (linkedBatchObj && !isTerminal) {
      const wasSameActiveBatch =
        isEdit &&
        booking?.batchId === linkedBatchObj.id &&
        booking?.travelStatus !== 'Cancelled' &&
        booking?.travelStatus !== 'Refunded';
      const priorSeats = wasSameActiveBatch ? Number(booking?.members || 0) : 0;
      const netAdditionalSeats = Number(form.members || 0) - priorSeats;
      const remainingSeats = Math.max(Number(linkedBatchObj.totalCapacity || 0) - Number(linkedBatchObj.confirmedSeats || 0), 0);
      if (netAdditionalSeats > remainingSeats) {
        const ok = await confirm({
          title: 'Batch capacity exceeded',
          message: `"${linkedBatchObj.name || linkedBatchObj.tripName}" has ${remainingSeats} seat(s) left, and this change adds ${netAdditionalSeats} seat(s). Save anyway?`,
          danger: false,
          confirmText: 'Save anyway',
        });
        if (!ok) return;
      }
    }

    setSaving(true);
    try {
      const validTransports = (form.transports || []).filter(
        (t) => t.vehicleType || t.driverName || t.vehicleNumber || t.pickupLocation || t.pickupTime || t.voucherNotes
      );
      const validHotelsStay = (form.hotelsStay || []).filter(
        (h) => h.hotelId || h.roomCategory || h.hotelConfirmationNo
      );

      const payload = {
        ...form,
        transports: validTransports,
        hotelsStay: validHotelsStay,
        // top-level backward compatibility sync
        vehicleType: validTransports[0]?.vehicleType || form.vehicleType || '',
        vehicleNumber: validTransports[0]?.vehicleNumber || form.vehicleNumber || '',
        driverName: validTransports[0]?.driverName || form.driverName || '',
        driverPhone: validTransports[0]?.driverPhone || form.driverPhone || '',
        pickupTime: validTransports[0]?.pickupTime || form.pickupTime || '',
        pickupLocation: validTransports[0]?.pickupLocation || form.pickupLocation || form.pickup || '',
        dropLocation: validTransports[0]?.dropLocation || form.dropLocation || '',
        voucherNotes: validTransports[0]?.voucherNotes || form.voucherNotes || '',
        hotelId: validHotelsStay[0]?.hotelId || null,
        roomCategory: validHotelsStay[0]?.roomCategory || '',
        roomUnit: validHotelsStay[0]?.roomUnit || '',
        roomsCount: validHotelsStay[0]?.roomsCount || 1,
        mealPlan: validHotelsStay[0]?.mealPlan || 'CP',
        hotelCheckIn: validHotelsStay[0]?.hotelCheckIn || null,
        hotelCheckOut: validHotelsStay[0]?.hotelCheckOut || null,
        hotelBookingStatus: validHotelsStay[0]?.hotelBookingStatus || 'Pending',
        hotelConfirmationNo: validHotelsStay[0]?.hotelConfirmationNo || '',
        members: Number(form.members),
        boysCount: Math.max(0, Number(form.boysCount || 0)),
        girlsCount: Math.max(0, Number(form.girlsCount || 0)),
        pricePerPerson: Number(form.pricePerPerson),
        paid: Number(form.paid || 0),
        bookingType: form.bookingType === 'b2b' ? 'b2b' : 'own',
        b2bPartnerName: form.bookingType === 'b2b' ? String(form.b2bPartnerName || '').trim() : '',
        b2bPartnerPhone: form.bookingType === 'b2b' ? String(form.b2bPartnerPhone || '').trim() : '',
        guestCollectAmount: form.bookingType === 'b2b' ? Math.max(0, Number(form.guestCollectAmount || 0)) : 0,
        guestCollectedAmount: form.bookingType === 'b2b' ? Math.max(0, Number(form.guestCollectedAmount || 0)) : 0,
        vendorHotelCost: Number(form.vendorHotelCost || 0),
        vendorFlightCost: Number(form.vendorFlightCost || 0),
        vendorTransportCost: Number(form.vendorTransportCost || 0),
        vendorOtherCost: Number(form.vendorOtherCost || 0),
        sendConfirmation: form.bookingType === 'b2b' ? false : Boolean(form.sendConfirmation),
      };
      if (isEdit) {
        await bookingService.updateBooking(booking.bookingId, payload);
        toast.success('Booking updated.');
      } else {
        await bookingService.createBooking(payload);
        toast.success('Booking created.');
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save booking.');
    } finally {
      setSaving(false);
    }
  };

  // Helper validation status checks for Tab headers
  const isCustomerTabValid = isValidPhone(form.phone) && (form.bookingType !== 'b2b' || Boolean(String(form.b2bPartnerName || '').trim()));
  const isTripTabValid = form.trip && form.departure && Number(form.members) >= 1;
  const isFinancialsTabValid = form.pricePerPerson !== '' && Number(form.pricePerPerson) >= 0;

  // Resolved team member value
  const isBookedOrBeyond = ['Booked', 'Completed', 'Refunded'].includes(form.travelStatus);

  return (
    <Drawer open={open} onClose={onClose} title={isEdit ? 'Edit Booking Deal' : 'Create New Booking Deal'}>
      <div className="space-y-6">
        {/* Floating AI Autofill Header */}
        {!isEdit && (
          <AiAutofillPanel
            user={user}
            onParsed={(result) => {
              setForm((prev) => ({
                ...prev,
                customerName: result.customerName || prev.customerName,
                email: result.email || prev.email,
                phone: result.phone || prev.phone,
                emergencyContact: result.emergencyContact || prev.emergencyContact,
                trip: result.trip || prev.trip,
                departure: result.departure ? result.departure.slice(0, 10) : prev.departure,
                pickup: result.pickup || prev.pickup,
                members: result.members || prev.members,
                pricePerPerson: result.pricePerPerson || prev.pricePerPerson,
                paid: result.paid || prev.paid,
                notes: result.notes || prev.notes,
              }));
              // Switch to trip tab after successfully prefilling customer details
              setActiveTab('trip');
            }}
          />
        )}

        {/* Wizard Progress Tabs */}
        <div className="flex border-b border-slate-100 gap-2 p-1 bg-slate-50 rounded-2xl">
          <button
            type="button"
            onClick={() => setActiveTab('customer')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold rounded-xl transition ${activeTab === 'customer'
              ? 'bg-white text-brand-600 shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-700'
              }`}
          >
            <User size={14} className={activeTab === 'customer' ? 'text-brand-500' : 'text-slate-400'} />
            <span className="hidden sm:inline">1. Customer Info</span>
            {isCustomerTabValid && <Check size={14} className="text-emerald-500 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('trip')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold rounded-xl transition ${activeTab === 'trip'
              ? 'bg-white text-brand-600 shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-700'
              }`}
          >
            <MapPin size={14} className={activeTab === 'trip' ? 'text-brand-500' : 'text-slate-400'} />
            <span className="hidden sm:inline">2. Trip Details</span>
            {isTripTabValid && <Check size={14} className="text-emerald-500 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('financials')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold rounded-xl transition ${activeTab === 'financials'
              ? 'bg-white text-brand-600 shadow-sm border border-slate-200/50'
              : 'text-slate-500 hover:text-slate-700'
              }`}
          >
            <IndianRupee size={14} className={activeTab === 'financials' ? 'text-brand-500' : 'text-slate-400'} />
            <span className="hidden sm:inline">3. Pricing & P&L</span>
            {isFinancialsTabValid && <Check size={14} className="text-emerald-500 ml-0.5" />}
          </button>
        </div>

        {/* Form Container */}
        <form onSubmit={handleSubmit} onKeyDown={handleKeyDown} noValidate className="space-y-6">
          {activeTab === 'customer' && (
            <CustomerInfoTab
              form={form}
              setForm={setForm}
              errors={errors}
              set={set}
              isBookedOrBeyond={isBookedOrBeyond}
              canEditPhone={canEditPhone}
              isEdit={isEdit}
              b2bPartners={b2bPartners}
            />
          )}

          {activeTab === 'trip' && (
            <TripDetailsTab
              form={form}
              setForm={setForm}
              set={set}
              errors={errors}
              setErrors={setErrors}
              isBookedOrBeyond={isBookedOrBeyond}
              tripOther={tripOther}
              setTripOther={(val) => {
                userTouchedTripRef.current = true;
                setTripOther(val);
              }}
              pickupOther={pickupOther}
              setPickupOther={(val) => {
                userTouchedPickupRef.current = true;
                setPickupOther(val);
              }}
              quotations={quotations}
              hotels={hotels}
              batches={batches}
              teamMembers={teamMembers}
              bookingId={booking?.id || null}
              onStayAvailabilityChange={(idx, info) => setStayAvailability((prev) => ({ ...prev, [idx]: info }))}
              largeGroupConfirmed={largeGroupConfirmed}
              setLargeGroupConfirmed={setLargeGroupConfirmed}
              showHotels={showHotels}
              setShowHotels={setShowHotels}
              showTransports={showTransports}
              setShowTransports={setShowTransports}
            />
          )}

          {activeTab === 'financials' && (
            <FinancialsTab
              form={form}
              setForm={setForm}
              set={set}
              errors={errors}
              user={user}
              showCosting={showCosting}
              setShowCosting={setShowCosting}
              showPayments={showPayments}
              setShowPayments={setShowPayments}
              templates={templates}
              totalAmount={totalAmount}
              remaining={remaining}
              bookingId={booking?.bookingId}
              isEdit={isEdit}
              showConfirmationCheckbox={form.travelStatus === 'Booked' && (!isEdit || booking?.travelStatus !== 'Booked')}
            />
          )}

          {/* Wizard Footer Controls */}
          <div className="flex justify-between items-center pt-5 border-t border-slate-200">
            <div>
              {activeTab !== 'customer' ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setActiveTab(activeTab === 'financials' ? 'trip' : 'customer')}
                  className="text-xs gap-1"
                >
                  <ChevronLeft size={14} />
                  <span>Back</span>
                </Button>
              ) : (
                <span className="text-xs text-slate-500 font-medium">Fields with * are mandatory</span>
              )}
            </div>

            <div className="flex gap-3">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>

              {activeTab !== 'financials' ? (
                <Button
                  key="btn-continue"
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveTab(activeTab === 'customer' ? 'trip' : 'financials');
                  }}
                  className="text-xs gap-1.5"
                >
                  <span>Continue</span>
                  <ChevronRight size={14} />
                </Button>
              ) : (
                <Button
                  key="btn-submit"
                  type="submit"
                  disabled={saving}
                  className="text-xs gap-1.5"
                >
                  {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Deal'}
                </Button>
              )}
            </div>
          </div>
        </form>
      </div>
    </Drawer>
  );
}
