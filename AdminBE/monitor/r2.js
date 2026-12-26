const { S3Client, ListObjectsV2Command, GetObjectCommand } = require('@aws-sdk/client-s3');
const { readOnly } = require('./databases');
const { cached, envList, failure, InputError, notConfigured, ProviderError, str } = require('./util');

/**
 * Cloudflare R2 files: how much space they use, and a browser to look at them.
 * Strictly read only. Only the List and Get commands may ever be used here:
 * nothing in the admin panel can upload, change or delete a file.
 */

const R2_CACHE_MS = 15 * 60 * 1000;
const GB = 1000 ** 3;
const R2_FREE_BYTES = 10 * GB;
/** R2 lists 1,000 files per request; stops at 500,000 files so one refresh stays cheap. */
const R2_MAX_PAGES = 500;
const FILES_PER_PAGE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Types the panel may show on screen. Anything else, such as HTML or SVG that
 * could run code inside the admin panel, is sent only as a download.
 */
const VIEWABLE = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf',
  mp4: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg',
};

const NOT_CONFIGURED = notConfigured('Cloudflare R2 is not configured. Add the R2_ settings on the admin server.');

function r2Config() {
  const env = (name) => (process.env[name] || '').trim();
  const accountId = env('R2_ACCOUNT_ID');
  return {
    endpoint: env('R2_ENDPOINT') || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : ''),
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
    // The same bucket names the CRM backend uses, plus any extra ones.
    buckets: [...new Set([env('R2_BUCKET_NAME') || env('R2_BUCKET'), env('R2_PRIVATE_BUCKET_NAME'), ...envList('R2_SECONDARY_BUCKETS')])].filter(Boolean),
  };
}

const isR2Configured = (c) => Boolean(c.endpoint && c.accessKeyId && c.secretAccessKey && c.buckets.length);

let shared = null;
function getClient(config) {
  const key = [config.endpoint, config.accessKeyId, config.secretAccessKey].join('|');
  if (shared?.key !== key) {
    shared = {
      key,
      client: new S3Client({
        region: 'auto',
        endpoint: config.endpoint,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
        maxAttempts: 2,
        requestHandler: { requestTimeout: 15000, connectionTimeout: 8000 },
      }),
    };
  }
  return shared.client;
}

/** Readable reason for an R2 failure. */
function toR2Error(err) {
  const status = err?.$metadata?.httpStatusCode;
  if (err?.name === 'NoSuchKey') return new ProviderError('This file is no longer in the bucket.', 'not_found');
  if (status === 404) return new ProviderError('Bucket not found.', 'not_found');
  if (status === 401 || status === 403) return new ProviderError('The R2 key is not allowed to read this bucket.', 'unauthorized');
  return new ProviderError('Could not reach Cloudflare R2.', 'unreachable');
}

async function measureBucket(client, bucket) {
  let objects = 0;
  let bytes = 0;
  let token;
  let pages = 0;
  try {
    do {
      const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
      for (const item of page.Contents || []) {
        objects += 1;
        bytes += item.Size || 0;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
      pages += 1;
    } while (token && pages < R2_MAX_PAGES);
    return { name: bucket, ok: true, objects, bytes, partial: Boolean(token) };
  } catch (err) {
    return { name: bucket, ok: false, message: toR2Error(err).message };
  }
}

function getR2Storage(refresh) {
  const config = r2Config();
  if (!isR2Configured(config)) return NOT_CONFIGURED;
  return cached('r2', R2_CACHE_MS, refresh, async () => {
    try {
      const client = getClient(config);
      const buckets = await Promise.all(config.buckets.map((b) => measureBucket(client, b)));
      const readable = buckets.filter((b) => b.ok);
      if (!readable.length) throw new ProviderError(buckets[0].message, 'unreachable');
      const bytes = readable.reduce((sum, b) => sum + b.bytes, 0);
      return {
        ok: true,
        configured: true,
        buckets,
        objects: readable.reduce((sum, b) => sum + b.objects, 0),
        bytes,
        freeTierBytes: R2_FREE_BYTES,
        freeBytesLeft: Math.max(0, R2_FREE_BYTES - bytes),
        percent: (bytes / R2_FREE_BYTES) * 100,
        // True when the real total may be higher than the one shown.
        partial: buckets.some((b) => !b.ok || b.partial),
      };
    } catch (err) {
      return failure(err, 'Cloudflare R2 storage');
    }
  });
}

/** Only buckets named in the settings can be opened, whatever name is asked for. */
function pickBucket(config, name) {
  const bucket = str(name) || config.buckets[0];
  if (!config.buckets.includes(bucket)) throw new InputError('Choose a bucket from the list.');
  return bucket;
}

const extensionOf = (key) => (/\.([a-z0-9]{1,8})$/i.exec(key)?.[1] || '').toLowerCase();

/** The CRM names folders by agency id; this finds the agency names. */
async function agencyNames(folderNames) {
  const ids = folderNames.filter((n) => UUID.test(n));
  if (!ids.length) return new Map();
  try {
    const { rows } = await readOnly('prod', (query) =>
      query(`SELECT id, COALESCE(NULLIF(company_name, ''), name) AS name FROM tenants WHERE id = ANY($1::uuid[])`, [ids]));
    return new Map(rows.map((r) => [r.id, r.name]));
  } catch {
    return new Map(); // Names are a help, not a need: the folders still open.
  }
}

/** One folder: its sub-folders and files, 100 at a time. */
async function listFiles(q) {
  const config = r2Config();
  if (!isR2Configured(config)) return NOT_CONFIGURED;
  const bucket = pickBucket(config, q.bucket);
  const prefix = typeof q.prefix === 'string' ? q.prefix.slice(0, 1024) : '';
  if (prefix && !prefix.endsWith('/')) throw new InputError('Folder is not valid.');
  try {
    const page = await getClient(config).send(new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix || undefined,
      Delimiter: '/',
      MaxKeys: FILES_PER_PAGE,
      ContinuationToken: str(q.cursor) || undefined,
    }));
    const folders = (page.CommonPrefixes || []).map((p) => ({ prefix: p.Prefix, name: p.Prefix.slice(prefix.length, -1) }));
    const crumbs = prefix.split('/').filter(Boolean);
    const names = await agencyNames([...folders.map((f) => f.name), ...crumbs]);
    return {
      ok: true,
      configured: true,
      buckets: config.buckets,
      bucket,
      prefix,
      path: crumbs.map((name, i) => ({ name, prefix: `${crumbs.slice(0, i + 1).join('/')}/`, agency: names.get(name.toLowerCase()) || null })),
      folders: folders.map((f) => ({ ...f, agency: names.get(f.name.toLowerCase()) || null })),
      files: (page.Contents || [])
        .filter((o) => o.Key !== prefix) // an empty "folder" marker
        .map((o) => ({
          key: o.Key,
          name: o.Key.slice(prefix.length),
          bytes: o.Size || 0,
          modifiedAt: o.LastModified || null,
          type: VIEWABLE[extensionOf(o.Key)] || null,
        })),
      nextCursor: page.IsTruncated ? page.NextContinuationToken : null,
    };
  } catch (err) {
    return { ...failure(toR2Error(err), 'files'), buckets: config.buckets, bucket };
  }
}

/** Opens one file for streaming. Throws InputError or ProviderError. */
async function openFile(q) {
  const config = r2Config();
  if (!isR2Configured(config)) throw new ProviderError(NOT_CONFIGURED.message, 'not_configured');
  const bucket = pickBucket(config, q.bucket);
  const key = typeof q.key === 'string' ? q.key : '';
  if (!key || key.length > 1024) throw new InputError('Choose a file.');
  try {
    const object = await getClient(config).send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return {
      bucket,
      key,
      stream: object.Body,
      bytes: object.ContentLength,
      name: key.split('/').pop().replace(/[^A-Za-z0-9._-]/g, '_') || 'file',
      // From our own list, never from what was stored with the file.
      type: VIEWABLE[extensionOf(key)] || null,
    };
  } catch (err) {
    throw toR2Error(err);
  }
}

module.exports = { getR2Storage, listFiles, openFile };
