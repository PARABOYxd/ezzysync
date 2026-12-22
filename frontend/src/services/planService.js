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
export const PLAN_STATUS_EVENT = 'plan-status:updated';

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
    // Every usePlanStatus() on screen holds its own copy; tell them all, so a
    // top-up or an AI action updates the sidebar, meters and Profile at once.
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PLAN_STATUS_EVENT, { detail: data }));
    }
  }
  return data;
}

