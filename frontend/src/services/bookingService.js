import api from './api';

export const getBookings = (params) => api.get('/bookings', { params }).then((r) => r.data);
export const getBooking = (id) => api.get(`/bookings/${id}`).then((r) => r.data.booking);
export const createBooking = (payload) => api.post('/bookings', payload).then((r) => r.data.booking);
export const updateBooking = (id, payload) => api.put(`/bookings/${id}`, payload).then((r) => r.data.booking);
export const deleteBooking = (id) => api.delete(`/bookings/${id}`).then((r) => r.data);
export const exportBookingsCSV = (params = {}) =>
  api.get('/bookings/export/csv', { params, responseType: 'blob' }).then((r) => r.data);

export const parseTicket = (payload, isFile = false) => {
  const headers = isFile ? { 'Content-Type': 'multipart/form-data' } : { 'Content-Type': 'application/json' };
  return api.post('/ai/parse', payload, { headers, timeout: 90000 }).then((r) => r.data.result);
};

export const getFollowUps = (bookingId) => api.get(`/bookings/${bookingId}/follow-ups`).then((r) => r.data.followUps);
export const addFollowUp = (bookingId, payload) => api.post(`/bookings/${bookingId}/follow-ups`, payload).then((r) => r.data.followUp);

export const getPayments = (bookingId) => api.get(`/bookings/${bookingId}/payments`).then((r) => r.data.payments);
export const addPayment = (bookingId, payload) => api.post(`/bookings/${bookingId}/payments`, payload).then((r) => r.data);
export const deletePayment = (bookingId, paymentId) => api.delete(`/bookings/${bookingId}/payments/${paymentId}`).then((r) => r.data);

export const downloadVoucherPdf = (bookingId, type = 'hotel') =>
  api.get(`/bookings/${bookingId}/voucher-pdf`, {
    params: { type },
    responseType: 'blob',
  }).then((r) => r.data);

export const sendVoucherToWhatsApp = (bookingId, payload) =>
  api.post(`/bookings/${bookingId}/send-voucher`, payload).then((r) => r.data);

export const sendBookingReminder = (bookingId, payload) =>
  api.post(`/bookings/${bookingId}/send-reminder`, payload).then((r) => r.data).catch(() => ({ success: false, skipped: true }));

/** Flat booking array for pickers/dropdowns. Tolerates both the wrapped
 * ({ bookings: [...] }) and bare-array response shapes. */
export const getBookingList = () => api.get('/bookings').then((r) => r.data.bookings || r.data || []);

export const getB2bPartners = () =>
  api.get('/bookings/b2b-partners').then((r) => r.data.partners || []);

export const getB2bPartnerDetail = (partnerName) =>
  api.get(`/bookings/b2b-partners/${encodeURIComponent(partnerName)}/details`).then((r) => r.data);

export const recordB2bSettlement = (payload) =>
  api.post('/bookings/b2b-partners/settlements', payload).then((r) => r.data.settlement);

export const removeB2bSettlement = (settlementId) =>
  api.delete(`/bookings/b2b-partners/settlements/${settlementId}`).then((r) => r.data);

export const updateGuestCollection = (bookingId, amount) =>
  api.post(`/bookings/${bookingId}/guest-collection`, { amount }).then((r) => r.data.booking);

