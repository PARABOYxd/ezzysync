import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, Mail, MessageSquare, QrCode, RotateCcw, Undo2 } from 'lucide-react';
import Input from '../ui/Input.jsx';
import Select from '../ui/Select.jsx';
import Textarea from '../ui/Textarea.jsx';
import Button from '../ui/Button.jsx';
import ImageUploadField from '../ui/ImageUploadField.jsx';
import {
  INVOICE_TEMPLATE_PLACEHOLDERS,
  DEFAULT_INVOICE_EMAIL_SUBJECT,
  DEFAULT_INVOICE_EMAIL_BODY,
  DEFAULT_INVOICE_WHATSAPP_MESSAGE,
  renderSampleInvoiceTemplate,
} from '../../utils/invoiceTemplates.js';

function PlaceholderChipBar({ onInsert, hint }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Click to insert placeholder
        </span>
        {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {INVOICE_TEMPLATE_PLACEHOLDERS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => onInsert(`{{${p.key}}}`)}
            className="px-2 py-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800/80 hover:bg-brand-50 hover:border-brand-300 hover:text-brand-700 text-[11px] font-medium text-slate-600 dark:text-zinc-300 transition-colors"
            title={`Insert {{${p.key}}} (${p.label})`}
          >
            {`{{${p.key}}}`}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function InvoiceTab({
  settings, setSettings, saving, handleSave,
  uploadingQr, setSelectedQrFile,
}) {
  const [activeEmailField, setActiveEmailField] = useState('invoiceEmailBody');
  const [showMessagePreview, setShowMessagePreview] = useState(false);
  const [openShareEditor, setOpenShareEditor] = useState(null); // 'email' | 'whatsapp' | null
  const [undoTemplates, setUndoTemplates] = useState(null);

  const toggleShareEditor = (section) => {
    setOpenShareEditor((prev) => (prev === section ? null : section));
  };

  const emailSubjectRef = useRef(null);
  const emailBodyRef = useRef(null);
  const whatsappMessageRef = useRef(null);

  const fieldRefs = {
    invoiceEmailSubject: emailSubjectRef,
    invoiceEmailBody: emailBodyRef,
    invoiceWhatsappMessage: whatsappMessageRef,
  };

  const insertTokenAtCursor = (fieldKey, token) => {
    const el = fieldRefs[fieldKey]?.current;
    const current = settings[fieldKey] || '';
    if (!el) {
      setSettings({ ...settings, [fieldKey]: `${current}${token}` });
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const nextValue = `${current.slice(0, start)}${token}${current.slice(end)}`;
    setSettings({ ...settings, [fieldKey]: nextValue });
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const snapshotShareTemplates = () => ({
    invoiceEmailSubject: settings.invoiceEmailSubject || '',
    invoiceEmailBody: settings.invoiceEmailBody || '',
    invoiceWhatsappMessage: settings.invoiceWhatsappMessage || '',
  });

  const handleClearShareTemplates = () => {
    const snap = snapshotShareTemplates();
    if (snap.invoiceEmailSubject.trim() || snap.invoiceEmailBody.trim() || snap.invoiceWhatsappMessage.trim()) {
      setUndoTemplates(snap);
    }
    setSettings({
      ...settings,
      invoiceEmailSubject: '',
      invoiceEmailBody: '',
      invoiceWhatsappMessage: '',
    });
  };

  const handleClearEmailTemplate = () => {
    setUndoTemplates(snapshotShareTemplates());
    setSettings({ ...settings, invoiceEmailSubject: '', invoiceEmailBody: '' });
  };

  const handleClearWhatsappTemplate = () => {
    setUndoTemplates(snapshotShareTemplates());
    setSettings({ ...settings, invoiceWhatsappMessage: '' });
  };

  const handleUndoTemplateReset = () => {
    if (!undoTemplates) return;
    setSettings({ ...settings, ...undoTemplates });
    setUndoTemplates(null);
  };

  const emailSubjectValue = settings.invoiceEmailSubject || '';
  const emailBodyValue = settings.invoiceEmailBody || '';
  const whatsappMessageValue = settings.invoiceWhatsappMessage || '';
  const hasCustomEmail = Boolean(emailSubjectValue.trim() || emailBodyValue.trim());
  const hasCustomWhatsapp = Boolean(whatsappMessageValue.trim());
  const handleFormSubmit = (e) => {
    setUndoTemplates(null);
    return handleSave(e);
  };
  return (
    <form onSubmit={handleFormSubmit} className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Controls */}
        <div className="lg:col-span-6 card space-y-6">
          <div>
            <h3 className="font-bold text-slate-800">Dynamic Template controls</h3>
            <p className="text-xs text-slate-400">Style layout options, accent highlights and visibility parameters</p>
          </div>

          <div className="space-y-4">
            {/* Accent Color */}
            <div className="space-y-1.5">
              <label className="label">Brand Accent Color</label>
              <div className="flex gap-3 items-center">
                <input
                  type="color"
                  value={settings.invoiceAccentColor || '#0f766e'}
                  onChange={(e) => setSettings({ ...settings, invoiceAccentColor: e.target.value })}
                  className="w-11 h-11 border border-slate-200 rounded-lg cursor-pointer bg-transparent"
                />
                <Input
                  className="w-28"
                  maxLength={7}
                  inputClassName="uppercase font-mono text-center"
                  value={settings.invoiceAccentColor || '#0f766e'}
                  onChange={(e) => setSettings({ ...settings, invoiceAccentColor: e.target.value })}
                />
              </div>
              <p className="helper-text">HEX color code applied to invoice headers and banners</p>
            </div>

            {/* Layout Selector */}
            <Select
              label="Layout Style"
              hint="Controls layout guidelines and table header frames"
              value={settings.invoiceLayout || 'minimal'}
              onChange={(e) => setSettings({ ...settings, invoiceLayout: e.target.value })}
              options={[
                { value: 'minimal', label: 'Minimalist Clean' },
                { value: 'modern', label: 'Modern Accent Sidebar' },
                { value: 'classic', label: 'Classic Boxed' },
              ]}
            />

            {/* Invoice Title */}
            <Input
              label="Invoice Title Header"
              placeholder="e.g. TAX INVOICE"
              hint="Header name printed at the top-right corner of PDFs"
              value={settings.invoiceTitle || 'INVOICE'}
              onChange={(e) => setSettings({ ...settings, invoiceTitle: e.target.value })}
            />

            {/* Visibility Toggles */}
            <div className="space-y-3 pt-2">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">Field Visibility</label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-100 bg-slate-50/20 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={!!settings.invoiceShowGst}
                    onChange={(e) => setSettings({ ...settings, invoiceShowGst: e.target.checked })}
                    className="rounded text-brand-600 focus:ring-brand-500/20 border-slate-300"
                  />
                  Show GSTIN
                </label>

                <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-100 bg-slate-50/20 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={!!settings.invoiceShowPaymentStatus}
                    onChange={(e) => setSettings({ ...settings, invoiceShowPaymentStatus: e.target.checked })}
                    className="rounded text-brand-600 focus:ring-brand-500/20 border-slate-300"
                  />
                  Show Payment Status
                </label>

                <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-100 bg-emerald-50 text-xs font-medium text-emerald-800">
                  <input
                    type="checkbox"
                    checked={!!settings.autoSendInvoiceEmail}
                    onChange={(e) => setSettings({ ...settings, autoSendInvoiceEmail: e.target.checked })}
                    className="rounded text-emerald-600 focus:ring-emerald-500/20 border-emerald-300"
                  />
                  Auto-send Invoice via Email on new bookings
                </label>

                <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-100 bg-emerald-50 text-xs font-medium text-emerald-800">
                  <input
                    type="checkbox"
                    checked={!!settings.autoSendInvoiceWhatsapp}
                    onChange={(e) => setSettings({ ...settings, autoSendInvoiceWhatsapp: e.target.checked })}
                    className="rounded text-emerald-600 focus:ring-emerald-500/20 border-emerald-300"
                  />
                  Auto-send Invoice via WhatsApp on new bookings
                </label>

                <label className="flex items-start gap-3 cursor-pointer p-2.5 rounded-lg border border-slate-100 bg-amber-50 text-xs font-medium text-amber-900 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={!!settings.autoRemindersEnabled}
                    onChange={(e) => setSettings({ ...settings, autoRemindersEnabled: e.target.checked })}
                    className="mt-0.5 rounded text-amber-600 focus:ring-amber-500/20 border-amber-300"
                  />
                  <span>
                    Automatic trip &amp; payment reminders (8:30 AM daily)
                    <span className="block font-normal text-amber-800/80 mt-0.5">
                      For Booked trips: an alert 3 days and 1 day before departure, and a balance reminder 7 and 2 days before.
                      Sent on WhatsApp and email. On a QR-linked number, automated messages to many customers raise the
                      risk of WhatsApp banning the number.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {/* Custom Terms */}
            <div className="pt-2">
              <Textarea
                label="Invoice Terms & Conditions"
                rows={4}
                placeholder="Describe refund, check-in rules..."
                hint="Detail descriptions printed below payment status checks"
                value={settings.invoiceTerms || ''}
                onChange={(e) => setSettings({ ...settings, invoiceTerms: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Right Live Preview Mockup */}
        <div className="lg:col-span-6 space-y-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 font-semibold px-1">
            <Eye size={14} />
            Live Interactive Invoice Design Preview
          </div>

          {/* Mockup Frame */}
          <div className="relative border border-slate-200 rounded-2xl bg-white p-6 shadow-md text-[10px] text-slate-500 select-none overflow-hidden min-h-[500px]">
            {/* Modern layout color sidebar strip */}
            {settings.invoiceLayout === 'modern' && (
              <div
                className="absolute left-0 top-0 bottom-0 w-3"
                style={{ backgroundColor: settings.invoiceAccentColor || '#0f766e' }}
              />
            )}

            {/* Brand Header */}
            <div className="flex justify-between items-start mb-6 pl-2">
              <div className="flex items-center gap-3">
                {settings.companyLogoUrl && (
                  <img
                    src={settings.companyLogoUrl}
                    alt="Logo"
                    className="w-10 h-10 object-contain rounded border border-slate-100 p-0.5 bg-white"
                    onError={(e) => {
                      e.target.style.display = 'none';
                    }}
                  />
                )}
                <div>
                  <h4
                    className="text-lg font-bold leading-tight"
                    style={{ color: settings.invoiceAccentColor || '#0f766e' }}
                  >
                    {settings.companyName || 'EzzySync Travels'}
                  </h4>
                  <p className="text-[9px] mt-0.5 text-slate-400">{settings.address || '42, MG Road, New Delhi'}</p>
                  {settings.invoiceShowGst && settings.gstNumber && (
                    <p className="text-[8px] text-slate-400 mt-0.5">GSTIN: {settings.gstNumber}</p>
                  )}
                </div>
              </div>
              <div className="text-right">
                <h5 className="text-sm font-extrabold text-slate-800 uppercase tracking-wide">
                  {settings.invoiceTitle || 'INVOICE'}
                </h5>
                <p className="mt-1">Invoice #: JF-9821</p>
                <p>Date: {new Date().toLocaleDateString('en-IN')}</p>
              </div>
            </div>

            {/* Horizontal divider styling */}
            <div
              className="w-full h-px mb-4"
              style={{
                backgroundColor: settings.invoiceLayout === 'classic'
                  ? settings.invoiceAccentColor || '#0f766e'
                  : '#e2e8f0',
                height: settings.invoiceLayout === 'classic' ? '2px' : '1px'
              }}
            />

            {/* Details layout */}
            <div className="grid grid-cols-2 gap-4 mb-6 pl-2">
              <div>
                <span className="font-bold text-slate-800 block mb-1">BILL TO</span>
                <p className="font-semibold text-slate-600">Rishab Jain</p>
                <p>rishab@gmail.com</p>
                <p>+91 98765 43210</p>
              </div>
              <div>
                <span className="font-bold text-slate-800 block mb-1">TRIP DETAILS</span>
                <p className="font-semibold text-slate-600">Himachal Valley Tour</p>
                <p>Departure: 26/08/2026</p>
                <p>Travelers: 4 Members</p>
              </div>
            </div>

            {/* Table details */}
            <div className="mb-4">
              {/* Table Header style */}
              <div
                className={`grid grid-cols-12 px-3 py-1.5 font-bold ${settings.invoiceLayout === 'modern' ? 'bg-slate-100 text-slate-800 rounded' :
                  settings.invoiceLayout === 'classic' ? 'text-white rounded' : 'border-b border-slate-200 text-slate-800'
                  }`}
                style={{
                  backgroundColor: settings.invoiceLayout === 'classic'
                    ? settings.invoiceAccentColor || '#0f766e'
                    : undefined
                }}
              >
                <div className="col-span-8">DESCRIPTION</div>
                <div className="col-span-4 text-right">AMOUNT (INR)</div>
              </div>

              <div className="divide-y divide-slate-100 border-b border-slate-200">
                <div className="grid grid-cols-12 px-3 py-2 text-slate-600">
                  <div className="col-span-8 font-medium">Himachal Luxury Package (4 Travelers)</div>
                  <div className="col-span-4 text-right">₹60,000.00</div>
                </div>
                <div className="grid grid-cols-12 px-3 py-2 text-slate-600">
                  <div className="col-span-8">Amount Paid</div>
                  <div className="col-span-4 text-right">₹20,000.00</div>
                </div>
                <div className="grid grid-cols-12 px-3 py-2 font-bold" style={{ color: settings.invoiceAccentColor || '#0f766e' }}>
                  <div className="col-span-8">Remaining Balance</div>
                  <div className="col-span-4 text-right">₹40,000.00</div>
                </div>
              </div>
            </div>

            {/* Status alert */}
            {settings.invoiceShowPaymentStatus && (
              <div className="mb-6 pl-2">
                <span
                  className="font-bold text-xs uppercase tracking-wider"
                  style={{ color: settings.invoiceAccentColor || '#0f766e' }}
                >
                  Payment Status: PARTIAL
                </span>
              </div>
            )}

            {/* Terms conditions text box */}
            <div className="border-t border-slate-100 pt-3 pl-2">
              <span className="font-bold text-slate-800 block mb-1">TERMS & CONDITIONS</span>
              <p className="text-[8px] text-slate-400 leading-normal max-w-sm">
                {settings.invoiceTerms || 'Standard cancellation policies apply. Carry original photo ID during travel.'}
              </p>
            </div>

            {/* Footer center */}
            <div className="absolute bottom-4 left-6 right-6 text-center text-[8px] text-slate-300">
              {settings.invoiceFooter || 'Thank you for choosing EzzySync!'}
            </div>
          </div>
        </div>
      </div>

      {/* Invoice Share Message Templates (per company) */}
      <div className="card space-y-5 max-w-3xl">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
          <div className="flex items-start gap-2.5">
            <Mail size={18} className="text-brand-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-bold text-slate-800 dark:text-zinc-100">Invoice Share Message Templates</h3>
              <p className="text-xs text-slate-400">
                Customize the message sent alongside the invoice PDF when sharing on Email or WhatsApp. Leave blank to use the default message.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMessagePreview((v) => !v)}
              className="btn-secondary !px-3 !py-1.5 text-xs flex items-center gap-1.5"
            >
              <Eye size={13} />
              {showMessagePreview ? 'Hide Sample' : 'Sample Preview'}
            </button>
            {(hasCustomEmail || hasCustomWhatsapp) && (
              <button
                type="button"
                onClick={handleClearShareTemplates}
                className="btn-secondary !px-3 !py-1.5 text-xs flex items-center gap-1.5"
                title="Clear custom messages and switch back to default fallback templates"
              >
                <RotateCcw size={13} />
                Use Defaults
              </button>
            )}
            {undoTemplates && (
              <button
                type="button"
                onClick={handleUndoTemplateReset}
                className="px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 flex items-center gap-1.5 transition"
              >
                <Undo2 size={13} />
                Cancel Reset
              </button>
            )}
          </div>
        </div>

        {undoTemplates && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
            <span>Custom message cleared (using default fallback). Click <b>Cancel Reset</b> to restore before saving.</span>
            <button
              type="button"
              onClick={handleUndoTemplateReset}
              className="font-bold underline hover:text-amber-700 shrink-0"
            >
              Cancel Reset
            </button>
          </div>
        )}

        {/* Email Template (Collapsible) */}
        <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/40 overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openShareEditor === 'email'}
            onClick={() => toggleShareEditor('email')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleShareEditor('email');
              }
            }}
            className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 p-3.5 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <Mail size={16} className="text-brand-600 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-zinc-200">
                  Email Share Message
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {hasCustomEmail
                    ? `Subject: ${emailSubjectValue || DEFAULT_INVOICE_EMAIL_SUBJECT}`
                    : 'Click to customize Email subject, body & view default fallback'}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${hasCustomEmail ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                {hasCustomEmail ? 'Custom Configured' : 'Using Default Fallback'}
              </span>
              {hasCustomEmail && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearEmailTemplate();
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline px-1"
                >
                  Clear
                </button>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-600 dark:text-zinc-300">
                {openShareEditor === 'email' ? (
                  <>
                    Close <ChevronUp size={13} />
                  </>
                ) : (
                  <>
                    Configure <ChevronDown size={13} />
                  </>
                )}
              </span>
            </div>
          </div>

          {openShareEditor === 'email' && (
            <div className="space-y-3 p-4 pt-2 border-t border-slate-200/70 dark:border-zinc-800">
              <PlaceholderChipBar
                hint={`Inserting into: ${activeEmailField === 'invoiceEmailSubject' ? 'Email Subject' : 'Email Body'}`}
                onInsert={(token) => insertTokenAtCursor(activeEmailField, token)}
              />

              <div className="space-y-1">
                <label className="label">Email Subject</label>
                <input
                  ref={emailSubjectRef}
                  type="text"
                  className="input"
                  placeholder={`Leave blank to use default: ${DEFAULT_INVOICE_EMAIL_SUBJECT}`}
                  value={emailSubjectValue}
                  onFocus={() => setActiveEmailField('invoiceEmailSubject')}
                  onChange={(e) => setSettings({ ...settings, invoiceEmailSubject: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <label className="label">Email Message Body</label>
                <textarea
                  ref={emailBodyRef}
                  rows={5}
                  className="input resize-y"
                  placeholder="Leave blank to send the default Email fallback message shown below..."
                  value={emailBodyValue}
                  onFocus={() => setActiveEmailField('invoiceEmailBody')}
                  onChange={(e) => setSettings({ ...settings, invoiceEmailBody: e.target.value })}
                />
              </div>

              <div className="rounded-lg border border-dashed border-slate-300 dark:border-zinc-700 bg-white/80 dark:bg-zinc-900/60 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Default Email Fallback (sent when fields above are blank)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        invoiceEmailSubject: emailSubjectValue || DEFAULT_INVOICE_EMAIL_SUBJECT,
                        invoiceEmailBody: emailBodyValue || DEFAULT_INVOICE_EMAIL_BODY,
                      })
                    }
                    className="text-[11px] font-semibold text-brand-600 hover:text-brand-700"
                  >
                    Copy Default to Edit
                  </button>
                </div>
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  Subject: <span className="font-mono font-normal">{DEFAULT_INVOICE_EMAIL_SUBJECT}</span>
                </div>
                <pre className="text-[11px] text-slate-500 dark:text-zinc-400 whitespace-pre-wrap font-sans leading-relaxed">
                  {DEFAULT_INVOICE_EMAIL_BODY}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* WhatsApp Template (Collapsible) */}
        <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-emerald-50/30 dark:bg-zinc-900/40 overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openShareEditor === 'whatsapp'}
            onClick={() => toggleShareEditor('whatsapp')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleShareEditor('whatsapp');
              }
            }}
            className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 p-3.5 cursor-pointer hover:bg-emerald-100/40 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <MessageSquare size={16} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-400">
                  WhatsApp Invoice Caption
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                  {hasCustomWhatsapp
                    ? whatsappMessageValue.split('\n')[0]
                    : 'Click to customize WhatsApp caption & view default fallback'}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${hasCustomWhatsapp ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                {hasCustomWhatsapp ? 'Custom Configured' : 'Using Default Fallback'}
              </span>
              {hasCustomWhatsapp && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearWhatsappTemplate();
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline px-1"
                >
                  Clear
                </button>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-600 dark:text-zinc-300">
                {openShareEditor === 'whatsapp' ? (
                  <>
                    Close <ChevronUp size={13} />
                  </>
                ) : (
                  <>
                    Configure <ChevronDown size={13} />
                  </>
                )}
              </span>
            </div>
          </div>

          {openShareEditor === 'whatsapp' && (
            <div className="space-y-3 p-4 pt-2 border-t border-emerald-200/60 dark:border-zinc-800">
              <PlaceholderChipBar
                hint="Supports *bold* & _italic_"
                onInsert={(token) => insertTokenAtCursor('invoiceWhatsappMessage', token)}
              />

              <div className="space-y-1">
                <label className="label">WhatsApp Message</label>
                <textarea
                  ref={whatsappMessageRef}
                  rows={5}
                  className="input resize-y"
                  placeholder="Leave blank to send the default WhatsApp fallback message shown below..."
                  value={whatsappMessageValue}
                  onChange={(e) => setSettings({ ...settings, invoiceWhatsappMessage: e.target.value })}
                />
              </div>

              <div className="rounded-lg border border-dashed border-emerald-300/80 dark:border-zinc-700 bg-white/80 dark:bg-zinc-900/60 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Default WhatsApp Fallback (sent when field above is blank)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        invoiceWhatsappMessage: whatsappMessageValue || DEFAULT_INVOICE_WHATSAPP_MESSAGE,
                      })
                    }
                    className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800"
                  >
                    Copy Default to Edit
                  </button>
                </div>
                <pre className="text-[11px] text-slate-500 dark:text-zinc-400 whitespace-pre-wrap font-sans leading-relaxed">
                  {DEFAULT_INVOICE_WHATSAPP_MESSAGE}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Compact Sample Preview */}
        {showMessagePreview && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Email Sample Preview</div>
              <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100 border-b border-slate-100 dark:border-zinc-800 pb-1.5">
                Subject: {renderSampleInvoiceTemplate(emailSubjectValue.trim() || DEFAULT_INVOICE_EMAIL_SUBJECT, settings.companyName)}
              </div>
              <div className="text-xs text-slate-600 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed">
                {renderSampleInvoiceTemplate(emailBodyValue.trim() || DEFAULT_INVOICE_EMAIL_BODY, settings.companyName)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200/80 dark:border-zinc-700 bg-[#efeae2] dark:bg-zinc-900 p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">WhatsApp Sample Preview</div>
              <div className="rounded-lg bg-[#d9fdd3] dark:bg-emerald-950/60 p-2.5 text-xs text-slate-800 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed shadow-sm">
                {renderSampleInvoiceTemplate(whatsappMessageValue.trim() || DEFAULT_INVOICE_WHATSAPP_MESSAGE, settings.companyName)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Payment Collection Details - configured once here, then reused on
          every invoice PDF instead of an agent typing/attaching it per chat. */}
      <div className="card space-y-5 max-w-3xl">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <QrCode size={18} className="text-brand-600" />
          <div>
            <h3 className="font-bold text-slate-800">Payment Collection Details</h3>
            <p className="text-xs text-slate-400">Shown on every invoice PDF so customers know where to pay</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
          <Input
            label="Account / Payee Name"
            placeholder="e.g. TravelGo Holidays Pvt Ltd"
            hint="Whose name the payment should be made to"
            value={settings.paymentAccountName || ''}
            onChange={(e) => setSettings({ ...settings, paymentAccountName: e.target.value })}
          />
          <Input
            label="UPI ID"
            placeholder="e.g. travelgo@okhdfcbank"
            hint="Printed as text on the invoice"
            value={settings.paymentUpiId || ''}
            onChange={(e) => setSettings({ ...settings, paymentUpiId: e.target.value })}
          />
        </div>

        <ImageUploadField
          label="Payment QR Code (Optional)"
          hint="Scannable UPI QR code, printed on the invoice alongside the UPI ID"
          value={settings.paymentQrUrl}
          uploading={uploadingQr}
          emptyLabel="No QR"
          size="md"
          imageFit="contain"
          buttonLabel="Upload QR Image"
          onFileSelected={(file) => {
            setSelectedQrFile(file);
            if (!file) setSettings({ ...settings, paymentQrUrl: '' });
          }}
        />
      </div>

      <div className="flex justify-end pt-2 max-w-3xl">
        <Button type="submit" disabled={saving} className="w-full sm:w-auto px-8 text-sm">
          {saving ? 'Saving Changes…' : 'Save Customizations'}
        </Button>
      </div>
    </form>
  );
}
