const crypto = require('crypto');
const leadSheetRepository = require('../repositories/leadSheetRepository');
const leadRepository = require('../repositories/leadRepository');
const userRepository = require('../repositories/userRepository');
const leadImportService = require('./leadImportService');
const googleSheetsAuthService = require('./googleSheetsAuthService');
const { LEAD_STAGES } = require('../models/leadSchema');
const logger = require('../utils/logger').child({ module: 'leadSheets' });

/**
 * Private Google Sheet lead sync via Google Sheets API v4.
 *
 * Each tenant connects their own Google account via OAuth 2.0
 * (`spreadsheets.readonly`), selects a private spreadsheet and worksheet tab,
 * maps columns to CRM lead fields, and imports or syncs leads on a schedule
 * without ever making the spreadsheet public.
 */

const MAX_SHEETS_PER_TENANT = 20;
const MAX_ROWS_PER_SYNC = 2000;
const SOURCE_DEFAULT = 'Google Sheets';
const VALID_INTERVALS = [5, 10, 15, 30, 60];

const NOISE_HEADERS = new Set(['id', 'adid', 'adsetid', 'campaignid', 'formid', 'isorganic']);
const NOTE_VALUE_MAX = 200;
const NOTES_MAX = 1500;

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashRow(row) {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify((row || []).map((c) => String(c ?? '').trim())))
    .digest('hex')
    .slice(0, 16);
}

/* ----------------------------------------------------- Google Sheets API */

/**
 * Extracts the Spreadsheet ID (and optional gid) from a Google Sheets URL or bare ID.
 */
function parseSheetRef(input) {
  const text = String(input || '').trim();
  if (!text) throw badRequest('Paste the Google Sheet link or its ID.');

  if (/\/spreadsheets\/d\/e\//.test(text)) {
    throw badRequest('That is a "Publish to web" link. Paste the regular Google Sheet URL from your browser address bar.');
  }

  const fromUrl = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const sheetId = fromUrl ? fromUrl[1] : (/^[a-zA-Z0-9_-]{20,}$/.test(text) ? text : '');
  if (!sheetId) throw badRequest('That does not look like a Google Sheet link. Copy it from the address bar of Google Sheets.');

  const gid = text.match(/[#&?]gid=(\d+)/);
  return { sheetId, gid: gid ? gid[1] : '0' };
}

function isRetryableGoogleError(err) {
  const status = err?.code || err?.status || err?.response?.status;
  if ([429, 500, 502, 503, 504].includes(Number(status))) return true;
  const code = String(err?.code || '').toUpperCase();
  return ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'ENOTFOUND'].includes(code);
}

async function withSheetsRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1 || !isRetryableGoogleError(err)) throw err;
      const retryAfterSec = Number(err?.response?.headers?.['retry-after']);
      const baseDelay = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : 500 * (2 ** i);
      const jitter = Math.floor(Math.random() * 250);
      await sleep(Math.min(baseDelay + jitter, 10_000));
    }
  }
  throw lastErr;
}

function translateGoogleApiError(err, googleEmail = '') {
  if (err?.code === 'GOOGLE_SHEETS_NOT_CONNECTED' || err?.code === 'GOOGLE_SHEETS_RECONNECT_REQUIRED') {
    return err;
  }
  if (googleSheetsAuthService.isTokenInvalidError(err)) {
    const wrapped = new Error('Google authorization expired or was revoked. Please reconnect your Google account.');
    wrapped.status = 401;
    wrapped.code = 'GOOGLE_SHEETS_RECONNECT_REQUIRED';
    return wrapped;
  }
  const status = Number(err?.code || err?.status || err?.response?.status);
  if (status === 403) {
    const accountHint = googleEmail ? ` (${googleEmail})` : '';
    const wrapped = new Error(
      `Your connected Google account${accountHint} does not have permission to read this spreadsheet. Share it with that Google account as Viewer, or reconnect with the account that owns it.`
    );
    wrapped.status = 403;
    return wrapped;
  }
  if (status === 404) {
    const wrapped = new Error('Spreadsheet not found. Check the URL or verify the file was not deleted.');
    wrapped.status = 404;
    return wrapped;
  }
  if (status === 429) {
    const wrapped = new Error('Google Sheets API rate limit reached. Please wait a moment and try again.');
    wrapped.status = 429;
    return wrapped;
  }
  return new Error(err?.message || 'Could not reach Google Sheets.');
}

function escapeSheetTitle(title) {
  return `'${String(title || '').replace(/'/g, "''")}'`;
}

/**
 * Fetches spreadsheet title and all worksheet tabs for a private Google Sheet.
 */
async function inspectSpreadsheet(tenantId, sheetUrl) {
  const ref = parseSheetRef(sheetUrl);
  const { sheets, googleEmail } = await googleSheetsAuthService.getAuthenticatedSheetsClient(tenantId);

  try {
    const { data } = await withSheetsRetry(() =>
      sheets.spreadsheets.get({
        spreadsheetId: ref.sheetId,
        fields: 'properties.title,sheets.properties(sheetId,title,index,gridProperties(rowCount,columnCount))',
      })
    );

    const worksheets = (data.sheets || [])
      .map((s) => s.properties)
      .filter(Boolean)
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((p) => ({
        gid: String(p.sheetId ?? 0),
        title: p.title || 'Sheet1',
        index: p.index ?? 0,
        rowCount: p.gridProperties?.rowCount ?? 0,
        columnCount: p.gridProperties?.columnCount ?? 0,
      }));

    if (worksheets.length === 0) {
      throw badRequest('This spreadsheet has no worksheets.');
    }

    const matched = worksheets.find((w) => w.gid === String(ref.gid));
    return {
      spreadsheetId: ref.sheetId,
      title: data.properties?.title || 'Untitled Spreadsheet',
      defaultGid: (matched || worksheets[0]).gid,
      defaultTabName: (matched || worksheets[0]).title,
      worksheets,
    };
  } catch (err) {
    throw translateGoogleApiError(err, googleEmail);
  }
}

/**
 * Reads all non-empty rows (header + data) from one private worksheet tab via Sheets API v4.
 */
async function fetchPrivateSheetRows(tenantId, sheetId, gid = '0', knownTabName = '') {
  const { sheets, googleEmail } = await googleSheetsAuthService.getAuthenticatedSheetsClient(tenantId);

  try {
    let tabTitle = knownTabName;
    if (!tabTitle) {
      const meta = await withSheetsRetry(() =>
        sheets.spreadsheets.get({
          spreadsheetId: sheetId,
          fields: 'sheets.properties(sheetId,title)',
        })
      );
      const list = (meta.data.sheets || []).map((s) => s.properties).filter(Boolean);
      const byGid = list.find((s) => String(s.sheetId) === String(gid));
      tabTitle = (byGid || list[0])?.title;
      if (!tabTitle) throw new Error('Worksheet tab not found in this spreadsheet.');
    }

    const { data } = await withSheetsRetry(() =>
      sheets.spreadsheets.values.get({
        spreadsheetId: sheetId,
        range: `${escapeSheetTitle(tabTitle)}!A1:ZZ${MAX_ROWS_PER_SYNC + 1}`,
        valueRenderOption: 'FORMATTED_VALUE',
      })
    );

    const rows = (data.values || []).filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
    return rows;
  } catch (err) {
    throw translateGoogleApiError(err, googleEmail);
  }
}

/* ------------------------------------------------------- column matching */

const lower = (v) => String(v ?? '').trim().toLowerCase();

function headersOf(matrix) {
  return (matrix[0] || []).map((c, i) => String(c ?? '').trim() || `Column ${i + 1}`);
}

function resolveMapping(columns, stored = {}) {
  const auto = leadImportService.suggestMapping(columns);
  const mapping = { ...auto };

  for (const [field, header] of Object.entries(stored || {})) {
    if (!header) continue;
    const index = columns.findIndex((c) => lower(c) === lower(header));
    if (index !== -1) mapping[field] = index;
    else delete mapping[field];
  }
  return mapping;
}

function mappingAsHeaders(columns, mapping) {
  return Object.fromEntries(
    Object.entries(mapping)
      .filter(([, i]) => i !== undefined && columns[i] !== undefined)
      .map(([field, i]) => [field, columns[i]])
  );
}

/* ------------------------------------------------------------- the lead */

function cleanPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  const key = leadImportService.phoneKey(raw);
  const indian = digits.length === 10
    || (digits.length === 11 && digits.startsWith('0'))
    || (digits.length === 12 && digits.startsWith('91'));
  if (indian) return key;
  return digits.length > 10 ? `+${digits}` : digits;
}

function cellAt(row, index) {
  return index === undefined ? '' : String(row[index] ?? '').trim();
}

function buildCustomFields(row, columns, customFieldColumns = []) {
  const out = {};
  for (const colName of customFieldColumns || []) {
    const idx = columns.findIndex((c) => lower(c) === lower(colName));
    if (idx === -1) continue;
    const val = cellAt(row, idx);
    if (val) out[columns[idx]] = val.slice(0, NOTE_VALUE_MAX);
  }
  return out;
}

function extraNotes(row, columns, usedIndexes, customFieldColumns = []) {
  const customSet = new Set((customFieldColumns || []).map(lower));
  const lines = [];
  columns.forEach((header, i) => {
    if (usedIndexes.has(i)) return;
    const value = cellAt(row, i);
    if (!value) return;
    if (!customSet.has(lower(header)) && NOISE_HEADERS.has(leadImportService.headerKey(header))) return;
    lines.push(`${header}: ${value.slice(0, NOTE_VALUE_MAX)}`);
  });
  return lines.join('\n').slice(0, NOTES_MAX);
}

function buildImportRows({ rows, columns, sheet, mapping, knownPhones, startRowNumber = 1 }) {
  const tripIndex = sheet.tripMode === 'column' && sheet.tripColumn
    ? columns.findIndex((c) => lower(c) === lower(sheet.tripColumn))
    : -1;

  const used = new Set(Object.values(mapping));
  // Non-sheet callers (e.g. Meta Lead Ads) expect form answers like budget in notes too.
  if (!sheet.sheetId && mapping.budget !== undefined) used.delete(mapping.budget);
  if (tripIndex !== -1) used.add(tripIndex);

  const duplicateAction = sheet.duplicateAction || 'skip';
  const kept = [];
  const seen = new Set();
  const skipped = { invalid: 0, duplicates: 0 };

  rows.forEach((item, offset) => {
    const row = item && Array.isArray(item.cells) ? item.cells : item;
    const rowNum = item && item.rowNum ? item.rowNum : startRowNumber + offset;

    const phone = cleanPhone(cellAt(row, mapping.phone));
    const key = leadImportService.phoneKey(phone);
    if (key.length < 7) { skipped.invalid += 1; return; }
    if (seen.has(key)) { skipped.duplicates += 1; return; }
    if (duplicateAction !== 'update' && knownPhones.has(key)) { skipped.duplicates += 1; return; }
    seen.add(key);

    const fromColumn = tripIndex !== -1 ? cellAt(row, tripIndex) : '';
    const interest = (sheet.tripMode === 'column' ? fromColumn || sheet.tripName : sheet.tripName)
      || cellAt(row, mapping.interest);

    const explicitNotes = cellAt(row, mapping.notes);
    const extra = extraNotes(row, columns, used, sheet.customFieldColumns);
    const combinedNotes = [explicitNotes, extra].filter(Boolean).join('\n').slice(0, NOTES_MAX);
    const customFields = buildCustomFields(row, columns, sheet.customFieldColumns);
    const sourceRecordId = sheet.sheetId ? `${sheet.sheetId}:${sheet.gid || '0'}:row:${rowNum}` : '';

    kept.push([
      cellAt(row, mapping.customerName),
      phone,
      cellAt(row, mapping.email),
      interest,
      combinedNotes,
      '', // assignee, filled in below
      cellAt(row, mapping.departureDate),
      cellAt(row, mapping.travelers),
      cellAt(row, mapping.createdAt),
      cellAt(row, mapping.budget),
      cellAt(row, mapping.source),
      cellAt(row, mapping.stage),
      customFields,
      sourceRecordId,
    ]);
  });

  return { kept, skipped };
}

const IMPORT_SHAPE = {
  customerName: 0, phone: 1, email: 2, interest: 3, notes: 4,
  assignedTo: 5, departureDate: 6, travelers: 7, createdAt: 8,
  budget: 9, source: 10, stage: 11, customFields: 12, sourceRecordId: 13,
};

async function teamNames(tenantId) {
  const users = await userRepository.listUsersByTenant(tenantId);
  return users
    .slice()
    .reverse()
    .map((u) => u.name)
    .filter(Boolean);
}

/* ------------------------------------------------------------------ sync */

async function importRows(source, columns, rows, { timelineNote, actor, startRowNumber = 1 }) {
  const mapping = resolveMapping(columns, source.columnMapping);
  if (mapping.phone === undefined) {
    const err = new Error('No phone column found. Open Edit and choose which column holds the phone number.');
    err.unread = true;
    throw err;
  }

  const tenantId = source.tenantId;
  const duplicateAction = source.duplicateAction || 'skip';
  const [leadPhones, bookingPhones, team] = await Promise.all([
    leadRepository.listPhoneKeys(tenantId),
    leadRepository.listBookingPhoneKeys(tenantId),
    teamNames(tenantId),
  ]);

  const { kept, skipped } = buildImportRows({
    rows,
    columns,
    sheet: source,
    mapping,
    knownPhones: new Set([...leadPhones, ...bookingPhones]),
    startRowNumber,
  });

  const out = {
    total: rows.length,
    imported: 0,
    updated: 0,
    skippedDuplicates: skipped.duplicates,
    skippedInvalid: skipped.invalid,
    rrCursor: source.rrCursor || 0,
  };

  const fixedAgent = source.assignMode === 'agent' && team.includes(source.assignedTo) ? source.assignedTo : '';
  kept.forEach((cells, i) => {
    if (source.assignMode === 'agent') cells[IMPORT_SHAPE.assignedTo] = fixedAgent;
    else if (source.assignMode === 'unassigned') cells[IMPORT_SHAPE.assignedTo] = '';
    else if (team.length > 0) cells[IMPORT_SHAPE.assignedTo] = team[(out.rrCursor + i) % team.length];
  });
  if (source.assignMode === 'round_robin' && team.length > 0) out.rrCursor = (out.rrCursor + kept.length) % team.length;

  if (kept.length > 0) {
    const imported = await leadImportService.importLeads(tenantId, {
      rows: kept,
      mapping: IMPORT_SHAPE,
      defaults: {
        source: source.sourceLabel || SOURCE_DEFAULT,
        stage: source.defaultStage,
        leadSheetId: source.sheetId && source.id ? source.id : null,
      },
      duplicateAction,
      timelineNote,
    }, actor);
    out.imported = imported.imported;
    out.updated = imported.updated || 0;
    out.skippedDuplicates += imported.skippedDuplicates;
    out.skippedInvalid += imported.skippedInvalid;

    if (out.imported > 0) {
      await announceNewLeads(tenantId, kept.some((c) => !c[IMPORT_SHAPE.assignedTo]));
    }
  }
  return out;
}

/**
 * Reads new (and modified, when duplicateAction === 'update') rows of one sheet
 * via Google Sheets API v4 (or injected `fetchRows` in tests) and syncs them into CRM leads.
 */
async function syncSheet(sheetId, { fetchRows } = {}) {
  const sheet = await leadSheetRepository.claim(sheetId);
  if (!sheet) return { status: 'busy', total: 0, imported: 0, updated: 0, skippedDuplicates: 0, skippedInvalid: 0 };

  const result = { status: 'ok', total: 0, imported: 0, updated: 0, skippedDuplicates: 0, skippedInvalid: 0 };
  let lastRowCount = sheet.lastRowCount;
  let rrCursor = sheet.rrCursor;
  let nextHashes = { ...(sheet.rowHashes || {}) };

  try {
    const matrix = fetchRows
      ? await fetchRows(sheet.sheetId, sheet.gid, sheet)
      : await fetchPrivateSheetRows(sheet.tenantId, sheet.sheetId, sheet.gid, sheet.sheetTabName);

    if (matrix.length === 0) throw new Error('The worksheet is empty. Add a header row and lead columns.');

    const columns = headersOf(matrix);
    const body = matrix.slice(1);

    if (!sheet.lastSyncedAt && sheet.skipExisting) {
      lastRowCount = body.length;
      nextHashes = {};
      body.forEach((row, idx) => {
        nextHashes[String(idx + 1)] = hashRow(row);
      });
    } else {
      // Rows deleted from the sheet: adjust cursor safely, NEVER delete CRM leads.
      if (body.length < lastRowCount) {
        lastRowCount = body.length;
        for (const k of Object.keys(nextHashes)) {
          if (Number(k) > body.length) delete nextHashes[k];
        }
      }

      const changedRows = [];
      if (sheet.duplicateAction === 'update' && lastRowCount > 0) {
        for (let i = 0; i < Math.min(lastRowCount, body.length); i += 1) {
          const rowNum = i + 1;
          const h = hashRow(body[i]);
          if (nextHashes[String(rowNum)] && nextHashes[String(rowNum)] !== h) {
            changedRows.push({ rowNum, cells: body[i] });
          }
          nextHashes[String(rowNum)] = h;
        }
      }

      const freshSlice = body.slice(lastRowCount, lastRowCount + MAX_ROWS_PER_SYNC);
      const freshRows = freshSlice.map((cells, i) => {
        const rowNum = lastRowCount + i + 1;
        nextHashes[String(rowNum)] = hashRow(cells);
        return { rowNum, cells };
      });
      lastRowCount += freshSlice.length;

      const batch = [...changedRows, ...freshRows];
      result.total = batch.length;

      if (batch.length > 0) {
        try {
          const done = await importRows(sheet, columns, batch, {
            timelineNote: `Lead automatically captured from Google Sheet: ${sheet.name}`,
            actor: 'Google Sheets',
          });
          Object.assign(result, done);
          rrCursor = done.rrCursor;
        } catch (err) {
          if (err.unread) {
            lastRowCount = sheet.lastRowCount;
            nextHashes = { ...(sheet.rowHashes || {}) };
          }
          throw err;
        }
      }
    }

    const summary = {
      total: result.total,
      imported: result.imported,
      updated: result.updated,
      skipped: result.skippedDuplicates,
      failed: result.skippedInvalid,
    };

    await leadSheetRepository.finish(sheet.id, {
      lastRowCount,
      rrCursor,
      imported: result.imported,
      rowHashes: nextHashes,
      lastSummary: summary,
      status: 'ok',
    });
  } catch (err) {
    result.status = 'error';
    result.error = err.message;
    logger.warn({ sheet: sheet.id, tenantId: sheet.tenantId, err: err.message }, 'Lead sheet sync failed');
    await leadSheetRepository.finish(sheet.id, {
      lastRowCount,
      rrCursor,
      status: 'error',
      error: err.message,
    });
  }

  return result;
}

async function announceNewLeads(tenantId, anyUnassigned) {
  if (!anyUnassigned) return;
  try {
    const leadService = require('./leadService');
    const websocketService = require('./websocketService');
    const pool = await leadService.getLeadPool(tenantId);
    websocketService.broadcastToTenant(tenantId, { type: 'LEAD_POOL_UPDATED', count: pool.length });
  } catch (err) {
    logger.debug({ err }, 'Could not announce new sheet leads');
  }
}

async function syncDueSheets(minutes = 10) {
  const due = await leadSheetRepository.listDue(minutes);
  const totals = { sheets: due.length, imported: 0, updated: 0, failed: 0 };

  for (const { id } of due) {
    try {
      const r = await syncSheet(id);
      totals.imported += r.imported || 0;
      totals.updated += r.updated || 0;
      if (r.status === 'error') totals.failed += 1;
    } catch (err) {
      totals.failed += 1;
      logger.error({ err, sheet: id }, 'Lead sheet sync crashed');
    }
  }
  return totals;
}

/* ----------------------------------------------------------- management */

function clampText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

async function normalizeConfig(tenantId, body = {}) {
  const name = clampText(body.name, 120);
  if (!name) throw badRequest('Give the sheet a name, e.g. "Chopta Trek October Leads".');

  const ref = parseSheetRef(body.sheetUrl);

  const tripMode = body.tripMode === 'column' ? 'column' : 'fixed';
  const tripName = clampText(body.tripName, 200);
  const tripColumn = clampText(body.tripColumn, 200);
  if (tripMode === 'column' && !tripColumn) throw badRequest('Choose the sheet column that holds the destination.');

  const assignMode = body.assignMode === 'agent' ? 'agent' : body.assignMode === 'unassigned' ? 'unassigned' : 'round_robin';
  const assignedTo = assignMode === 'agent' ? clampText(body.assignedTo, 120) : '';
  if (assignMode === 'agent') {
    if (!assignedTo) throw badRequest('Choose which team member gets these leads, or pick Round-Robin.');
    if (!(await teamNames(tenantId)).includes(assignedTo)) throw badRequest(`${assignedTo} is not on your team.`);
  }

  const defaultStage = LEAD_STAGES.includes(body.defaultStage) ? body.defaultStage : 'New';
  const duplicateAction = body.duplicateAction === 'update' ? 'update' : 'skip';
  const rawInterval = Number(body.syncIntervalMinutes || 10);
  const syncIntervalMinutes = VALID_INTERVALS.includes(rawInterval) ? rawInterval : 10;

  const columnMapping = {};
  const knownFields = new Set(leadImportService.IMPORT_FIELDS.map((f) => f.key));
  for (const [field, header] of Object.entries(body.columnMapping || {})) {
    if (knownFields.has(field) && header) columnMapping[field] = clampText(header, 200);
  }

  const customFieldColumns = Array.isArray(body.customFieldColumns)
    ? Array.from(new Set(body.customFieldColumns.map((c) => clampText(c, 120)).filter(Boolean))).slice(0, 20)
    : [];

  return {
    name,
    spreadsheetTitle: clampText(body.spreadsheetTitle, 200),
    sheetId: ref.sheetId,
    gid: body.gid ? clampText(body.gid, 30) : ref.gid,
    sheetTabName: clampText(body.sheetTabName, 200),
    tripMode,
    tripName,
    tripColumn: tripMode === 'column' ? tripColumn : '',
    assignMode,
    assignedTo,
    defaultStage,
    sourceLabel: clampText(body.sourceLabel, 60) || SOURCE_DEFAULT,
    columnMapping,
    customFieldColumns,
    duplicateAction,
    autoSync: body.autoSync !== false,
    syncIntervalMinutes,
    skipExisting: Boolean(body.skipExisting),
  };
}

function toPublic(sheet) {
  return {
    ...sheet,
    tenantId: undefined,
    rrCursor: undefined,
    rowHashes: undefined,
    url: `https://docs.google.com/spreadsheets/d/${sheet.sheetId}/edit#gid=${sheet.gid}`,
  };
}

async function createSheet(tenantId, body, actor) {
  if (await leadSheetRepository.countByTenant(tenantId) >= MAX_SHEETS_PER_TENANT) {
    throw badRequest(`You can connect up to ${MAX_SHEETS_PER_TENANT} sheets. Delete one you no longer use first.`);
  }
  const config = await normalizeConfig(tenantId, body);
  const created = await leadSheetRepository.insert(tenantId, config, actor);
  return toPublic(created);
}

async function updateSheet(tenantId, id, body) {
  const config = await normalizeConfig(tenantId, body);
  const sheet = await leadSheetRepository.update(tenantId, id, config);
  if (!sheet) return null;
  return toPublic(sheet);
}

/**
 * Previews headers, sample rows, and suggested field mapping for a private worksheet.
 */
async function previewSheet(tenantId, input, { fetchRows } = {}) {
  const payload = typeof input === 'string' ? { sheetUrl: input } : (input || {});
  const ref = parseSheetRef(payload.sheetUrl);
  const gid = payload.gid ? String(payload.gid) : ref.gid;
  const tabName = payload.tabName ? String(payload.tabName) : '';

  let matrix;
  try {
    matrix = fetchRows
      ? await fetchRows(ref.sheetId, gid)
      : await fetchPrivateSheetRows(tenantId, ref.sheetId, gid, tabName);
  } catch (err) {
    if (err.status) throw err;
    throw badRequest(err.message);
  }
  if (matrix.length === 0) throw badRequest('This worksheet is empty. Add a header row and at least one lead row.');

  const columns = headersOf(matrix);
  const mapping = leadImportService.suggestMapping(columns);
  return {
    columns,
    mapping: mappingAsHeaders(columns, mapping),
    sample: matrix.slice(1, 6).map((r) => columns.map((_, i) => String(r[i] ?? '').trim())),
    totalRows: Math.max(0, matrix.length - 1),
    fields: leadImportService.PUBLIC_FIELDS.filter((f) => f.key !== 'createdAt'),
  };
}

async function listSheets(tenantId) {
  const sheets = await leadSheetRepository.listByTenant(tenantId);
  return sheets.map(toPublic);
}

async function formOptions(tenantId) {
  const [trips, team] = await Promise.all([leadSheetRepository.listTripNames(tenantId), teamNames(tenantId)]);
  return {
    trips,
    team,
    stages: LEAD_STAGES,
    defaultSource: SOURCE_DEFAULT,
    syncIntervals: VALID_INTERVALS,
  };
}

module.exports = {
  MAX_SHEETS_PER_TENANT,
  VALID_INTERVALS,
  parseSheetRef,
  inspectSpreadsheet,
  syncSheet,
  syncDueSheets,
  importRows,
  teamNames,
  SOURCE_DEFAULT,
  createSheet,
  updateSheet,
  previewSheet,
  listSheets,
  formOptions,
  toPublic,
  cleanPhone,
  resolveMapping,
};
