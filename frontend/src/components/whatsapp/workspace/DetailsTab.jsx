import React, { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Check, Loader2, MapPin, Phone, User, CalendarDays, Users, FileText } from 'lucide-react';
import * as leadService from '../../../services/leadService';
import * as quotationService from '../../../services/quotationService';
import * as batchService from '../../../services/batchService';
import { useToast } from '../../../hooks/useToast.jsx';
import { isValidPhone } from '../../../utils/validators';
import { chatBooking, inputCls, sectionTitleCls } from './helpers';
import { resolveChatDisplayName } from '../../../utils/whatsappMessageFormatters';
import { buildUniqueTripNames, findMatchingTripTitle } from '../../../utils/tripOptionMatcher';

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * Direct editable lead form inside the WhatsApp sidebar so agents can capture
 * and update customer details mid-call/chat without switching to the Leads page.
 * Fields match the Lead form; conversion-only fields (pickup, price, advance)
 * are collected in ConvertLeadDrawer when moving the lead to Won.
 */
export default function DetailsTab({
  chat,
  refreshToken,
  onChanged,
  onCreateLead,
  creatingLead,
  onCreateBooking,
  creatingBooking,
}) {
  const toast = useToast();
  const leadId = chat?.formatted_lead_id;

  const [itineraries, setItineraries] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loadingItineraries, setLoadingItineraries] = useState(false);
  const [loadingLead, setLoadingLead] = useState(false);
  const [lead, setLead] = useState(null);

  const [form, setForm] = useState({
    customerName: '',
    phone: '',
    interest: '',
    departureDate: '',
    travelers: '',
    notes: '',
  });
  const [interestOther, setInterestOther] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Load quotation itineraries and active tour batches for Trip Name dropdown once.
  useEffect(() => {
    let alive = true;
    setLoadingItineraries(true);
    Promise.allSettled([
      quotationService.getQuotations({ limit: 100 }),
      batchService.getBatches(),
    ])
      .then(([quotesRes, batchesRes]) => {
        if (!alive) return;
        if (quotesRes.status === 'fulfilled') {
          setItineraries(quotesRes.value?.quotations || quotesRes.value || []);
        }
        if (batchesRes.status === 'fulfilled') {
          setBatches(batchesRes.value || []);
        }
      })
      .finally(() => {
        if (alive) setLoadingItineraries(false);
      });
    return () => { alive = false; };
  }, []);

  const uniqueTripNames = useMemo(
    () => buildUniqueTripNames(itineraries, batches),
    [itineraries, batches]
  );

  // Reset dirty flag when switching to a different chat or draft phone.
  useEffect(() => {
    setDirty(false);
    setLead(null);
  }, [chat?.id, chat?.phone]);

  // Fetch the latest lead record whenever the chat/lead updates (unless user has unsaved edits).
  useEffect(() => {
    if (!leadId) {
      setLead(null);
      return undefined;
    }
    let alive = true;
    setLoadingLead(true);
    leadService
      .getLead(leadId)
      .then((l) => {
        if (alive) setLead(l);
      })
      .catch(() => {
        if (alive) setLead(null);
      })
      .finally(() => {
        if (alive) setLoadingLead(false);
      });
    return () => { alive = false; };
  }, [leadId, refreshToken, chat?.lead_stage, chat?.lead_interest, chat?.customer_name, chat?.lead_converted_booking_id]);

  // Populate form from lead (or chat fallback) when not actively edited.
  useEffect(() => {
    if (dirty) return;
    const rawInterest = lead?.interest ?? chat?.lead_interest ?? '';
    const matchedTitle = findMatchingTripTitle(rawInterest, uniqueTripNames);
    const resolvedInterest = matchedTitle || rawInterest;
    const resolvedChatName = resolveChatDisplayName(chat);
    const cleanLeadName = String(lead?.customerName || '').trim();
    const usableLeadName =
      cleanLeadName &&
      cleanLeadName !== 'WhatsApp Contact' &&
      cleanLeadName !== 'Guest' &&
      cleanLeadName !== 'New Inquiry'
        ? cleanLeadName
        : '';
    setForm({
      customerName: usableLeadName || resolvedChatName || '',
      phone: lead?.phone || chat?.lead_phone || chat?.phone || '',
      interest: resolvedInterest,
      departureDate: lead?.departureDate || '',
      travelers: lead?.travelers ?? '',
      notes: lead?.notes || chat?.lead_notes || '',
    });
    if (rawInterest && !loadingItineraries) {
      setInterestOther(!matchedTitle);
    } else if (!rawInterest) {
      setInterestOther(false);
    }
  }, [lead, chat, uniqueTripNames, loadingItineraries, dirty]);

  const setField = (key) => (e) => {
    let val = e.target.value;
    if (key === 'phone') val = val.replace(/[^0-9+\-\s()]/g, '');
    setDirty(true);
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleTripSelect = (e) => {
    const val = e.target.value;
    setDirty(true);
    if (val === '__other__') {
      setInterestOther(true);
      setForm((prev) => ({ ...prev, interest: '' }));
    } else {
      setInterestOther(false);
      setForm((prev) => ({ ...prev, interest: val }));
    }
  };

  const validateForm = () => {
    if (!isValidPhone(form.phone)) {
      toast.error('A valid phone number is required.');
      return false;
    }
    if (form.departureDate && form.departureDate < todayLocal()) {
      toast.error('Departure date must be today or a future date.');
      return false;
    }
    if (form.travelers !== '' && form.travelers !== null) {
      const count = Number(form.travelers);
      if (!Number.isFinite(count) || count < 1 || count > 100) {
        toast.error('Travelers must be between 1 and 100.');
        return false;
      }
    }
    return true;
  };

  const persistDetails = async () => {
    if (!validateForm()) return null;
    setSaving(true);
    try {
      let targetLeadId = leadId;
      if (!targetLeadId && onCreateLead) {
        const createdChat = await onCreateLead();
        targetLeadId = createdChat?.formatted_lead_id;
      }
      if (!targetLeadId) {
        toast.error('Could not link a CRM lead for this chat.');
        return null;
      }

      const updated = await leadService.updateLead(targetLeadId, {
        customerName: form.customerName.trim() || 'WhatsApp Contact',
        phone: form.phone.trim(),
        interest: form.interest.trim(),
        departureDate: form.departureDate || '',
        travelers: form.travelers ? Number(form.travelers) : null,
        notes: form.notes.trim(),
      });

      setLead(updated);
      toast.success('Details saved and synced.');
      await onChanged?.();
      setDirty(false);
      return updated;
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save details.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await persistDetails();
  };

  const handleSaveAndConvert = async () => {
    let targetLead = lead;
    if (dirty || !leadId) {
      targetLead = await persistDetails();
      if (!targetLead) return;
    }
    onCreateBooking?.(targetLead);
  };

  const busy = saving || creatingLead || creatingBooking;

  const { linked: hasLinkedBooking, isOther: hasOtherBooking, code: bookingCode } = chatBooking(chat, lead);

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 pb-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className={sectionTitleCls}>Quick Lead Details</h4>
        {leadId ? (
          <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 truncate max-w-[170px]">
            {leadId}
          </span>
        ) : (
          <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-800">
            Saves as new lead
          </span>
        )}
      </div>

      {loadingLead && !lead ? (
        <div className="space-y-2 animate-pulse p-3 rounded-xl border border-slate-200 dark:border-slate-700">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-8 rounded-lg bg-slate-100 dark:bg-slate-800" />)}
        </div>
      ) : (
        <div className="space-y-2.5 p-2.5 sm:p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
          <div className="grid grid-cols-1 xs:grid-cols-2 md:grid-cols-1 gap-2">
            <label className="block text-xs sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1"><User className="w-3 h-3 text-slate-400" /> Customer Name</span>
              <input
                className={`${inputCls} mt-1`}
                value={form.customerName}
                onChange={setField('customerName')}
                placeholder="e.g. Rahul Kumar"
              />
            </label>

            <label className="block text-xs sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3 text-slate-400" /> Contact Number *</span>
              <input
                className={`${inputCls} mt-1`}
                value={form.phone}
                onChange={setField('phone')}
                placeholder="e.g. +919876543210"
                required
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3 text-slate-400" /> Trip Name</span>
              <select
                className={`${inputCls} mt-1`}
                value={interestOther ? '__other__' : (form.interest || '')}
                onChange={handleTripSelect}
                disabled={loadingItineraries}
              >
                <option value="">{loadingItineraries ? 'Loading itineraries...' : 'Select an itinerary'}</option>
                {uniqueTripNames.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
                <option value="__other__">Other (Custom Itinerary)</option>
              </select>
            </label>
            {interestOther && (
              <input
                className={inputCls}
                value={form.interest}
                onChange={setField('interest')}
                placeholder="Enter custom trip name (e.g. Goa 4N/5D)"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="block text-xs sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <label
                  htmlFor="details-departure-date"
                  className="inline-flex items-center gap-1 min-w-0 cursor-pointer"
                >
                  <CalendarDays className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">Departure Date</span>
                </label>
                {form.departureDate && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDirty(true);
                      setForm((prev) => ({ ...prev, departureDate: '' }));
                    }}
                    className="text-[11px] font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 px-2 py-0.5 -mr-1 rounded active:bg-brand-50 dark:active:bg-brand-950/40 shrink-0 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                id="details-departure-date"
                className={`${inputCls} mt-1`}
                type="date"
                min={todayLocal()}
                value={form.departureDate || ''}
                onKeyDown={(e) => {
                  if (e.key !== 'Tab' && e.key !== 'Enter') e.preventDefault();
                }}
                onClick={(e) => {
                  try { e.target.showPicker?.(); } catch (_) {}
                }}
                onChange={setField('departureDate')}
              />
            </div>

            <label className="block text-xs sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300 min-w-0">
              <span className="inline-flex items-center gap-1"><Users className="w-3 h-3 text-slate-400 shrink-0" /> <span className="truncate">No. of Travelers</span></span>
              <input
                className={`${inputCls} mt-1`}
                type="number"
                min={1}
                max={100}
                value={form.travelers}
                onChange={setField('travelers')}
                placeholder="e.g. 2"
              />
            </label>
          </div>

          <label className="block text-xs sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1"><FileText className="w-3 h-3 text-slate-400" /> Notes &amp; Extra Details</span>
            <textarea
              className={`${inputCls} mt-1 resize-none`}
              rows={2}
              value={form.notes}
              onChange={setField('notes')}
              placeholder="Pickup preference, budget, hotel category, special requests…"
            />
          </label>
        </div>
      )}

      <div className="space-y-2">
        <button
          type="submit"
          disabled={busy || loadingLead}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 sm:py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer shadow-xs"
        >
          {saving || creatingLead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          {saving ? 'Saving...' : dirty ? 'Save Details' : 'Save Details'}
        </button>

        {!hasLinkedBooking ? (
          <button
            type="button"
            disabled={busy || loadingLead}
            onClick={handleSaveAndConvert}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
            title="Save these details and enter pickup, price & advance to create a booking"
          >
            {creatingBooking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />}
            {dirty || !leadId ? 'Save & Convert to Booking' : 'Convert to Booking'}
          </button>
        ) : (
          <p className="text-[11px] text-center text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-lg py-1.5 px-2 font-medium">
            Booking linked{bookingCode ? `: ${bookingCode}` : ''}{chat?.booking_trip ? ` (${chat.booking_trip})` : ''}
          </p>
        )}
        {hasOtherBooking && (
          <p className="text-[11px] text-center text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg py-1.5 px-2">
            Customer&apos;s other booking{bookingCode ? `: ${bookingCode}` : ''}{chat?.booking_trip ? ` (${chat.booking_trip})` : ''}
          </p>
        )}
      </div>
    </form>
  );
}
