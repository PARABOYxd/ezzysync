import api from './api';

export const MEAL_PLAN_OPTIONS = [
  { value: 'EP', label: 'Room Only (No Meals · EP)' },
  { value: 'CP', label: 'Room + Breakfast (CP)' },
  { value: 'MAP', label: 'Breakfast + Dinner (MAP)' },
  { value: 'AP', label: 'All Meals — B/L/D (AP)' },
];

export function nextDayIso(dateStr) {
  const clean = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return '';
  const d = new Date(`${clean}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export const getHotels = (search = '', propertyType = '') =>
  api.get('/hotels', { params: { search, ...(propertyType ? { propertyType } : {}) } }).then((r) => r.data.hotels);

export const getHotelById = (id) =>
  api.get(`/hotels/${id}`).then((r) => r.data.hotel);

export const getHotelWorkspace = (id, params = {}) =>
  api.get(`/hotels/${id}`, { params }).then((r) => r.data);

export const createHotel = (data) =>
  api.post('/hotels', data).then((r) => r.data.hotel);

export const updateHotel = (id, data) =>
  api.put(`/hotels/${id}`, data).then((r) => r.data.hotel);

export const deleteHotel = (id) =>
  api.delete(`/hotels/${id}`).then((r) => r.data.hotel);

export const checkAvailability = (id, params) =>
  api.get(`/hotels/${id}/availability`, { params }).then((r) => r.data.availability);

export const getSeasonalRates = (id) =>
  api.get(`/hotels/${id}/seasonal-rates`).then((r) => r.data.rates || []);

export const saveSeasonalRate = (id, data) =>
  api.post(`/hotels/${id}/seasonal-rates`, data).then((r) => r.data.rate);

export const deleteSeasonalRate = (id, rateId) =>
  api.delete(`/hotels/${id}/seasonal-rates/${rateId}`).then((r) => r.data);

export const getAllocations = (id, params = {}) =>
  api.get(`/hotels/${id}/allocations`, { params }).then((r) => r.data.allocations || []);

export const createAllocation = (id, data) =>
  api.post(`/hotels/${id}/allocations`, data).then((r) => r.data.allocation);

export const updateAllocation = (id, allocId, data) =>
  api.put(`/hotels/${id}/allocations/${allocId}`, data).then((r) => r.data.allocation);

export const deleteAllocation = (id, allocId) =>
  api.delete(`/hotels/${id}/allocations/${allocId}`).then((r) => r.data);

export const getAnalytics = (id, params = {}) =>
  api.get(`/hotels/${id}/analytics`, { params }).then((r) => r.data.analytics);
