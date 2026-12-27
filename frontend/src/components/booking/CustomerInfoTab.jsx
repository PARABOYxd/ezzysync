import React, { useState } from 'react';
import { User, Mail, Phone, ShieldAlert, Building2, Lock } from 'lucide-react';
import Input from '../ui/Input.jsx';
import Textarea from '../ui/Textarea.jsx';
import FormRow from '../ui/FormRow.jsx';
import { isValidPhone } from '../../utils/validators';
import * as customerService from '../../services/customerService';
import { useToast } from '../../hooks/useToast.jsx';

export default function CustomerInfoTab({
  form,
  setForm,
  errors,
  set,
  isBookedOrBeyond,
  canEditPhone,
  isEdit,
  b2bPartners = [],
}) {
  const toast = useToast();
  const [checkingPhone, setCheckingPhone] = useState(false);
  const isB2b = form.bookingType === 'b2b';

  // New booking only - an existing edit already has its own customer record.
  // Saves retyping name/email for someone who has already booked, been
  // quoted, or been a lead before, instead of always starting from blank.
  const handlePhoneBlur = async () => {
    if (isEdit || isB2b || !isValidPhone(form.phone) || form.customerName?.trim()) return;
    setCheckingPhone(true);
    try {
      const customer = await customerService.lookupByPhone(form.phone);
      if (customer) {
        setForm((prev) => ({
          ...prev,
          customerName: prev.customerName || customer.name || '',
          email: prev.email || customer.email || '',
        }));
        toast.success(`Found existing customer: ${customer.name || form.phone}. Details pre-filled.`);
      }
    } catch {
      // Silent - this is a convenience lookup, not a required step.
    } finally {
      setCheckingPhone(false);
    }
  };

  const handleBookingTypeChange = (type) => {
    setForm((prev) => ({
      ...prev,
      bookingType: type,
      sendConfirmation: type === 'b2b' ? false : prev.sendConfirmation,
    }));
  };

  const handlePartnerNameChange = (e) => {
    const val = e.target.value;
    set('b2bPartnerName')(e);
    const matched = b2bPartners.find(
      (p) => String(p.partnerName || '').trim().toLowerCase() === String(val || '').trim().toLowerCase()
    );
    if (matched?.partnerPhone) {
      setForm((prev) => ({
        ...prev,
        b2bPartnerName: val,
        b2bPartnerPhone: prev.b2bPartnerPhone || matched.partnerPhone,
      }));
    }
  };

  return (
    <div className="animate-[fadeIn_0.2s_ease-out] space-y-5">
      {/* Own vs B2B Toggle */}
      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <p className="text-xs font-bold text-slate-800 dark:text-zinc-200">Booking Type</p>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
            {isB2b
              ? 'Guest came from another agency/vendor (invoices & reminders are skipped for guest)'
              : 'Direct customer booking (Own lead)'}
          </p>
        </div>
        <div className="inline-flex rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 p-1 shadow-xs self-start sm:self-auto">
          <button
            type="button"
            onClick={() => handleBookingTypeChange('own')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              !isB2b
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            Own
          </button>
          <button
            type="button"
            onClick={() => handleBookingTypeChange('b2b')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              isB2b
                ? 'bg-violet-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            B2B
          </button>
        </div>
      </div>

      {/* Conditional B2B Partner Fields */}
      {isB2b && (
        <div className="rounded-xl border border-violet-200 dark:border-violet-900/50 bg-violet-50/50 dark:bg-violet-950/20 p-3.5 space-y-3">
          <FormRow>
            <div>
              <Input
                label="B2B Partner / Vendor Name"
                icon={Building2}
                required
                error={errors.b2bPartnerName}
                list="b2b-partner-options"
                placeholder="e.g. Wanderlust Trips"
                hint="Select existing partner or type a new one"
                value={form.b2bPartnerName || ''}
                onChange={handlePartnerNameChange}
              />
              <datalist id="b2b-partner-options">
                {b2bPartners.map((p) => (
                  <option key={p.partnerName} value={p.partnerName} />
                ))}
              </datalist>
            </div>
            <Input
              label="Partner Phone (Optional)"
              icon={Phone}
              hint="For your coordination & settlement"
              placeholder="e.g. +919876543210"
              value={form.b2bPartnerPhone || ''}
              onChange={set('b2bPartnerPhone')}
            />
          </FormRow>
          <div className="flex items-center gap-2 text-[11px] font-medium text-violet-700 dark:text-violet-300 bg-white/80 dark:bg-zinc-900/60 border border-violet-100 dark:border-violet-900/40 rounded-lg px-2.5 py-1.5">
            <Lock size={12} className="shrink-0" />
            <span>Guest stays private: no invoice, WhatsApp confirmation, or payment reminder is ever sent to the guest.</span>
          </div>
        </div>
      )}

      <FormRow>
        <Input
          label={isB2b ? 'Guest Name' : 'Customer Name'}
          icon={User}
          error={errors.customerName}
          required={isBookedOrBeyond}
          hint="Main contact passenger name"
          placeholder="e.g. Rahul Kumar"
          value={form.customerName}
          onChange={set('customerName')}
        />
        <Input
          label="Email Address (Optional)"
          icon={Mail}
          type="email"
          error={errors.email}
          hint={isB2b ? 'Optional guest email (never emailed automatically for B2B)' : 'Receipts & vouchers go here if given - otherwise WhatsApp only'}
          placeholder="e.g. rahul@gmail.com"
          value={form.email}
          onChange={set('email')}
        />
      </FormRow>
      <FormRow className="mt-5">
        <Input
          label={isB2b ? 'Guest Phone' : 'Contact Number'}
          icon={Phone}
          error={errors.phone}
          required
          hint={isB2b ? 'Needed for trip coordinator & group pickup' : (checkingPhone ? 'Checking for an existing customer...' : 'Include country code for WhatsApp updates')}
          placeholder="e.g. +919876543210"
          value={form.phone}
          onChange={set('phone')}
          onBlur={handlePhoneBlur}
          disabled={isEdit && !canEditPhone}
        />
        <Input
          label="Emergency Contact (Optional)"
          icon={ShieldAlert}
          hint="Alternative contact number"
          placeholder="e.g. +919999988888"
          value={form.emergencyContact}
          onChange={set('emergencyContact')}
        />
      </FormRow>

      <div className="pt-4 border-t border-slate-100 mt-4">
        <Textarea
          label="General Notes / History log"
          hint="Traveler special requests or conversation timeline notes"
          rows={2}
          placeholder="e.g. Requesting vegetarian meals, ground floor rooms, check callback after 2 days..."
          value={form.notes}
          onChange={set('notes')}
        />
      </div>
    </div>
  );
}
