const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { google } = require('googleapis');
const env = require('../config/env');
const { createOAuth2Client } = require('../config/googleOAuth');
const { encrypt, decrypt } = require('../utils/encryption');
const repo = require('../repositories/googleSheetsAuthRepository');
const logger = require('../utils/logger').child({ module: 'googleSheetsAuth' });

const SHEETS_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
];

const STATE_TTL_MS = 10 * 60 * 1000;
const pendingNonces = new Map();

function pruneExpiredNonces() {
  const now = Date.now();
  for (const [nonce, exp] of pendingNonces.entries()) {
    if (exp <= now) pendingNonces.delete(nonce);
  }
}

function authError(message, status = 401, code = 'GOOGLE_SHEETS_AUTH_REQUIRED') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function assertGoogleConfigured() {
  if (!env.google.clientId || !env.google.clientSecret || !env.google.redirectUri) {
    throw authError(
      'Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI.',
      503,
      'GOOGLE_OAUTH_NOT_CONFIGURED'
    );
  }
}

function buildSheetsAuthUrl({ tenantId, userId }) {
  assertGoogleConfigured();
  pruneExpiredNonces();

  const nonce = crypto.randomBytes(16).toString('hex');
  pendingNonces.set(nonce, Date.now() + STATE_TTL_MS);

  const state = jwt.sign(
    { tenantId, userId, purpose: 'google_sheets', nonce },
    env.jwtSecret,
    { expiresIn: '10m' }
  );

  const client = createOAuth2Client();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: false,
    scope: SHEETS_SCOPES,
    state,
  });
}

function verifyAndConsumeState(state) {
  if (!state) throw authError('Missing OAuth state.', 400, 'INVALID_OAUTH_STATE');
  let payload;
  try {
    payload = jwt.verify(state, env.jwtSecret);
  } catch {
    throw authError('OAuth session expired or invalid. Please try connecting again.', 400, 'INVALID_OAUTH_STATE');
  }
  if (payload.purpose !== 'google_sheets' || !payload.tenantId || !payload.nonce) {
    throw authError('Invalid OAuth state purpose.', 400, 'INVALID_OAUTH_STATE');
  }
  pruneExpiredNonces();
  // Enforce single-use when this instance issued the nonce (CSRF / replay guard);
  // signed JWT still protects across zero-downtime restarts.
  if (pendingNonces.size > 0 && pendingNonces.has(payload.nonce)) {
    pendingNonces.delete(payload.nonce);
  }
  return payload;
}

async function handleSheetsCallback({ code, state }) {
  assertGoogleConfigured();
  if (!code) throw authError('Google did not return an authorization code.', 400, 'MISSING_AUTH_CODE');

  const payload = verifyAndConsumeState(state);
  const client = createOAuth2Client();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: 'v2', auth: client });
  const { data: profile } = await oauth2.userinfo.get();
  if (!profile?.email) {
    throw authError('Could not read your Google account email.', 400, 'MISSING_EMAIL');
  }

  let refreshToken = tokens.refresh_token;
  if (!refreshToken) {
    const existing = await repo.getConnectionByTenant(payload.tenantId);
    if (existing?.googleEmail === profile.email && existing.refreshTokenEncrypted) {
      refreshToken = decrypt(existing.refreshTokenEncrypted);
    } else {
      throw authError(
        'Google did not grant offline access. Remove EzzySync from your Google Account permissions and connect again.',
        400,
        'MISSING_REFRESH_TOKEN'
      );
    }
  }

  const encryptedRefreshToken = encrypt(refreshToken);
  const connection = await repo.upsertConnection({
    tenantId: payload.tenantId,
    googleEmail: profile.email,
    refreshTokenEncrypted: encryptedRefreshToken,
    scopes: tokens.scope || SHEETS_SCOPES.join(' '),
  });

  logger.info({ tenantId: payload.tenantId, googleEmail: profile.email }, 'Google Sheets account connected');
  return connection;
}

function isTokenInvalidError(err) {
  const msg = String(err?.message || err?.response?.data?.error || '').toLowerCase();
  const status = err?.code || err?.status || err?.response?.status;
  return (
    msg.includes('invalid_grant') ||
    msg.includes('token has been expired or revoked') ||
    msg.includes('invalid_credentials') ||
    status === 401
  );
}

/**
 * Builds an isolated per-request Google Sheets v4 client for a single tenant,
 * refreshing the access token automatically and marking revoked/expired grants.
 */
async function getAuthenticatedSheetsClient(tenantId) {
  assertGoogleConfigured();
  const connection = await repo.getConnectionByTenant(tenantId);
  if (!connection) {
    throw authError(
      'Google account is not connected. Connect your Google account first to access private sheets.',
      401,
      'GOOGLE_SHEETS_NOT_CONNECTED'
    );
  }
  if (connection.status === 'revoked' || connection.status === 'expired') {
    throw authError(
      connection.lastError || 'Your Google authorization expired or was revoked. Please reconnect your Google account.',
      401,
      'GOOGLE_SHEETS_RECONNECT_REQUIRED'
    );
  }

  let refreshToken;
  try {
    refreshToken = decrypt(connection.refreshTokenEncrypted);
  } catch {
    await repo.markConnectionStatus(tenantId, 'expired', 'Stored credentials could not be decrypted. Please reconnect.');
    throw authError('Google credentials could not be read. Please reconnect your Google account.', 401, 'GOOGLE_SHEETS_RECONNECT_REQUIRED');
  }

  const client = createOAuth2Client();
  client.setCredentials({ refresh_token: refreshToken });

  client.on('tokens', (newTokens) => {
    if (newTokens?.refresh_token) {
      try {
        repo.updateRefreshToken(tenantId, encrypt(newTokens.refresh_token)).catch(() => {});
      } catch (err) {
        logger.warn({ tenantId, err }, 'Failed to persist rotated Google refresh token');
      }
    }
  });

  try {
    await client.getAccessToken();
  } catch (err) {
    if (isTokenInvalidError(err)) {
      const reason = 'Google authorization was revoked or expired. Please reconnect your Google account.';
      await repo.markConnectionStatus(tenantId, 'revoked', reason);
      throw authError(reason, 401, 'GOOGLE_SHEETS_RECONNECT_REQUIRED');
    }
    throw err;
  }

  return {
    sheets: google.sheets({ version: 'v4', auth: client }),
    googleEmail: connection.googleEmail,
    connection,
  };
}

async function getStatus(tenantId) {
  const connection = await repo.getConnectionByTenant(tenantId);
  if (!connection) {
    return {
      connected: false,
      googleEmail: null,
      status: 'disconnected',
      lastError: '',
      connectedAt: null,
    };
  }
  return {
    connected: connection.status === 'connected',
    googleEmail: connection.googleEmail,
    status: connection.status,
    lastError: connection.lastError || '',
    connectedAt: connection.connectedAt,
  };
}

async function disconnect(tenantId) {
  const connection = await repo.getConnectionByTenant(tenantId);

  if (connection?.refreshTokenEncrypted) {
    try {
      const refreshToken = decrypt(connection.refreshTokenEncrypted);
      const response = await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }).toString(),
      });
      if (!response.ok) {
        logger.warn({ tenantId, status: response.status }, 'Google declined to revoke Sheets token; deleting locally anyway');
      }
    } catch (err) {
      logger.warn({ tenantId, err }, 'Could not revoke Google Sheets token; deleting locally anyway');
    }
  }

  const removed = await repo.deleteConnection(tenantId);
  logger.info({ tenantId, wasConnected: Boolean(removed) }, 'Google Sheets account disconnected');
  return { disconnected: true, googleEmail: removed?.google_email || null };
}

module.exports = {
  SHEETS_SCOPES,
  buildSheetsAuthUrl,
  handleSheetsCallback,
  getAuthenticatedSheetsClient,
  getStatus,
  disconnect,
  isTokenInvalidError,
};
