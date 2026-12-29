import React, { useEffect, useState } from 'react';
import api from '../../api';
import { goTo } from '../../utils/useRoute';
import { buttonClass, ErrorNote, formatDateTime, Loading } from '../monitoring/shared';
import { errorText } from './shared';

/** Emails that were taken for "not a lead", so a wrong choice can be put right. */
export default function SkippedEmails({ onKept }) {
  const [emails, setEmails] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let open = true;
    api.get('/leads/skipped').then((res) => open && setEmails(res.data.emails)).catch((err) => open && setError(errorText(err)));
    return () => { open = false; };
  }, []);

  const keep = async (id) => {
    setBusy(id);
    setError('');
    try {
      const { data } = await api.post(`/leads/skipped/${id}/keep`);
      setEmails((all) => all.filter((e) => e.id !== id));
      onKept();
      goTo(`leads/${data.leadId}`);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy('');
  };

  return (
    <div className="border-t border-slate-100 dark:border-zinc-800 px-4 py-3 space-y-2">
      <p className="text-xs text-slate-500 dark:text-zinc-400">Newsletters, automatic mail and offers from the last 30 days. If one is a real lead, move it to your leads.</p>
      <ErrorNote message={error} />
      {!emails && !error && <Loading />}
      {emails?.length === 0 && <p className="text-sm py-2">No skipped emails.</p>}
      <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800">
        {emails?.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-xs">
            <div className="min-w-0 flex-1 basis-60">
              <div className="truncate"><b>{e.name || e.from}</b> <span className="text-slate-500 dark:text-zinc-400">{e.name && e.from}</span></div>
              <div className="truncate">{e.subject || '(no subject)'}</div>
              <div className="text-slate-500 dark:text-zinc-400">{e.reason} · {formatDateTime(e.at)}</div>
            </div>
            <button type="button" disabled={Boolean(busy)} onClick={() => keep(e.id)} className={buttonClass}>{busy === e.id ? 'Moving…' : 'This is a lead'}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
