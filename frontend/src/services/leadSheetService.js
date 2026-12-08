import api from './api';

/** Connected sheets, plus what the Add Sheet form offers (trips, team, stages). */
export const getLeadSheets = () => api.get('/lead-sheets').then((r) => r.data);

/** Reads spreadsheet title and available worksheet tabs from a private Google Sheet. */
export const inspectLeadSheet = (sheetUrl) =>
  api.post('/lead-sheets/inspect', { sheetUrl }).then((r) => r.data);

/** Reads the selected worksheet and returns headers, sample rows, and auto-matched mapping. */
export const previewLeadSheet = ({ sheetUrl, gid, tabName }) =>
  api.post('/lead-sheets/preview', { sheetUrl, gid, tabName }).then((r) => r.data);

export const createLeadSheet = (payload) => api.post('/lead-sheets', payload).then((r) => r.data);
export const updateLeadSheet = (id, payload) => api.put(`/lead-sheets/${id}`, payload).then((r) => r.data.sheet);
export const setLeadSheetPaused = (id, paused) => api.patch(`/lead-sheets/${id}/paused`, { paused }).then((r) => r.data.sheet);
export const syncLeadSheet = (id) => api.post(`/lead-sheets/${id}/sync`, {}, { timeout: 90000 }).then((r) => r.data);
export const deleteLeadSheet = (id) => api.delete(`/lead-sheets/${id}`).then((r) => r.data);
