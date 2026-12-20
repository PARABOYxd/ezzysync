import api from './api';
import {
  fetchWithTenantCache,
  getTenantCache,
  invalidateTenantCache,
  setTenantCache,
} from '../utils/tenantCache';

/**
 * The tenant's live plan status - seats, limits, usage, expiry. Deliberately
 * reachable while locked out, so a paywalled tenant can still be told why.
 */
const PLAN_STATUS_NS = 'plan_status';
const CACHE_TTL_MS = 30000; // 30 seconds cache

export function getCachedPlanStatus() {
  return getTenantCache(PLAN_STATUS_NS, CACHE_TTL_MS);
}

export function invalidatePlanStatusCache() {
  invalidateTenantCache(PLAN_STATUS_NS);
}

export async function getMyPlanStatus(forceRefresh = false) {
  const data = await fetchWithTenantCache(
    PLAN_STATUS_NS,
    CACHE_TTL_MS,
    () => api.get('/plans/me').then((r) => r.data),
    { forceRefresh: Boolean(forceRefresh) }
  );
  if (forceRefresh) {
    setTenantCache(PLAN_STATUS_NS, data);
  }
  return data;
}

