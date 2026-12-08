import api from './api';
import {
  fetchWithTenantCache,
  getTenantCache,
  invalidateTenantCache,
} from '../utils/tenantCache';

const GMAIL_STATUS_NS = 'gmail_status';
const SHEETS_STATUS_NS = 'google_sheets_status';
const GOOGLE_STATUS_TTL_MS = 5 * 60 * 1000;

export function connectGoogle() {
  const token = localStorage.getItem('hf_token');

  window.location.href =
    `${import.meta.env.VITE_API_URL}/google/auth?token=${token}`;
}

export const getCachedGmailStatus = () => getTenantCache(GMAIL_STATUS_NS, GOOGLE_STATUS_TTL_MS);

export const invalidateGmailStatusCache = () => {
  invalidateTenantCache(GMAIL_STATUS_NS);
};

/** Whether Gmail is linked, and to which address. */
export const getGmailStatus = (options = {}) =>
  fetchWithTenantCache(
    GMAIL_STATUS_NS,
    GOOGLE_STATUS_TTL_MS,
    () => api.get('/google/gmail/status').then((r) => r.data),
    { forceRefresh: Boolean(options?.forceRefresh) }
  );

/** Unlinks Gmail and revokes the token at Google. */
export const disconnectGmail = () =>
  api.post('/google/gmail/disconnect').then((r) => {
    invalidateGmailStatusCache();
    return r.data;
  });

export const invalidateGoogleSheetsStatusCache = () => {
  invalidateTenantCache(SHEETS_STATUS_NS);
};

/** Starts OAuth 2.0 flow for private Google Sheets access (spreadsheets.readonly). */
export async function connectGoogleSheets() {
  const { data } = await api.post('/google/sheets/auth-url');
  window.location.href = data.url;
}

/** Whether a Google account is linked for private Google Sheets sync. */
export const getGoogleSheetsStatus = (options = {}) =>
  fetchWithTenantCache(
    SHEETS_STATUS_NS,
    GOOGLE_STATUS_TTL_MS,
    () => api.get('/google/sheets/status').then((r) => r.data),
    { forceRefresh: Boolean(options?.forceRefresh) }
  );

/** Disconnects Google Sheets OAuth and revokes the stored token at Google. */
export const disconnectGoogleSheets = () =>
  api.post('/google/sheets/disconnect').then((r) => {
    invalidateGoogleSheetsStatusCache();
    return r.data;
  });
