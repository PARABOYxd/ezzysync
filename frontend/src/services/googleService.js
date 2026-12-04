import api from './api';

export function connectGoogle() {
  const token = localStorage.getItem('hf_token');

  window.location.href =
    `${import.meta.env.VITE_API_URL}/google/auth?token=${token}`;
}

/** Whether Gmail is linked, and to which address. */
export const getGmailStatus = () =>
  api.get('/google/gmail/status').then((r) => r.data);

/** Unlinks Gmail and revokes the token at Google. */
export const disconnectGmail = () =>
  api.post('/google/gmail/disconnect').then((r) => r.data);

/** Starts OAuth 2.0 flow for private Google Sheets access (spreadsheets.readonly). */
export async function connectGoogleSheets() {
  const { data } = await api.post('/google/sheets/auth-url');
  window.location.href = data.url;
}

/** Whether a Google account is linked for private Google Sheets sync. */
export const getGoogleSheetsStatus = () =>
  api.get('/google/sheets/status').then((r) => r.data);

/** Disconnects Google Sheets OAuth and revokes the stored token at Google. */
export const disconnectGoogleSheets = () =>
  api.post('/google/sheets/disconnect').then((r) => r.data);
