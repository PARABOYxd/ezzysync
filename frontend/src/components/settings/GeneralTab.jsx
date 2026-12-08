import React, { useEffect, useState } from 'react';
import { useToast } from '../../hooks/useToast.jsx';
import { connectGoogle, getCachedGmailStatus, getGmailStatus, disconnectGmail } from '../../services/googleService';
import Input from '../ui/Input.jsx';
import Textarea from '../ui/Textarea.jsx';
import Button from '../ui/Button.jsx';
import ImageUploadField from '../ui/ImageUploadField.jsx';
import CustomSectionsEditor from '../quotation/CustomSectionsEditor.jsx';

const FIELDS = [
  { key: 'companyName', label: 'Company Name', placeholder: 'e.g. TravelGo Holidays Pvt Ltd', hint: 'Appears on invoices & emails', required: true },
  { key: 'companyLogoUrl', label: 'Company Logo URL', placeholder: 'e.g. https://cdn.example.com/logo.png', hint: 'Direct link to your logo image' },
  { key: 'emailSenderName', label: 'Email Sender Name', placeholder: 'e.g. TravelGo Support', hint: 'Display name in outgoing emails' },
  { key: 'whatsappNumber', label: 'WhatsApp Number', placeholder: 'e.g. +919876543210', hint: 'Business WhatsApp for customer updates' },
  { key: 'gstNumber', label: 'GST Number', placeholder: 'e.g. 07AAACT1234A1Z5', hint: 'Printed on tax invoices' },
  { key: 'address', label: 'Office Address', placeholder: 'e.g. 42, MG Road, New Delhi - 110001', hint: 'Appears on invoices & letterheads' },
];

export default function GeneralTab({
  settings, setSettings, errors, setErrors, saving, handleSave,
  uploadingLogo, setSelectedLogoFile,
}) {
  const toast = useToast();

  // Gmail linkage is seeded from tenant cache and revalidated against the
  // server on mount and after any change.
  const [gmailStatus, setGmailStatus] = useState(() => getCachedGmailStatus());
  const [gmailBusy, setGmailBusy] = useState(false);

  const refreshGmailStatus = () => {
    getGmailStatus({ forceRefresh: true })
      .then(setGmailStatus)
      .catch(() => {
        if (!getCachedGmailStatus()) setGmailStatus(null);
      });
  };

  useEffect(() => {
    refreshGmailStatus();
  }, []);

  const handleDisconnectGmail = async () => {
    setGmailBusy(true);
    try {
      const res = await disconnectGmail();
      toast.success(res.message || 'Gmail disconnected.');
      refreshGmailStatus();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not disconnect Gmail.');
    } finally {
      setGmailBusy(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="card space-y-6 max-w-3xl">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="font-bold text-slate-800">Company & Contacts Profile</h3>
            <p className="text-xs text-slate-400">Basic organizational settings and details</p>
          </div>
          {/* Gmail state, not just a connect button. Until this showed the
              linked address, a tenant had no way to tell whether they were
              connected at all - the button read "Connect Gmail" either
              way - or which of their accounts we were sending as. */}
          {gmailStatus?.connected ? (
            <div className="flex flex-col items-end gap-1">
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                Sending invoices from{' '}
                <span className="font-semibold text-slate-700 dark:text-zinc-200">{gmailStatus.googleEmail}</span>
              </span>
              <button
                type="button"
                onClick={handleDisconnectGmail}
                disabled={gmailBusy}
                className="text-xs font-semibold text-rose-600 hover:text-rose-700 disabled:opacity-50 transition cursor-pointer"
              >
                {gmailBusy ? 'Disconnecting...' : 'Disconnect Gmail'}
              </button>
            </div>
          ) : (
            <Button type="button" onClick={connectGoogle} className="text-sm px-4">
              Connect Gmail
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
          {FIELDS.map(({ key, label, placeholder, hint, required }) => {
            if (key === 'companyLogoUrl') {
              return (
                <div key={key} className="sm:col-span-2">
                  <ImageUploadField
                    label={label}
                    required={required}
                    hint={hint}
                    value={settings.companyLogoUrl}
                    uploading={uploadingLogo}
                    emptyLabel="No Logo"
                    size="sm"
                    imageFit="contain"
                    onFileSelected={(file) => {
                      setSelectedLogoFile(file);
                      if (!file) setSettings({ ...settings, companyLogoUrl: '' });
                    }}
                  />
                </div>
              );
            }
            return (
              <Input
                key={key}
                label={label}
                required={required}
                error={errors[key]}
                hint={hint}
                placeholder={placeholder}
                value={settings[key] || ''}
                onChange={(e) => {
                  let val = e.target.value;
                  if (key === 'whatsappNumber') {
                    val = val.replace(/[^0-9+\-\s()]/g, '');
                  } else if (key === 'gstNumber') {
                    val = val.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
                  }
                  setSettings({ ...settings, [key]: val });
                  if (errors[key]) setErrors({ ...errors, [key]: '' });
                }}
              />
            );
          })}
        </div>

        <Textarea
          label="Invoice Footer Message"
          rows={2}
          placeholder="e.g. Thank you for travelling with us! Terms & Conditions apply."
          hint="Custom note printed at the bottom center of the invoice"
          value={settings.invoiceFooter || ''}
          onChange={(e) => setSettings({ ...settings, invoiceFooter: e.target.value })}
        />
      </div>

      {/* Default Itinerary Policies Template (1-Time Setup) */}
      <div className="card space-y-4 max-w-3xl">
        <CustomSectionsEditor
          bordered={false}
          heading="Default Itinerary Policies Template (1-Time Setup)"
          subheading="Save common Cancellation Policy, Payment / Bank / UPI Details, or Terms once — load in 1 click or auto-attach on every new itinerary."
          sections={Array.isArray(settings.defaultItineraryPolicies) ? settings.defaultItineraryPolicies : []}
          onChange={(sections) => setSettings({ ...settings, defaultItineraryPolicies: sections })}
        />

        <label className="flex items-center gap-2.5 pt-2 border-t border-slate-100 text-xs text-slate-700 font-medium cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(settings.autoAttachDefaultPolicies)}
            onChange={(e) => setSettings({ ...settings, autoAttachDefaultPolicies: e.target.checked })}
            className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          <span>Auto-attach these default policies whenever I create a new itinerary</span>
        </label>

        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saving} className="w-full sm:w-auto px-8 text-sm">
            {saving ? 'Saving Changes…' : 'Save Customizations'}
          </Button>
        </div>
      </div>
    </form>
  );
}
