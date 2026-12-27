import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Settings2, Smartphone } from 'lucide-react';
import api from '../../api';
import { usePolling } from '../../utils/usePolling';
import { Badge, buttonClass, ErrorNote } from '../monitoring/shared';
import { errorText, formatPhone } from './shared';

function Toggle({ label, note, checked, disabled, onChange }) {
  return (
    <label className="flex items-start gap-3 text-sm cursor-pointer">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-amber-600" />
      <span>
        <span className="font-semibold">{label}</span>
        <span className="block text-xs text-slate-500 dark:text-zinc-400">{note}</span>
      </span>
    </label>
  );
}

const primary = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50';

/** The admin's own WhatsApp number: link it, see its state, choose what AI does. */
export default function WhatsappPanel() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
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
  const save = (changes) => act(() => api.patch('/leads/whatsapp/settings', changes));

  return (
    <section aria-label="WhatsApp" className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <Smartphone size={17} className="text-slate-500 dark:text-zinc-400" />
        <span className="text-sm font-bold">Your WhatsApp</span>
        {connected
          ? <Badge tone="good" icon={CheckCircle2}>Connected</Badge>
          : <Badge tone="warn" icon={AlertTriangle}>{info.status === 'connecting' ? 'Connecting…' : info.status === 'qr' ? 'Scan the code' : 'Not connected'}</Badge>}
        {info.phone && <span className="text-sm text-slate-600 dark:text-zinc-300 tabular-nums">{formatPhone(info.phone)}</span>}
        <div className="ml-auto flex gap-2">
          {info.status === 'off' && <button type="button" disabled={busy} onClick={() => act(() => api.post('/leads/whatsapp/connect'))} className={primary}>Connect</button>}
          <button type="button" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)} className={buttonClass}><Settings2 size={14} /> Settings</button>
        </div>
      </div>

      {(error || info.error || info.alsoInCrm || !info.aiReady) && (
        <div className="px-4 pb-3 space-y-2 text-xs">
          <ErrorNote message={error || info.error} />
          {info.alsoInCrm && (
            <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 px-3 py-2">
              This number is also linked in the CRM of <b>{info.alsoInCrm}</b>. Every message arrives in both places, and if AI Autopilot is on there it answers your leads by itself. Unlink it in the CRM, or use another number here.
            </p>
          )}
          {!info.aiReady && <p className="text-slate-500 dark:text-zinc-400">AI replies are off: add GEMINI_API_KEY on the admin server. You can still write replies yourself.</p>}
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

      {showSettings && (
        <div className="px-4 py-4 border-t border-slate-100 dark:border-zinc-800 space-y-3">
          <Toggle label="AI writes a reply when a lead writes" note="It is only a suggestion. Nothing goes out until you press Send." checked={info.autoDraft} disabled={busy} onChange={(autoDraft) => save({ autoDraft })} />
          <Toggle label="Leave out people saved in my phone" note="Chats with friends, family and other saved contacts are not stored here, unless they filled the form." checked={info.skipSavedContacts} disabled={busy} onChange={(skipSavedContacts) => save({ skipSavedContacts })} />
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
        </div>
      )}
    </section>
  );
}
