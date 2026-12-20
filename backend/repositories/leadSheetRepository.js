const { query } = require('../config/db');

/** What the screen and the sync service work with: no tenant id, no internal lock column. */
function rowToSheet(r) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    spreadsheetTitle: r.spreadsheet_title || '',
    sheetId: r.sheet_id,
    gid: r.gid,
    sheetTabName: r.sheet_tab_name || '',
    tripMode: r.trip_mode,
    tripName: r.trip_name,
    tripColumn: r.trip_column,
    assignMode: r.assign_mode,
    assignedTo: r.assigned_to,
    defaultStage: r.default_stage,
    sourceLabel: r.source_label,
    columnMapping: r.column_mapping || {},
    customFieldColumns: Array.isArray(r.custom_field_columns) ? r.custom_field_columns : [],
    duplicateAction: r.duplicate_action || 'skip',
    autoSync: r.auto_sync !== false,
    syncIntervalMinutes: Number(r.sync_interval_minutes || 10),
    skipExisting: r.skip_existing,
    paused: r.paused,
    lastRowCount: r.last_row_count,
    totalSynced: r.total_synced,
    rrCursor: r.rr_cursor,
    rowHashes: r.row_hashes && typeof r.row_hashes === 'object' ? r.row_hashes : {},
    lastSummary: r.last_summary || null,
    lastSyncedAt: r.last_synced_at,
    lastStatus: r.last_status,
    lastError: r.last_error,
    syncing: Boolean(r.syncing_at),
    createdAt: r.created_at,
  };
}

/** A sync that died mid-way (server restart) must not hold the sheet forever. */
const STALE_LOCK = `interval '10 minutes'`;

async function listByTenant(tenantId) {
  const { rows } = await query(
    `SELECT * FROM lead_sheets WHERE tenant_id = $1 ORDER BY created_at DESC`,
    [tenantId]
  );
  return rows.map(rowToSheet);
}

async function countByTenant(tenantId) {
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM lead_sheets WHERE tenant_id = $1`, [tenantId]);
  return rows[0].n;
}

async function findById(tenantId, id) {
  const { rows } = await query(
    `SELECT * FROM lead_sheets WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id]
  );
  return rows[0] ? rowToSheet(rows[0]) : null;
}

async function insert(tenantId, sheet, createdBy) {
  const { rows } = await query(
    `INSERT INTO lead_sheets (
       tenant_id, name, spreadsheet_title, sheet_id, gid, sheet_tab_name,
       trip_mode, trip_name, trip_column,
       assign_mode, assigned_to, default_stage, source_label,
       column_mapping, custom_field_columns, duplicate_action,
       auto_sync, sync_interval_minutes, skip_existing, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16,$17,$18,$19,$20)
     RETURNING *`,
    [
      tenantId,
      sheet.name,
      sheet.spreadsheetTitle || '',
      sheet.sheetId,
      sheet.gid,
      sheet.sheetTabName || '',
      sheet.tripMode,
      sheet.tripName,
      sheet.tripColumn,
      sheet.assignMode,
      sheet.assignedTo,
      sheet.defaultStage,
      sheet.sourceLabel,
      JSON.stringify(sheet.columnMapping || {}),
      JSON.stringify(sheet.customFieldColumns || []),
      sheet.duplicateAction || 'skip',
      sheet.autoSync !== false,
      Number(sheet.syncIntervalMinutes || 10),
      Boolean(sheet.skipExisting),
      createdBy || '',
    ]
  );
  return rowToSheet(rows[0]);
}

/**
 * Changing which sheet or tab a row points at restarts the read position:
 * row 40 of the old tab says nothing about the new one.
 */
async function update(tenantId, id, sheet) {
  const { rows } = await query(
    `UPDATE lead_sheets SET
       name = $3, spreadsheet_title = $4, sheet_id = $5, gid = $6, sheet_tab_name = $7,
       trip_mode = $8, trip_name = $9, trip_column = $10,
       assign_mode = $11, assigned_to = $12, default_stage = $13, source_label = $14,
       column_mapping = $15::jsonb, custom_field_columns = $16::jsonb,
       duplicate_action = $17, auto_sync = $18, sync_interval_minutes = $19,
       last_row_count = CASE WHEN sheet_id = $5 AND gid = $6 THEN last_row_count ELSE 0 END,
       row_hashes = CASE WHEN sheet_id = $5 AND gid = $6 THEN row_hashes ELSE '{}'::jsonb END,
       updated_at = now()
     WHERE tenant_id = $1 AND id = $2
     RETURNING *`,
    [
      tenantId,
      id,
      sheet.name,
      sheet.spreadsheetTitle || '',
      sheet.sheetId,
      sheet.gid,
      sheet.sheetTabName || '',
      sheet.tripMode,
      sheet.tripName,
      sheet.tripColumn,
      sheet.assignMode,
      sheet.assignedTo,
      sheet.defaultStage,
      sheet.sourceLabel,
      JSON.stringify(sheet.columnMapping || {}),
      JSON.stringify(sheet.customFieldColumns || []),
      sheet.duplicateAction || 'skip',
      sheet.autoSync !== false,
      Number(sheet.syncIntervalMinutes || 10),
    ]
  );
  return rows[0] ? rowToSheet(rows[0]) : null;
}

async function setPaused(tenantId, id, paused) {
  const { rows } = await query(
    `UPDATE lead_sheets SET paused = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [tenantId, id, Boolean(paused)]
  );
  return rows[0] ? rowToSheet(rows[0]) : null;
}

async function remove(tenantId, id) {
  const { rowCount } = await query(`DELETE FROM lead_sheets WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
  return rowCount > 0;
}

/**
 * Takes the sheet for one sync, or returns null if another sync has it.
 * One statement, so the schedule and a manual "Sync Now" cannot both win.
 */
async function claim(id) {
  const { rows } = await query(
    `UPDATE lead_sheets SET syncing_at = now()
     WHERE id = $1 AND (syncing_at IS NULL OR syncing_at < now() - ${STALE_LOCK})
     RETURNING *`,
    [id]
  );
  return rows[0] ? rowToSheet(rows[0]) : null;
}

/** Releases the sheet and records how the sync went. */
async function finish(id, { lastRowCount, imported = 0, rrCursor, rowHashes, lastSummary, status, error = '' }) {
  await query(
    `UPDATE lead_sheets SET
       syncing_at = NULL,
       last_synced_at = now(),
       last_status = $2,
       last_error = $3,
       last_row_count = COALESCE($4, last_row_count),
       total_synced = total_synced + $5,
       rr_cursor = COALESCE($6, rr_cursor),
       row_hashes = COALESCE($7::jsonb, row_hashes),
       last_summary = COALESCE($8::jsonb, last_summary)
     WHERE id = $1`,
    [
      id,
      status,
      String(error).slice(0, 500),
      lastRowCount ?? null,
      imported,
      rrCursor ?? null,
      rowHashes ? JSON.stringify(rowHashes) : null,
      lastSummary ? JSON.stringify(lastSummary) : null,
    ]
  );
}

/** Active sheets due for background sync based on their configured interval. */
async function listDue(fallbackMinutes = 10) {
  const { rows } = await query(
    `SELECT id, tenant_id FROM lead_sheets
     WHERE paused = FALSE
       AND auto_sync = TRUE
       AND (last_synced_at IS NULL OR last_synced_at <= now() - (GREATEST(COALESCE(sync_interval_minutes, $1), 1) * interval '1 minute'))
       AND (syncing_at IS NULL OR syncing_at < now() - ${STALE_LOCK})
     ORDER BY last_synced_at NULLS FIRST
     LIMIT 50`,
    [fallbackMinutes]
  );
  return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
}

/** Trip names the agency already sells, so the form can suggest them. */
async function listTripNames(tenantId) {
  const { rows } = await query(
    `SELECT DISTINCT trip_name FROM tour_batches
     WHERE tenant_id = $1 AND deleted = FALSE AND trip_name <> ''
     ORDER BY trip_name LIMIT 100`,
    [tenantId]
  );
  return rows.map((r) => r.trip_name);
}

module.exports = {
  listByTenant,
  countByTenant,
  findById,
  insert,
  update,
  setPaused,
  remove,
  claim,
  finish,
  listDue,
  listTripNames,
};
