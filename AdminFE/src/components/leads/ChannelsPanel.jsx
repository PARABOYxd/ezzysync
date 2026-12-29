import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mail, Settings2, Smartphone, Zap } from 'lucide-react';
import api from '../../api';
import { usePolling } from '../../utils/usePolling';
import { Badge, buttonClass, ErrorNote } from '../monitoring/shared';
import SkippedEmails from './SkippedEmails';
import { errorText, formatPhone } from './shared';

function Toggle({ label, note, checked, disabled, onChange }) {
  return (
    <label className="flex items-start gap-3 text-sm cursor-pointer">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-amber-600" />
      <span>
        <span className="font-semibold">{label}</span>
        <span className="block text-xs text-slate-500 dark:text-zinc-400">{note}</span>
      </span>
    </label>
  );
}

const primary = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50';
const AUTO = [
  ['autoWhatsapp', 'WhatsApp messages', 'Somebody writes on WhatsApp: AI answers there.'],
  ['autoEmail', 'Emails', 'Somebody writes to your Gmail: AI answers in the same conversation.'],
  ['autoForm', 'New website forms', 'Somebody fills the website form: AI sends them a first email.'],
];

/** Where leads come from (WhatsApp, Gmail), and what AI may do by itself. */
export default function ChannelsPanel({ onChanged }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(''); // '' | 'settings' | 'skipped'
  const [confirming, setConfirming] = useState(false);
  const latest = useRef(0);

  // An older answer that arrives after a newer action is dropped.
  const run = async (request) => {
    const id = (latest.current += 1);
    try {
      const { data } = await request();
      if (id !== latest.current) return;
      setInfo(data);
      setError('');
    } catch (err) {
      if (id === latest.current) setError(errorText(err));
    }
  };
  const act = async (request) => {
    setBusy(true);
    await run(request);
    setBusy(false);
  };
  const waiting = info?.status === 'connecting' || info?.status === 'qr';
  usePolling(() => { if (!busy) run(() => api.get('/leads/whatsapp')); }, waiting ? 2000 : 15000);

  if (!info) return <ErrorNote message={error} />;
  const connected = info.status === 'connected';
  const { email } = info;
  const save = (changes) => act(() => api.patch('/leads/whatsapp/settings', changes));
  const autoOn = AUTO.filter(([field]) => info[field]).map(([, label]) => label);
  const toggle = (name) => setOpen(open === name ? '' : name);

  return (
    <section aria-label="Channels" className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Smartphone size={16} className="text-slate-500 dark:text-zinc-400" />
          <span className="font-bold">WhatsApp</span>
          {connected
            ? <Badge tone="good" icon={CheckCircle2}>Connected</Badge>
            : <Badge tone="warn" icon={AlertTriangle}>{info.status === 'connecting' ? 'Connecting…' : info.status === 'qr' ? 'Scan the code' : 'Not connected'}</Badge>}
          {info.phone && <span className="text-slate-600 dark:text-zinc-300 tabular-nums">{formatPhone(info.phone)}</span>}
          {info.status === 'off' && <button type="button" disabled={busy} onClick={() => act(() => api.post('/leads/whatsapp/connect'))} className={primary}>Connect</button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Mail size={16} className="text-slate-500 dark:text-zinc-400" />
          <span className="font-bold">Gmail</span>
          {email.status === 'connected' && <Badge tone="good" icon={CheckCircle2}>Connected</Badge>}
          {email.status === 'connecting' && <Badge tone="warn">Connecting…</Badge>}
          {email.status === 'error' && <Badge tone="bad" icon={AlertTriangle}>Not working</Badge>}
          {email.status === 'not_set' && <Badge>Not set up</Badge>}
          <span className="truncate text-slate-600 dark:text-zinc-300">{email.user}</span>
        </div>
        <div className="flex items-center gap-2">
          <Zap size={16} className="text-slate-500 dark:text-zinc-400" />
          <span className="font-bold">Auto reply</span>
          {autoOn.length ? <Badge tone="good" icon={CheckCircle2}>{autoOn.length === AUTO.length ? 'On' : `On for ${autoOn.length} of ${AUTO.length}`}</Badge> : <Badge>Off</Badge>}
        </div>
        <div className="ml-auto flex gap-2">
          {email.status !== 'not_set' && <button type="button" aria-expanded={open === 'skipped'} onClick={() => toggle('skipped')} className={buttonClass}>Skipped emails</button>}
          <button type="button" aria-expanded={open === 'settings'} onClick={() => toggle('settings')} className={buttonClass}><Settings2 size={14} /> Settings</button>
        </div>
      </div>

      {(error || info.error || email.error || info.alsoInCrm || !info.aiReady || email.status === 'not_set') && (
        <div className="px-4 pb-3 space-y-2 text-xs">
          <ErrorNote message={error || info.error} />
          <ErrorNote message={email.error} />
          {info.alsoInCrm && (
            <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 px-3 py-2">
              This number is also linked in the CRM of <b>{info.alsoInCrm}</b>. Every message arrives in both places, and if AI Autopilot is on there it answers your leads by itself. Unlink it in the CRM, or use another number here.
            </p>
          )}
          {!info.aiReady && <p className="text-slate-500 dark:text-zinc-400">AI replies are off: add GEMINI_API_KEY on the admin server. You can still write replies yourself.</p>}
          {email.status === 'not_set' && <p className="text-slate-500 dark:text-zinc-400">To get leads from email, add GMAIL_USER and GMAIL_APP_PASSWORD on the admin server.</p>}
        </div>
      )}

      {info.status === 'qr' && info.qr && (
        <div className="flex flex-col sm:flex-row items-center gap-5 px-4 pb-4">
          <img src={info.qr} alt="WhatsApp QR code" className="w-56 h-56 rounded-xl border border-slate-200 bg-white" />
          <ol className="list-decimal pl-5 space-y-1.5 text-sm text-slate-700 dark:text-zinc-300">
            <li>Open WhatsApp on the phone with your sales number.</li>
            <li>Go to Settings, then Linked devices.</li>
            <li>Tap Link a device and scan this code.</li>
          </ol>
        </div>
      )}

      {open === 'skipped' && <SkippedEmails onKept={onChanged} />}

      {open === 'settings' && (
        <div className="px-4 py-4 border-t border-slate-100 dark:border-zinc-800 grid md:grid-cols-2 gap-x-8 gap-y-5">
          <fieldset className="space-y-3">
            <legend className="text-sm font-bold mb-2">AI sends the reply by itself for</legend>
            {AUTO.map(([field, label, note]) => (
              <Toggle key={field} label={label} note={note} checked={info[field]} disabled={busy || !info.aiReady || (field !== 'autoWhatsapp' && email.status === 'not_set')} onChange={(on) => save({ [field]: on })} />
            ))}
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Only messages that come after you switch it on. Discounts, complaints and anything AI is not sure about always wait for you, and you get an email about them.
            </p>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-bold mb-2">Other settings</legend>
            <Toggle label="AI writes a reply for every lead" note="Without auto reply it is only a suggestion: it goes out when you press Send. Switching this off also switches auto reply off." checked={info.autoDraft} disabled={busy} onChange={(autoDraft) => save({ autoDraft })} />
            <Toggle label="Leave out people saved in my phone" note="WhatsApp chats with friends, family and other saved contacts are not stored here, unless they filled the form." checked={info.skipSavedContacts} disabled={busy} onChange={(skipSavedContacts) => save({ skipSavedContacts })} />
            {info.status !== 'off' && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {confirming ? (
                  <>
                    <span>Unlink this number? Your leads and chats stay.</span>
                    <button type="button" disabled={busy} onClick={async () => { await act(() => api.post('/leads/whatsapp/disconnect')); setConfirming(false); }} className={`${buttonClass} !text-rose-700 dark:!text-rose-300`}>Yes, unlink</button>
                    <button type="button" onClick={() => setConfirming(false)} className={buttonClass}>Cancel</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirming(true)} className={buttonClass}>{connected ? 'Unlink this number' : 'Stop connecting'}</button>
                )}
              </div>
            )}
          </fieldset>
        </div>
      )}
    </section>
  );
}
