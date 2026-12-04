const { query } = require('../config/db');

function rowToConnection(row) {
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    googleEmail: row.google_email,
    refreshTokenEncrypted: row.refresh_token_encrypted,
    scopes: row.scopes || '',
    status: row.status || 'connected',
    lastError: row.last_error || '',
    connectedAt: row.connected_at,
    updatedAt: row.updated_at,
  };
}

async function upsertConnection({ tenantId, googleEmail, refreshTokenEncrypted, scopes }) {
  const { rows } = await query(
    `INSERT INTO google_sheets_connections (
       tenant_id, google_email, refresh_token_encrypted, scopes, status, last_error, connected_at, updated_at
     ) VALUES ($1, $2, $3, $4, 'connected', '', now(), now())
     ON CONFLICT (tenant_id) DO UPDATE SET
       google_email = EXCLUDED.google_email,
       refresh_token_encrypted = EXCLUDED.refresh_token_encrypted,
       scopes = EXCLUDED.scopes,
       status = 'connected',
       last_error = '',
       updated_at = now()
     RETURNING *`,
    [tenantId, googleEmail, refreshTokenEncrypted, scopes]
  );
  return rowToConnection(rows[0]);
}

async function getConnectionByTenant(tenantId) {
  const { rows } = await query(
    `SELECT * FROM google_sheets_connections WHERE tenant_id = $1`,
    [tenantId]
  );
  return rowToConnection(rows[0]);
}

async function updateRefreshToken(tenantId, refreshTokenEncrypted) {
  await query(
    `UPDATE google_sheets_connections
     SET refresh_token_encrypted = $2, status = 'connected', last_error = '', updated_at = now()
     WHERE tenant_id = $1`,
    [tenantId, refreshTokenEncrypted]
  );
}

async function markConnectionStatus(tenantId, status, lastError = '') {
  await query(
    `UPDATE google_sheets_connections
     SET status = $2, last_error = $3, updated_at = now()
     WHERE tenant_id = $1`,
    [tenantId, status, String(lastError || '').slice(0, 500)]
  );
}

async function deleteConnection(tenantId) {
  const { rows } = await query(
    `DELETE FROM google_sheets_connections WHERE tenant_id = $1 RETURNING google_email`,
    [tenantId]
  );
  return rows[0] || null;
}

module.exports = {
  upsertConnection,
  getConnectionByTenant,
  updateRefreshToken,
  markConnectionStatus,
  deleteConnection,
};
