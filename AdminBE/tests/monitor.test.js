/**
 * Monitoring console, end to end: real Postgres (a throwaway local database),
 * with Railway, Render and R2 answered by fakes shaped like their real APIs.
 * Run: npm test   (needs Postgres on this computer; TEST_PG_URL to change it)
 */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Client } = require('pg');

const ADMIN_URL = process.env.TEST_PG_URL || 'postgresql://postgres:root@localhost:5432/postgres';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(ADMIN_URL).hostname), 'Tests only run on a local database');

const DB_NAME = `ezzysync_admin_test_${process.pid}`;
const TEST_URL = Object.assign(new URL(ADMIN_URL), { pathname: `/${DB_NAME}` }).toString();
const SECRETS = {
  RAILWAY_API_TOKEN: 'railway-secret-token-123',
  RENDER_API_KEY: 'rnd_secret_key_456789',
  R2_SECRET_ACCESS_KEY: 'r2-secret-access-key-789',
  R2_ACCESS_KEY_ID: 'r2-access-key-id-000',
};
// Set before the app loads, so nothing from a developer's .env is used.
Object.assign(process.env, {
  DATABASE_URL: TEST_URL, PGSSL: 'false', JWT_SECRET: 'test-jwt-secret-value', DEV_DATABASE_URL: '', DEFAULT_TRIAL_DAYS: '14',
  RAILWAY_API_TOKEN: '', RENDER_API_KEY: '', RAILWAY_PROJECTS: '', RAILWAY_MONTHLY_LIMIT_USD: '',
  R2_ACCOUNT_ID: '', R2_ENDPOINT: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET_NAME: '', R2_BUCKET: '',
  R2_PRIVATE_BUCKET_NAME: '', R2_SECONDARY_BUCKETS: '',
  AI_COST_PER_CREDIT_INR: '', AI_MONTHLY_BUDGET_INR: '', AI_PREPAY_BALANCE_INR: '', AI_PREPAY_BALANCE_DATE: '',
});

const express = require('express');
const jwt = require('jsonwebtoken');
const { pool, query, initDb } = require('../db');
const { clearCache } = require('../monitor/util');
const { takeSnapshot } = require('../monitor/aiSnapshots');

const realFetch = globalThis.fetch;
const TENANT = '11111111-1111-4111-8111-111111111111';
const TENANT2 = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const NORMAL = '44444444-4444-4444-8444-444444444444';

let server;
let base;
let r2Server;
let r2Requests = [];
let outside = []; // requests made to Railway and Render
let railwayReply;
let renderReply;

const tokenFor = (userId, isSuperAdmin = true) => jwt.sign({ userId, isSuperAdmin }, process.env.JWT_SECRET);
const call = (path, token = tokenFor(ADMIN)) =>
  realFetch(`${base}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const getJson = async (path) => {
  const res = await call(path);
  const text = await res.text();
  for (const secret of [...Object.values(SECRETS), TEST_URL]) assert.ok(!text.includes(secret), `secret leaked by ${path}`);
  return { status: res.status, body: JSON.parse(text) };
};
const edges = (...items) => ({ edges: items.map((node) => ({ node })) });
const addLog = (level, message, context = {}, extra = {}) =>
  query('INSERT INTO app_logs (tenant_id, level, message, context, req_id, created_at) VALUES ($1,$2,$3,$4,$5,COALESCE($6, now()))', [
    extra.tenantId || null, level, message, JSON.stringify(context), extra.reqId || null, extra.at || null,
  ]);

/** A bucket shaped like the CRM's: vouchers/<agency id>/hotels/<file>. */
function filesBucket(url, res) {
  const key = decodeURIComponent(url.pathname.slice('/files-bucket/'.length));
  if (key) {
    if (key === 'gone.pdf') {
      res.statusCode = 404;
      return res.end('<Error><Code>NoSuchKey</Code><Message>x</Message></Error>');
    }
    // A stored type that must not be trusted.
    res.setHeader('Content-Type', 'text/html');
    return res.end(`content of ${key}`);
  }
  const prefix = url.searchParams.get('prefix') || '';
  assert.equal(url.searchParams.get('delimiter'), '/');
  const file = (k) => `<Contents><Key>${prefix}${k}</Key><Size>10</Size><LastModified>2026-12-26T00:00:00.000Z</LastModified></Contents>`;
  const second = url.searchParams.get('continuation-token');
  if (prefix === 'vouchers/') return res.end(`<ListBucketResult><IsTruncated>false</IsTruncated><CommonPrefixes><Prefix>vouchers/${TENANT}/</Prefix></CommonPrefixes><CommonPrefixes><Prefix>vouchers/other/</Prefix></CommonPrefixes></ListBucketResult>`);
  return res.end(`<ListBucketResult><IsTruncated>${!second}</IsTruncated>${second ? '' : '<NextContinuationToken>next==</NextContinuationToken>'}${second ? file('page2.pdf') : file('') + file('a.jpg') + file('evil.html') + file('x.svg')}</ListBucketResult>`);
}

before(async () => {
  const admin = new Client(ADMIN_URL);
  await admin.connect();
  await admin.query(`CREATE DATABASE ${DB_NAME}`);
  await admin.end();
  await query(`
    CREATE TABLE plans (id text PRIMARY KEY, can_use_ai boolean, ai_actions_per_month int);
    CREATE TABLE tenants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, name text, company_name text,
      plan_id text, plan_expires_at timestamptz, created_at timestamptz DEFAULT now());
    CREATE TABLE users (id uuid PRIMARY KEY, email text, name text);
    CREATE TABLE app_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, level text, message text,
      context jsonb, req_id text, created_at timestamptz DEFAULT now());
    CREATE TABLE ai_usage_monthly (tenant_id uuid, period text, used int, updated_at timestamptz DEFAULT now(), PRIMARY KEY (tenant_id, period));
    CREATE TABLE ai_wallets (tenant_id uuid PRIMARY KEY, balance int);
    CREATE TABLE ai_wallet_transactions (id uuid DEFAULT gen_random_uuid(), tenant_id uuid, type text, credits int, created_at timestamptz DEFAULT now());
    INSERT INTO plans VALUES ('STARTER', true, 2000);
  `);
  await initDb();
  await query(`
    INSERT INTO users (id, email, name, is_super_admin) VALUES ('${ADMIN}', 'boss@test.local', 'Boss', true), ('${NORMAL}', 'agent@test.local', 'Agent', false);
    INSERT INTO tenants (id, email, name, company_name, plan_id) VALUES
      ('${TENANT}', 'a@test.local', 'A', 'Alpha Travels', 'STARTER'), ('${TENANT2}', 'b@test.local', 'B', 'Beta Tours', 'FREE');
  `);

  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    outside.push({ url: target, options });
    const reply = target.includes('railway.com') ? railwayReply(JSON.parse(options.body)) : renderReply(new URL(target));
    if (reply instanceof Error) throw reply;
    return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status || 200 });
  };

  // R2 speaks the S3 protocol. "big-bucket" answers in two pages.
  r2Server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    r2Requests.push({ method: req.method, url });
    if (url.pathname.startsWith('/files-bucket')) return filesBucket(url, res);
    const file = (size) => `<Contents><Key>f</Key><Size>${size}</Size></Contents>`;
    res.setHeader('Content-Type', 'application/xml');
    if (url.pathname.startsWith('/secret-bucket')) {
      res.statusCode = 403;
      return res.end('<Error><Code>AccessDenied</Code><Message>no</Message></Error>');
    }
    const second = url.searchParams.get('continuation-token');
    const more = url.pathname.startsWith('/big-bucket') && !second;
    return res.end(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? '<NextContinuationToken>n</NextContinuationToken>' : ''}${file(second ? 500000000 : 1000000000)}</ListBucketResult>`);
  });
  await new Promise((r) => r2Server.listen(0, '127.0.0.1', r));

  const app = express();
  app.use('/api/monitor', require('../monitor/routes'));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api/monitor`;
});

after(async () => {
  globalThis.fetch = realFetch;
  server?.close();
  r2Server?.close();
  await pool.end();
  const admin = new Client(ADMIN_URL);
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  await admin.end();
});

const CONFIGURABLE = ['DEV_DATABASE_URL', 'RAILWAY_API_TOKEN', 'RENDER_API_KEY', 'RAILWAY_PROJECTS', 'R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET_NAME', 'R2_SECONDARY_BUCKETS', 'AI_COST_PER_CREDIT_INR', 'AI_MONTHLY_BUDGET_INR', 'AI_PREPAY_BALANCE_INR', 'AI_PREPAY_BALANCE_DATE'];
beforeEach(async () => {
  for (const name of CONFIGURABLE) process.env[name] = '';
  outside = [];
  clearCache();
  await query('TRUNCATE app_logs, ai_usage_monthly, ai_wallets, ai_wallet_transactions, admin_ai_usage_daily');
});

const ALL_PATHS = ['/files', '/files/open?key=a.jpg', '/overview', '/logs', '/logs/export', '/agencies', '/server-logs', '/storage', '/ai'];

test('every endpoint needs a super admin', async () => {
  for (const path of ALL_PATHS) {
    assert.equal((await call(path, null)).status, 401, path);
    assert.equal((await call(path, 'garbage')).status, 401, path);
    assert.equal((await call(path, tokenFor(NORMAL, false))).status, 403, path);
    // A token that claims to be an admin for a user who is not one.
    assert.equal((await call(path, tokenFor(NORMAL, true))).status, 403, path);
  }
});

test('nothing configured: every part says so and nothing outside is called', async () => {
  const overview = (await getJson('/overview')).body;
  assert.equal(overview.prod.hosting.configured, false);
  assert.equal(overview.dev.hosting.configured, false);
  assert.equal(overview.dev.database.configured, false);
  assert.equal(overview.prod.database.ok, true);
  assert.equal(overview.prod.database.hostedOn, 'Local');
  for (const path of ['/logs?env=dev', '/ai?env=dev', '/agencies?env=dev', '/server-logs?env=prod', '/server-logs?env=dev']) {
    const { status, body } = await getJson(path);
    assert.equal(status, 200, path);
    assert.equal(body.configured, false, path);
  }
  const storage = (await getJson('/storage?env=dev')).body;
  assert.equal(storage.database.configured, false);
  assert.equal(storage.r2.configured, false);
  assert.equal((await call('/logs/export?env=dev')).status, 503);
  assert.equal(outside.length, 0);
});

test('an unreachable dev database is reported, and production still works', async () => {
  process.env.DEV_DATABASE_URL = 'postgresql://someuser:dbpassword1@127.0.0.1:1/none?sslmode=require';
  const { status, body } = await getJson('/overview');
  assert.equal(status, 200);
  assert.equal(body.dev.database.reason, 'unreachable');
  assert.ok(!JSON.stringify(body).includes('someuser'));
  assert.equal(body.prod.database.ok, true);
  assert.equal((await getJson('/logs?env=dev')).body.reason, 'unreachable');
  process.env.DEV_DATABASE_URL = 'postgresql://someuser:dbpassword1@no-such-host.invalid/none';
  assert.equal((await getJson('/logs?env=dev')).body.reason, 'wrong_address');
});

test('dev database reads work and cannot write', async () => {
  process.env.DEV_DATABASE_URL = TEST_URL;
  await addLog('warn', 'from dev');
  assert.equal((await getJson('/logs?env=dev')).body.logs[0].message, 'from dev');
  const { readOnly } = require('../monitor/databases');
  for (const target of ['prod', 'dev']) {
    await assert.rejects(readOnly(target, (q) => q('DELETE FROM app_logs')), /read-only/);
  }
  assert.equal((await getJson('/logs')).body.pagination.total, 1);
});

test('log filters, search and pages', async () => {
  await addLog('error', 'Payment failed', { err: { message: 'boom 100% sure', stack: 'at pay.js:10' }, req: { method: 'POST', url: '/api/pay' } }, { tenantId: TENANT, reqId: 'req-77' });
  await addLog('fatal', 'Process stopped');
  await addLog('warn', 'Slow query', { err: { 0: 't', 1: 'i', 2: 'm', 3: 'e', 4: 'o', 5: 'u', 6: 't' } }, { tenantId: TENANT2 });
  await addLog('warn', 'Old one', {}, { at: '2020-01-01T00:00:00Z' });
  const total = async (qs) => (await getJson(`/logs?${qs}`)).body.pagination.total;
  assert.equal(await total(''), 4);
  assert.equal(await total('level=error'), 2, 'fatal counts as an error');
  assert.equal(await total('level=warn'), 2);
  assert.equal(await total('level=info'), 0);
  assert.equal(await total(`tenantId=${TENANT}`), 1);
  assert.equal(await total('search=pay.js'), 1, 'stack');
  assert.equal(await total('search=REQ-77'), 1, 'request id');
  assert.equal(await total('search=%2Fapi%2Fpay'), 1, 'endpoint');
  assert.equal(await total('search=100%25'), 1, 'percent sign is not a wildcard');
  assert.equal(await total('search=%25'), 1);
  assert.equal(await total(`search=${encodeURIComponent("' OR 1=1 --")}`), 0);
  assert.equal(await total('from=2021-01-01'), 3);
  assert.equal(await total('to=2021-01-01'), 1);

  const page2 = (await getJson('/logs?limit=3&page=2')).body;
  assert.equal(page2.logs.length, 1);
  assert.equal(page2.pagination.totalPages, 2);
  const row = (await getJson(`/logs?tenantId=${TENANT}`)).body.logs[0];
  assert.equal(row.agency, 'Alpha Travels');
  assert.equal(row.endpoint, 'POST /api/pay');
  assert.equal(row.error, 'boom 100% sure');
  assert.equal((await getJson('/logs?search=Slow')).body.logs[0].error, 'timeout', 'letter-by-letter error is joined');
});

test('bad filter values are refused', async () => {
  for (const qs of ['level=nope', 'level=constructor', 'tenantId=abc', 'from=xyz', 'from=2026-02-01&to=2026-01-01', 'env=staging']) {
    assert.equal((await getJson(`/logs?${qs}`)).status, 400, qs);
  }
  assert.equal((await getJson('/logs/export?format=exe')).status, 400);
  assert.equal((await getJson('/logs?limit=999999')).body.pagination.limit, 200);
  assert.equal((await getJson('/logs?page=-5&limit=abc&search[]=x')).status, 200);
});

test('credentials inside a log are hidden', async () => {
  const jwtText = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiIxIn0.abcDEF123_-';
  await addLog('error', `connect postgres://root:hunter2pass@db.host/x ${jwtText}`, { err: { message: 'Bearer abcdefghijklmnop', url: 'https://g.co/?key=AIzaSecretKey1' } });
  for (const path of ['/logs', '/logs/export?format=json', '/logs/export?format=csv']) {
    const text = await (await call(path)).text();
    for (const secret of ['hunter2pass', jwtText, 'abcdefghijklmnop', 'AIzaSecretKey1']) assert.ok(!text.includes(secret), `${path}: ${secret}`);
  }
});

test('export: filters, formula safety, row cap', async () => {
  await addLog('error', '=HYPERLINK("http://evil","x")');
  await addLog('warn', 'नमस्ते, "quoted"\nline');
  const csvRes = await call('/logs/export?format=csv');
  assert.match(csvRes.headers.get('content-type'), /text\/csv/);
  assert.match(csvRes.headers.get('content-disposition'), /attachment; filename="ezzysync-prod-logs-.*\.csv"/);
  const csv = Buffer.from(await csvRes.arrayBuffer()).toString('utf8');
  assert.ok(csv.startsWith('\uFEFF"Time (UTC)"'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://evil"",""x"")"`));
  assert.ok(csv.includes('"नमस्ते, ""quoted""\nline"'));
  const json = await (await call('/logs/export?format=json&level=warn')).json();
  assert.equal(json.length, 1);
  await query(`INSERT INTO app_logs (level, message, context) SELECT 'warn', 'n' || g, '{}' FROM generate_series(1, 5100) g`);
  assert.equal((await (await call('/logs/export?format=json')).json()).length, 5000);
});

// ------------------------------------------------------------------ hosting

const deployment = (id, status, extra = {}) => ({ id, status, createdAt: '2026-12-26T01:00:00Z', deploymentStopped: false, meta: { commitHash: 'abcdef1234567', commitMessage: 'Fix\nbody', branch: 'main' }, ...extra });
function healthyRailway({ query: q, variables }) {
  const data = (d) => ({ body: { data: d } });
  if (q.includes('projects(first') && !q.includes('me {')) {
    return data({ projects: edges({ id: 'p1', name: 'main-project', workspaceId: 'w1', environments: edges({ id: 'e0', name: 'staging' }, { id: 'e1', name: 'production' }) }, { id: 'p2', name: 'old-project', workspaceId: 'w1', environments: edges({ id: 'e2', name: 'production' }) }) });
  }
  if (q.includes('environment(id')) {
    if (variables.id === 'e2') return data({ environment: { serviceInstances: edges(), volumeInstances: edges() } });
    assert.equal(variables.id, 'e1');
    return data({ environment: {
      serviceInstances: edges(
        { serviceId: 's1', serviceName: 'ezzysync', latestDeployment: deployment('d2', 'FAILED'), activeDeployments: [deployment('d1', 'SUCCESS')] },
        { serviceId: 's2', serviceName: 'stunning-emotion', latestDeployment: deployment('d3', 'CRASHED'), activeDeployments: [] },
        { serviceId: 's3', serviceName: 'Postgres', latestDeployment: null, activeDeployments: [] }
      ),
      volumeInstances: edges({ serviceId: 's3', currentSizeMB: 240, sizeMB: 480, state: 'READY', volume: { name: 'postgres-volume' } }),
    } });
  }
  if (q.includes('metrics(')) return data({ metrics: [{ measurement: 'CPU_USAGE', tags: { serviceId: 's1' }, values: [{ ts: 1, value: 0.1 }, { ts: 2, value: 0.3 }] }] });
  if (q.includes('workspace(')) return data({ workspace: { name: 'W', plan: 'HOBBY', customer: { currentUsage: 2.5, billingPeriod: { start: 'a', end: 'b' }, usageLimit: null } } });
  if (q.includes('buildLogs(')) return data({ logs: [{ timestamp: 't', severity: 'info', message: `build ${variables.id}` }] });
  if (q.includes('deploymentLogs(')) return data({ logs: [{ timestamp: 't', severity: 'error', message: `\u001b[31mrun\u001b[0m ${variables.id} token ${SECRETS.RAILWAY_API_TOKEN}` }] });
  throw new Error(`unexpected query ${q}`);
}

test('Railway: status, disk, usage and logs', async () => {
  process.env.RAILWAY_API_TOKEN = SECRETS.RAILWAY_API_TOKEN;
  railwayReply = healthyRailway;
  const { hosting } = (await getJson('/overview')).body.prod;
  assert.equal(hosting.ok, true);
  const [crm, admin, pg] = hosting.services;
  assert.equal(crm.state, 'running', 'the old deployment still serves after a failed deploy');
  assert.equal(crm.latestDeployment.status, 'FAILED');
  assert.equal(crm.latestDeployment.commit, 'abcdef1');
  assert.equal(crm.latestDeployment.commitMessage, 'Fix');
  assert.equal(crm.cpu.now, 0.3);
  assert.equal(crm.memoryGb, null);
  assert.equal(admin.state, 'down');
  assert.equal(pg.state, 'not_deployed');
  assert.equal(hosting.volumes[0].percent, 50);
  assert.equal(hosting.billing.workspaces.length, 1, 'one workspace is counted once');
  assert.equal(hosting.billing.workspaces[0].percent, 50);

  const count = outside.length;
  await getJson('/overview');
  assert.equal(outside.length, count, 'second load comes from the cache');

  const run = (await getJson('/server-logs?env=prod&serviceId=s1')).body;
  assert.equal(run.lines[0].text, 'run d1 token [REDACTED]');
  assert.equal((await getJson('/server-logs?env=prod&serviceId=s1&type=build')).body.lines[0].text, 'build d2');
  assert.deepEqual((await getJson('/server-logs?env=prod&serviceId=s3')).body.lines, []);
  assert.equal((await getJson('/server-logs?env=prod&serviceId=someone-elses')).status, 400);

  process.env.RAILWAY_PROJECTS = 'old-project';
  clearCache();
  assert.equal((await getJson('/overview')).body.prod.hosting.services.length, 0);
});

test('Railway and Render failures become a message', async () => {
  process.env.RAILWAY_API_TOKEN = SECRETS.RAILWAY_API_TOKEN;
  process.env.RENDER_API_KEY = SECRETS.RENDER_API_KEY;
  const reasons = async () => {
    clearCache();
    const { status, body } = await getJson('/overview');
    assert.equal(status, 200);
    return [body.prod.hosting.reason, body.dev.hosting.reason];
  };
  railwayReply = () => ({ body: { errors: [{ message: 'Not Authorized' }], data: null } });
  renderReply = () => ({ status: 401, body: { message: 'Unauthorized' } });
  assert.deepEqual(await reasons(), ['unauthorized', 'unauthorized']);
  railwayReply = renderReply = () => ({ status: 429, body: {} });
  assert.deepEqual(await reasons(), ['rate_limited', 'rate_limited']);
  railwayReply = renderReply = () => new TypeError('fetch failed');
  assert.deepEqual(await reasons(), ['unreachable', 'unreachable']);
  railwayReply = renderReply = () => ({ status: 502, body: '<html>bad gateway</html>' });
  assert.deepEqual(await reasons(), ['error', 'error']);
  railwayReply = () => ({ body: { data: {} } });
  renderReply = () => ({ body: {} });
  assert.deepEqual(await reasons(), ['error', 'error']);
  // Billing alone refused: services are still shown.
  railwayReply = (r) => (r.query.includes('workspace(') || r.query.includes('metrics(') ? { body: { errors: [{ message: 'Not Authorized' }] } } : healthyRailway(r));
  clearCache();
  const { hosting } = (await getJson('/overview')).body.prod;
  assert.equal(hosting.ok, true);
  assert.equal(hosting.billing.ok, false);
  assert.equal(hosting.services[0].cpu, null);
});

test('Render: status, databases and paged logs', async () => {
  process.env.RENDER_API_KEY = SECRETS.RENDER_API_KEY;
  renderReply = (url) => {
    if (url.pathname === '/v1/services') {
      return { body: [
        { service: { id: 'srv-1', ownerId: 'own-1', name: 'ezzysync', type: 'web_service', suspended: 'not_suspended', branch: 'dev', serviceDetails: { region: 'singapore', plan: 'free' } } },
        { service: { id: 'srv-2', ownerId: 'own-1', name: 'ezzysync-admin-dev', type: 'web_service', suspended: 'suspended' } },
        { service: { id: 'srv-3', ownerId: 'own-1', name: 'broken', type: 'web_service', suspended: 'not_suspended' } },
      ] };
    }
    if (url.pathname === '/v1/postgres') return { body: [{ postgres: { id: 'dpg-1', name: 'ezzysync-db', status: 'available', suspended: 'not_suspended', owner: { id: 'own-1', email: 'x@y.z' }, diskSizeGB: 1 } }] };
    if (url.pathname === '/v1/services/srv-3/deploys') return { status: 500, body: { message: 'x' } };
    if (url.pathname.endsWith('/deploys')) return { body: [{ deploy: { id: 'dep-1', status: 'live', createdAt: 'x', commit: { id: '1234567890', message: 'Hello' } } }] };
    if (url.pathname === '/v1/logs') {
      assert.equal(url.searchParams.get('ownerId'), 'own-1');
      const first = !url.searchParams.get('endTime').startsWith('2020');
      const n = Number(url.searchParams.get('limit'));
      return { body: { hasMore: first, nextStartTime: '2019-01-01T00:00:00Z', nextEndTime: '2020-01-01T00:00:00Z',
        logs: Array.from({ length: Math.min(n, 100) }, (_, i) => ({ id: `${i}`, timestamp: first ? '2026-01-02' : '2026-01-01', message: first ? 'new' : 'old', labels: [{ name: 'level', value: 'info' }] })) } };
    }
    throw new Error(url.pathname);
  };
  const body = (await getJson('/overview')).body.dev.hosting;
  assert.deepEqual(body.services.map((s) => s.state), ['running', 'suspended', 'unknown']);
  assert.equal(body.databases[0].state, 'running');
  assert.ok(!JSON.stringify(body).includes('x@y.z'));
  const logs = (await getJson('/server-logs?env=dev&serviceId=srv-1&limit=150')).body.lines;
  assert.equal(logs.length, 150);
  assert.equal(logs[0].text, 'old', 'oldest first');
  assert.equal(logs[149].text, 'new');
  assert.equal((await getJson('/server-logs?env=dev&serviceId=dpg-1&limit=5')).body.lines.length, 5);
});

test('storage: database tables and R2 buckets', async () => {
  Object.assign(process.env, {
    R2_ENDPOINT: `http://127.0.0.1:${r2Server.address().port}`, R2_ACCESS_KEY_ID: SECRETS.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: SECRETS.R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME: 'main-bucket', R2_SECONDARY_BUCKETS: 'big-bucket, secret-bucket,main-bucket',
  });
  const { database, r2, volumes } = (await getJson('/storage')).body;
  assert.ok(database.bytes > 1e6);
  assert.ok(database.tables.some((t) => t.name === 'app_logs'));
  assert.equal(volumes.configured, false);
  assert.deepEqual(r2.buckets.map((b) => [b.name, b.ok]), [['main-bucket', true], ['big-bucket', true], ['secret-bucket', false]]);
  assert.equal(r2.bytes, 2.5e9);
  assert.equal(r2.objects, 3);
  assert.equal(r2.percent, 25);
  assert.equal(r2.freeBytesLeft, 7.5e9);
  assert.equal(r2.partial, true);
});

const useFilesBucket = () => Object.assign(process.env, {
  R2_ENDPOINT: `http://127.0.0.1:${r2Server.address().port}`, R2_ACCESS_KEY_ID: SECRETS.R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: SECRETS.R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME: 'files-bucket', R2_SECONDARY_BUCKETS: 'secret-bucket',
});

test('files: folders, agency names, pages and refusals', async () => {
  assert.equal((await getJson('/files')).body.configured, false);
  assert.equal((await call('/files/open?key=a.jpg')).status, 503);
  useFilesBucket();
  const top = (await getJson('/files?prefix=production/')).body;
  assert.deepEqual(top.files.map((f) => [f.name, f.type]), [['a.jpg', 'image/jpeg'], ['evil.html', null], ['x.svg', null]]);
  assert.equal(top.files[0].key, 'production/a.jpg');
  const next = (await getJson(`/files?prefix=production/&cursor=${encodeURIComponent(top.nextCursor)}`)).body;
  assert.deepEqual(next.files.map((f) => f.name), ['page2.pdf']);
  assert.equal(next.nextCursor, null);
  const vouchers = (await getJson('/files?prefix=vouchers/')).body;
  assert.deepEqual(vouchers.folders.map((f) => f.agency), ['Alpha Travels', null]);
  assert.equal((await getJson(`/files?prefix=vouchers/${TENANT}/`)).body.path[1].agency, 'Alpha Travels');
  assert.equal((await getJson('/files?bucket=not-ours')).status, 400);
  assert.equal((await getJson('/files?prefix=half')).status, 400);
  assert.equal((await getJson('/files?bucket=secret-bucket')).body.reason, 'unauthorized');
});

test('files: opening one is safe, and nothing can be changed', async () => {
  useFilesBucket();
  const jpg = await call('/files/open?key=production%2Fa.jpg');
  assert.equal(await jpg.text(), 'content of production/a.jpg');
  assert.equal(jpg.headers.get('content-type'), 'image/jpeg');
  assert.match(jpg.headers.get('content-security-policy'), /sandbox/);
  const html = await call('/files/open?key=evil.html');
  assert.equal(html.headers.get('content-type'), 'application/octet-stream', 'the stored text/html type is ignored');
  assert.match(html.headers.get('content-disposition'), /^attachment/);
  assert.equal((await call('/files/open?key=gone.pdf')).status, 404);
  assert.equal((await call('/files/open')).status, 400);
  assert.equal((await call('/files/open?bucket=not-ours&key=a.jpg')).status, 400);

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const path of ['/files', '/files/open?key=production%2Fa.jpg']) {
      const res = await realFetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${tokenFor(ADMIN)}` } });
      assert.equal(res.status, 404, `${method} ${path}`);
    }
  }
  assert.ok(r2Requests.length > 0 && r2Requests.every((r) => r.method === 'GET'), 'only reads ever reach R2');
  const source = require('node:fs').readFileSync(require.resolve('../monitor/r2'), 'utf8');
  assert.deepEqual([...new Set(source.match(/\b\w+Command\b/g))].sort(), ['GetObjectCommand', 'ListObjectsV2Command']);
});

// ----------------------------------------------------------------------- AI

const ist = (daysAgo = 0) => new Date(Date.now() + 5.5 * 3600e3 - daysAgo * 86400e3).toISOString().slice(0, 10);
const MONTH = ist().slice(0, 7);
const lastMonth = () => { const [y, m] = MONTH.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); };

test('AI credits: balances, daily counting and agencies', async () => {
  await query(`INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ('${TENANT}', '${MONTH}', 500), ('${TENANT2}', '${MONTH}', 320), ('${TENANT}', '${lastMonth()}', 1000)`);
  await query(`INSERT INTO ai_wallets VALUES ('${TENANT2}', 40)`);
  await query(`INSERT INTO ai_wallet_transactions (tenant_id, type, credits, created_at) VALUES
    ('${TENANT2}', 'debit', -12, now()), ('${TENANT2}', 'refund', 2, now()), ('${TENANT2}', 'topup', 500, now()), ('${TENANT2}', 'debit', -99, now() - interval '70 days')`);

  let ai = (await getJson('/ai')).body;
  assert.equal(ai.totals.month, 830);
  assert.deepEqual(ai.agencies.map((a) => [a.name, a.creditsLeft, a.usedMonth, a.status]), [['Alpha Travels', 1500, 500, 'Active'], ['Beta Tours', 40, 330, 'Trial']]);
  if (!ist().endsWith('-01')) assert.equal(ai.totals.today, null, 'unknown before daily counting starts, not zero');

  // Yesterday's total was 450 for the first agency; the second had used nothing.
  if (!ist().endsWith('-01')) {
    await query(`INSERT INTO admin_ai_usage_daily (tenant_id, day, period, used) VALUES ('${TENANT}', '${ist(1)}', '${ist(1).slice(0, 7)}', 450)`);
    await takeSnapshot();
    await takeSnapshot();
    clearCache();
    ai = (await getJson('/ai')).body;
    assert.equal(ai.totals.today, 50 + 320 + 10);
    assert.equal(ai.trackingSince, ist(1));
    assert.equal(ai.agencies[0].usedToday, 50);
  }
});

test('AI credits: 30 days across a month change', async () => {
  const start = ist(29);
  if (start.endsWith('-01') || start.slice(0, 7) !== lastMonth()) return; // depends on today's date
  await query(`INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ('${TENANT}', '${MONTH}', 100), ('${TENANT}', '${lastMonth()}', 1000)`);
  await query(`INSERT INTO admin_ai_usage_daily (tenant_id, day, period, used) VALUES ('${TENANT}', '${ist(30)}', '${ist(30).slice(0, 7)}', 700)`);
  const expected = ist(30).slice(0, 7) === lastMonth() ? 100 + 300 : 1100;
  assert.equal((await getJson('/ai')).body.totals.last30, expected);
});

test('AI failures are grouped by reason', async () => {
  const failedCall = '[aiService] All Gemini models failed to generate content';
  const spread = Object.fromEntries([...'timeout of 30000ms exceeded'].map((c, i) => [i, c]));
  await addLog('error', failedCall, { err: spread });
  await addLog('error', failedCall, { err: { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } } });
  await addLog('error', failedCall, {});
  await addLog('error', failedCall, { err: { error: { code: 400, status: 'INVALID_ARGUMENT' } } });
  await addLog('warn', '[aiService] Model gemini-old generateContent failed, trying next...', { err: { error: { code: 404 } } });
  await addLog('error', failedCall, { err: spread }, { at: new Date(Date.now() - 3 * 86400e3).toISOString() });
  await addLog('warn', '[aiService] Model gemini-x generateContent failed, trying next...', { err: { error: { code: 429 } } });
  await addLog('error', 'Something else');
  const { failures } = (await getJson('/ai')).body;
  assert.deepEqual(failures.calls, { today: 4, last7: 5, reasons: { limit: 1, timeout: 2, model: 0, rejected: 1, other: 1 } });
  assert.deepEqual(failures.attempts, { today: 2, last7: 2, reasons: { limit: 1, timeout: 0, model: 1, rejected: 0, other: 0 } });
});

test('AI budget: nothing invented when unset, correct when set', async () => {
  await query(`INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ('${TENANT}', '${MONTH}', 200)`);
  Object.assign(process.env, { AI_MONTHLY_BUDGET_INR: '500', AI_PREPAY_BALANCE_INR: '1000' });
  let { budget } = (await getJson('/ai')).body;
  assert.equal(budget.spentThisMonth, null);
  assert.equal(budget.prepayLeft, null);
  Object.assign(process.env, { AI_COST_PER_CREDIT_INR: '0.5', AI_PREPAY_BALANCE_DATE: `${MONTH}-01` });
  clearCache();
  ({ budget } = (await getJson('/ai')).body);
  assert.equal(budget.spentThisMonth, 100);
  assert.equal(budget.monthlyLeft, 400);
  assert.equal(budget.prepayLeft, 900);
  assert.equal(budget.prepayFromDate, true);
});
