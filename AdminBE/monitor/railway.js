const { cached, envList, envNumber, failure, fetchJson, notConfigured, ProviderError, redact } = require('./util');

/**
 * Production hosting (Railway), over its public GraphQL API.
 * RAILWAY_API_TOKEN must be an account or workspace token: a project token
 * cannot read billing.
 */
const API_URL = 'https://backboard.railway.com/graphql/v2';
const CACHE_MS = 60 * 1000;
const METRICS_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_LIMIT_USD = 5;

const PROJECT_FIELDS = 'edges{node{id name workspaceId environments(first:10){edges{node{id name}}}}}';
const DEPLOYMENT_FIELDS = 'id status createdAt deploymentStopped meta';

const QUERIES = {
  projects: `query { projects(first: 20) { ${PROJECT_FIELDS} } }`,
  workspaces: `query { me { workspaces { projects(first: 20) { ${PROJECT_FIELDS} } } } }`,
  environment: `query ($id: String!, $projectId: String) {
    environment(id: $id, projectId: $projectId) {
      serviceInstances(first: 30) { edges { node {
        serviceId serviceName region sleepApplication
        latestDeployment { ${DEPLOYMENT_FIELDS} }
        activeDeployments { ${DEPLOYMENT_FIELDS} }
      } } }
      volumeInstances(first: 20) { edges { node { serviceId currentSizeMB sizeMB state volume { name } } } }
    }
  }`,
  metrics: `query ($environmentId: String!, $startDate: DateTime!) {
    metrics(environmentId: $environmentId, startDate: $startDate, sampleRateSeconds: 60,
            groupBy: [SERVICE_ID], measurements: [CPU_USAGE, MEMORY_USAGE_GB]) {
      measurement tags { serviceId } values { ts value }
    }
  }`,
  billing: `query ($id: String!) {
    workspace(workspaceId: $id) {
      name plan
      customer { currentUsage isTrialing billingPeriod { start end } usageLimit { softLimit hardLimit isOverLimit } }
    }
  }`,
  runtimeLogs: `query ($id: String!, $limit: Int) { logs: deploymentLogs(deploymentId: $id, limit: $limit) { timestamp severity message } }`,
  buildLogs: `query ($id: String!, $limit: Int) { logs: buildLogs(deploymentId: $id, limit: $limit) { timestamp severity message } }`,
};

const NOT_CONFIGURED = notConfigured('Railway is not configured. Add RAILWAY_API_TOKEN on the admin server.');
const token = () => (process.env.RAILWAY_API_TOKEN || '').trim();
const nodes = (connection) => (connection?.edges || []).map((e) => e.node).filter(Boolean);

async function gql(query, variables = {}) {
  const body = await fetchJson('Railway', API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
    body: JSON.stringify({ query, variables }),
  });
  if (body.errors?.length) {
    const text = body.errors.map((e) => e.message).join('; ');
    if (/not authorized|unauthorized/i.test(text)) {
      throw new ProviderError('Railway rejected the API token. Use an account or workspace token.', 'unauthorized');
    }
    throw new ProviderError(`Railway error: ${redact(text).slice(0, 200)}`);
  }
  return body.data;
}

/** Account tokens list projects under their workspaces, workspace tokens at the top level. */
async function listProjects() {
  let projects = [];
  let firstError = null;
  try {
    projects = nodes((await gql(QUERIES.projects)).projects);
  } catch (err) {
    if (err.code !== 'unauthorized') throw err;
    firstError = err;
  }
  if (!projects.length) {
    try {
      projects = (await gql(QUERIES.workspaces)).me.workspaces.flatMap((w) => nodes(w.projects));
    } catch (err) {
      if (firstError || err.code !== 'unauthorized') throw err;
    }
  }
  const wanted = envList('RAILWAY_PROJECTS').map((p) => p.toLowerCase());
  return wanted.length ? projects.filter((p) => wanted.includes(p.id.toLowerCase()) || wanted.includes(p.name.toLowerCase())) : projects;
}

function toDeployment(d) {
  if (!d) return null;
  const meta = d.meta && typeof d.meta === 'object' ? d.meta : {};
  return {
    id: d.id,
    status: d.status,
    createdAt: d.createdAt,
    commit: typeof meta.commitHash === 'string' ? meta.commitHash.slice(0, 7) : null,
    commitMessage: typeof meta.commitMessage === 'string' ? redact(meta.commitMessage.split('\n')[0]).slice(0, 140) : null,
    branch: typeof meta.branch === 'string' ? meta.branch : null,
  };
}

/** One word for the badge: is the service running, whatever happened to the newest deploy? */
function serviceState(latest, active) {
  if (active.some((d) => d.status === 'SUCCESS' && !d.deploymentStopped)) return 'running';
  if (!latest) return 'not_deployed';
  if (latest.status === 'SLEEPING') return 'sleeping';
  if (['CRASHED', 'FAILED'].includes(latest.status)) return 'down';
  if (['BUILDING', 'DEPLOYING', 'INITIALIZING', 'QUEUED', 'WAITING', 'NEEDS_APPROVAL'].includes(latest.status)) return 'deploying';
  if (latest.status === 'SUCCESS' && !latest.deploymentStopped) return 'running';
  return 'stopped';
}

function readMetric(metrics, serviceId, measurement) {
  const series = metrics?.find((m) => m.measurement === measurement && m.tags?.serviceId === serviceId);
  const values = (series?.values || []).filter((v) => Number.isFinite(v.value));
  if (!values.length) return null;
  return {
    now: values[values.length - 1].value,
    average: values.reduce((sum, v) => sum + v.value, 0) / values.length,
    peak: Math.max(...values.map((v) => v.value)),
  };
}

async function loadProject(project) {
  const environments = nodes(project.environments);
  const environment = environments.find((e) => e.name.toLowerCase() === 'production') || environments[0];
  if (!environment) return { project: project.name, services: [], volumes: [] };
  const [data, metrics] = await Promise.all([
    gql(QUERIES.environment, { id: environment.id, projectId: project.id }).then((d) => d.environment),
    // CPU and memory are extra: without them the statuses are still shown.
    gql(QUERIES.metrics, { environmentId: environment.id, startDate: new Date(Date.now() - METRICS_WINDOW_MS).toISOString() })
      .then((d) => d.metrics)
      .catch(() => null),
  ]);
  const services = nodes(data.serviceInstances).map((s) => {
    const active = s.activeDeployments || [];
    return {
      id: s.serviceId,
      name: s.serviceName,
      project: project.name,
      environment: environment.name,
      region: s.region || null,
      state: serviceState(s.latestDeployment, active),
      latestDeployment: toDeployment(s.latestDeployment),
      liveDeploymentId: active[0]?.id || null,
      cpu: readMetric(metrics, s.serviceId, 'CPU_USAGE'),
      memoryGb: readMetric(metrics, s.serviceId, 'MEMORY_USAGE_GB'),
    };
  });
  const names = new Map(services.map((s) => [s.id, s.name]));
  const volumes = nodes(data.volumeInstances).map((v) => ({
    name: v.volume?.name || 'volume',
    service: names.get(v.serviceId) || null,
    project: project.name,
    usedMb: v.currentSizeMB,
    totalMb: v.sizeMB,
    percent: v.sizeMB > 0 ? (v.currentSizeMB / v.sizeMB) * 100 : null,
    state: v.state || null,
  }));
  return { project: project.name, services, volumes };
}

async function loadBilling(projects) {
  const limitUsd = envNumber('RAILWAY_MONTHLY_LIMIT_USD') || DEFAULT_LIMIT_USD;
  const ids = [...new Set(projects.map((p) => p.workspaceId).filter(Boolean))];
  if (!ids.length) return { ok: false, limitUsd, message: 'Railway did not say which workspace pays for these projects.' };
  try {
    const workspaces = await Promise.all(ids.map((id) => gql(QUERIES.billing, { id }).then((d) => d.workspace)));
    return {
      ok: true,
      limitUsd,
      workspaces: workspaces.map((w) => ({
        name: w.name,
        plan: w.plan,
        usedUsd: w.customer.currentUsage,
        percent: (w.customer.currentUsage / limitUsd) * 100,
        isOverLimit: Boolean(w.customer.usageLimit?.isOverLimit),
        periodStart: w.customer.billingPeriod.start,
        periodEnd: w.customer.billingPeriod.end,
      })),
    };
  } catch (err) {
    return { limitUsd, ...failure(err, 'Railway billing') };
  }
}

function getRailway(refresh) {
  if (!token()) return NOT_CONFIGURED;
  return cached('railway', CACHE_MS, refresh, async () => {
    try {
      const projects = await listProjects();
      if (!projects.length) {
        return {
          ok: false,
          configured: true,
          reason: 'empty',
          message: 'The Railway token works but shows no matching projects. Check its workspace and RAILWAY_PROJECTS.',
        };
      }
      const [loaded, billing] = await Promise.all([Promise.all(projects.map(loadProject)), loadBilling(projects)]);
      return {
        ok: true,
        configured: true,
        services: loaded.flatMap((p) => p.services),
        volumes: loaded.flatMap((p) => p.volumes),
        billing,
      };
    } catch (err) {
      return failure(err, 'Railway');
    }
  });
}

/** Recent log lines of one service, oldest first. Throws ProviderError. */
async function getRailwayLogs(service, { type, limit }) {
  // Runtime logs come from the deployment that is live; build logs from the newest one, which may have failed.
  const deploymentId = type === 'build'
    ? service.latestDeployment?.id
    : service.liveDeploymentId || service.latestDeployment?.id;
  if (!deploymentId) return [];
  const data = await gql(type === 'build' ? QUERIES.buildLogs : QUERIES.runtimeLogs, { id: deploymentId, limit });
  return data.logs.map((l) => ({ at: l.timestamp, level: l.severity || null, text: l.message }));
}

module.exports = { getRailway, getRailwayLogs };
