import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Drawer from '../common/Drawer.jsx';
import Modal from '../common/Modal.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Textarea from '../ui/Textarea.jsx';
import FormRow from '../ui/FormRow.jsx';
import Button from '../ui/Button.jsx';
import { Phone, MapPin, Tag, UserCheck, AlertTriangle, Users, Mail, Calendar } from 'lucide-react';
import { isValidPhone } from '../../utils/validators';
import * as leadService from '../../services/leadService';
import * as userService from '../../services/userService';
import * as quotationService from '../../services/quotationService';
import * as batchService from '../../services/batchService';
import { useToast } from '../../hooks/useToast.jsx';
import { useAuth } from '../../hooks/useAuth.jsx';
import { buildUniqueTripNames, findMatchingTripTitle } from '../../utils/tripOptionMatcher';
import { formatDate, getLocalTodayIso } from '../../utils/formatters';
import { filterSelectableBatches, formatBatchDropdownOption } from '../../utils/batchHelpers';

const LEAD_SOURCES = ['Manual', 'Landing Page', 'Referral', 'Website', 'WhatsApp', 'Excel Import', 'Google Sheet', 'Meta Ads'];
const LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Negotiating', 'Future Plan', 'Won', 'Lost'];

const emptyForm = {
  customerName: '', email: '', phone: '', interest: '', source: 'Manual',
  stage: 'New', assignedTo: '', notes: '', batchId: '',
  departureDate: '', travelers: '',
};

export default function LeadFormDrawer({ open, onClose, onSaved, onConvert, onOpenExistingLead, savedDraft, onRestoreDraft, lead }) {
  const { user } = useAuth();
  const isTeamMember = user?.role === 'TEAM_MEMBER';
  const isEdit = !!lead;
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [largeGroupConfirmed, setLargeGroupConfirmed] = useState(false);
  const [teamMembers, setTeamMembers] = useState([]);
  const [itineraries, setItineraries] = useState([]);
  const [interestOther, setInterestOther] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(null);
  const [batches, setBatches] = useState([]);
  const toast = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setForm(
        lead
          ? { ...emptyForm, ...lead }
          : savedDraft
            ? { ...emptyForm, ...savedDraft }
            : { ...emptyForm, assignedTo: isTeamMember ? user.name : '' }
      );
      setErrors({});
      setDuplicateWarning(null);
      setInterestOther(false);
      setLargeGroupConfirmed(false);
      userService.getUsers().then((users) => setTeamMembers(users || [])).catch(() => { });
      Promise.allSettled([
        quotationService.getQuotations({ limit: 100 }),
        batchService.getBatches(),
      ]).then(([quotesRes, batchesRes]) => {
        const list = quotesRes.status === 'fulfilled' ? (quotesRes.value?.quotations || []) : [];
        const batchList = batchesRes.status === 'fulfilled' ? (batchesRes.value || []) : [];
        setItineraries(list);
        setBatches(batchList);
        if (lead?.batchId && !batchList.some((x) => x.id === lead.batchId)) {
          setForm((prev) => (prev.batchId === lead.batchId ? { ...prev, batchId: '' } : prev));
        }
        const currentInterest = lead?.interest || savedDraft?.interest;
        if (currentInterest) {
          const allNames = buildUniqueTripNames(list, batchList);
          const matchedTitle = findMatchingTripTitle(currentInterest, allNames);
          if (!matchedTitle) {
            setInterestOther(true);
          } else if (matchedTitle !== currentInterest) {
            setForm((prev) => ({ ...prev, interest: matchedTitle }));
          }
        }
      });
    }
  }, [open, lead?.leadId, savedDraft, isTeamMember, user?.name]);

  const set = (key) => (e) => {
    let val = e.target.value;
    if (key === 'phone') {
      val = val.replace(/[^0-9+\-\s()]/g, '');
    } else if (key === 'travelers') {
      const strVal = String(val ?? '').trim();
      if (strVal.startsWith('-') || (strVal !== '' && Number(strVal) < 0)) {
        val = '1';
      } else if (typeof val === 'string' && val.includes('-')) {
        val = val.replace(/-/g, '');
      }
      setLargeGroupConfirmed(false);
    }
    setForm({ ...form, [key]: val });
    if (errors[key]) setErrors({ ...errors, [key]: '' });
  };

  const handleBatchChange = (e) => {
    const bId = e.target.value;
    if (!bId) {
      setForm((prev) => ({ ...prev, batchId: '' }));
      return;
    }
    const b = batches.find((x) => x.id === bId);
    if (!b) return;
    setInterestOther(false);
    const start = String(b.departureDate || '').slice(0, 10);
    const end = String(b.boardingEndDate || start).slice(0, 10);
    setForm((prev) => {
      const curr = String(prev.departureDate || '').slice(0, 10);
      const nextDeparture = curr && start && curr >= start && curr <= end ? curr : (start || prev.departureDate);
      return {
        ...prev,
        batchId: bId,
        interest: b.tripName,
        departureDate: nextDeparture,
      };
    });
    if (errors.interest) setErrors((prev) => ({ ...prev, interest: '' }));
  };

  const selectedBatch = form.batchId ? (batches.find((x) => x.id === form.batchId && !x.deleted) || null) : null;
  const batchStartIso = String(selectedBatch?.departureDate || '').slice(0, 10);
  const rawBatchEndIso = String(selectedBatch?.boardingEndDate || '').slice(0, 10);
  const batchEndIso = rawBatchEndIso && rawBatchEndIso >= batchStartIso ? rawBatchEndIso : batchStartIso;
  const isMultiDateBatch = Boolean(selectedBatch && batchEndIso && batchStartIso && batchEndIso > batchStartIso);

  const validate = () => {
    const e = {};
    if (!isValidPhone(form.phone)) e.phone = 'A valid phone number is required.';
    if (form.departureDate) {
      const depIso = String(form.departureDate || '').slice(0, 10);
      if (selectedBatch && batchStartIso && (depIso < batchStartIso || depIso > batchEndIso)) {
        e.departureDate = isMultiDateBatch
          ? `Boarding date must be between ${formatDate(batchStartIso)} and ${formatDate(batchEndIso)}.`
          : `Departure date must match the linked batch (${formatDate(batchStartIso)}).`;
      } else {
        const today = getLocalTodayIso();
        if (!isEdit && depIso < today) {
          e.departureDate = 'Departure date must be today or a future date.';
        }
      }
    }
    if (form.travelers !== '' && form.travelers !== null && form.travelers !== undefined) {
      const count = Number(form.travelers);
      if (count < 1 || count > 500) {
        e.travelers = 'Travelers must be between 1 and 500.';
      } else if (count > 50 && !largeGroupConfirmed) {
        e.travelers = `Please confirm the large group size (${count} travelers).`;
      }
    }
    setErrors(e);
    return e;
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      const firstError = Object.values(validationErrors)[0];
      toast.error(firstError);
      return;
    }
    setSaving(true);
    try {
      if (isEdit) {
        if (form.stage === 'Won' && lead.stage !== 'Won' && !lead.convertedBookingId) {
          const formWithoutWon = { ...form, stage: lead.stage };
          await leadService.updateLead(lead.leadId, formWithoutWon);
          toast.info('Please complete the booking conversion to mark this lead as Won.');
          onSaved?.();
          onClose();
          if (onConvert) {
            onConvert({ ...lead, ...formWithoutWon });
          }
          return;
        }
        await leadService.updateLead(lead.leadId, form);
        toast.success('Lead updated.');
      } else {
        await leadService.createLead(form);
        toast.success('Lead created.');
      }
      onSaved?.();
      onClose();
    } catch (err) {
      const existingLead = err.response?.data?.details?.existingLead;
      if (err.response?.status === 409 && existingLead) {
        setDuplicateWarning(existingLead);
        toast.warning('An active enquiry already exists for this contact.');
      } else {
        toast.error(err.response?.data?.message || 'Could not save lead.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleBypassDuplicate = async () => {
    setSaving(true);
    try {
      await leadService.createLead({ ...form, bypassDuplicateCheck: true });
      toast.success('Lead created successfully.');
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save lead.');
    } finally {
      setSaving(false);
    }
  };

  const handleViewExisting = async () => {
    if (!duplicateWarning?.leadId || loadingExisting) return;
    if (onOpenExistingLead) {
      setLoadingExisting(true);
      try {
        const existingLead = await leadService.getLead(duplicateWarning.leadId);
        if (existingLead) {
          setDuplicateWarning(null);
          onOpenExistingLead(existingLead, form);
          return;
        }
        toast.error('Could not load existing lead.');
      } catch {
        toast.error('Could not load existing lead.');
      } finally {
        setLoadingExisting(false);
      }
      return;
    }
    onClose();
    navigate(`/leads?search=${encodeURIComponent(duplicateWarning.leadId)}&edit=${encodeURIComponent(duplicateWarning.leadId)}`);
  };

  if (duplicateWarning) {
    return (
      <Modal open={open} onClose={() => setDuplicateWarning(null)} title="Active Enquiry Found" size="md">
        <div className="space-y-5 py-2 text-[var(--text-main)]">
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-400 text-xs leading-relaxed">
            <p className="font-bold text-sm mb-1 flex items-center gap-1.5"><AlertTriangle size={15} /> Active Lead Already Exists</p>
            An active enquiry for <b>{duplicateWarning.customerName}</b> is already registered in the pipeline:
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li>Lead ID: <span className="font-mono">{duplicateWarning.leadId}</span></li>
              <li>Trip Interest: {duplicateWarning.interest || 'Not Specified'}</li>
              <li>Current Stage: <span className="font-semibold">{duplicateWarning.stage}</span></li>
            </ul>
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Open the existing lead to review/update it (your typed draft stays saved), go back to edit your form, or create a separate parallel enquiry.
          </p>
          <div className="flex flex-col sm:flex-row justify-between gap-2.5 pt-4 border-t border-slate-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setDuplicateWarning(null)}
              disabled={saving || loadingExisting}
              className="btn-secondary text-xs"
            >
              ← Back to Form
            </button>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleViewExisting}
                disabled={saving || loadingExisting}
                className="btn-secondary text-xs"
              >
                {loadingExisting ? 'Opening...' : '🔍 View & Update Existing'}
              </button>
              <button
                type="button"
                onClick={handleBypassDuplicate}
                disabled={saving || loadingExisting}
                className="btn-primary text-xs"
              >
                {saving ? 'Creating...' : '➕ Create Parallel Enquiry'}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Drawer open={open} onClose={onClose} title={isEdit ? 'Edit Lead' : 'Create New Lead'}>
      {isEdit && savedDraft && onRestoreDraft && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <span>Your unsaved new lead draft is preserved.</span>
          <button
            type="button"
            onClick={onRestoreDraft}
            className="font-bold underline hover:opacity-80 shrink-0 cursor-pointer"
          >
            ← Back to New Lead Draft
          </button>
        </div>
      )}
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        <FormRow>
          <Input label="Customer Name (Optional)" icon={UserCheck} placeholder="e.g. Rahul Kumar" value={form.customerName} onChange={set('customerName')} />
          <Input label="Contact Number" icon={Phone} required error={errors.phone} hint="Include country code for WhatsApp updates" placeholder="e.g. +919876543210" value={form.phone} onChange={set('phone')} />
        </FormRow>

        <FormRow>
          <div className="w-full space-y-1.5">
            {(() => {
              const tripOpts = buildUniqueTripNames(itineraries, batches);
              const matchedTrip = findMatchingTripTitle(form.interest, tripOpts);
              const isBatchLocked = Boolean(selectedBatch);
              return (
                <>
                  <Select
                    label="Trip Name"
                    disabled={isBatchLocked}
                    value={interestOther ? '__other__' : (matchedTrip || form.interest || '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__other__') {
                        setInterestOther(true);
                        setForm({ ...form, interest: '' });
                      } else {
                        setInterestOther(false);
                        setForm({ ...form, interest: val });
                      }
                    }}
                    options={[
                      { value: '', label: 'Select an itinerary' },
                      ...tripOpts.map((name) => ({ value: name, label: name })),
                      { value: '__other__', label: 'Other (Custom Itinerary)' }
                    ]}
                  />
                  {interestOther && (
                    <Input
                      icon={MapPin}
                      disabled={isBatchLocked}
                      placeholder="e.g. Bali Honeymoon Package"
                      value={form.interest}
                      onChange={set('interest')}
                    />
                  )}
                  {isBatchLocked && (
                    <p className="text-[10px] text-slate-400">Locked to the linked batch's itinerary.</p>
                  )}
                </>
              );
            })()}
          </div>
          <Select
            label="Tour Batches"
            icon={Users}
            searchable
            hint="Linking a batch sets the trip interest automatically"
            value={form.batchId || ''}
            onChange={handleBatchChange}
            options={[
              { value: '', label: 'Select batch' },
              ...filterSelectableBatches(batches, form.batchId).map((b) => formatBatchDropdownOption(b)),
            ]}
          />
        </FormRow>

        {/* Row 3: Departure Date & No of Travelers (Optional) */}
        <FormRow>
          <Input
            label="Departure Date (Optional)"
            icon={Calendar}
            type="date"
            min={isMultiDateBatch ? batchStartIso : getLocalTodayIso()}
            max={isMultiDateBatch ? batchEndIso : undefined}
            disabled={Boolean(selectedBatch) && !isMultiDateBatch}
            error={errors.departureDate}
            hint={
              isMultiDateBatch
                ? `Allowed boarding: ${formatDate(batchStartIso)} – ${formatDate(batchEndIso)}`
                : selectedBatch
                  ? "Locked to the linked batch's departure date"
                  : undefined
            }
            value={form.departureDate?.slice(0, 10) || ''}
            onKeyDown={(e) => {
              if (e.key !== 'Tab' && e.key !== 'Enter') {
                e.preventDefault();
              }
            }}
            onClick={(e) => {
              try { e.target.showPicker?.(); } catch (_) {}
            }}
            onChange={(e) => {
              set('departureDate')(e);
              const val = String(e.target.value || '').slice(0, 10);
              const today = getLocalTodayIso();
              if (selectedBatch && val && (val < batchStartIso || val > batchEndIso)) {
                setErrors((prev) => ({
                  ...prev,
                  departureDate: isMultiDateBatch
                    ? `Boarding date must be between ${formatDate(batchStartIso)} and ${formatDate(batchEndIso)}.`
                    : `Departure date must match the linked batch (${formatDate(batchStartIso)}).`,
                }));
              } else if (!selectedBatch && val && val < today) {
                setErrors((prev) => ({ ...prev, departureDate: 'Departure date must be today or a future date.' }));
              } else {
                setErrors((prev) => ({ ...prev, departureDate: '' }));
              }
            }}
          />
          <div className="w-full space-y-1.5">
            <Input
              label="No. of Travelers (Optional)"
              icon={Users}
              type="number"
              min={1}
              max={500}
              error={errors.travelers}
              placeholder="e.g. 2"
              value={form.travelers ?? ''}
              onKeyDown={(e) => {
                if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
              }}
              onChange={set('travelers')}
            />
            {Number(form.travelers || 0) > 20 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300 space-y-1.5">
                <p className="font-semibold">⚠️ Large group ({form.travelers} travelers) — please verify.</p>
                {Number(form.travelers || 0) > 50 && (
                  <label className="flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={largeGroupConfirmed}
                      onChange={(e) => {
                        setLargeGroupConfirmed(e.target.checked);
                        if (e.target.checked && errors.travelers) setErrors((prev) => ({ ...prev, travelers: '' }));
                      }}
                      className="rounded text-amber-600 focus:ring-amber-500/20 border-amber-400"
                    />
                    <span>Confirm {form.travelers} travelers</span>
                  </label>
                )}
              </div>
            )}
          </div>
        </FormRow>

        {/* Row 4: Lead Source */}
        <FormRow>
          {!isTeamMember && <Select label="Lead Source" icon={Tag} value={form.source} onChange={set('source')} options={LEAD_SOURCES} />}
        </FormRow>

        {/* Row 4: Assigned Team Member */}
        {!isTeamMember && (
          <FormRow>
            <Select
              label="Assigned Team Member"
              icon={UserCheck}
              value={form.assignedTo}
              onChange={set('assignedTo')}
              options={[{ value: '', label: '-- Not Assigned --' }, ...teamMembers.map((m) => ({ value: m.name, label: `${m.name} (${m.role})` }))]}
            />
          </FormRow>
        )}
        {isEdit && (
          <Select label="Pipeline Stage" value={form.stage} onChange={(e) => {
            if (e.target.value === 'Won') {
              if (onConvert) {
                onConvert(lead);
                onClose();
                return;
              }
            }
            set('stage')(e);
          }} options={LEAD_STAGES} />
        )}
        <Textarea label="General Notes" rows={2} placeholder="Traveler preferences, budget range, conversation notes..." value={form.notes} onChange={set('notes')} />

        <div className="flex justify-between items-center pt-5 border-t border-slate-200 dark:border-zinc-800">
          <span className="text-xs text-slate-500 font-medium">Fields with * are mandatory</span>
          <div className="flex gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Lead'}</Button>
          </div>
        </div>
      </form>
    </Drawer>
  );
}
