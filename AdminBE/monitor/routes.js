const { pipeline } = require('node:stream');
const express = require('express');
const { requireSuperAdmin } = require('../auth');
const { parseTarget, readOnly, hostedOn, isConfigured, DEV_NOT_CONFIGURED } = require('./databases');
const { listLogs, exportLogs } = require('./logs');
const { getRailway, getRailwayLogs } = require('./railway');
const { getRender, getRenderLogs } = require('./render');
const { getStorage } = require('./storage');
const { getAi } = require('./ai');
const { listFiles, openFile } = require('./r2');
const { cached, clampInt, failure, InputError, isTrue, ProviderError, redact, str } = require('./util');

/**
 * System monitoring for the master admin, under /api/monitor.
 * A provider that is missing, down or misconfigured never fails a request:
 * its part of the answer is { ok: false, configured, message }.
 */
const router = express.Router();
router.use(requireSuperAdmin);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const LOG_LINES_MAX = 1000;

const handle = (label, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof InputError) return res.status(400).json({ error: err.message });
    console.error(`[Monitor] ${label} failed:`, redact(err?.stack || err));
    return res.status(500).json({ error: `Could not load ${label}.` });
  }
};

function pingDatabase(target, refresh) {
  if (!isConfigured(target)) return DEV_NOT_CONFIGURED;
  return cached(`db-ping:${target}`, 60 * 1000, refresh, async () => {
    try {
      const started = Date.now();
      const { rows } = await readOnly(target, (query) => query('SELECT pg_database_size(current_database())::float8 AS bytes'));
      return { ok: true, configured: true, hostedOn: hostedOn(target), bytes: rows[0].bytes, responseMs: Date.now() - started };
    } catch (err) {
      return { ...failure(err, 'database'), hostedOn: hostedOn(target) };
    }
  });
}

/** Both environments side by side. */
router.get('/overview', handle('the overview', async (req, res) => {
  const refresh = isTrue(req.query.refresh);
  const [railway, render, prodDb, devDb] = await Promise.all([
    getRailway(refresh),
    getRender(refresh),
    pingDatabase('prod', refresh),
    pingDatabase('dev', refresh),
  ]);
  res.json({ prod: { hosting: railway, database: prodDb }, dev: { hosting: render, database: devDb } });
}));

/** Runs a log query; an unavailable database becomes a normal answer with a reason. */
async function withLogDatabase(target, fn) {
  if (!isConfigured(target)) return DEV_NOT_CONFIGURED;
  try {
    return await fn();
  } catch (err) {
    if (err instanceof InputError) throw err;
    return failure(err, 'logs');
  }
}

router.get('/logs', handle('logs', async (req, res) => {
  const target = parseTarget(req.query.env);
  const result = await withLogDatabase(target, async () => ({
    ok: true,
    configured: true,
    hostedOn: hostedOn(target),
    ...(await listLogs(target, req.query)),
  }));
  res.json(result);
}));

router.get('/logs/export', handle('the log export', async (req, res) => {
  const target = parseTarget(req.query.env);
  const file = await withLogDatabase(target, () => exportLogs(target, req.query));
  if (file.ok === false) return res.status(503).json({ error: file.message });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  res.set('Content-Type', file.type);
  res.set('Content-Disposition', `attachment; filename="ezzysync-${target}-logs-${stamp}.${file.ext}"`);
  return res.send(file.body);
}));

/** Agencies for the log filter, from the chosen database. */
router.get('/agencies', handle('agencies', async (req, res) => {
  const target = parseTarget(req.query.env);
  const result = await withLogDatabase(target, async () => {
    const { rows } = await readOnly(target, (query) =>
      query(`SELECT id, COALESCE(NULLIF(company_name, ''), name) AS name FROM tenants ORDER BY 2 LIMIT 2000`));
    return { ok: true, configured: true, agencies: rows };
  });
  res.json(result);
}));

router.get('/server-logs', handle('server logs', async (req, res) => {
  const target = parseTarget(req.query.env);
  const type = str(req.query.type) || 'runtime';
  if (type !== 'runtime' && type !== 'build') throw new InputError('Type must be runtime or build.');
  const limit = clampInt(req.query.limit, 200, 1, LOG_LINES_MAX);
  const hosting = await (target === 'dev' ? getRender(false) : getRailway(false));
  if (!hosting.ok) return res.json(hosting);

  // Only services found through the token can be read, whatever id is asked for.
  const service = [...hosting.services, ...(hosting.databases || [])].find((s) => s.id === str(req.query.serviceId));
  if (!service) throw new InputError('Choose a service from the list.');

  // Cached briefly: a refresh click still gets fresh lines after a few seconds.
  const result = await cached(`server-logs:${target}:${service.id}:${type}:${limit}`, 15 * 1000, isTrue(req.query.refresh), async () => {
    try {
      const lines = await (target === 'dev' ? getRenderLogs : getRailwayLogs)(service, { type, limit });
      return {
        ok: true,
        configured: true,
        service: service.name,
        lines: lines.map((l) => ({ ...l, text: redact(String(l.text ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')) })),
      };
    } catch (err) {
      return failure(err, 'server logs');
    }
  });
  return res.json(result);
}));

router.get('/storage', handle('storage', async (req, res) => {
  res.json(await getStorage(parseTarget(req.query.env), isTrue(req.query.refresh)));
}));

router.get('/ai', handle('AI usage', async (req, res) => {
  res.json(await getAi(parseTarget(req.query.env), isTrue(req.query.refresh)));
}));

/** R2 file browser. Read only: there is no upload, change or delete route. */
router.get('/files', handle('files', async (req, res) => {
  res.json(await listFiles(req.query));
}));

router.get('/files/open', handle('the file', async (req, res) => {
  let file;
  try {
    file = await openFile(req.query);
  } catch (err) {
    if (err instanceof ProviderError) return res.status(err.code === 'not_found' ? 404 : 503).json({ error: err.message });
    throw err;
  }
  // These can be customers' passports and tickets, so each opening is recorded.
  console.log(`[Monitor] File opened by admin ${req.user.id}: ${file.bucket}/${file.key}`);
  res.set('Content-Type', file.type || 'application/octet-stream');
  res.set('Content-Disposition', `${file.type ? 'inline' : 'attachment'}; filename="${file.name}"`);
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  if (file.bytes !== undefined) res.set('Content-Length', String(file.bytes));
  return pipeline(file.stream, res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.warn('[Monitor] File stream stopped:', err.message);
  });
}));

module.exports = router;
