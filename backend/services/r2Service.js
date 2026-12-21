const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const axios = require('axios');
const sharp = require('sharp');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const logger = require('../utils/logger');

// Initialize S3 client for Cloudflare R2 if credentials are provided
let s3Client = null;
const isR2Configured = Boolean(
  env.r2.accessKeyId &&
  env.r2.secretAccessKey &&
  env.r2.endpoint &&
  env.r2.bucketName
);

if (isR2Configured) {
  s3Client = new S3Client({
    region: 'auto',
    endpoint: env.r2.endpoint,
    credentials: {
      accessKeyId: env.r2.accessKeyId,
      secretAccessKey: env.r2.secretAccessKey,
    },
  });
} else if (env.nodeEnv === 'production') {
  // Said loudly because the failure is silent otherwise: uploads appear to
  // work, then vanish on the next deploy when Railway replaces the disk.
  logger.warn(
    '[r2Service] Cloudflare R2 is NOT configured. Uploaded files are going to the server disk and ' +
      'will be DELETED on the next deploy. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, ' +
      'R2_BUCKET_NAME and R2_PUBLIC_URL.'
  );
} else {
  logger.info('[r2Service] Cloudflare R2 is not fully configured. Using local uploads directory fallback.');
}

/**
 * Customer documents - passports, tickets, payment proofs, vouchers - are
 * stored privately and never handed out as permanent public links.
 *
 * The database keeps a reference (`private:<key>`), not a URL. Whenever a link
 * is needed it is minted with an expiry and a signature, and /media checks both
 * before serving the file. A link forwarded or leaked stops working within two
 * hours.
 *
 * R2_PRIVATE_BUCKET_NAME should name a bucket with public access turned off.
 * Without it these files go to the main bucket, which works but is only as
 * private as that bucket's public setting.
 */
const PRIVATE_PREFIX = 'private:';
const privateBucketName = env.r2.privateBucketName || env.r2.bucketName;
const PRIVATE_LOCAL_DIR = path.join(__dirname, '..', 'private-uploads');

// Links are stable for a whole hour, so the inbox re-fetching every few seconds
// gets the same URL back and the browser does not reload every image.
const LINK_WINDOW_MS = 60 * 60 * 1000;

function getLocalHost() {
  if (env.backendUrl && !env.backendUrl.includes('ezzysync-production.up.railway.app')) {
    return env.backendUrl.replace(/\/$/, '');
  }
  return env.nodeEnv === 'production' ? '' : `http://localhost:${env.port}`;
}

/** Absolute, because Meta has to be able to fetch the link as well as the browser. */
function getMediaHost() {
  if (env.nodeEnv === 'production' || env.backendUrlWasSet) {
    return env.backendUrl.replace(/\/$/, '');
  }
  return `http://localhost:${env.port}`;
}

/**
 * Optimizes an image buffer using Sharp.
 * Limits maximum width to 1600px while maintaining aspect ratio, and
 * compresses to 82% JPEG quality to keep file size small without blurring.
 *
 * @param {Buffer} buffer - The raw image buffer
 * @returns {Promise<{buffer: Buffer, ext: string, mime: string}>}
 */
async function optimizeImage(buffer) {
  try {
    const image = sharp(buffer);
    const metadata = await image.metadata();

    // Limit maximum width to 1600px to prevent huge dimensions, but maintain aspect ratio
    let transformer = image;
    if (metadata.width > 1600) {
      transformer = transformer.resize({ width: 1600, withoutEnlargement: true });
    }

    // Convert to jpeg with progressive rendering and 82 quality (fully supported by WhatsApp/Meta Cloud API)
    const optimizedBuffer = await transformer
      .jpeg({ quality: 82, progressive: true })
      .toBuffer();

    return {
      buffer: optimizedBuffer,
      ext: '.jpg',
      mime: 'image/jpeg'
    };
  } catch (err) {
    logger.error({ err }, '[r2Service] Image optimization failed, falling back to original buffer');
    // Fallback if sharp fails (e.g. unsupported format)
    return {
      buffer,
      ext: '.jpg',
      mime: 'image/jpeg'
    };
  }
}

/** Optimizes images, names the file, and works out where it goes. */
async function prepareUpload(fileBuffer, originalName, mimeType, subFolder) {
  let buffer = fileBuffer;
  let ext = path.extname(originalName || '').toLowerCase();
  let mime = mimeType || 'application/octet-stream';

  if (mime.startsWith('image/')) {
    const optimized = await optimizeImage(fileBuffer);
    buffer = optimized.buffer;
    ext = optimized.ext;
    mime = optimized.mime;
  }

  // Random, so one upload never overwrites another and names cannot be guessed.
  const hash = crypto.randomBytes(16).toString('hex');
  const filename = `${hash}${ext}`;
  const envFolder = env.nodeEnv === 'production' ? 'production' : 'development';
  const cleanSubFolder = subFolder ? subFolder.replace(/^\/+|\/+$/g, '') : '';
  const key = cleanSubFolder ? `${cleanSubFolder}/${filename}` : `${envFolder}/${filename}`;

  return { buffer, mime, key };
}

async function putToR2(bucket, key, buffer, mime) {
  await s3Client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: mime }));
}

function writeLocal(baseDir, key, buffer) {
  const filePath = path.join(baseDir, key);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buffer);
}

/**
 * Uploads a public asset (logos, itinerary images) to R2 or local fallback.
 * @returns {Promise<string>} - Public URL
 */
async function uploadFile(fileBuffer, originalName, mimeType, subFolder = '') {
  // Public files are served by extension from /uploads, so the extension must
  // never come from the caller's file name: "page.html" sent as a PDF would
  // otherwise be served as HTML from the API's origin. Images are re-encoded
  // to JPEG below; the only other public type is a PDF, checked by its bytes.
  const isImage = String(mimeType || '').startsWith('image/');
  if (!isImage) {
    const isPdf = Buffer.isBuffer(fileBuffer) && fileBuffer.subarray(0, 5).toString('latin1') === '%PDF-';
    if (mimeType !== 'application/pdf' || !isPdf) {
      const err = new Error('Only image and PDF files are allowed.');
      err.status = 400;
      throw err;
    }
    originalName = 'document.pdf';
  }
  const { buffer, mime, key } = await prepareUpload(fileBuffer, originalName, mimeType, subFolder);

  if (isR2Configured && s3Client) {
    try {
      await putToR2(env.r2.bucketName, key, buffer, mime);
      const publicBase = env.r2.publicUrl
        ? env.r2.publicUrl.replace(/\/$/, '')
        : `${env.r2.endpoint}/${env.r2.bucketName}`;
      return `${publicBase}/${key}`;
    } catch (err) {
      logger.error({ err }, '[r2Service] Cloudflare R2 upload failed, falling back to local storage');
    }
  }

  writeLocal(path.join(__dirname, '..', 'uploads'), key, buffer);
  return `${getLocalHost()}/uploads/${key}`;
}

/** Images go through the same path; kept for existing callers. */
async function uploadImage(fileBuffer, originalName, subFolder = '') {
  return uploadFile(fileBuffer, originalName, 'image/jpeg', subFolder);
}

/**
 * Uploads a customer document privately.
 * @returns {Promise<string>} - a `private:<key>` reference; turn it into a
 *   link with resolveMediaUrl() at the moment one is needed.
 */
async function uploadPrivateFile(fileBuffer, originalName, mimeType, subFolder = '') {
  const { buffer, mime, key } = await prepareUpload(fileBuffer, originalName, mimeType, subFolder);

  if (isR2Configured && s3Client) {
    try {
      await putToR2(privateBucketName, key, buffer, mime);
      return `${PRIVATE_PREFIX}${key}`;
    } catch (err) {
      logger.error({ err }, '[r2Service] Private R2 upload failed, falling back to local storage');
    }
  }

  writeLocal(PRIVATE_LOCAL_DIR, key, buffer);
  return `${PRIVATE_PREFIX}${key}`;
}

/**
 * Stores/overwrites a file at an exact deterministic private key (e.g. cached
 * catalog PDF per itinerary), so repeated WhatsApp sends reuse 1 R2 object and
 * itinerary updates overwrite cleanly without leaving duplicate copies.
 */
async function uploadPrivateFileAtKey(fileBuffer, exactKey, mimeType = 'application/pdf') {
  const cleanKey = String(exactKey || '').replace(/^\/+/, '');
  if (!isSafeKey(cleanKey)) {
    throw new Error('Invalid storage key for private file upload.');
  }

  if (isR2Configured && s3Client) {
    try {
      await putToR2(privateBucketName, cleanKey, fileBuffer, mimeType);
      return `${PRIVATE_PREFIX}${cleanKey}`;
    } catch (err) {
      logger.error({ err, key: cleanKey }, '[r2Service] Deterministic R2 upload failed, falling back to local storage');
    }
  }

  writeLocal(PRIVATE_LOCAL_DIR, cleanKey, fileBuffer);
  return `${PRIVATE_PREFIX}${cleanKey}`;
}

// Derived rather than reusing JWT_SECRET directly, so a media signature can
// never be mistaken for anything else signed with the same secret.
const signingKey = crypto.createHash('sha256').update(`media-links:${env.jwtSecret}`).digest();

function sign(key, exp) {
  return crypto.createHmac('sha256', signingKey).update(`${key}\n${exp}`).digest('base64url');
}

/** Only the characters our own keys use; anything else is not a file we wrote. */
function isSafeKey(key) {
  return typeof key === 'string' && /^[A-Za-z0-9_\-./]+$/.test(key) && !key.split('/').includes('..');
}

/**
 * A stored media value as something a browser or Meta can open.
 * Public URLs (older rows, logos) are returned unchanged.
 */
function resolveMediaUrl(stored) {
  if (!stored || typeof stored !== 'string' || !stored.startsWith(PRIVATE_PREFIX)) return stored;
  const key = stored.slice(PRIVATE_PREFIX.length);
  if (!isSafeKey(key)) return null;

  // Rounded to the hour and one window ahead: valid for 1-2 hours from now.
  const exp = (Math.floor(Date.now() / LINK_WINDOW_MS) + 2) * LINK_WINDOW_MS;
  // The key stays in the path so the file name and extension still show.
  return `${getMediaHost()}/media/${key}?exp=${exp}&sig=${sign(key, exp)}`;
}

function verifyMediaLink(key, exp, sig) {
  if (!isSafeKey(key) || !/^\d+$/.test(String(exp || '')) || typeof sig !== 'string') return false;
  if (Number(exp) < Date.now()) return false;
  const expected = Buffer.from(sign(key, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

const LOCAL_TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

/**
 * Opens a private file for streaming. Local disk is checked first because an
 * upload falls back there when R2 was unreachable at the time.
 * @returns {Promise<{stream: import('stream').Readable, contentType: string}|null>}
 */
async function openPrivateFile(key) {
  if (!isSafeKey(key)) return null;

  const localPath = path.join(PRIVATE_LOCAL_DIR, key);
  if (localPath.startsWith(PRIVATE_LOCAL_DIR + path.sep) && fs.existsSync(localPath)) {
    return {
      stream: fs.createReadStream(localPath),
      contentType: LOCAL_TYPES[path.extname(localPath).toLowerCase()] || 'application/octet-stream',
    };
  }

  if (isR2Configured && s3Client) {
    try {
      const obj = await s3Client.send(new GetObjectCommand({ Bucket: privateBucketName, Key: key }));
      return { stream: obj.Body, contentType: obj.ContentType || 'application/octet-stream' };
    } catch (err) {
      if (err?.name !== 'NoSuchKey') logger.error({ err, key }, '[r2Service] Could not read private file');
    }
  }
  return null;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function extractPublicObjectKey(stored) {
  if (!stored || typeof stored !== 'string') return null;
  const trimmed = stored.trim();
  if (!trimmed || trimmed.startsWith(PRIVATE_PREFIX)) return null;

  // Match local fallback URL: http://.../uploads/<key> or /uploads/<key>
  const uploadsMatch = trimmed.match(/\/uploads\/([A-Za-z0-9_\-./]+)(?:[?#].*)?$/);
  if (uploadsMatch && isSafeKey(uploadsMatch[1])) {
    return { source: 'local', key: uploadsMatch[1] };
  }

  // Match configured R2 public URL prefix
  if (env.r2.publicUrl) {
    const base = env.r2.publicUrl.replace(/\/$/, '') + '/';
    if (trimmed.startsWith(base)) {
      const key = trimmed.slice(base.length).split(/[?#]/)[0];
      if (isSafeKey(key)) return { source: 'r2_public', key };
    }
  }

  return null;
}

/**
 * Reads a stored file (private:<key>, local /uploads/<key>, R2 public object,
 * or HTTPS URL) into a Node Buffer for WhatsApp delivery or AI extraction.
 */
async function readStoredBuffer(stored) {
  if (!stored || typeof stored !== 'string') return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith(PRIVATE_PREFIX)) {
    const key = trimmed.slice(PRIVATE_PREFIX.length);
    const opened = await openPrivateFile(key);
    if (!opened?.stream) return null;
    const buffer = await streamToBuffer(opened.stream);
    return { buffer, contentType: opened.contentType || 'application/octet-stream' };
  }

  const publicRef = extractPublicObjectKey(trimmed);
  if (publicRef?.source === 'local') {
    const localPath = path.join(__dirname, '..', 'uploads', publicRef.key);
    const uploadsRoot = path.join(__dirname, '..', 'uploads') + path.sep;
    if (localPath.startsWith(uploadsRoot) && fs.existsSync(localPath)) {
      return {
        buffer: fs.readFileSync(localPath),
        contentType: LOCAL_TYPES[path.extname(localPath).toLowerCase()] || 'application/octet-stream',
      };
    }
  }

  if (publicRef?.source === 'r2_public' && isR2Configured && s3Client) {
    try {
      const obj = await s3Client.send(new GetObjectCommand({ Bucket: env.r2.bucketName, Key: publicRef.key }));
      const buffer = await streamToBuffer(obj.Body);
      return { buffer, contentType: obj.ContentType || 'application/octet-stream' };
    } catch (err) {
      logger.warn({ err, key: publicRef.key }, '[r2Service] R2 GetObject failed for public file, trying HTTP fallback');
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const res = await axios.get(trimmed, { responseType: 'arraybuffer', timeout: 25000 });
      return {
        buffer: Buffer.from(res.data),
        contentType: res.headers?.['content-type'] || 'application/octet-stream',
      };
    } catch (err) {
      logger.error({ err: err.message, url: trimmed }, '[r2Service] HTTP download failed for stored file');
    }
  }

  return null;
}

/**
 * Best-effort cleanup when a brochure PDF is replaced or its quotation is deleted.
 * Never throws so database operations succeed even if external object cleanup fails.
 */
async function deleteStoredFile(stored) {
  if (!stored || typeof stored !== 'string') return false;
  const trimmed = stored.trim();
  if (!trimmed) return false;

  try {
    if (trimmed.startsWith(PRIVATE_PREFIX)) {
      const key = trimmed.slice(PRIVATE_PREFIX.length);
      if (!isSafeKey(key)) return false;
      const localPath = path.join(PRIVATE_LOCAL_DIR, key);
      if (localPath.startsWith(PRIVATE_LOCAL_DIR + path.sep) && fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
      if (isR2Configured && s3Client) {
        await s3Client.send(new DeleteObjectCommand({ Bucket: privateBucketName, Key: key }));
      }
      return true;
    }

    const publicRef = extractPublicObjectKey(trimmed);
    if (!publicRef) return false;

    const uploadsRoot = path.join(__dirname, '..', 'uploads');
    const localPath = path.join(uploadsRoot, publicRef.key);
    if (localPath.startsWith(uploadsRoot + path.sep) && fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
    if (publicRef.source === 'r2_public' && isR2Configured && s3Client) {
      await s3Client.send(new DeleteObjectCommand({ Bucket: env.r2.bucketName, Key: publicRef.key }));
    }
    return true;
  } catch (err) {
    logger.warn({ err: err.message, stored: trimmed }, '[r2Service] Best-effort file cleanup failed');
    return false;
  }
}

module.exports = {
  isR2Configured,
  uploadImage,
  uploadFile,
  uploadPrivateFile,
  uploadPrivateFileAtKey,
  resolveMediaUrl,
  verifyMediaLink,
  openPrivateFile,
  readStoredBuffer,
  deleteStoredFile,
  PRIVATE_PREFIX,
};
