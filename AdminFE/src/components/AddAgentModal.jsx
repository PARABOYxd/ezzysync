import React, { useState } from 'react';
import { UserPlus, X, Eye, EyeOff, RotateCcw, CheckCircle2, Copy, Check, MessageSquare } from 'lucide-react';
import api, { CRM_LOGIN_URL } from '../api';
import { generatePassword } from '../utils/password';

const INPUT =
  'w-full px-3 py-2 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500';
const SECONDARY =
  'px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 font-semibold hover:bg-slate-50 dark:hover:bg-zinc-800 transition cursor-pointer';

const FIELDS = [
  { key: 'companyName', label: 'Agency Name', required: true, maxLength: 150 },
  { key: 'name', label: 'Owner / Agent Name', required: true, maxLength: 100 },
  { key: 'email', label: 'Login Email', type: 'email', required: true, maxLength: 254 },
  { key: 'phone', label: 'WhatsApp Number (optional)', type: 'tel', maxLength: 20 },
];

export default function AddAgentModal({ onClose, onCreated }) {
  const [form, setForm] = useState(() => ({
    companyName: '',
    name: '',
    email: '',
    phone: '',
    password: generatePassword(),
    sendEmail: false,
  }));
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [copied, setCopied] = useState(false);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/tenants', form);
      // The server never echoes the password; keep the typed one for sharing.
      setCreated({
        ...data.tenant,
        password: form.password,
        loginUrl: data.loginUrl || CRM_LOGIN_URL,
        emailRequested: data.emailRequested,
        emailSent: data.emailSent,
      });
      onCreated?.();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not create the agent. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const credentialsText = () =>
    `Hello ${created.name},\n\n` +
    `Your EzzySync Travel CRM account for ${created.companyName} is ready.\n\n` +
    `Login: ${created.loginUrl}\n` +
    `Email: ${created.email}\n` +
    `Password: ${created.password}\n\n` +
    'Please change the password after your first login.';

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(credentialsText());
      setError('');
      setCopied(true);
    } catch {
      setError('Could not copy. Please select and copy the details manually.');
    }
  };

  const shareOnWhatsApp = () => {
    const digits = created.phone.replace(/\D/g, '');
    const number = digits.length === 10 ? `91${digits}` : digits;
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(credentialsText())}`, '_blank', 'noopener,noreferrer');
  };

  // No close on backdrop click: the password is shown only once.
  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-agent-title"
        className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl p-5 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between">
          <h3 id="add-agent-title" className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-zinc-100">
            <UserPlus size={17} className="text-amber-500" />
            {created ? 'Agent Created' : 'Add Agent'}
          </h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X size={16} />
          </button>
        </div>

        {error && (
          <p role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}

        {created ? (
          <>
            <p className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 size={16} className="shrink-0" />
              Account is live on a 30-day free trial. Share these details now, the password will not be shown again.
            </p>

            <dl className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
              {[
                ['Agency', created.companyName],
                ['Login', created.loginUrl],
                ['Email', created.email],
                ['Password', created.password],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="font-mono font-semibold text-slate-900 dark:text-zinc-100 break-all text-right">{value}</dd>
                </div>
              ))}
            </dl>

            {created.emailRequested && (
              <p className={created.emailSent ? 'text-emerald-600' : 'text-rose-600'}>
                {created.emailSent
                  ? `Login details emailed to ${created.email}.`
                  : 'Email could not be sent. Please share the details yourself.'}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={copyDetails} className={`${SECONDARY} flex items-center gap-1.5`}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied!' : 'Copy Details'}
              </button>
              {created.phone && (
                <button type="button" onClick={shareOnWhatsApp} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 cursor-pointer">
                  <MessageSquare size={13} />
                  WhatsApp
                </button>
              )}
              <button type="button" onClick={onClose} className={SECONDARY}>Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} autoComplete="off" className="space-y-3">
            {FIELDS.map(({ key, label, type = 'text', required, maxLength }) => (
              <div key={key}>
                <label htmlFor={`agent-${key}`} className="block mb-1 font-semibold text-slate-700 dark:text-zinc-300">{label}</label>
                <input
                  id={`agent-${key}`}
                  type={type}
                  required={required}
                  maxLength={maxLength}
                  value={form[key]}
                  onChange={(e) => set(key, e.target.value)}
                  className={INPUT}
                />
              </div>
            ))}

            <div>
              <label htmlFor="agent-password" className="block mb-1 font-semibold text-slate-700 dark:text-zinc-300">Password</label>
              <div className="flex gap-2">
                <input
                  id="agent-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={form.password}
                  onChange={(e) => set('password', e.target.value)}
                  className={`${INPUT} min-w-0 font-mono`}
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} className={SECONDARY}>
                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                <button type="button" onClick={() => set('password', generatePassword())} aria-label="Generate new password" className={SECONDARY}>
                  <RotateCcw size={14} />
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">8+ characters with uppercase, lowercase, number and symbol.</p>
            </div>

            <label className="flex items-center gap-2 text-slate-700 dark:text-zinc-300 cursor-pointer">
              <input type="checkbox" checked={form.sendEmail} onChange={(e) => set('sendEmail', e.target.checked)} />
              Email the login details to the agent
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} disabled={saving} className={SECONDARY}>Cancel</button>
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold disabled:opacity-50 cursor-pointer">
                {saving ? 'Creating...' : 'Create Agent'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
