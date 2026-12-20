import api from './api';
import { fetchWithTenantCache, invalidateTenantCache } from '../utils/tenantCache';

/**
 * Fetch all users (team members) for the current tenant.
 * Tenant-scoped cache prevents cross-tenant leaks and redundant calls across drawers.
 */
const USERS_CACHE_NS = 'users';
const USERS_CACHE_TTL = 120000; // 2 minutes

export function getUsers(forceRefresh = false) {
  return fetchWithTenantCache(
    USERS_CACHE_NS,
    USERS_CACHE_TTL,
    () => api.get('/users').then((r) => r.data.users || r.data || []),
    { forceRefresh: Boolean(forceRefresh) }
  );
}

export const clearUsersCache = () => {
  invalidateTenantCache(USERS_CACHE_NS);
};

export const createUser = (payload) => api.post('/users', payload).then((r) => { clearUsersCache(); return r.data; });
export const updateUser = (id, payload) => api.put(`/users/${id}`, payload).then((r) => { clearUsersCache(); return r.data; });
export const deleteUser = (id, reassignToUserId) =>
  api.delete(`/users/${id}`, { params: reassignToUserId ? { reassignTo: reassignToUserId } : {} }).then((r) => { clearUsersCache(); return r.data; });

