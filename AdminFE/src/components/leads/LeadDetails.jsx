import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { formatDateTime, inputClass } from '../monitoring/shared';
import { STATUSES, formatPhone } from './shared';

/** One line that is saved when you leave the box. */
function Field({ label, value, onSave, multiline, placeholder }) {
  const [draft, setDraft] = useState(null); // null: not being edited, show the saved value
  const Input = multiline ? 'textarea' : 'input';
  const finish = async () => {
    if (draft === null) return;
    // On a refusal the typed text stays, so it can be corrected.
    if (draft.trim() === value || await onSave(draft.trim())) setDraft(null);
  };
  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">{label}</span>
      <Input
        value={draft ?? value}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => { if (!multiline && e.key === 'Enter') e.currentTarget.blur(); }}
        {...(multiline && { rows: 4 })}
        className={`${inputClass} w-full`}
      />
    </label>
  );
}

/** Who the lead is, how far along, and private notes. */
export default function LeadDetails({ data, onUpdate }) {
  const { lead, request, account } = data;
  return (
    <div className="space-y-4 p-4">
      <label className="block space-y-1">
        <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">Status</span>
        <select value={lead.status} onChange={(e) => onUpdate({ status: e.target.value })} className={`${inputClass} w-full`}>
          {STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        {lead.status === 'ignored' && <span className="block text-xs text-slate-500 dark:text-zinc-400">New messages from this person are not stored.</span>}
      </label>

      {account && (
        <a href="#agencies" className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          Has an account: {account.name} <ExternalLink size={13} />
        </a>
      )}
      {request && (
        <div className="text-xs space-y-1 text-slate-600 dark:text-zinc-300">
          <div>Filled the form on {formatDateTime(request.createdAt)}</div>
          {request.speciality && <div>Speciality: {request.speciality}</div>}
          {request.status === 'pending' && <a href="#requests" className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">Check in Access requests <ExternalLink size={13} /></a>}
        </div>
      )}

      <Field label="Name" value={lead.name} onSave={(name) => onUpdate({ name })} />
      <Field label="Agency" value={lead.agencyName} onSave={(agencyName) => onUpdate({ agencyName })} />
      <Field label="Phone" value={formatPhone(lead.phone)} placeholder="+91" onSave={(phone) => onUpdate({ phone })} />
      <Field label="City" value={lead.city} onSave={(city) => onUpdate({ city })} />
      {lead.email && <div className="text-xs"><span className="block font-semibold text-slate-500 dark:text-zinc-400">Email</span><span className="break-all">{lead.email}</span></div>}
      <Field label="Notes (only you see these)" value={lead.notes} multiline onSave={(notes) => onUpdate({ notes })} />
    </div>
  );
}
