import api from './api';

export const getBatches = () =>
  api.get('/batches').then((r) => r.data.batches);

export const getBatchById = (id) =>
  api.get(`/batches/${id}`).then((r) => r.data);

export const getBatchCandidates = (id, search = '') =>
  api.get(`/batches/${id}/candidates`, { params: search ? { search } : {} }).then((r) => r.data);

export const exportRosterCsv = (id) =>
  api.get(`/batches/${id}/roster/csv`, { responseType: 'blob' }).then((r) => r.data);

export const broadcastBatch = (id, { audience = 'roster', templateId }) =>
  api.post(`/batches/${id}/broadcast`, { audience, templateId }).then((r) => r.data);

export const createBatch = (data) =>
  api.post('/batches', data).then((r) => r.data.batch);

export const updateBatch = (id, data) =>
  api.put(`/batches/${id}`, data).then((r) => r.data.batch);

export const deleteBatch = (id) =>
  api.delete(`/batches/${id}`);

export const linkBooking = (batchId, bookingId, opts = false) => {
  const payload = typeof opts === 'object' && opts !== null
    ? { bookingId, force: !!opts.force, syncTrip: !!opts.syncTrip }
    : { bookingId, force: !!opts, syncTrip: false };
  return api.post(`/batches/${batchId}/link`, payload).then((r) => r.data.booking);
};

export const unlinkBooking = (batchId, bookingId) =>
  api.post(`/batches/${batchId}/unlink`, { bookingId }).then((r) => r.data.booking);

export const linkLead = (batchId, leadId) =>
  api.post(`/batches/${batchId}/link-lead`, { leadId }).then((r) => r.data.lead);

export const unlinkLead = (batchId, leadId) =>
  api.post(`/batches/${batchId}/unlink-lead`, { leadId }).then((r) => r.data.lead);

/** Flat batch array for pickers/dropdowns. Tolerates both the wrapped
 * ({ batches: [...] }) and bare-array response shapes. */
export const getBatchList = () =>
  api.get('/batches').then((r) => r.data.batches || r.data || []);
