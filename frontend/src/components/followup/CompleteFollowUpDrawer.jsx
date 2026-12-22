import React, { useEffect, useState } from 'react';
import Drawer from '../common/Drawer.jsx';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Textarea from '../ui/Textarea.jsx';
import FormRow from '../ui/FormRow.jsx';
import Button from '../ui/Button.jsx';
import { Calendar, Clock, FileText, MapPin, Users, CheckCircle2, CalendarPlus } from 'lucide-react';
import * as leadService from '../../services/leadService';
import * as bookingService from '../../services/bookingService';
import * as followUpService from '../../services/followUpService';
import * as userService from '../../services/userService';
import { whatsappWebService } from '../../services/whatsappWebService';
import {
  localDateOffsetYmd,
  localDateTimeToIso,
  localHoursFromNow,
} from '../../utils/formatters';
import { useToast } from '../../hooks/useToast.jsx';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIVITY_TYPES = [
  { value: 'call', label: 'Phone Call' },
  { value: 'whatsapp', label: 'WhatsApp Message' },
  { value: 'email', label: 'Email' },
  { value: 'meeting', label: 'Meeting' },
];

const LEAD_STAGE_OPTIONS = [
  { value: 'New', label: 'New' },
  { value: 'Contacted', label: 'Contacted' },
  { value: 'Negotiating', label: 'Negotiating' },
  { value: 'Future Plan', label: 'Future Plan' },
  { value: 'Won', label: 'Won (Booked)' },
  { value: 'Lost', label: 'Lost / Not Interested' },
];

const OUTCOME_CHIPS = [
  { key: 'interested', label: 'Spoke · Interested', text: 'Spoke with customer — interested in package' },
  { key: 'no_answer', label: 'Call Not Picked', text: 'Call not answered — will retry' },
  { key: 'wa_sent', label: 'Sent Details on WA', text: 'Shared itinerary & pricing on WhatsApp' },
  { key: 'callback', label: 'Callback Requested', text: 'Customer asked for a callback' },
  { key: 'not_interested', label: 'Not Interested / Close', text: 'Customer not interested / closed', closesFollowUp: true },
];

function addFollowUpToSource(followUp, payload) {
  if (followUp.source_type === 'booking') {
    return bookingService.addFollowUp(followUp.source_id, payload);
  }
  if (followUp.source_type === 'chat') {
    return whatsappWebService.addChatFollowUp(followUp.chat_id || followUp.source_id, payload);
  }
  return leadService.addLeadFollowUp(followUp.source_id, payload);
}

function formatLocalYmd(dateValue) {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatLocalHm(dateValue) {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

export default function CompleteFollowUpDrawer({ open, onClose, followUp, onCompleted, onConvert = null }) {
  const [outcomeNote, setOutcomeNote] = useState('');
  // 'done_only' = mark current task done without adding a duplicate Auto-reminder;
  // 'custom' = mark done and explicitly schedule a next follow-up.
  const [nextMode, setNextMode] = useState('done_only');
  const [selectedChipKey, setSelectedChipKey] = useState('done_only');
  const [nextTask, setNextTask] = useState({
    activityType: 'call',
    nextFollowUpDate: '',
    nextFollowUpTime: '',
    note: '',
    assignedTo: '',
  });
  const [teamMembers, setTeamMembers] = useState([]);
  const [originalLead, setOriginalLead] = useState(null);
  const [leadForm, setLeadForm] = useState({
    interest: '',
    departureDate: '',
    travelers: '',
    stage: 'Contacted',
  });
  const [showLeadEdit, setShowLeadEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!open || !followUp) return;

    const existingPending = followUp.activePendingFollowUp || null;
    const todayStr = localDateOffsetYmd(0);
    let initialDate = '';
    let initialTime = '';
    if (followUp.isReschedule && existingPending?.next_follow_up_date) {
      const ymd = formatLocalYmd(existingPending.next_follow_up_date);
      initialDate = ymd && ymd >= todayStr ? ymd : todayStr;
      const hm = formatLocalHm(existingPending.next_follow_up_date);
      initialTime = hm && hm !== '00:00' ? hm : '';
    }

    setOutcomeNote('');
    setNextMode(followUp.isReschedule ? 'custom' : 'done_only');
    setSelectedChipKey(followUp.isReschedule ? 'custom_date' : 'done_only');
    setNextTask({
      activityType: existingPending?.activity_type || 'call',
      nextFollowUpDate: initialDate,
      nextFollowUpTime: initialTime,
      note: followUp.isReschedule ? (existingPending?.note || followUp.note || '') : '',
      assignedTo: existingPending?.assigned_to || followUp.assigned_to || '',
    });
    setShowLeadEdit(false);
    setOriginalLead(null);
    setLeadForm({
      interest: followUp.interest || '',
      departureDate: followUp.departure_date ? String(followUp.departure_date).slice(0, 10) : '',
      travelers: followUp.travelers ? String(followUp.travelers) : '',
      stage: followUp.source_status || 'Contacted',
    });

    userService.getUsers().then((users) => setTeamMembers(users || [])).catch(() => {});

    if (followUp.source_type === 'lead' && followUp.source_id) {
      let active = true;
      leadService
        .getLead(followUp.source_id)
        .then((lead) => {
          if (!active || !lead) return;
          setOriginalLead(lead);
          setLeadForm({
            interest: lead.interest || '',
            departureDate: lead.departureDate ? String(lead.departureDate).slice(0, 10) : '',
            travelers: lead.travelers ? String(lead.travelers) : '',
            stage: lead.stage || 'New',
          });
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [open, followUp]);

  if (!followUp) return null;

  const setNext = (key) => (e) => {
    setSelectedChipKey('');
    setNextMode('custom');
    setNextTask((prev) => ({ ...prev, [key]: e.target.value }));
  };

  const nowHour = new Date().getHours();
  const nowMin = new Date().getMinutes();
  const canEveningToday = nowHour < 18 || (nowHour === 18 && nowMin === 0);
  const canTonight = !canEveningToday && (nowHour < 20 || (nowHour === 20 && nowMin < 15));

  const applyQuickSchedule = (chipKey) => {
    setSelectedChipKey(chipKey);
    setNextMode('custom');

    if (chipKey === 'in2hrs') {
      const { dateYmd, timeHm } = localHoursFromNow(2);
      setNextTask((prev) => ({
        ...prev,
        activityType: 'call',
        nextFollowUpDate: dateYmd,
        nextFollowUpTime: timeHm,
        note: prev.note?.trim() ? prev.note : (outcomeNote.trim() || 'Follow-up call in 2 hours'),
      }));
      return;
    }

    if (chipKey === 'evening') {
      const todayYmd = localDateOffsetYmd(0);
      const timeHm = canEveningToday ? '18:00' : '20:30';
      setNextTask((prev) => ({
        ...prev,
        activityType: 'call',
        nextFollowUpDate: todayYmd,
        nextFollowUpTime: timeHm,
        note: prev.note?.trim() ? prev.note : (outcomeNote.trim() || 'Evening callback'),
      }));
      return;
    }

    const daysMap = { tomorrow: 1, '2days': 2, '1week': 7 };
    const defaultNoteMap = {
      tomorrow: 'Follow-up check-in',
      '2days': 'Follow-up check-in',
      '1week': 'Weekly check-in',
    };
    const days = daysMap[chipKey] || 1;
    setNextTask((prev) => ({
      ...prev,
      nextFollowUpDate: localDateOffsetYmd(days),
      nextFollowUpTime: '',
      note: prev.note?.trim() ? prev.note : (outcomeNote.trim() || defaultNoteMap[chipKey] || 'Follow-up check-in'),
    }));
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();

    const todayStr = localDateOffsetYmd(0);
    if (nextMode === 'custom' && followUp.source_type === 'chat' && !UUID_RE.test(String(followUp.chat_id || ''))) {
      toast.error('This WhatsApp chat thread is no longer active; please mark done without rescheduling or follow up from Leads.');
      return;
    }

    if (nextMode === 'custom') {
      if (!nextTask.nextFollowUpDate) {
        toast.error('Please pick a date for the next follow-up.');
        return;
      }
      if (nextTask.nextFollowUpDate < todayStr) {
        toast.error('Next follow-up date must be today or in the future.');
        return;
      }
      if (nextTask.nextFollowUpTime) {
        const scheduledAt = new Date(localDateTimeToIso(nextTask.nextFollowUpDate, nextTask.nextFollowUpTime));
        if (scheduledAt.getTime() < Date.now() - 60000) {
          toast.error('Next follow-up time must be in the future.');
          return;
        }
      }
    }

    setSaving(true);
    try {
      let updatedLead = originalLead;
      if (followUp.source_type === 'lead' && originalLead) {
        const wantsConversion =
          leadForm.stage === 'Won' &&
          originalLead.stage !== 'Won' &&
          !originalLead.convertedBookingId;

        const targetStage = wantsConversion ? originalLead.stage : leadForm.stage;
        const leadChanged =
          (leadForm.interest || '') !== (originalLead.interest || '') ||
          (leadForm.departureDate || '') !== (originalLead.departureDate ? String(originalLead.departureDate).slice(0, 10) : '') ||
          String(leadForm.travelers || '') !== String(originalLead.travelers || '') ||
          (targetStage || '') !== (originalLead.stage || '');

        if (leadChanged) {
          updatedLead = await leadService.updateLead(followUp.source_id, {
            ...originalLead,
            interest: leadForm.interest,
            departureDate: leadForm.departureDate,
            travelers: leadForm.travelers === '' ? '' : Number(leadForm.travelers),
            stage: targetStage,
          });
        }

        if (wantsConversion && onConvert) {
          toast.info('Please complete the booking conversion to mark this lead as Won.');
          onClose();
          onConvert(updatedLead || originalLead);
          return;
        }
      }

      const existingPendingId = followUp.activePendingFollowUp?.id;
      const canInPlaceReschedule = Boolean(
        followUp.isReschedule && existingPendingId && UUID_RE.test(String(existingPendingId))
      );

      if (!followUp.isReschedule && followUp.id && UUID_RE.test(String(followUp.id))) {
        await followUpService.markFollowUpDone(followUp.id, { outcomeNote: outcomeNote.trim() });
      }

      let createdFollowUp = null;
      let payload = null;
      const shouldScheduleNext = nextMode === 'custom';

      if (!shouldScheduleNext) {
        if (canInPlaceReschedule) {
          await followUpService.markFollowUpDone(existingPendingId, {
            outcomeNote: outcomeNote.trim() || 'Follow-up completed',
          });
        } else if (!followUp.id) {
          // System Daily / Nurturing item with no DB row yet: log as done today atomically
          // so it appears in "All -> Follow-up Done" and does not bounce back into Pending today.
          payload = {
            note: outcomeNote.trim() || followUp.note || 'Follow-up completed',
            activityType: 'call',
            markDone: true,
          };
          const createdRes = await addFollowUpToSource(followUp, payload);
          createdFollowUp = createdRes?.followUp || (createdRes?.id ? createdRes : null);
        }
      } else {
        const fallbackPrefix = followUp.id ? 'Follow-up check-in' : 'Nurturing check-in';
        const nextIso = localDateTimeToIso(nextTask.nextFollowUpDate, nextTask.nextFollowUpTime);

        payload = {
          note: nextTask.note.trim() || outcomeNote.trim() || fallbackPrefix,
          activityType: nextTask.activityType,
          nextFollowUpDate: nextIso,
          assignedTo: nextTask.assignedTo,
        };

        if (canInPlaceReschedule) {
          createdFollowUp = await followUpService.rescheduleFollowUp(existingPendingId, payload);
        } else {
          const createdRes = await addFollowUpToSource(followUp, payload);
          createdFollowUp = createdRes?.followUp || (createdRes?.id ? createdRes : null);
        }
      }

      toast.success(
        !shouldScheduleNext
          ? 'Follow-up marked done.'
          : followUp.isReschedule
            ? 'Follow-up rescheduled.'
            : 'Follow-up completed & next reminder scheduled.'
      );
      onCompleted?.({
        isReschedule: Boolean(followUp.isReschedule),
        completedId: followUp.isReschedule ? null : followUp.id,
        followUpMeta: {
          ...followUp,
          interest: updatedLead?.interest ?? leadForm.interest ?? followUp.interest,
          departure_date: updatedLead?.departureDate ?? leadForm.departureDate ?? followUp.departure_date,
          travelers: updatedLead?.travelers ?? (leadForm.travelers ? Number(leadForm.travelers) : followUp.travelers),
          stage: updatedLead?.stage ?? leadForm.stage,
        },
        createdFollowUp,
        payload,
        closed: !shouldScheduleNext,
        outcomeNote: outcomeNote.trim(),
      });
      window.dispatchEvent(new Event('followups:updated'));
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update follow-up.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title={followUp.isReschedule ? 'Reschedule Follow-up' : 'Complete Follow-up Task'}>
      <form onSubmit={handleSubmit} noValidate className="space-y-5 text-[var(--text-main)]">
        {/* Task Summary */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/40 border border-slate-100 dark:border-zinc-800/80 text-xs space-y-1">
          <p className="font-semibold text-slate-400 dark:text-zinc-500 uppercase tracking-wide">
            {followUp.isReschedule ? 'Customer' : 'Pending Task'}
          </p>
          <p className="font-bold text-slate-800 dark:text-zinc-200 text-sm">{followUp.customer_name}</p>
          {followUp.note && <p className="text-slate-600 dark:text-zinc-400 italic">"{followUp.note}"</p>}
        </div>

        {/* Section 1: Quick Outcome Chips + Call Note */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-zinc-300">
              1. Call Outcome
            </label>
            <span className="text-[11px] text-slate-400">Tap quick option or type note</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {OUTCOME_CHIPS.map((chip) => {
              const active = outcomeNote.trim() === chip.text;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setOutcomeNote(active ? '' : chip.text);
                    if (chip.closesFollowUp && !active) {
                      setNextMode('done_only');
                      setSelectedChipKey('done_only');
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    active
                      ? 'bg-[#FFF7ED] border-[#F97316] text-[#EA580C] shadow-xs dark:bg-orange-950/40 dark:text-orange-300'
                      : 'bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-brand-300 hover:bg-white'
                  }`}
                >
                  {active ? `✓ ${chip.label}` : `+ ${chip.label}`}
                </button>
              );
            })}
          </div>
          <Textarea
            label="Call / Discussion Note (Optional)"
            rows={2}
            placeholder="What was discussed? (e.g. Shared pricing, customer will reply by evening)"
            value={outcomeNote}
            onChange={(e) => setOutcomeNote(e.target.value)}
          />
        </div>

        {/* Section 2: Optional Next Follow-up Schedule */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-zinc-300">
              2. Schedule Next Follow-up?
            </label>
            <span className="text-[11px] text-slate-400">
              {nextMode === 'done_only' ? 'No auto-reminder added' : 'Schedules 1 next reminder'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!followUp.isReschedule && (
              <button
                type="button"
                onClick={() => {
                  setNextMode('done_only');
                  setSelectedChipKey('done_only');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  nextMode === 'done_only'
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                    : 'bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
                }`}
              >
                <CheckCircle2 size={12} />
                <span>Done Only (No Next Task)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => applyQuickSchedule('in2hrs')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                nextMode === 'custom' && selectedChipKey === 'in2hrs'
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-zinc-800/70 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
              }`}
            >
              In 2 Hours
            </button>

            {(canEveningToday || canTonight) && (
              <button
                type="button"
                onClick={() => applyQuickSchedule('evening')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  nextMode === 'custom' && selectedChipKey === 'evening'
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-zinc-800/70 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:border-emerald-400'
                }`}
              >
                {canEveningToday ? 'Today Evening (6 PM)' : 'Tonight (8:30 PM)'}
              </button>
            )}

            {[
              { key: 'tomorrow', label: 'Tomorrow' },
              { key: '2days', label: '+2 Days' },
              { key: '1week', label: '+1 Week' },
            ].map((chip) => {
              const active = nextMode === 'custom' && selectedChipKey === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => applyQuickSchedule(chip.key)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    active
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-zinc-800/70 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-emerald-400'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setNextMode('custom');
                setSelectedChipKey('custom_date');
                if (!nextTask.nextFollowUpDate) {
                  setNextTask((p) => ({ ...p, nextFollowUpDate: localDateOffsetYmd(1) }));
                }
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                nextMode === 'custom' && selectedChipKey === 'custom_date'
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-emerald-400'
              }`}
            >
              <CalendarPlus size={12} />
              <span>Custom Date</span>
            </button>
          </div>

          {nextMode === 'custom' && (
            <div className="space-y-3 p-3.5 rounded-xl border border-emerald-200/70 dark:border-zinc-800/80 bg-emerald-50/30 dark:bg-zinc-900/20">
              <FormRow>
                <Input
                  label="Next Date"
                  icon={Calendar}
                  type="date"
                  min={localDateOffsetYmd(0)}
                  value={nextTask.nextFollowUpDate}
                  onKeyDown={(e) => {
                    if (e.key !== 'Tab' && e.key !== 'Enter') e.preventDefault();
                  }}
                  onClick={(e) => {
                    try { e.target.showPicker?.(); } catch { /* ignore */ }
                  }}
                  onChange={setNext('nextFollowUpDate')}
                />
                <Input
                  label="Specific Time (Optional)"
                  icon={Clock}
                  type="time"
                  value={nextTask.nextFollowUpTime}
                  onChange={setNext('nextFollowUpTime')}
                />
              </FormRow>

              <FormRow>
                <Select
                  label="Activity Type"
                  value={nextTask.activityType}
                  onChange={setNext('activityType')}
                  options={ACTIVITY_TYPES}
                />
                <Select
                  label="Assigned To"
                  value={nextTask.assignedTo}
                  onChange={setNext('assignedTo')}
                  options={[{ value: '', label: '-- Keep Current --' }, ...teamMembers.map((m) => ({ value: m.name, label: m.name }))]}
                />
              </FormRow>

              <Input
                label="Next Reminder Note (Optional)"
                icon={FileText}
                placeholder="Reminder for next time (e.g. Confirm departure & advance)"
                value={nextTask.note}
                onChange={setNext('note')}
              />
            </div>
          )}
        </div>

        {/* Section 3: Quick Lead Details Update (right inside Complete Drawer) */}
        {followUp.source_type === 'lead' && (
          <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowLeadEdit((v) => !v)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-slate-50/70 dark:bg-zinc-800/40 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              <span>Update Lead Details (Trip, Date, Pax, Stage)</span>
              <span className="text-[11px] font-semibold text-[#F97316]">
                {showLeadEdit ? 'Hide' : 'Edit'}
              </span>
            </button>
            {showLeadEdit && (
              <div className="p-3.5 space-y-3 bg-white dark:bg-zinc-900">
                <FormRow>
                  <Input
                    label="Trip / Destination"
                    icon={MapPin}
                    placeholder="e.g. Manali 3N/4D"
                    value={leadForm.interest}
                    onChange={(e) => setLeadForm((p) => ({ ...p, interest: e.target.value }))}
                  />
                  <Select
                    label="Lead Stage"
                    value={leadForm.stage}
                    onChange={(e) => {
                      const nextStage = e.target.value;
                      setLeadForm((p) => ({ ...p, stage: nextStage }));
                      if (nextStage === 'Won' || nextStage === 'Lost' || nextStage === 'Future Plan') {
                        setNextMode('done_only');
                        setSelectedChipKey('done_only');
                      }
                    }}
                    options={LEAD_STAGE_OPTIONS}
                  />
                </FormRow>
                <FormRow>
                  <Input
                    label="Departure Date"
                    icon={Calendar}
                    type="date"
                    value={leadForm.departureDate}
                    onChange={(e) => setLeadForm((p) => ({ ...p, departureDate: e.target.value }))}
                  />
                  <Input
                    label="Travelers (Pax)"
                    icon={Users}
                    type="number"
                    min={1}
                    placeholder="e.g. 4"
                    value={leadForm.travelers}
                    onChange={(e) => setLeadForm((p) => ({ ...p, travelers: e.target.value }))}
                  />
                </FormRow>
              </div>
            )}
          </div>
        )}

        {/* Submit Actions */}
        <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-zinc-800">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" disabled={saving}>
            {saving
              ? 'Saving...'
              : followUp.isReschedule
                ? 'Save Schedule'
                : nextMode === 'custom'
                  ? 'Mark Done & Schedule Next'
                  : 'Mark Done'}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
