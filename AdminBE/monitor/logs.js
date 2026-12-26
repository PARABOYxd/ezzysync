const { readOnly } = require('./databases');
const { InputError, clampInt, str, redact } = require('./util');

/** Application logs (app_logs): list, filter and export. The CRM keeps them for 7 days. */

const EXPORT_MAX_ROWS = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEVELS = {
  all: null,
  error: ['error', 'fatal'],
  warn: ['warn'],
  info: ['info', 'debug', 'trace'],
};

function parseDate(value, label) {
  const raw = str(value);
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new InputError(`${label} date is not valid.`);
  return date.toISOString();
}

function parseFilters(q) {
  const level = str(q.level).toLowerCase() || 'all';
  if (!Object.hasOwn(LEVELS, level)) throw new InputError('Level must be all, error, warn or info.');
  const tenantId = str(q.tenantId);
  if (tenantId && !UUID.test(tenantId)) throw new InputError('Agency id is not valid.');
  const from = parseDate(q.from, 'From');
  const to = parseDate(q.to, 'To');
  if (from && to && from > to) throw new InputError('From date must be before the To date.');
  return { level, tenantId, search: str(q.search).slice(0, 200), from, to };
}

function buildWhere({ level, tenantId, search, from, to }) {
  const params = [];
  const where = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replaceAll('?', () => `$${params.length}`));
  };
  if (LEVELS[level]) add('l.level = ANY(?)', LEVELS[level]);
  if (tenantId) add('l.tenant_id = ?', tenantId);
  if (from) add('l.created_at >= ?', from);
  if (to) add('l.created_at <= ?', to);
  if (search) {
    // Typed % and _ are matched as themselves.
    add('(l.message ILIKE ? OR l.req_id ILIKE ? OR l.context::text ILIKE ?)', `%${search.replace(/[\\%_]/g, '\\$&')}%`);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

/**
 * An error logged as plain text was stored one letter per key
 * ({"0":"t","1":"i",…}); this joins it back into a sentence.
 */
function joinSpreadText(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const keys = Object.keys(value);
  if (keys.length > 1 && keys.every((k, i) => k === String(i) && typeof value[k] === 'string' && value[k].length <= 2)) {
    return keys.map((k) => value[k]).join('');
  }
  return value;
}

function safeContext(context) {
  if (!context || typeof context !== 'object') return {};
  const err = joinSpreadText(context.err);
  const text = redact(JSON.stringify({ ...context, ...(err !== undefined && { err }) }));
  try {
    return JSON.parse(text);
  } catch {
    return { note: 'Details hidden because they could not be cleaned safely.' };
  }
}

function toRow(row) {
  const context = safeContext(row.context);
  const err = context.err;
  const request = context.req || err?.http;
  return {
    id: row.id,
    createdAt: row.created_at,
    level: row.level,
    message: redact(row.message),
    tenantId: row.tenant_id,
    agency: row.agency || null,
    userId: row.user_id,
    requestId: row.req_id,
    endpoint: request?.url ? `${String(request.method || '').toUpperCase()} ${request.url}`.trim() : null,
    error: (typeof err === 'string' ? err : err?.message || err?.error?.message) || null,
    context,
  };
}

const SELECT = `
  SELECT l.id, l.created_at, l.level, l.message, l.tenant_id, l.user_id, l.req_id, l.context,
         COALESCE(NULLIF(t.company_name, ''), t.name) AS agency
    FROM app_logs l
    LEFT JOIN tenants t ON t.id = l.tenant_id`;

async function listLogs(target, q) {
  const filters = parseFilters(q);
  const limit = clampInt(q.limit, 50, 1, 200);
  const page = clampInt(q.page, 1, 1, 100000);
  const { sql, params } = buildWhere(filters);
  return readOnly(target, async (query) => {
    const total = Number((await query(`SELECT COUNT(*) AS n FROM app_logs l ${sql}`, params)).rows[0].n);
    const { rows } = await query(
      `${SELECT} ${sql} ORDER BY l.created_at DESC, l.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit]
    );
    return {
      logs: rows.map(toRow),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      exportMaxRows: EXPORT_MAX_ROWS,
    };
  });
}

const CSV_COLUMNS = [
  ['Time (UTC)', (r) => new Date(r.createdAt).toISOString()],
  ['Level', (r) => r.level],
  ['Agency', (r) => r.agency],
  ['Agency ID', (r) => r.tenantId],
  ['Message', (r) => r.message],
  ['Error', (r) => r.error],
  ['Endpoint', (r) => r.endpoint],
  ['Request ID', (r) => r.requestId],
  ['User ID', (r) => r.userId],
  ['Details', (r) => JSON.stringify(r.context)],
];

/** Quotes a cell, and stops Excel from running text such as "=cmd()" as a formula. */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCsv(rows) {
  const lines = [CSV_COLUMNS.map(([name]) => csvCell(name)).join(',')];
  for (const row of rows) lines.push(CSV_COLUMNS.map(([, get]) => csvCell(get(row))).join(','));
  // The BOM makes Excel read Hindi and ₹ correctly.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

async function exportLogs(target, q) {
  const format = str(q.format).toLowerCase() || 'csv';
  if (format !== 'csv' && format !== 'json') throw new InputError('Format must be csv or json.');
  const { sql, params } = buildWhere(parseFilters(q));
  const rows = await readOnly(target, async (query) => {
    const result = await query(
      `${SELECT} ${sql} ORDER BY l.created_at DESC, l.id DESC LIMIT $${params.length + 1}`,
      [...params, EXPORT_MAX_ROWS]
    );
    return result.rows.map(toRow);
  });
  return format === 'json'
    ? { type: 'application/json; charset=utf-8', ext: 'json', body: JSON.stringify(rows, null, 2) }
    : { type: 'text/csv; charset=utf-8', ext: 'csv', body: toCsv(rows) };
}

module.exports = { listLogs, exportLogs, EXPORT_MAX_ROWS };
