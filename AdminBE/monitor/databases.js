const { Pool } = require('pg');
const { pool: primaryPool } = require('../db');
const { InputError, ProviderError, notConfigured, str } = require('./util');

/**
 * The databases the console can look at.
 *   prod - the database this admin server already uses (DATABASE_URL)
 *   dev  - an optional second one (DEV_DATABASE_URL)
 * Every read runs in a READ ONLY transaction with a time limit, so the
 * console can never change data or hold up the CRM with a slow search.
 */
const STATEMENT_TIMEOUT_MS = 15000;
const DEFAULT_PRIMARY_URL = 'localhost';

let devPool = null;
let devPoolUrl = '';

const isLocalHost = (host) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function getDevPool() {
  const url = (process.env.DEV_DATABASE_URL || '').trim();
  if (!url) return null;
  if (devPool && devPoolUrl === url) return devPool;
  let connectionString = url;
  try {
    // sslmode in the URL would override the ssl option below.
    const parsed = new URL(url);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('channel_binding');
    connectionString = parsed.toString();
  } catch {
    throw new ProviderError('DEV_DATABASE_URL is not a valid database URL.');
  }
  devPool = new Pool({
    connectionString,
    ssl: isLocalHost(hostOf(url)) ? false : { rejectUnauthorized: false },
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
  });
  // Hosted databases that sleep drop idle connections; without a listener
  // that error would stop the whole admin server.
  devPool.on('error', (err) => console.warn('[Monitor] Dev database connection closed:', err.code || err.message));
  devPoolUrl = url;
  return devPool;
}

function parseTarget(value) {
  const target = str(value) || 'prod';
  if (target !== 'prod' && target !== 'dev') throw new InputError('Environment must be prod or dev.');
  return target;
}

/** Where a database is hosted, from its address. Never exposes the address itself. */
function hostedOn(target) {
  const host = hostOf(target === 'dev' ? process.env.DEV_DATABASE_URL : process.env.DATABASE_URL) || (target === 'prod' ? DEFAULT_PRIMARY_URL : '');
  if (isLocalHost(host)) return 'Local';
  if (/(^|\.)(rlwy\.net|railway\.internal|railway\.app)$/.test(host)) return 'Railway';
  if (/\.neon\.tech$/.test(host)) return 'Neon';
  if (/(^dpg-|\.render\.com$)/.test(host)) return 'Render';
  return host ? 'Other host' : null;
}

const isConfigured = (target) => target === 'prod' || Boolean((process.env.DEV_DATABASE_URL || '').trim());

const DEV_NOT_CONFIGURED = notConfigured('Development database is not configured. Add DEV_DATABASE_URL on the admin server.');

/** Readable reason for a database failure. The raw error can hold host and user names. */
function toDbError(err) {
  if (err instanceof ProviderError || err instanceof InputError) return err;
  const code = err?.code || '';
  if (code === '42P01' || code === '42703') return new ProviderError('This database does not have the needed tables yet.', 'missing_table');
  if (code === '57014') return new ProviderError('The search took too long. Choose a shorter date range.', 'timeout');
  if (code === '28P01' || code === '28000') return new ProviderError('The database rejected the user name or password.', 'unauthorized');
  if (code === 'ENOTFOUND') return new ProviderError('Database address not found. Copy the database URL again from its provider.', 'wrong_address');
  if (
    /^(ECONN|ETIMEDOUT|EHOSTUNREACH|EAI_AGAIN|08|57P)/.test(code) ||
    /timeout|terminated|connection|endpoint|suspended/i.test(err?.message || '')
  ) {
    return new ProviderError('Database is paused or cannot be reached.', 'unreachable');
  }
  return err;
}

/** Runs `fn(query)` in a read-only transaction on the chosen database. */
async function readOnly(target, fn) {
  let client;
  let broken = null;
  try {
    client = await (target === 'dev' ? getDevPool() : primaryPool).connect();
    await client.query('BEGIN READ ONLY');
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
    const result = await fn((text, params) => client.query(text, params));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch((e) => { broken = e; });
    throw toDbError(err);
  } finally {
    // A connection that could not even roll back is thrown away, not reused.
    client?.release(broken || undefined);
  }
}

module.exports = { parseTarget, readOnly, hostedOn, isConfigured, DEV_NOT_CONFIGURED };
