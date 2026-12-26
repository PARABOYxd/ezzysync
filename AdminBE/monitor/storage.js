const { readOnly, hostedOn, isConfigured, DEV_NOT_CONFIGURED } = require('./databases');
const { getRailway } = require('./railway');
const { getR2Storage } = require('./r2');
const { cached, failure } = require('./util');

/** How full things are: the database, Railway's disk and Cloudflare R2 files. */

const DB_CACHE_MS = 5 * 60 * 1000;
/** Always listed, even when small: these grow or churn the most. */
const WATCHED_TABLES = ['app_logs', 'audit_logs', 'whatsapp_auth_state', 'whatsapp_messages'];
const TOP_TABLES = 10;

function getDatabaseStorage(target, refresh) {
  if (!isConfigured(target)) return DEV_NOT_CONFIGURED;
  return cached(`db-storage:${target}`, DB_CACHE_MS, refresh, async () => {
    try {
      return await readOnly(target, async (query) => {
        const size = await query('SELECT pg_database_size(current_database())::float8 AS bytes');
        const tables = await query(
          `WITH sized AS (
             SELECT s.relname AS name,
                    pg_total_relation_size(s.relid)::float8 AS bytes,
                    pg_indexes_size(s.relid)::float8 AS index_bytes,
                    GREATEST(s.n_live_tup, c.reltuples, 0)::float8 AS rows,
                    s.n_dead_tup::float8 AS dead_rows,
                    GREATEST(s.last_vacuum, s.last_autovacuum) AS last_cleaned_at,
                    row_number() OVER (ORDER BY pg_total_relation_size(s.relid) DESC, s.relname) AS rank
               FROM pg_stat_user_tables s
               JOIN pg_class c ON c.oid = s.relid
              WHERE s.schemaname = 'public'
           )
           SELECT * FROM sized WHERE rank <= $1 OR name = ANY($2) ORDER BY rank`,
          [TOP_TABLES, WATCHED_TABLES]
        );
        return {
          ok: true,
          configured: true,
          hostedOn: hostedOn(target),
          bytes: size.rows[0].bytes,
          tables: tables.rows.map((t) => ({
            name: t.name,
            bytes: t.bytes,
            indexBytes: t.index_bytes,
            rows: t.rows,
            deadRows: t.dead_rows,
            lastCleanedAt: t.last_cleaned_at,
          })),
        };
      });
    } catch (err) {
      return failure(err, 'database storage');
    }
  });
}

/** Railway's disks. Development has none: its database is not on Railway. */
async function getVolumes(target, refresh) {
  if (target === 'dev') return { ok: false, configured: false, reason: 'not_applicable', message: 'The development database does not use a Railway disk.' };
  const railway = await getRailway(refresh);
  return railway.ok ? { ok: true, configured: true, volumes: railway.volumes, fetchedAt: railway.fetchedAt } : railway;
}

async function getStorage(target, refresh) {
  const [database, volumes, r2] = await Promise.all([
    getDatabaseStorage(target, refresh),
    getVolumes(target, refresh),
    getR2Storage(refresh),
  ]);
  return { database, volumes, r2 };
}

module.exports = { getStorage };
