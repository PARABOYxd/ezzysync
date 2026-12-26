const { cached, failure, fetchJson, notConfigured, redact } = require('./util');

/** Development hosting (Render), over its REST API. */
const API_URL = 'https://api.render.com/v1';
const CACHE_MS = 60 * 1000;
/** Render returns at most 100 log lines per request. */
const LOG_PAGE_SIZE = 100;
const LOG_WINDOW_MS = 24 * 60 * 60 * 1000;

const NOT_CONFIGURED = notConfigured('Render is not configured. Add RENDER_API_KEY on the admin server.');
const apiKey = () => (process.env.RENDER_API_KEY || '').trim();

function get(path, params = {}) {
  const search = new URLSearchParams(params);
  return fetchJson('Render', `${API_URL}${path}?${search}`, {
    headers: { Authorization: `Bearer ${apiKey()}`, Accept: 'application/json' },
  });
}

const DEPLOYING = ['created', 'queued', 'build_in_progress', 'update_in_progress', 'pre_deploy_in_progress'];

function serviceState(service, deploy) {
  if (service.suspended === 'suspended') return 'suspended';
  if (!deploy) return 'not_deployed';
  if (DEPLOYING.includes(deploy.status)) return 'deploying';
  if (/failed$/.test(deploy.status)) return 'deploy_failed';
  if (deploy.status === 'live') return 'running';
  return 'stopped';
}

async function loadService(service) {
  // One service whose deploys cannot be read must not hide the others.
  const deploy = await get(`/services/${encodeURIComponent(service.id)}/deploys`, { limit: '1' })
    .then((list) => list[0]?.deploy || null)
    .catch(() => undefined);
  return {
    id: service.id,
    ownerId: service.ownerId,
    kind: 'service',
    name: service.name,
    type: service.type,
    region: service.serviceDetails?.region || null,
    plan: service.serviceDetails?.plan || null,
    branch: service.branch || null,
    state: deploy === undefined ? 'unknown' : serviceState(service, deploy),
    latestDeployment: deploy
      ? {
          id: deploy.id,
          status: deploy.status,
          createdAt: deploy.createdAt,
          commit: deploy.commit?.id?.slice(0, 7) || null,
          commitMessage: deploy.commit?.message ? redact(deploy.commit.message.split('\n')[0]).slice(0, 140) : null,
          branch: service.branch || null,
        }
      : null,
  };
}

const toDatabase = (db) => ({
  id: db.id,
  ownerId: db.owner?.id || null,
  kind: 'database',
  name: db.name,
  type: 'postgres',
  region: db.region || null,
  plan: db.plan || null,
  state: db.suspended === 'suspended' ? 'suspended' : db.status === 'available' ? 'running' : db.status,
  diskGb: db.diskSizeGB ?? null,
  expiresAt: db.expiresAt || null,
});

function getRender(refresh) {
  if (!apiKey()) return NOT_CONFIGURED;
  return cached('render', CACHE_MS, refresh, async () => {
    try {
      const [services, databases] = await Promise.all([
        get('/services', { limit: '50' }),
        get('/postgres', { limit: '20' }),
      ]);
      return {
        ok: true,
        configured: true,
        services: await Promise.all(services.map((s) => loadService(s.service))),
        databases: databases.map((d) => toDatabase(d.postgres)),
      };
    } catch (err) {
      return failure(err, 'Render');
    }
  });
}

const label = (log, name) => log.labels?.find((l) => l.name === name)?.value || null;

/** Recent log lines of one service or database (last 24 hours), oldest first. Throws ProviderError. */
async function getRenderLogs(service, { type, limit }) {
  const lines = [];
  let startTime = new Date(Date.now() - LOG_WINDOW_MS).toISOString();
  let endTime = new Date().toISOString();
  while (lines.length < limit) {
    const params = {
      ownerId: service.ownerId,
      resource: service.id,
      direction: 'backward',
      startTime,
      endTime,
      limit: String(Math.min(LOG_PAGE_SIZE, limit - lines.length)),
    };
    if (service.kind === 'service') params.type = type === 'build' ? 'build' : 'app';
    const page = await get('/logs', params);
    const logs = page.logs || [];
    lines.push(...logs.map((l) => ({ at: l.timestamp, level: label(l, 'level'), text: l.message })));
    if (!page.hasMore || !logs.length || !page.nextEndTime) break;
    startTime = page.nextStartTime || startTime;
    endTime = page.nextEndTime;
  }
  return lines.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

module.exports = { getRender, getRenderLogs };
