import api from './api';

export const getQuotations = (params) => api.get('/quotations', { params }).then((r) => r.data);
export const getQuotation = (id) => api.get(`/quotations/${id}`).then((r) => r.data.quotation);
export const getQuotationPublic = (uuid) => api.get(`/quotations/public/${uuid}`).then((r) => r.data);
export const createQuotation = (payload) => api.post('/quotations', payload).then((r) => r.data.quotation);
export const updateQuotation = (id, payload) => api.put(`/quotations/${id}`, payload).then((r) => r.data.quotation);
export const deleteQuotation = (id) => api.delete(`/quotations/${id}`).then((r) => r.data);
export const acceptQuotation = (id) => api.post(`/quotations/${id}/accept`).then((r) => r.data);
export const acceptQuotationPublic = (id, tenantId) => api.post(`/quotations/${id}/accept-public`, { tenantId }).then((r) => r.data);
export const duplicateQuotation = (id) => api.post(`/quotations/${id}/duplicate`).then((r) => r.data.quotation);
export const syncPdfToAi = (id) => api.post(`/quotations/${id}/sync-pdf-ai`).then((r) => r.data.quotationPlan);
export const downloadQuotationPdf = async (id, fallbackTripName = 'itinerary') => {
  try {
    const res = await api.get(`/quotations/${id}/download-pdf`, { responseType: 'blob' });
    const disposition = res.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const slug = String(fallbackTripName || 'itinerary').toLowerCase().replace(/[^a-z0-9]/g, '-');
    return {
      blob: res.data,
      fileName: match?.[1] || `Itinerary-${slug}.pdf`,
    };
  } catch (err) {
    if (err.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.message) {
          err.response.data = parsed;
        }
      } catch {
        // ignore JSON parse errors
      }
    }
    throw err;
  }
};
