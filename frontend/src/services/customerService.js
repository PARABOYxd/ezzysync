import api from './api';

export const getCustomers = (params) => api.get('/customers', { params }).then((r) => r.data);
export const getCustomer = (id) => api.get(`/customers/${id}`).then((r) => r.data.customer);
export const lookupByPhone = (phone) => api.get('/customers/lookup', { params: { phone } }).then((r) => r.data.customer);
export const getDuplicateGroups = () => api.get('/customers/duplicates').then((r) => r.data.groups || []);
export const mergeCustomers = (payload) => api.post('/customers/merge', payload).then((r) => r.data);
