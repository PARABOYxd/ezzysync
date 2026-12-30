/** Shared helpers for the monitoring console: cache, HTTP, redaction, input checks. */

const SECRET_ENV_NAMES = [
  'RAILWAY_API_TOKEN',
  'RENDER_API_KEY',
  'R2_SECRET_ACCESS_KEY',
  'R2_ACCESS_KEY_ID',
  'DATABASE_URL',
  'DEV_DATABASE_URL',
  'MAIN_DATABASE_URL',
  'JWT_SECRET',
  'MAIN_CRM_JWT_SECRET',
  'SMTP_PASS',
  'RESEND_API_KEY',
  'GEMINI_API_KEY',
  'GMAIL_APP_PASSWORD',
];

/**
 * Removes credentials from text that came from a log or a provider's error.
 * Server logs are printed by many programs, so nothing guarantees that a
 * token or a database URL never ends up in one.
 */
function redact(text) {
  let out = String(text ?? '');
  for (const name of SECRET_ENV_NAMES) {
    const value = process.env[name];
    if (value && value.length >= 8) out = out.split(value).join('[REDACTED]');
  }
  return out
    .replace(/\b((?:postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?|amqps?):\/\/)[^\s"'@/]+@/gi, '$1[REDACTED]@')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/\bAIza[A-Za-z0-9_-]{30,}/g, '[REDACTED]')
    .replace(/([?&](?:key|token|access_token|api_key|secret|signature|sig)=)[^&\s"'\\]+/gi, '$1[REDACTED]');
}

// ---------------------------------------------------------------------------
// In-memory cache
// ---------------------------------------------------------------------------

const cache = new Map();
/** A refresh click within this time of the last load reuses it, so repeated clicks cannot flood a provider. */
const MIN_REFRESH_MS = 5000;
/** Failures are kept only briefly, so a fixed token or a woken database shows up quickly. */
const FAILURE_TTL_MS = 20000;

/**
 * Returns `load()`'s result, reused for `ttlMs`. Simultaneous callers share
 * one load. `load` must resolve to an object; `{ ok: false }` marks a failure.
 */
async function cached(key, ttlMs, refresh, load) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit) {
    if (hit.pending) return hit.pending;
    const age = now - hit.at;
    const ttl = hit.value.ok === false ? Math.min(ttlMs, FAILURE_TTL_MS) : ttlMs;
    if (refresh ? age < MIN_REFRESH_MS : age < ttl) return hit.value;
  }
  const pending = Promise.resolve()
    .then(load)
    .then((value) => {
      const stamped = { ...value, fetchedAt: new Date().toISOString() };
      cache.set(key, { at: Date.now(), value: stamped });
      return stamped;
    })
    .catch((err) => {
      cache.delete(key);
      throw err;
    });
  cache.set(key, { pending });
  return pending;
}

const clearCache = () => cache.clear();

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

/** An error whose message is safe and useful to show in the console. */
class ProviderError extends Error {
  constructor(message, code = 'error') {
    super(message);
    this.code = code;
  }
}

async function fetchJson(provider, url, options = {}, timeoutMs = 15000) {
  let res;
  let text;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    text = await res.text();
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    throw new ProviderError(timedOut ? `${provider} did not answer in time.` : `Could not reach ${provider}.`, 'unreachable');
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProviderError(`${provider} rejected the API token. Check that it is correct and not expired.`, 'unauthorized');
  }
  if (res.status === 429) throw new ProviderError(`${provider} is limiting requests right now. Try again in a minute.`, 'rate_limited');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ProviderError(`${provider} returned an unexpected answer (HTTP ${res.status}).`);
  }
  // GraphQL reports its own errors in the body, sometimes with HTTP 400.
  if (!res.ok && !body.errors) {
    throw new ProviderError(`${provider} error (HTTP ${res.status}): ${redact(body.message || 'unknown').slice(0, 200)}`);
  }
  return body;
}

/** Turns any failure into the `{ ok: false }` shape the console shows as a badge. */
function failure(err, label) {
  if (!(err instanceof ProviderError)) console.error(`[Monitor] ${label} failed:`, redact(err?.stack || err));
  return {
    ok: false,
    configured: true,
    reason: err instanceof ProviderError ? err.code : 'error',
    message: err instanceof ProviderError ? err.message : `Could not load ${label}.`,
  };
}

const notConfigured = (message) => ({ ok: false, configured: false, reason: 'not_configured', message });

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

/** A bad filter value: answered with 400 and this message. */
class InputError extends Error {}

const isTrue = (v) => v === '1' || v === 'true';
/** Query values can arrive as arrays or objects (?a=1&a=2); only plain strings are accepted. */
const str = (v) => (typeof v === 'string' ? v.trim() : '');

function clampInt(v, fallback, min, max) {
  const n = Number.parseInt(str(v), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** A positive amount from an env var, or null when unset or not a number. */
function envNumber(name) {
  const raw = (process.env[name] || '').trim();
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) && n >= 0 ? n : null;
}

const envList = (name) => (process.env[name] || '').split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  redact, cached, clearCache, ProviderError, fetchJson, failure, notConfigured,
  InputError, isTrue, str, clampInt, envNumber, envList,
};
