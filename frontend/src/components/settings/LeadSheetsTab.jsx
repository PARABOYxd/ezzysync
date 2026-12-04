import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import * as leadSheetService from '../../services/leadSheetService';
import * as googleService from '../../services/googleService';
import { useToast } from '../../hooks/useToast.jsx';
import { useConfirm } from '../../hooks/useConfirm.jsx';
import Button from '../ui/Button.jsx';
import ConfirmDialog from '../common/ConfirmDialog.jsx';
import LeadSheetModal from './LeadSheetModal.jsx';

/** "2 mins ago" for the Last Synced column. */
export function timeAgo(value, now = Date.now()) {
  if (!value) return 'Never';
  const seconds = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function StatusPill({ sheet }) {
  if (sheet.paused) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-zinc-800 rounded-full px-2 py-0.5">
        Paused
      </span>
    );
  }
  if (sheet.lastStatus === 'error') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 bg-red-50 dark:bg-red-950/30 rounded-full px-2 py-0.5">
        <AlertCircle size={12} /> Needs attention
      </span>
    );
  }
  if (sheet.lastStatus === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 bg-amber-50 dark:bg-amber-950/30 rounded-full px-2 py-0.5">
        Ready to sync
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 rounded-full px-2 py-0.5">
      <CheckCircle2 size={12} /> Active
    </span>
  );
}

const assigneeLabel = (sheet) =>
  sheet.assignMode === 'agent' ? sheet.assignedTo : sheet.assignMode === 'unassigned' ? 'Unassigned' : 'Auto-distribute';

const tripLabel = (sheet) =>
  sheet.tripMode === 'column' ? `Column "${sheet.tripColumn}"` : (sheet.tripName || 'From sheet / Not set');

export default function LeadSheetsTab() {
  const toast = useToast();
  const confirm = useConfirm();

  const [googleStatus, setGoogleStatus] = useState(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const redirectingAtRef = useRef(0);

  const [data, setData] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [modalSheet, setModalSheet] = useState(undefined); // undefined = closed, null = new, object = editing
  const [busyId, setBusyId] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [importSummary, setImportSummary] = useState(null);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const [sheetsRes, authRes] = await Promise.all([
        leadSheetService.getLeadSheets(),
        googleService.getGoogleSheetsStatus().catch(() => null),
      ]);
      setData(sheetsRes);
      if (authRes) setGoogleStatus(authRes);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    const refresh = setInterval(load, 60_000);
    const tick = setInterval(() => setTick((n) => n + 1), 30_000);

    // Clear the busy lock if the user clicks browser Back from Google OAuth
    // (bfcache restores the page with React's googleBusy=true state intact).
    const resetAfterOAuthReturn = (e) => {
      if (e?.type === 'visibilitychange' && document.visibilityState !== 'visible') return;
      if (e?.type === 'focus' && (!redirectingAtRef.current || Date.now() - redirectingAtRef.current < 500)) return;
      if (e?.persisted || redirectingAtRef.current) {
        redirectingAtRef.current = 0;
        setGoogleBusy(false);
        load();
      }
    };

    window.addEventListener('pageshow', resetAfterOAuthReturn);
    window.addEventListener('focus', resetAfterOAuthReturn);
    document.addEventListener('visibilitychange', resetAfterOAuthReturn);

    return () => {
      clearInterval(refresh);
      clearInterval(tick);
      window.removeEventListener('pageshow', resetAfterOAuthReturn);
      window.removeEventListener('focus', resetAfterOAuthReturn);
      document.removeEventListener('visibilitychange', resetAfterOAuthReturn);
    };
  }, [load]);

  const handleConnectGoogle = async () => {
    setGoogleBusy(true);
    redirectingAtRef.current = Date.now();
    try {
      await googleService.connectGoogleSheets();
    } catch (err) {
      redirectingAtRef.current = 0;
      toast.error(err.response?.data?.message || 'Could not start Google connection.');
      setGoogleBusy(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    const ok = await confirm({
      title: 'Disconnect Google Sheets account?',
      message: `Disconnect ${googleStatus?.googleEmail || 'this Google account'}? Private sheet syncing will pause until you reconnect. Existing CRM leads stay safe.`,
      confirmText: 'Disconnect',
    });
    if (!ok) return;

    setGoogleBusy(true);
    try {
      const res = await googleService.disconnectGoogleSheets();
      toast.success(res.message || 'Google account disconnected.');
      setGoogleStatus({ connected: false, googleEmail: null, status: 'disconnected', lastError: '' });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not disconnect Google account.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const replaceSheet = (sheet) =>
    setData((d) => ({ ...d, sheets: d.sheets.map((s) => (s.id === sheet.id ? sheet : s)) }));

  const handleSync = async (sheet) => {
    setBusyId(sheet.id);
    try {
      const { result, sheet: fresh } = await leadSheetService.syncLeadSheet(sheet.id);
      replaceSheet(fresh);
      if (result.status === 'error') {
        toast.error(result.error || 'Could not read the sheet.');
      } else {
        setImportSummary({
          sheetName: sheet.name,
          total: result.total ?? (result.imported + (result.updated || 0) + result.skippedDuplicates + result.skippedInvalid),
          imported: result.imported || 0,
          updated: result.updated || 0,
          skipped: result.skippedDuplicates || 0,
          failed: result.skippedInvalid || 0,
        });
        if (result.imported > 0 || result.updated > 0) {
          toast.success(`Synced "${sheet.name}": ${result.imported} imported${result.updated ? `, ${result.updated} updated` : ''}.`);
        } else {
          toast.success('Sheet is up to date. No new leads.');
        }
      }
      googleService.getGoogleSheetsStatus().then(setGoogleStatus).catch(() => {});
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not sync the sheet.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePause = async (sheet) => {
    setBusyId(sheet.id);
    try {
      replaceSheet(await leadSheetService.setLeadSheetPaused(sheet.id, !sheet.paused));
      toast.success(sheet.paused ? 'Sync resumed.' : 'Sync paused. No new leads will be pulled in.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not change the sheet.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await leadSheetService.deleteLeadSheet(toDelete.id);
      setData((d) => ({ ...d, sheets: d.sheets.filter((s) => s.id !== toDelete.id) }));
      toast.success('Sheet disconnected. Leads already captured are kept.');
      setToDelete(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete the sheet.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaved = (sheet, wasNew, result) => {
    setModalSheet(undefined);
    setData((d) => ({
      ...d,
      sheets: wasNew ? [sheet, ...d.sheets] : d.sheets.map((s) => (s.id === sheet.id ? sheet : s)),
    }));
    if (result) {
      setImportSummary({
        sheetName: sheet.name,
        total: result.total ?? (result.imported + (result.updated || 0) + result.skippedDuplicates + result.skippedInvalid),
        imported: result.imported || 0,
        updated: result.updated || 0,
        skipped: result.skippedDuplicates || 0,
        failed: result.skippedInvalid || 0,
      });
      if (result.status === 'error') {
        toast.error(result.error || 'Sheet saved, but initial import failed.');
      } else {
        toast.success(`"${sheet.name}" connected — ${result.imported} imported${result.updated ? `, ${result.updated} updated` : ''}.`);
      }
    } else {
      toast.success(wasNew ? 'Private Google Sheet connected.' : 'Sheet settings updated.');
    }
  };

  const sheets = data?.sheets || [];
  const atLimit = data && sheets.length >= data.maxSheets;
  const isGoogleConnected = Boolean(googleStatus?.connected);
  const needsReconnect = googleStatus && !googleStatus.connected && (googleStatus.status === 'expired' || googleStatus.status === 'revoked');

  return (
    <div className="space-y-5">
      {/* Step 1: Private Google Account OAuth Connection */}
      <div className="card p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-slate-800 dark:text-zinc-100">Step 1 · Google Sheets Account</h3>
              {isGoogleConnected ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-full px-2.5 py-0.5">
                  <ShieldCheck size={12} /> Connected
                </span>
              ) : needsReconnect ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-full px-2.5 py-0.5">
                  <AlertCircle size={12} /> Reconnect required
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-zinc-800 rounded-full px-2.5 py-0.5">
                  Not connected
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
              <Lock size={12} className="text-emerald-600 shrink-0" />
              Your Google Sheets remain private — no &ldquo;Anyone with the link&rdquo; sharing required. Read-only access.
            </p>
            {googleStatus?.googleEmail && (
              <p className="text-xs text-slate-600 dark:text-zinc-300 pt-0.5">
                Connected account: <strong className="text-slate-800 dark:text-zinc-100">{googleStatus.googleEmail}</strong>
              </p>
            )}
            {needsReconnect && googleStatus?.lastError && (
              <p className="text-xs text-amber-700 dark:text-amber-300 pt-0.5">{googleStatus.lastError}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isGoogleConnected ? (
              <>
                <Button type="button" variant="secondary" onClick={handleConnectGoogle} disabled={googleBusy} className="text-xs px-3">
                  Switch Account
                </Button>
                <Button type="button" variant="danger" onClick={handleDisconnectGoogle} disabled={googleBusy} className="text-xs px-3 gap-1">
                  <Unlink size={13} /> Disconnect
                </Button>
              </>
            ) : (
              <>
                {needsReconnect && (
                  <Button type="button" variant="secondary" onClick={handleDisconnectGoogle} disabled={googleBusy} className="text-xs px-3">
                    Disconnect
                  </Button>
                )}
                <Button type="button" onClick={handleConnectGoogle} disabled={googleBusy} className="gap-1.5">
                  <FileSpreadsheet size={15} /> {needsReconnect ? 'Reconnect Google Account' : 'Connect Google Account'}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Step 2+: Connected Private Google Sheets */}
      <div className="card space-y-5 p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-800 dark:text-zinc-100">Private Google Sheets Lead Sync</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-2xl">
              Connect private spreadsheets from your Google account, pick the worksheet tab, map columns to CRM fields, and sync new or updated rows automatically in the background.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => {
              if (!isGoogleConnected) {
                toast.info('Connect your Google account in Step 1 first.');
                return;
              }
              setModalSheet(null);
            }}
            disabled={!data || atLimit}
            className="gap-1.5 shrink-0"
          >
            <Plus size={16} /> Add Google Sheet
          </Button>
        </div>

        {importSummary && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 flex items-start justify-between gap-3">
            <div className="space-y-1 text-xs">
              <p className="font-bold text-emerald-900 dark:text-emerald-200">
                Import Summary · {importSummary.sheetName}
              </p>
              <div className="flex flex-wrap gap-3 text-emerald-800 dark:text-emerald-300">
                <span>Total checked: <strong>{importSummary.total}</strong></span>
                <span>Imported: <strong>{importSummary.imported}</strong></span>
                <span>Updated: <strong>{importSummary.updated}</strong></span>
                <span>Skipped duplicates: <strong>{importSummary.skipped}</strong></span>
                <span>Failed / invalid: <strong>{importSummary.failed}</strong></span>
              </div>
            </div>
            <button type="button" onClick={() => setImportSummary(null)} className="text-emerald-700 hover:text-emerald-900 p-1 cursor-pointer" aria-label="Dismiss summary">
              <X size={14} />
            </button>
          </div>
        )}

        {!data && !loadFailed && <div className="skeleton h-32 rounded-xl" />}

        {loadFailed && !data && (
          <div className="text-sm text-red-600 flex items-center gap-3">
            Could not load your sheets.
            <button type="button" className="btn-secondary text-xs" onClick={load}>Try again</button>
          </div>
        )}

        {data && sheets.length === 0 && (
          <div className="text-center py-10 border border-dashed border-slate-200 dark:border-zinc-700 rounded-xl px-4">
            <FileSpreadsheet size={32} className="mx-auto text-slate-300" />
            <p className="text-sm font-semibold text-slate-700 dark:text-zinc-200 mt-3">No spreadsheets connected yet</p>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              {isGoogleConnected
                ? 'Click "Add Google Sheet" above to paste a private sheet URL, choose a worksheet tab, preview rows, and map your columns.'
                : 'Connect your Google account in Step 1 first, then add any private spreadsheet without changing its sharing settings.'}
            </p>
          </div>
        )}

        {sheets.length > 0 && (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full text-sm min-w-[900px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100 dark:border-zinc-800">
                  <th className="py-2 pl-4 sm:pl-0 pr-3 font-semibold">Sheet &amp; Tab</th>
                  <th className="py-2 pr-3 font-semibold">Trip / Package</th>
                  <th className="py-2 pr-3 font-semibold">Assigned To</th>
                  <th className="py-2 pr-3 font-semibold">Sync Schedule</th>
                  <th className="py-2 pr-3 font-semibold text-right">Synced</th>
                  <th className="py-2 pr-4 sm:pr-0 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sheets.map((sheet) => {
                  const busy = busyId === sheet.id || sheet.syncing;
                  return (
                    <tr key={sheet.id} className="border-b border-slate-50 dark:border-zinc-800/60 align-top">
                      <td className="py-3 pl-4 sm:pl-0 pr-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-800 dark:text-zinc-100">{sheet.name}</span>
                          <a href={sheet.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${sheet.name} in Google Sheets`} className="text-slate-300 hover:text-brand-600">
                            <ExternalLink size={13} />
                          </a>
                        </div>
                        {(sheet.spreadsheetTitle || sheet.sheetTabName) && (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {[sheet.spreadsheetTitle, sheet.sheetTabName].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                          <StatusPill sheet={sheet} />
                          <span className="text-[11px] text-slate-400">
                            {sheet.sourceLabel} · {sheet.duplicateAction === 'update' ? 'Updates duplicates' : 'Skips duplicates'}
                          </span>
                        </div>
                        {sheet.lastStatus === 'error' && sheet.lastError && (
                          <p className="text-xs text-red-600 mt-1.5 max-w-sm">{sheet.lastError}</p>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-zinc-300">{tripLabel(sheet)}</td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-zinc-300">{assigneeLabel(sheet)}</td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                        <div>{timeAgo(sheet.lastSyncedAt)}</div>
                        <div className="text-[11px] text-slate-400">
                          {sheet.autoSync ? `Every ${sheet.syncIntervalMinutes || 10}m` : 'Manual sync'}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right">
                        <div className="font-semibold text-slate-800 dark:text-zinc-100">{sheet.totalSynced}</div>
                        {sheet.lastSummary && (
                          <div className="text-[10px] text-slate-400 whitespace-nowrap">
                            +{sheet.lastSummary.imported || 0} / {sheet.lastSummary.updated || 0} upd
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 sm:pr-0">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => handleSync(sheet)} disabled={busy} title="Sync Now" aria-label={`Sync ${sheet.name} now`}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer">
                            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
                          </button>
                          <button type="button" onClick={() => handleTogglePause(sheet)} disabled={busy} title={sheet.paused ? 'Resume' : 'Pause'} aria-label={`${sheet.paused ? 'Resume' : 'Pause'} ${sheet.name}`}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer">
                            {sheet.paused ? <Play size={15} /> : <Pause size={15} />}
                          </button>
                          <button type="button" onClick={() => setModalSheet(sheet)} title="Edit" aria-label={`Edit ${sheet.name}`}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer">
                            <Pencil size={15} />
                          </button>
                          <button type="button" onClick={() => setToDelete(sheet)} title="Disconnect sheet" aria-label={`Disconnect ${sheet.name}`}
                            className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {atLimit && <p className="text-xs text-amber-600">You have connected the maximum of {data.maxSheets} sheets.</p>}
      </div>

      {modalSheet !== undefined && data && (
        <LeadSheetModal
          sheet={modalSheet}
          options={data.options}
          onClose={() => setModalSheet(undefined)}
          onSaved={handleSaved}
        />
      )}

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Disconnect this sheet?"
        message={`"${toDelete?.name}" will stop syncing new leads. Leads it already captured stay in your CRM.`}
        confirmText="Disconnect"
      />
    </div>
  );
}
