/**
 * Short-lived per-tenant cache for WhatsApp Live Chat filter pill totals.
 *
 * Counts span the whole tenant inbox (not just the loaded 100-row page), so
 * keeping them cached for a few seconds prevents repeated full-inbox
 * aggregations on 10s background polls while invalidating immediately whenever
 * any message, chat, lead, booking, or follow-up changes for that tenant.
 */

const TTL_MS = 15000;
const MAX_ENTRIES = 1000;
const store = new Map();

function buildKey(tenantId, scopeKey = 'all', meKey = '') {
  return `${String(tenantId)}:${String(scopeKey)}:${String(meKey).trim().toLowerCase()}`;
}

function getCachedCounts(tenantId, scopeKey = 'all', meKey = '') {
  if (!tenantId) return null;
  const key = buildKey(tenantId, scopeKey, meKey);
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at >= TTL_MS) {
    store.delete(key);
    return null;
  }
  return entry.counts;
}

function setCachedCounts(tenantId, scopeKey = 'all', meKey = '', counts = null) {
  if (!tenantId || !counts) return;
  if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(buildKey(tenantId, scopeKey, meKey), {
    at: Date.now(),
    counts,
  });
}

function invalidateTenantChatCounts(tenantId) {
  if (!tenantId) {
    store.clear();
    return;
  }
  const prefix = `${String(tenantId)}:`;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

module.exports = {
  TTL_MS,
  getCachedCounts,
  setCachedCounts,
  invalidateTenantChatCounts,
};
