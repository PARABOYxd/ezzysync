import React, { useState } from 'react';
import { Hourglass, CalendarClock, Inbox, ChevronRight, Plus, Check, Calendar, Loader2 } from 'lucide-react';
import * as leadService from '../../../services/leadService';
import * as bookingService from '../../../services/bookingService';
import * as followUpService from '../../../services/followUpService';
import { whatsappWebService } from '../../../services/whatsappWebService';
import { formatFollowUpTime, localHoursFromNow } from '../../../utils/formatters';
import { useToast } from '../../../hooks/useToast.jsx';
import { dueState, dueLabel, relativeDay, sinceLabel, DUE_STYLES } from './helpers';

const TYPE_ICON = { call: '📞', whatsapp: '💬', email: '✉️', meeting: '📅' };

const QUICK_PRESETS = [
  { key: 'in2hrs', label: 'In 2 hrs', hours: 2, note: 'Follow up in 2 hours' },
  { key: 'tomorrow', label: 'Tomorrow', days: 1, note: 'Follow up on quote & trip plan' },
  { key: '2days', label: '+2 Days', days: 2, note: 'Follow up on itinerary decision' },
  { key: '1week', label: '+1 Week', days: 7, note: 'Re-check travel plan & availability' },
];

function presetIsoDate(preset) {
  if (preset.hours) {
    const { dateYmd, timeHm } = localHoursFromNow(preset.hours);
    const localDt = new Date(`${dateYmd}T${timeHm}:00`);
    return !Number.isNaN(localDt.getTime()) ? localDt.toISOString() : new Date(Date.now() + preset.hours * 3600 * 1000).toISOString();
  }
  const d = new Date();
  d.setDate(d.getDate() + (preset.days || 1));
  d.setHours(11, 0, 0, 0);
  return d.toISOString();
}

/**
 * The three things an agent wants to know before typing a reply: is the
 * customer waiting on me, what did I promise to do next, and how fresh is
 * this lead. Stage and owner are not repeated here - they sit in the chat
 * header.
 */
export default function AtAGlance({ chat, waitingSince, onGoToTab, onChanged }) {
  const toast = useToast();
  const [savingPreset, setSavingPreset] = useState(null);
  const [markingDone, setMarkingDone] = useState(false);
  const [showQuickReschedule, setShowQuickReschedule] = useState(false);

  const due = dueState(chat.lead_next_follow_up_date);
  const dueTimeText = chat.lead_next_follow_up_date ? formatFollowUpTime(chat.lead_next_follow_up_date) : '';
  const hasLead = Boolean(chat.formatted_lead_id);
  const hasBooking = Boolean(chat.formatted_booking_id);
  const canScheduleFollowUp = Boolean(hasLead || hasBooking || chat.id);
  const waitingLong = waitingSince && Date.now() - new Date(waitingSince).getTime() > 60 * 60 * 1000;

  const scheduleQuickFollowUp = async (preset) => {
    if (savingPreset || markingDone) return;
    setSavingPreset(preset.key);
    try {
      const payload = {
        note: preset.note,
        activityType: 'whatsapp',
        nextFollowUpDate: presetIsoDate(preset),
      };
      if (due && chat.next_follow_up_id) {
        await followUpService.rescheduleFollowUp(chat.next_follow_up_id, payload);
      } else if (hasLead) {
        await leadService.addLeadFollowUp(chat.formatted_lead_id, payload);
      } else if (hasBooking) {
        await bookingService.addFollowUp(chat.formatted_booking_id, payload);
      } else if (chat.id) {
        await whatsappWebService.addChatFollowUp(chat.id, payload);
      }
      setShowQuickReschedule(false);
      window.dispatchEvent(new Event('followups:updated'));
      toast.success(due ? `Rescheduled (${preset.label})` : `Follow-up set (${preset.label})`);
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to schedule follow-up');
    } finally {
      setSavingPreset(null);
    }
  };

  const handleMarkDone = async () => {
    if (!chat.next_follow_up_id || markingDone || savingPreset) return;
    setMarkingDone(true);
    try {
      await followUpService.markFollowUpDone(chat.next_follow_up_id, {});
      setShowQuickReschedule(false);
      window.dispatchEvent(new Event('followups:updated'));
      toast.success('Follow-up marked done.');
      onChanged?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Could not mark follow-up done.');
    } finally {
      setMarkingDone(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
      {/* Who owes the next message */}
      <div className={`flex items-center gap-2.5 px-3 py-2.5 ${waitingSince ? (waitingLong ? 'bg-rose-50/70 dark:bg-rose-950/30' : 'bg-amber-50/70 dark:bg-amber-950/30') : ''}`}>
        <Hourglass className={`w-4 h-4 shrink-0 ${waitingSince ? (waitingLong ? 'text-rose-500' : 'text-amber-500') : 'text-slate-300'}`} />
        <p className="text-xs text-slate-700 dark:text-slate-200">
          {waitingSince ? (
            <>
              <span className="font-bold">Customer is waiting</span> for your reply · {sinceLabel(waitingSince)}
            </>
          ) : (
            <span className="text-slate-500">You replied last - ball is in their court.</span>
          )}
        </p>
      </div>

      {/* Scheduled follow-up & 1-tap actions (synced across Lead, Booking, Chat & Follow-ups page) */}
      {canScheduleFollowUp && (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          <div className="flex items-center gap-2 px-3 py-2.5">
            <button
              type="button"
              onClick={() => onGoToTab('tasks')}
              className="min-w-0 flex-1 flex items-center gap-2.5 text-left hover:opacity-80 transition cursor-pointer"
            >
              <CalendarClock className={`w-4 h-4 shrink-0 ${due ? DUE_STYLES[due] : 'text-slate-300'}`} />
              <div className="min-w-0 flex-1">
                {due ? (
                  <>
                    <p className={`text-[11px] font-bold ${DUE_STYLES[due]}`}>
                      Next: {dueLabel(chat.lead_next_follow_up_date)}{dueTimeText ? ` · ${dueTimeText}` : ''}
                    </p>
                    {chat.next_follow_up_note && (
                      <p className="text-xs text-slate-700 dark:text-slate-200 truncate">
                        {TYPE_ICON[chat.next_follow_up_type] || '📌'} {chat.next_follow_up_note}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500 flex items-center gap-1">
                    No follow-up set · <span className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-0.5"><Plus className="w-3 h-3" />Add one</span>
                  </p>
                )}
              </div>
              {!due && <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />}
            </button>

            {due && (
              <div className="flex items-center gap-1 shrink-0">
                {chat.next_follow_up_id && (
                  <button
                    type="button"
                    disabled={markingDone || Boolean(savingPreset)}
                    onClick={handleMarkDone}
                    title="Mark scheduled follow-up as done"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 transition disabled:opacity-50 cursor-pointer"
                  >
                    {markingDone ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                    Done
                  </button>
                )}
                <button
                  type="button"
                  disabled={markingDone || Boolean(savingPreset)}
                  onClick={() => setShowQuickReschedule((v) => !v)}
                  title="Reschedule follow-up"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                    showQuickReschedule
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <Calendar className="w-3 h-3" />
                  Reschedule
                </button>
              </div>
            )}
          </div>

          {(!due || showQuickReschedule) && (
            <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 bg-slate-50/70 dark:bg-slate-800/40">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mr-0.5">
                {due ? 'Move to:' : 'Quick set:'}
              </span>
              {QUICK_PRESETS.map((preset) => {
                const busy = savingPreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    disabled={Boolean(savingPreset) || markingDone}
                    onClick={() => scheduleQuickFollowUp(preset)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition disabled:opacity-50 cursor-pointer"
                  >
                    {busy && <Loader2 className="w-3 h-3 animate-spin" />}
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onGoToTab('tasks')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
              >
                Custom time →
              </button>
            </div>
          )}
        </div>
      )}

      {/* How fresh the lead is */}
      {hasLead && chat.lead_created_at && (
        <div className="flex items-center gap-2.5 px-3 py-2.5">
          <Inbox className="w-4 h-4 shrink-0 text-slate-400" />
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Came via <span className="font-semibold">{chat.lead_source || 'Manual'}</span> · {relativeDay(chat.lead_created_at).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())}
          </p>
        </div>
      )}
    </div>
  );
}
