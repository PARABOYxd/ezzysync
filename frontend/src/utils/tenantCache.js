/**
 * Tenant-scoped client cache (memory + localStorage) with TTL and
 * in-flight promise deduplication.
 *
 * Every entry is keyed by the active tenantId (read from hf_user or decoded
 * from hf_token), and clearAllTenantCaches() wipes both in-memory entries and
 * localStorage entries on logout, login, or tenant impersonation switches so
 * cached settings or plan details can never leak across agency sessions.
 */

const STORAGE_PREFIX = 'ezzy_cache:';
const memoryCache = new Map();
const inFlightRequests = new Map();

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (!event?.key) {
      memoryCache.clear();
      inFlightRequests.clear();
      return;
    }
    if (event.key === 'hf_token' || event.key === 'hf_user') {
      memoryCache.clear();
      inFlightRequests.clear();
      return;
    }
    if (event.key.startsWith(STORAGE_PREFIX)) {
      memoryCache.delete(event.key);
      inFlightRequests.delete(event.key);
    }
  });
}

function decodeTokenTenantId(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof globalThis !== 'undefined' && typeof globalThis.atob === 'function'
      ? globalThis.atob(base64)
      : null;
    if (!json) return null;
    const claims = JSON.parse(json);
    return claims?.tenantId ? String(claims.tenantId) : null;
  } catch {
    return null;
  }
}

export function getActiveTenantScope() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const rawUser = localStorage.getItem('hf_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed?.tenantId) return String(parsed.tenantId);
    }
  } catch {
    // ignore malformed storage JSON and fall back to token
  }
  return decodeTokenTenantId(localStorage.getItem('hf_token'));
}

function makeKey(namespace, tenantId) {
  return `${STORAGE_PREFIX}${namespace}:${tenantId}`;
}

export function getTenantCache(namespace, ttlMs) {
  const tenantId = getActiveTenantScope();
  if (!tenantId) return null;

  const key = makeKey(namespace, tenantId);
  const now = Date.now();

  const memEntry = memoryCache.get(key);
  if (memEntry) {
    if (!ttlMs || now - memEntry.ts < ttlMs) {
      return memEntry.value;
    }
    memoryCache.delete(key);
  }

  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number') {
      localStorage.removeItem(key);
      return null;
    }
    if (ttlMs && now - parsed.ts >= ttlMs) {
      localStorage.removeItem(key);
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed.value;
  } catch {
    return null;
  }
}

export function setTenantCache(namespace, value, explicitTenantId = null) {
  const tenantId = explicitTenantId || getActiveTenantScope();
  if (!tenantId) return value;

  const key = makeKey(namespace, tenantId);
  const entry = { ts: Date.now(), value };
  memoryCache.set(key, entry);

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, JSON.stringify(entry));
    } catch {
      // ignore quota/private-mode storage failures; memory cache still works
    }
  }
  return value;
}

export function invalidateTenantCache(namespace) {
  const tenantId = getActiveTenantScope();
  if (tenantId) {
    const key = makeKey(namespace, tenantId);
    memoryCache.delete(key);
    inFlightRequests.delete(key);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
    return;
  }

  // Fallback when no active tenant is present: clear namespace across all keys.
  const prefix = `${STORAGE_PREFIX}${namespace}:`;
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  for (const key of Array.from(inFlightRequests.keys())) {
    if (key.startsWith(prefix)) inFlightRequests.delete(key);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) localStorage.removeItem(k);
      }
    } catch {
      // ignore
    }
  }
}

export function clearAllTenantCaches() {
  memoryCache.clear();
  inFlightRequests.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // ignore
    }
  }
}

/**
 * Fetches via cached value when fresh, deduplicating concurrent in-flight
 * calls for the same tenant + namespace.
 */
export async function fetchWithTenantCache(namespace, ttlMs, fetcher, { forceRefresh = false } = {}) {
  const tenantId = getActiveTenantScope();

  if (!forceRefresh && tenantId) {
    const cached = getTenantCache(namespace, ttlMs);
    if (cached !== null && cached !== undefined) {
      return cached;
    }
  }

  const inflightKey = tenantId ? makeKey(namespace, tenantId) : `${STORAGE_PREFIX}${namespace}:anon`;
  if (!forceRefresh && inFlightRequests.has(inflightKey)) {
    return inFlightRequests.get(inflightKey);
  }

  const promise = Promise.resolve()
    .then(() => fetcher())
    .then((result) => {
      // Only write back if we are still on the same tenant that started the request.
      if (tenantId && getActiveTenantScope() === tenantId) {
        setTenantCache(namespace, result, tenantId);
      }
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(inflightKey);
    });

  inFlightRequests.set(inflightKey, promise);
  return promise;
}
