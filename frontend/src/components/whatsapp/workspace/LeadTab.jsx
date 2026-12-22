import React, { useEffect, useState } from 'react';
import { Briefcase, CalendarPlus, Loader2, Pencil, Users, CalendarDays, Target, FileText, MapPin, Trash2, UserX, ArrowRightLeft, Ban, Check } from 'lucide-react';
import * as leadService from '../../../services/leadService';
import { mediaTypeOf, mediaNameOf } from '../../../utils/whatsappMessageFormatters';
import { useAuth } from '../../../hooks/useAuth.jsx';
import { useToast } from '../../../hooks/useToast.jsx';
import LeadQuickControls from './LeadQuickControls.jsx';
import AtAGlance from './AtAGlance.jsx';
import { chatBooking, sectionTitleCls } from './helpers';

function Detail({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-2 text-xs">
      <Icon className="w-3.5 h-3.5 mt-0.5 text-slate-400 shrink-0" />
      <span className="text-slate-500 w-20 shrink-0">{label}</span>
      <span className={`font-medium min-w-0 break-words ${value ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 italic'}`}>
        {value || 'Not set'}
      </span>
    </div>
  );
}

export default function LeadTab({
  chat, users, refreshToken, onChanged, onCreateLead, creatingLead, onCreateBooking, creatingBooking, onConvertToWon, onTransferLead, chatMediaFiles, onViewMedia,
  waitingSince, onGoToTab, onDeleteChat, deletingChat = false, onMarkNotALead, markingNotALead = false,
}) {
  const { user } = useAuth();
  const toast = useToast();
  const leadId = chat.formatted_lead_id;
  const [lead, setLead] = useState(null);
  const [loading, setLoading] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);

  useEffect(() => {
    if (!leadId) { setLead(null); return undefined; }
    let alive = true;
    setLoading(true);
    leadService.getLead(leadId)
      .then((l) => { if (alive) setLead(l); })
      .catch(() => { if (alive) setLead(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // Re-read when the chat's context shows the lead or linked booking changed underneath us.
  }, [
    leadId, refreshToken, chat.lead_stage, chat.lead_assigned_to, chat.lead_interest,
    chat.customer_name, chat.booking_members, chat.booking_departure, chat.booking_trip,
    chat.lead_converted_booking_id,
  ]);

  const { linked: hasLinkedBooking, isOther: hasOtherBooking, code: bookingCode } = chatBooking(chat, lead);

  return (
    <div className="space-y-5">
      <AtAGlance chat={chat} waitingSince={waitingSince} onGoToTab={onGoToTab} onChanged={onChanged} />

      {!leadId ? (
        chat.is_non_lead ? (
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 text-center space-y-2.5">
            <UserX className="w-5 h-5 mx-auto text-slate-400" />
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Not a Lead (B2B / Personal)</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Hidden from Leads &amp; Follow-ups. Auto-lead is paused for this number.</p>
            </div>
            <button
              type="button"
              disabled={creatingLead}
              onClick={onCreateLead}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {creatingLead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Briefcase className="w-3.5 h-3.5" />}
              Add as Lead
            </button>
          </div>
        ) : (
          <div className="p-4 rounded-xl border border-dashed border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 text-center space-y-2.5">
            <Briefcase className="w-6 h-6 mx-auto text-amber-500" />
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">No CRM Lead Linked</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">Rectify this conversation by creating and linking a CRM lead so follow-ups, quotes, and trip stages are tracked.</p>
            </div>
            <button
              type="button"
              disabled={creatingLead}
              onClick={onCreateLead}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {creatingLead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Briefcase className="w-3.5 h-3.5" />}
              Rectify &amp; Add CRM Lead
            </button>
          </div>
        )
      ) : (
        <>
          {/* Status banner verifying lead is added */}
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">CRM Lead Added: {leadId}</span>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-200 font-semibold">{chat.lead_stage || 'New'}</span>
          </div>

          {/* On wide screens stage and owner live in the chat header; this copy
              is only for when the header hides them. */}
          <div className="space-y-2 lg:hidden">
            <h4 className={sectionTitleCls}>Stage &amp; owner</h4>
            <LeadQuickControls chat={chat} users={users} onChanged={onChanged} onCreateLead={onCreateLead} creatingLead={creatingLead} onConvertToWon={onConvertToWon} onTransferLead={onTransferLead} layout="grid" />
          </div>

          {chat.pending_transfer_id && !hasLinkedBooking && !['Won', 'Lost'].includes(chat.lead_stage) && (() => {
            const meLower = String(user?.name || '').trim().toLowerCase();
            const isSender = Boolean(meLower && String(chat.pending_transfer_from_name || '').trim().toLowerCase() === meLower);
            const isAdmin = user?.role !== 'TEAM_MEMBER';
            const handleAccept = async () => {
              setTransferBusy(true);
              try {
                await leadService.acceptLeadTransfer(leadId);
                toast.success('Transfer accepted — lead & chat are now assigned to you!');
                window.dispatchEvent(new CustomEvent('lead-transfers:updated'));
                await onChanged?.();
              } catch (err) {
                toast.error(err?.response?.data?.message || 'Could not accept transfer.');
              } finally {
                setTransferBusy(false);
              }
            };
            const handleCancel = async () => {
              setTransferBusy(true);
              try {
                await leadService.cancelLeadTransfer(leadId);
                toast.success('Transfer request cancelled.');
                window.dispatchEvent(new CustomEvent('lead-transfers:updated'));
                await onChanged?.();
              } catch (err) {
                toast.error(err?.response?.data?.message || 'Could not cancel transfer.');
              } finally {
                setTransferBusy(false);
              }
            };
            return (
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/70 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <ArrowRightLeft size={12} /> Transfer Pending
                  </span>
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    {chat.pending_transfer_from_name || 'Owner'} &rarr; {chat.pending_transfer_to_name || 'Open Pool'}
                  </span>
                </div>
                {chat.pending_transfer_reason && (
                  <p className="text-[11px] text-slate-700 dark:text-slate-300">&ldquo;{chat.pending_transfer_reason}&rdquo;</p>
                )}
                {chat.pending_transfer_declined_by_target && (
                  <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                    Target declined — open in Lead Pool for team pickup.
                  </p>
                )}
                <div className="flex items-center gap-2 pt-0.5">
                  {!isSender && (
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={handleAccept}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {transferBusy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                      Accept
                    </button>
                  )}
                  {(isSender || isAdmin) && (
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={handleCancel}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-rose-600 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <Ban size={11} />
                      Cancel Request
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className={sectionTitleCls}>Lead &amp; Trip Details</h4>
              {lead && (
                <button type="button" onClick={() => onGoToTab?.('details')} className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer">
                  <Pencil className="w-3 h-3" /> Edit / Rectify
                </button>
              )}
            </div>

            {loading && !lead ? (
              <div className="space-y-2 animate-pulse">
                {[0, 1, 2].map((i) => <div key={i} className="h-3 rounded bg-slate-100 dark:bg-slate-800" />)}
              </div>
            ) : (
              <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <Detail icon={Target} label="Customer" value={lead?.customerName || chat.customer_name} />
                <Detail icon={Users} label="Phone" value={lead?.phone || chat.phone} />
                <Detail icon={Target} label="Looking for" value={hasLinkedBooking ? (chat.booking_trip || lead?.interest) : lead?.interest} />
                <Detail
                  icon={Users}
                  label="Travellers"
                  value={
                    hasLinkedBooking && chat.booking_members
                      ? `${chat.booking_members} pax`
                      : (lead?.travelers ? `${lead.travelers} pax` : '')
                  }
                />
                <Detail
                  icon={CalendarDays}
                  label="Travel"
                  value={(() => {
                    const dep = (hasLinkedBooking && chat.booking_departure) ? chat.booking_departure : lead?.departureDate;
                    return dep ? new Date(dep).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
                  })()}
                />
                {hasLinkedBooking && chat.booking_pickup && <Detail icon={MapPin} label="Pickup" value={chat.booking_pickup} />}
                <Detail icon={FileText} label="Notes" value={lead?.notes} />
              </div>
            )}
          </div>

          {!hasLinkedBooking ? (
            <div className="space-y-2">
              <button
                type="button"
                disabled={creatingBooking}
                onClick={onCreateBooking}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                title="Convert this lead into a booking, pre-filled from what's already known"
              >
                {creatingBooking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />}
                Convert to booking
              </button>
              {hasOtherBooking && (
                <button
                  type="button"
                  onClick={() => onGoToTab?.('trip')}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <span className="truncate">
                    Customer&apos;s other booking{bookingCode ? `: ${bookingCode}` : ''}
                    {chat.booking_trip ? ` · ${chat.booking_trip}` : ''}
                  </span>
                  <span className="text-[11px] font-bold underline shrink-0">View Trip</span>
                </button>
              )}
              {onTransferLead && !chat.pending_transfer_id && !['Won', 'Lost'].includes(chat.lead_stage) && (
                <button
                  type="button"
                  onClick={onTransferLead}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/80 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition cursor-pointer"
                  title="Request handover to another team member"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Transfer / Reassign Lead
                </button>
              )}
              {onMarkNotALead && (
                <button
                  type="button"
                  disabled={markingNotALead}
                  onClick={() => onMarkNotALead(chat)}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-300 text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                  title="Remove from Leads & Follow-ups while keeping WhatsApp chat intact"
                >
                  {markingNotALead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserX className="w-3.5 h-3.5" />}
                  Not a Lead (B2B / Personal)
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onGoToTab?.('trip')}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200 text-xs font-semibold hover:bg-teal-100/70 transition cursor-pointer"
            >
              <span className="truncate">
                Booking linked{bookingCode ? `: ${bookingCode}` : ''}
                {chat.booking_trip ? ` · ${chat.booking_trip}` : ''}
              </span>
              <span className="text-[11px] font-bold underline shrink-0">View Trip</span>
            </button>
          )}
        </>
      )}

      {/* Files shared in this chat */}
      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className={sectionTitleCls}>Shared files</h4>
          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">{chatMediaFiles.length}</span>
        </div>
        {chatMediaFiles.length === 0 ? (
          <p className="text-[11px] text-slate-400">Photos, PDFs and vouchers sent in this chat show up here.</p>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1">
            {chatMediaFiles.map((m) => {
              const isImg = m.message_type === 'image' || mediaTypeOf(m).startsWith('image/');
              return (
                <button
                  key={m.id || m.message_id}
                  type="button"
                  onClick={() => onViewMedia(m)}
                  className="relative aspect-square rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:opacity-90 transition-opacity cursor-pointer"
                  title={mediaNameOf(m)}
                >
                  {isImg ? (
                    <img src={m.media_url} alt={mediaNameOf(m)} className="w-full h-full object-cover" loading="lazy" />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-1 text-slate-500">
                      <FileText className="w-5 h-5 mb-0.5 text-rose-500" />
                      <span className="text-[8px] truncate w-full text-center px-0.5 font-medium">{mediaNameOf(m)}</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete conversation from Live Chat */}
      {chat?.id && onDeleteChat && (
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            disabled={deletingChat}
            onClick={() => onDeleteChat(chat)}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 hover:bg-rose-100/80 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
            title="Remove this conversation from CRM Live Chat"
          >
            {deletingChat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            Delete Chat
          </button>
        </div>
      )}
    </div>
  );
}
