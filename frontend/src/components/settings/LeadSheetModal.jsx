import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Loader2, Search, Table as TableIcon } from 'lucide-react';
import * as leadSheetService from '../../services/leadSheetService';
import Modal from '../common/Modal.jsx';

const MAPPING_FIELDS = [
  { key: 'phone', label: 'Phone Number *', required: true },
  { key: 'customerName', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'interest', label: 'Destination / Interested Trip' },
  { key: 'departureDate', label: 'Travel Date' },
  { key: 'travelers', label: 'Number of Travellers' },
  { key: 'budget', label: 'Budget' },
  { key: 'source', label: 'Lead Source' },
  { key: 'stage', label: 'Lead Status' },
  { key: 'notes', label: 'Notes' },
];

const emptyForm = (options) => ({
  name: '',
  spreadsheetTitle: '',
  sheetUrl: '',
  gid: '0',
  sheetTabName: '',
  tripMode: 'fixed',
  tripName: '',
  tripColumn: '',
  assignMode: 'round_robin',
  assignedTo: options.team?.[0] || '',
  defaultStage: 'New',
  sourceLabel: options.defaultSource || 'Google Sheets',
  duplicateAction: 'skip',
  autoSync: true,
  syncIntervalMinutes: 10,
  skipExisting: false,
});

const formFromSheet = (sheet) => ({
  name: sheet.name,
  spreadsheetTitle: sheet.spreadsheetTitle || '',
  sheetUrl: sheet.url,
  gid: sheet.gid || '0',
  sheetTabName: sheet.sheetTabName || '',
  tripMode: sheet.tripMode,
  tripName: sheet.tripName,
  tripColumn: sheet.tripColumn,
  assignMode: sheet.assignMode,
  assignedTo: sheet.assignedTo,
  defaultStage: sheet.defaultStage,
  sourceLabel: sheet.sourceLabel || 'Google Sheets',
  duplicateAction: sheet.duplicateAction || 'skip',
  autoSync: sheet.autoSync !== false,
  syncIntervalMinutes: Number(sheet.syncIntervalMinutes || 10),
  skipExisting: false,
});

/**
 * Guided modal to connect or edit a private Google Sheet:
 * 1. Paste private sheet URL -> inspect worksheets
 * 2. Pick worksheet tab -> preview headers & sample rows
 * 3. Map columns (auto-matched + manual) & custom fields
 * 4. Configure duplicate handling, auto-sync interval, and import
 */
export default function LeadSheetModal({ sheet, options, onClose, onSaved }) {
  const editing = Boolean(sheet);
  const [form, setForm] = useState(() => (editing ? formFromSheet(sheet) : emptyForm(options)));
  const [chosen, setChosen] = useState(() => (editing ? { ...sheet.columnMapping } : {}));
  const [customColumns, setCustomColumns] = useState(() => (editing ? (sheet.customFieldColumns || []) : []));

  const [worksheets, setWorksheets] = useState([]);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState('');

  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const loadWorksheetPreview = async (sheetUrl, gid, tabName) => {
    setLoadingPreview(true);
    setPreviewError('');
    try {
      const data = await leadSheetService.previewLeadSheet({ sheetUrl, gid, tabName });
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setPreviewError(err.response?.data?.message || 'Could not preview this worksheet.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleInspect = async (url = form.sheetUrl, preferredGid = form.gid, preferredTab = form.sheetTabName) => {
    setInspecting(true);
    setInspectError('');
    setPreviewError('');
    try {
      const meta = await leadSheetService.inspectLeadSheet(url);
      setWorksheets(meta.worksheets || []);

      const selectedTab =
        meta.worksheets.find((w) => String(w.gid) === String(preferredGid)) ||
        meta.worksheets.find((w) => w.title === preferredTab) ||
        meta.worksheets[0];

      setForm((f) => ({
        ...f,
        spreadsheetTitle: meta.title || '',
        name: f.name.trim() ? f.name : (meta.title || ''),
        gid: selectedTab ? selectedTab.gid : meta.defaultGid,
        sheetTabName: selectedTab ? selectedTab.title : meta.defaultTabName,
      }));

      if (selectedTab) {
        await loadWorksheetPreview(url, selectedTab.gid, selectedTab.title);
      }
    } catch (err) {
      setWorksheets([]);
      setPreview(null);
      setInspectError(err.response?.data?.message || 'Could not inspect this Google Sheet.');
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    if (editing) {
      handleInspect(sheet.url, sheet.gid, sheet.sheetTabName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleWorksheetChange = async (e) => {
    const gid = e.target.value;
    const tab = worksheets.find((w) => String(w.gid) === String(gid));
    if (!tab) return;
    setForm((f) => ({ ...f, gid: tab.gid, sheetTabName: tab.title }));
    if (!editing) {
      setChosen({});
      setCustomColumns([]);
    }
    await loadWorksheetPreview(form.sheetUrl, tab.gid, tab.title);
  };

  const columns = preview?.columns || [];
  const shownFor = (field) => chosen[field] ?? preview?.mapping?.[field] ?? '';
  const mappedHeaders = new Set(MAPPING_FIELDS.map((f) => shownFor(f.key)).filter(Boolean));
  const unmappedColumns = columns.filter((c) => !mappedHeaders.has(c));

  const toggleCustomCol = (col) => {
    setCustomColumns((prev) => (prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (preview && !shownFor('phone')) {
      setError('Map the Phone Number column before saving.');
      return;
    }

    setSaving(true);
    try {
      const effectiveMapping = {};
      for (const f of MAPPING_FIELDS) {
        const val = shownFor(f.key);
        if (val) effectiveMapping[f.key] = val;
      }

      const payload = {
        ...form,
        syncIntervalMinutes: Number(form.syncIntervalMinutes || 10),
        columnMapping: effectiveMapping,
        customFieldColumns: customColumns.filter((c) => columns.length === 0 || columns.includes(c)),
        importNow: !editing && !form.skipExisting,
      };

      if (editing) {
        const saved = await leadSheetService.updateLeadSheet(sheet.id, payload);
        onSaved(saved, false, null);
      } else {
        const res = await leadSheetService.createLeadSheet(payload);
        onSaved(res.sheet, true, res.result || null);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the sheet.');
    } finally {
      setSaving(false);
    }
  };

  const canSave = form.name.trim() && form.sheetUrl.trim() && (!preview || Boolean(shownFor('phone')));

  return (
    <Modal open onClose={onClose} title={editing ? 'Edit Google Sheet' : 'Connect Private Google Sheet'} size="xl">
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Step 2: Paste Private Sheet URL */}
        <div className="space-y-2">
          <label className="label" htmlFor="sheet-url">1. Private Google Sheet URL</label>
          <div className="flex gap-2">
            <input
              id="sheet-url"
              className="input flex-1 min-w-0"
              value={form.sheetUrl}
              onChange={(e) => {
                set('sheetUrl')(e);
                setWorksheets([]);
                setPreview(null);
                setInspectError('');
              }}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              inputMode="url"
              autoFocus={!editing}
            />
            <button
              type="button"
              className="btn-secondary gap-1.5 shrink-0"
              onClick={() => handleInspect()}
              disabled={inspecting || !form.sheetUrl.trim()}
            >
              {inspecting ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              {inspecting ? 'Loading…' : 'Load Worksheets'}
            </button>
          </div>
          <p className="text-xs text-slate-400">
            No public sharing needed. Make sure the Google account you connected has at least Viewer access to this file.
          </p>
          {inspectError && <p role="alert" className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg p-2.5">{inspectError}</p>}
        </div>

        {/* Step 3: Select Worksheet + Integration Name */}
        {(worksheets.length > 0 || editing) && (
          <div className="grid sm:grid-cols-2 gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-800/40 border border-slate-100 dark:border-zinc-800">
            <div>
              <label className="label" htmlFor="sheet-tab">2. Select Worksheet Tab</label>
              {worksheets.length > 0 ? (
                <select id="sheet-tab" className="input" value={form.gid} onChange={handleWorksheetChange} disabled={loadingPreview}>
                  {worksheets.map((w) => (
                    <option key={w.gid} value={w.gid}>
                      {w.title} ({w.rowCount} rows)
                    </option>
                  ))}
                </select>
              ) : (
                <input id="sheet-tab" className="input" value={form.sheetTabName || 'Default tab'} readOnly />
              )}
              {form.spreadsheetTitle && (
                <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                  <FileSpreadsheet size={11} /> {form.spreadsheetTitle}
                </p>
              )}
            </div>

            <div>
              <label className="label" htmlFor="sheet-name">Integration Name</label>
              <input
                id="sheet-name"
                className="input"
                value={form.name}
                onChange={set('name')}
                maxLength={120}
                placeholder="e.g. Kedarnath Leads 2026"
              />
            </div>
          </div>
        )}

        {/* Step 4: Preview Data */}
        {loadingPreview && (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-3">
            <Loader2 size={14} className="animate-spin" /> Reading worksheet headers and sample rows…
          </div>
        )}
        {previewError && (
          <p role="alert" className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg p-2.5">
            {previewError}
          </p>
        )}

        {preview && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-zinc-800/60 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5">
                  <TableIcon size={13} /> 3. Data Preview ({preview.totalRows} data row{preview.totalRows === 1 ? '' : 's'})
                </span>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1 font-medium">
                  <CheckCircle2 size={12} /> Showing first {preview.sample.length} row{preview.sample.length === 1 ? '' : 's'}
                </span>
              </div>
              {preview.sample.length === 0 ? (
                <p className="p-3 text-xs text-amber-600">Header row found, but there are no data rows yet. You can still save and sync automatically when rows arrive.</p>
              ) : (
                <div className="overflow-x-auto max-h-48">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50/70 dark:bg-zinc-900/50 border-b border-slate-100 dark:border-zinc-800 text-left">
                        {columns.map((col, idx) => (
                          <th key={`${col}-${idx}`} className="px-3 py-2 font-semibold text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {preview.sample.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {columns.map((_, cIdx) => (
                            <td key={cIdx} className="px-3 py-1.5 text-slate-600 dark:text-zinc-300 whitespace-nowrap max-w-[200px] truncate">
                              {row[cIdx] || <span className="text-slate-300">—</span>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Step 5: Dynamic Column Mapping */}
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/30 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-bold text-slate-700 dark:text-zinc-200">
                  4. Map Sheet Columns to CRM Lead Fields
                </p>
                <span className="text-[11px] text-slate-400">Auto-matched by header name — adjust any dropdown if needed</span>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {MAPPING_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label className="label text-[11px]" htmlFor={`map-${field.key}`}>
                      {field.label}
                    </label>
                    <select
                      id={`map-${field.key}`}
                      className="input text-xs"
                      value={shownFor(field.key)}
                      onChange={(e) => setChosen((c) => ({ ...c, [field.key]: e.target.value }))}
                    >
                      <option value="">{field.required ? 'Select column (required)' : 'Skip / Not mapped'}</option>
                      {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                ))}
              </div>

              {!shownFor('phone') && (
                <p role="alert" className="text-xs text-red-600 font-medium">
                  Phone Number column is required for lead creation.
                </p>
              )}

              {unmappedColumns.length > 0 && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-700/70 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                    Custom Fields (optional — click columns to save as structured custom fields; remaining columns go into Notes)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {unmappedColumns.map((col) => {
                      const active = customColumns.includes(col);
                      return (
                        <button
                          key={col}
                          type="button"
                          onClick={() => toggleCustomCol(col)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                            active
                              ? 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 border-brand-300 dark:border-brand-700'
                              : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-slate-300'
                          }`}
                        >
                          {active ? `✓ ${col}` : `+ ${col}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 6: Duplicate Handling, Sync Schedule & Lead Defaults */}
        <div className="space-y-4 pt-1 border-t border-slate-100 dark:border-zinc-800">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="dup-action">Duplicate Phone Handling</label>
              <select id="dup-action" className="input" value={form.duplicateAction} onChange={set('duplicateAction')}>
                <option value="skip">Skip duplicate leads (keep existing CRM record)</option>
                <option value="update">Update existing CRM lead with new sheet details</option>
              </select>
            </div>

            <div>
              <label className="label" htmlFor="sync-interval">Background Auto-Sync</label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoSync}
                    onChange={(e) => setForm((f) => ({ ...f, autoSync: e.target.checked }))}
                  />
                  Auto-sync
                </label>
                <select
                  id="sync-interval"
                  className="input flex-1"
                  disabled={!form.autoSync}
                  value={form.syncIntervalMinutes}
                  onChange={set('syncIntervalMinutes')}
                >
                  {(options.syncIntervals || [5, 10, 15, 30, 60]).map((mins) => (
                    <option key={mins} value={mins}>Every {mins} minutes</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <fieldset className="space-y-2.5">
            <legend className="label">Default Trip / Package (used if Trip column is empty or unmapped)</legend>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" name="tripMode" checked={form.tripMode === 'fixed'} onChange={() => setForm((f) => ({ ...f, tripMode: 'fixed' }))} />
                Fixed fallback trip
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" name="tripMode" checked={form.tripMode === 'column'} onChange={() => setForm((f) => ({ ...f, tripMode: 'column' }))} />
                Override from specific column
              </label>
            </div>
            {form.tripMode === 'column' && (
              <select className="input" value={form.tripColumn} onChange={set('tripColumn')}>
                <option value="">Choose destination column</option>
                {columns.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <input
              id="trip-name"
              className="input"
              list="sheet-trip-options"
              value={form.tripName}
              onChange={set('tripName')}
              maxLength={200}
              placeholder="Optional default trip name (e.g. Chopta Tungnath)"
            />
            <datalist id="sheet-trip-options">
              {(options.trips || []).map((t) => <option key={t} value={t} />)}
            </datalist>
          </fieldset>

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="label" htmlFor="sheet-assign">Assign leads to</label>
              <select
                id="sheet-assign"
                className="input"
                value={form.assignMode === 'agent' ? form.assignedTo : form.assignMode === 'unassigned' ? '__unassigned' : '__rr'}
                onChange={(e) => {
                  if (e.target.value === '__rr') setForm((f) => ({ ...f, assignMode: 'round_robin', assignedTo: '' }));
                  else if (e.target.value === '__unassigned') setForm((f) => ({ ...f, assignMode: 'unassigned', assignedTo: '' }));
                  else setForm((f) => ({ ...f, assignMode: 'agent', assignedTo: e.target.value }));
                }}
              >
                <option value="__rr">Auto-distribute</option>
                <option value="__unassigned">Unassigned</option>
                {(options.team || []).map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sheet-stage">Default status</label>
              <select id="sheet-stage" className="input" value={form.defaultStage} onChange={set('defaultStage')}>
                {(options.stages || ['New']).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sheet-source">Default source</label>
              <input id="sheet-source" className="input" value={form.sourceLabel} onChange={set('sourceLabel')} maxLength={60} placeholder="Google Sheets" />
            </div>
          </div>

          {!editing && (
            <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.skipExisting}
                onChange={(e) => setForm((f) => ({ ...f, skipExisting: e.target.checked }))}
              />
              <span>
                Only watch <strong>new rows added from now on</strong>
                <span className="block text-[11px] text-slate-400">Leave unchecked to import existing rows immediately when saving.</span>
              </span>
            </label>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving || !canSave}>
            {saving
              ? 'Saving & Importing…'
              : editing
                ? 'Save Changes'
                : form.skipExisting
                  ? 'Connect & Watch New Rows'
                  : 'Import Leads & Enable Sync'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
