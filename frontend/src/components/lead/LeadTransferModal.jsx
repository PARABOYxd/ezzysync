import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Loader2, User } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import * as leadService from '../../services/leadService';
import { useToast } from '../../hooks/useToast.jsx';

const QUICK_REASONS = [
  'Going on leave / off duty',
  'Busy with other bookings — please follow up',
  'Customer needs assistance from another agent',
];

export default function LeadTransferModal({ open, onClose, lead, onTransferred }) {
  const toast = useToast();
  const [candidates, setCandidates] = useState([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [toUserId, setToUserId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const leadId = lead?.leadId || lead?.formatted_lead_id || '';
  const customerName = lead?.customerName || lead?.lead_name || lead?.customer_name || 'Lead';
  const phone = lead?.phone || lead?.lead_phone || '';
  const interest = lead?.interest || lead?.lead_interest || '';
  const currentOwner = String(lead?.assignedTo || lead?.lead_assigned_to || lead?.assigned_to || '').trim();

  useEffect(() => {
    if (!open) return;
    setToUserId('');
    setReason('');
    setLoadingCandidates(true);
    leadService
      .getTransferCandidates()
      .then((list) => setCandidates(Array.isArray(list) ? list : []))
      .catch(() => setCandidates([]))
      .finally(() => setLoadingCandidates(false));
  }, [open, leadId]);

  const selectableMembers = candidates.filter(
    (c) => String(c.name || '').trim().toLowerCase() !== currentOwner.toLowerCase()
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!leadId || submitting) return;
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      toast.error('Please add a brief reason for handover (at least 3 characters).');
      return;
    }

    const selectedMember = selectableMembers.find((c) => String(c.id) === String(toUserId));
    setSubmitting(true);
    try {
      const res = await leadService.requestLeadTransfer(leadId, {
        toUserId: selectedMember ? selectedMember.id : null,
        toUserName: selectedMember ? selectedMember.name : '',
        reason: cleanReason,
      });
      toast.success(
        selectedMember
          ? `Transfer requested for ${selectedMember.name} in Lead Pool.`
          : 'Transfer posted to Lead Pool for any active teammate.'
      );
      window.dispatchEvent(new CustomEvent('lead-transfers:updated'));
      onTransferred?.(res);
      onClose?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not request transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Transfer / Reassign Lead" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Lead preview card */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200/80 dark:border-zinc-700 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-sm text-slate-800 dark:text-zinc-100 truncate">{customerName}</span>
            {leadId && <span className="text-[11px] font-mono text-slate-400 shrink-0">{leadId}</span>}
          </div>
          {(interest || phone) && (
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {[phone, interest].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 pt-0.5">
            <User size={12} className="text-slate-400 shrink-0" />
            <span>
              Current owner: <strong className="text-slate-700 dark:text-zinc-200">{currentOwner || 'Unassigned'}</strong>
            </span>
          </div>
        </div>

        {/* Target member picker */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
            Transfer To
          </label>
          <select
            value={toUserId}
            onChange={(e) => setToUserId(e.target.value)}
            disabled={loadingCandidates || submitting}
            className="input w-full text-base sm:text-sm bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700"
          >
            <option value="">Open to any team member (Lead Pool)</option>
            {selectableMembers.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
            Shown to the whole team in Lead Pool. Lead stays with <strong>{currentOwner || 'current owner'}</strong> until someone accepts.
          </p>
        </div>

        {/* Reason / Handover Note */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
            Reason / Handover Note <span className="text-rose-500">*</span>
          </label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {QUICK_REASONS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className="px-2 py-1 rounded-full text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 transition cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            maxLength={500}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Share context so the next teammate can pick up seamlessly…"
            className="input w-full !h-auto py-2 text-base sm:text-sm bg-white dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 resize-y"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn-secondary px-4 h-9 text-xs sm:text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || reason.trim().length < 3}
            className="btn-primary px-4 h-9 text-xs sm:text-sm gap-1.5 disabled:opacity-50"
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <ArrowRightLeft size={14} />}
            <span>Send Transfer Request</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
