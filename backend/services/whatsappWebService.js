const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const {
  default: makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  Browsers,
  makeCacheableSignalKeyStore,
  isJidGroup,
  isJidBroadcast,
  isJidNewsletter,
  isLidUser,
  jidNormalizedUser,
  normalizeMessageContent,
  downloadMediaMessage,
  WAMessageStubType,
  proto,
} = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const env = require('../config/env');
const whatsappWebRepository = require('../repositories/whatsappWebRepository');
const logger = require('../utils/logger');
const { withKeyedLock, phoneLockKey } = require('../utils/keyedLock');
const aiService = require('./aiService');
const r2Service = require('./r2Service');
const planService = require('./planService');
const whatsappAuthState = require('./whatsappAuthState');
const whatsappRateLimiter = require('./whatsappRateLimiter');
const aiPolicy = require('./whatsappAiPolicy');
const adReferral = require('./whatsappAdReferral');
const whatsappWelcomeService = require('./whatsappWelcomeService');
const leadRepository = require('../repositories/leadRepository');

// How stale a queued message may be and still get an automatic reply. Older
// than this and it is left for a person: answering a two-hour-old question as
// though it just arrived is worse than not answering it.
const AI_REPLY_MAX_AGE_SECONDS = env.whatsapp.aiReplyMaxAgeSeconds;


// Gap between reconnections when resuming sessions at boot.
const RESUME_STAGGER_MS = env.whatsapp.resumeStaggerMs;

// Map to hold active Baileys socket connections per tenantId
const activeSockets = new Map();

// Single-flight lock so concurrent callers never dial duplicate sockets for one tenant.
const connectingSessions = new Map();
const reconnectTimers = new Map();
const sessionErrors = new Map();

// Each live session's "write any queued keys now" function, kept so shutdown
// can persist them instead of losing the last 200ms of key updates.
const authFlushers = new Map();
const authDisposers = new Map();
const sessionDirBase = path.join(__dirname, '..', 'sessions');

if (!fs.existsSync(sessionDirBase)) {
  fs.mkdirSync(sessionDirBase, { recursive: true });
}

function getSessionPath(tenantId) {
  const p = path.join(sessionDirBase, `tenant_${tenantId}`);
  if (!fs.existsSync(p)) {
    fs.mkdirSync(p, { recursive: true });
  }
  return p;
}

function cleanPhone(phone) {
  if (!phone) return '';
  return phone.replace(/[^\d]/g, '');
}

function getJidFromPhone(phone) {
  const digits = cleanPhone(phone);
  return `${digits}@s.whatsapp.net`;
}

/**
 * Resolves the customer-facing phone number for an inbound chat.
 *
 * A @lid JID's user part is a WhatsApp-internal linked-device id, not a phone
 * number - writing it into leads.phone produces junk like "152076403384350"
 * that can never be dialled or matched against an existing lead. Baileys keeps
 * a LID -> phone number mapping we can ask instead; if it has not learned the
 * pair yet we fall back to the raw digits so the chat is still recorded.
 */
async function resolvePhoneFromJid(sock, jid, altJid = '') {
  if (!jid) return '';
  const normalized = jidNormalizedUser(jid);
  const rawDigits = cleanPhone(normalized.split('@')[0]);

  if (!isLidUser(normalized)) return rawDigits;

  if (altJid) {
    const normalizedAlt = jidNormalizedUser(altJid);
    if (!isLidUser(normalizedAlt)) {
      const altDigits = cleanPhone(normalizedAlt.split('@')[0]);
      if (altDigits) return altDigits;
    }
  }

  try {
    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID(normalized);
    if (pn) return cleanPhone(jidNormalizedUser(pn).split('@')[0]);
  } catch (err) {
    logger.warn({ err, jid }, 'Could not map LID to phone number');
  }

  return rawDigits;
}

/**
 * Resolves normalized Baileys v7 addressing (remoteJid + remoteJidAlt / LID mapping)
 * into a canonical phone number and routable JID so inbound/outbound threads stay unified.
 */
async function resolveMessageAddressing(sock, key = {}) {
  const rawRemote = key.remoteJid || '';
  const senderJid = rawRemote ? jidNormalizedUser(rawRemote) : '';
  const rawAlt = key.remoteJidAlt || key.participantAlt || key.senderPn || key.participantPn || '';
  const altJid = rawAlt ? jidNormalizedUser(rawAlt) : '';

  const senderPhone = await resolvePhoneFromJid(sock, senderJid, altJid);
  const pnJid = !isLidUser(senderJid) && senderJid.endsWith('@s.whatsapp.net')
    ? senderJid
    : (altJid && !isLidUser(altJid) && altJid.endsWith('@s.whatsapp.net')
      ? altJid
      : (senderPhone && (!isLidUser(senderJid) || senderPhone !== cleanPhone(senderJid.split('@')[0]))
        ? getJidFromPhone(senderPhone)
        : ''));

  return {
    senderJid,
    altJid,
    senderPhone,
    preferredSendJid: pnJid || senderJid,
  };
}

/**
 * The phone number of an address-book entry, or '' when it cannot be told.
 * An entry known only by a @lid id with no mapped number is skipped rather
 * than stored under a number nobody could ever match.
 */
async function savedContactPhone(sock, contact) {
  if (contact.phoneNumber) return cleanPhone(jidNormalizedUser(contact.phoneNumber).split('@')[0]);
  const id = contact.id;
  if (!id || isJidGroup(id) || isJidBroadcast(id) || isJidNewsletter(id)) return '';
  if (!isLidUser(id)) return cleanPhone(jidNormalizedUser(id).split('@')[0]);
  try {
    const pn = await sock.signalRepository?.lidMapping?.getPNForLID(id);
    return pn ? cleanPhone(jidNormalizedUser(pn).split('@')[0]) : '';
  } catch {
    return '';
  }
}

const SAVED_CONTACT_CHUNK = 1000;

/**
 * Remembers who is saved in the agent's phone.
 *
 * WhatsApp gives two names per contact: `name`, which the agent typed when
 * saving the number, and `notify`, which the person chose for themselves. Only
 * a `name` means the number is in the address book. Failure here is never
 * fatal - the worst case is a personal contact being treated as a new enquiry,
 * which is what happened before this existed.
 */
async function rememberAddressBook(sock, tenantId, contacts) {
  try {
    const saved = [];
    for (const contact of contacts || []) {
      if (!contact?.name) continue;
      const phone = await savedContactPhone(sock, contact);
      if (phone) saved.push({ phone, name: contact.name });
    }
    for (let i = 0; i < saved.length; i += SAVED_CONTACT_CHUNK) {
      await whatsappWebRepository.upsertSavedContacts(tenantId, saved.slice(i, i + SAVED_CONTACT_CHUNK));
    }
  } catch (err) {
    logger.warn({ err, tenantId }, 'Could not remember the contacts WhatsApp reported');
  }
}

/** Chat-list preview text for a message that carries no caption. */
function mediaPreview(messageType) {
  if (messageType === 'image') return '📷 Photo';
  if (messageType === 'audio') return '🎤 Voice Note';
  if (messageType === 'video') return '🎥 Video';
  if (messageType === 'document') return '📄 Attachment';
  return '';
}

/**
 * Unwraps nested Baileys message containers (ephemeral, viewOnce, etc.)
 * to access the underlying message content.
 */
function getRawMessage(msg) {
  if (!msg?.message) return {};
  let m = msg.message;
  for (let depth = 0; depth < 6; depth += 1) {
    const next =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message ||
      m.deviceSentMessage?.message ||
      m.associatedChildMessage?.message ||
      m.botInvokeMessage?.message ||
      m.editedMessage?.message?.protocolMessage?.editedMessage ||
      m.editedMessage?.message ||
      m.protocolMessage?.editedMessage;
    if (!next) break;
    m = next;
  }
  return m;
}

const MESSAGE_SECRET_CACHE_LIMIT = 2000;
const messageSecretsCache = new Map();

function toSecretBuffer(rawSecret) {
  if (!rawSecret) return null;
  if (Buffer.isBuffer(rawSecret)) return rawSecret.length >= 16 ? rawSecret : null;
  if (rawSecret instanceof Uint8Array || Array.isArray(rawSecret)) {
    const buf = Buffer.from(rawSecret);
    return buf.length >= 16 ? buf : null;
  }
  if (typeof rawSecret === 'string') {
    const trimmed = rawSecret.trim();
    if (!trimmed) return null;
    const buf = Buffer.from(trimmed, 'base64');
    return buf.length >= 16 ? buf : null;
  }
  return null;
}

function extractMessageSecretBase64(rawMsgContent) {
  if (!rawMsgContent || typeof rawMsgContent !== 'object') return null;
  const dsmMsg = rawMsgContent?.deviceSentMessage?.message;
  const unwrapped = normalizeMessageContent(dsmMsg || rawMsgContent) || rawMsgContent;
  const secretRaw =
    rawMsgContent?.messageContextInfo?.messageSecret ||
    rawMsgContent?.deviceSentMessage?.messageContextInfo?.messageSecret ||
    dsmMsg?.messageContextInfo?.messageSecret ||
    unwrapped?.messageContextInfo?.messageSecret ||
    null;
  const buf = toSecretBuffer(secretRaw);
  return buf ? buf.toString('base64') : null;
}

function cacheMessageSecret(tenantId, messageId, secretB64, jids = []) {
  if (!tenantId || !messageId || !secretB64) return;
  const key = `${tenantId}:${messageId}`;
  if (messageSecretsCache.has(key)) messageSecretsCache.delete(key);
  messageSecretsCache.set(key, {
    secretB64,
    jids: jids.map((j) => (j ? jidNormalizedUser(String(j)) : '')).filter(Boolean),
  });
  if (messageSecretsCache.size > MESSAGE_SECRET_CACHE_LIMIT) {
    const oldestKey = messageSecretsCache.keys().next().value;
    if (oldestKey) messageSecretsCache.delete(oldestKey);
  }
}

/**
 * Decrypts a WhatsApp `SecretEncryptedMessage` (e.g. SecretEncType.MESSAGE_EDIT = 2)
 * using the original message's 32-byte `messageSecret` and HKDF/AES-256-GCM.
 */
function decryptSecretEncryptedEdit(
  { encPayload, encIv },
  { secretBuf, targetMsgId, creatorCandidates = [], senderCandidates = [] }
) {
  const payloadBuf = Buffer.isBuffer(encPayload) ? encPayload : Buffer.from(encPayload || []);
  const ivBuf = Buffer.isBuffer(encIv) ? encIv : Buffer.from(encIv || []);
  if (payloadBuf.length <= 16 || ivBuf.length < 12 || !secretBuf || !targetMsgId) return null;

  const creators = [...new Set(creatorCandidates.map((j) => (j ? jidNormalizedUser(String(j)) : '')).filter(Boolean))];
  const senders = [...new Set(senderCandidates.map((j) => (j ? jidNormalizedUser(String(j)) : '')).filter(Boolean))];
  if (creators.length === 0 || senders.length === 0) return null;

  const key0 = crypto.createHmac('sha256', Buffer.alloc(32)).update(secretBuf).digest();
  const ciphertext = payloadBuf.subarray(0, payloadBuf.length - 16);
  const authTag = payloadBuf.subarray(payloadBuf.length - 16);

  for (const creatorJid of creators) {
    for (const senderJid of senders) {
      const sign = Buffer.concat([
        Buffer.from(String(targetMsgId)),
        Buffer.from(creatorJid),
        Buffer.from(senderJid),
        Buffer.from('Message Edit'),
        Buffer.from([1]),
      ]);
      const decKey = crypto.createHmac('sha256', key0).update(sign).digest();
      const aads = [Buffer.from(`${targetMsgId}\u0000${senderJid}`), Buffer.alloc(0)];
      for (const aad of aads) {
        try {
          const decipher = crypto.createDecipheriv('aes-256-gcm', decKey, ivBuf);
          decipher.setAAD(aad);
          decipher.setAuthTag(authTag);
          const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
          return proto.Message.decode(plaintext);
        } catch {
          // Wrong JID pair or AAD fails GCM auth tag check; try next candidate.
        }
      }
    }
  }
  return null;
}

/**
 * Something readable for a message that carries no text and no attachment.
 *
 * A message with neither used to be skipped entirely, on the assumption that
 * it was a receipt or a reaction. That quietly dropped whole categories people
 * actually send: stickers, a pinned location, a shared contact, a poll. The
 * agent saw a gap in the conversation with nothing to explain it, and the CRM
 * had no record that anything had arrived.
 *
 * The content itself is not stored - a sticker is not something the inbox can
 * render - but the message is, so the thread stays whole and the reply stays
 * in the right place.
 */
function describeUnrenderableMessage(m) {
  if (m.stickerMessage) return '🩷 Sticker';
  if (m.locationMessage || m.liveLocationMessage) {
    const loc = m.locationMessage || m.liveLocationMessage;
    const name = loc.name || loc.address;
    return name ? `📍 Location: ${name}` : '📍 Location';
  }
  if (m.contactMessage) return `👤 Contact: ${m.contactMessage.displayName || 'shared'}`;
  if (m.contactsArrayMessage) {
    const n = m.contactsArrayMessage.contacts?.length || 0;
    return `👤 ${n || ''} contacts shared`.replace('  ', ' ');
  }
  if (m.pollCreationMessage || m.pollCreationMessageV3) {
    const poll = m.pollCreationMessage || m.pollCreationMessageV3;
    return `📊 Poll: ${poll.name || 'sent'}`;
  }
  if (m.ptvMessage) return '🎥 Video note';
  if (m.pollUpdateMessage) return '📊 Poll response';
  if (m.eventMessage) return `📅 Event: ${m.eventMessage.name || 'shared'}`;
  return '';
}

function extractMessageText(msg) {
  const m = getRawMessage(msg);
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    m.templateButtonReplyMessage?.selectedId ||
    describeUnrenderableMessage(m) ||
    ''
  );
}

function extractQuotedContext(msg) {
  const m = getRawMessage(msg);
  const ctx =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    m.audioMessage?.contextInfo ||
    null;

  const isForwarded = Boolean(ctx?.isForwarded || (Number(ctx?.forwardingScore || 0) > 0));
  const stanzaId = ctx?.stanzaId ? String(ctx.stanzaId).trim() : null;
  if (!stanzaId) {
    return { replyToMessageId: null, quotedSender: null, quotedText: null, isForwarded };
  }

  const qm = ctx.quotedMessage || {};
  const rawText =
    qm.conversation ||
    qm.extendedTextMessage?.text ||
    qm.imageMessage?.caption ||
    qm.videoMessage?.caption ||
    qm.documentMessage?.caption ||
    (qm.imageMessage ? '📷 Photo'
      : qm.videoMessage ? '🎥 Video'
      : qm.audioMessage ? '🎤 Voice Note'
      : qm.documentMessage ? `📄 ${qm.documentMessage.fileName || 'Document'}`
      : '');

  return {
    replyToMessageId: stanzaId,
    quotedSender: ctx.participant ? String(ctx.participant).split('@')[0] : null,
    quotedText: String(rawText || '').trim().slice(0, 180) || 'Quoted message',
    isForwarded,
  };
}


/**
 * Describes any media on an inbound message.
 *
 * Returns null for a plain text message. Video and audio are recognised so
 * they are recorded as attachments rather than silently dropped, even though
 * the inbox renders them as a generic file.
 */
function extractMediaInfo(msg) {
  const m = getRawMessage(msg);

  if (m.imageMessage) {
    const ext = (m.imageMessage.mimetype || '').includes('png') ? '.png' : '.jpg';
    return { type: 'image', mimetype: m.imageMessage.mimetype || 'image/jpeg', fileName: `photo${ext}` };
  }
  if (m.documentMessage) {
    return {
      type: 'document',
      mimetype: m.documentMessage.mimetype || 'application/octet-stream',
      fileName: m.documentMessage.fileName || 'document.pdf',
    };
  }
  if (m.videoMessage) {
    return { type: 'video', mimetype: m.videoMessage.mimetype || 'video/mp4', fileName: 'video.mp4' };
  }
  if (m.audioMessage) {
    const ext = (m.audioMessage.mimetype || '').includes('ogg') ? '.ogg' : (m.audioMessage.mimetype || '').includes('mp3') ? '.mp3' : '.m4a';
    return { type: 'audio', mimetype: m.audioMessage.mimetype || 'audio/ogg', fileName: `audio${ext}` };
  }
  if (m.stickerMessage) {
    return { type: 'image', mimetype: m.stickerMessage.mimetype || 'image/webp', fileName: 'sticker.webp' };
  }
  return null;
}

/**
 * Pulls an inbound attachment off WhatsApp and into our own storage.
 *
 * WhatsApp's own media links are short-lived and encrypted, so a URL from the
 * message itself would be useless to the inbox an hour later. Failure is not
 * fatal - the message is still recorded, just without a preview.
 */
async function storeInboundMedia(sock, msg, media, tenantId = null) {
  try {
    const buffer = await downloadMediaMessage(msg, 'buffer', {}, {
      logger: sock.logger,
      reuploadRequest: sock.updateMediaMessage,
    });
    if (!buffer?.length) return null;
    const typeFolder = media.type === 'image' ? 'images' : media.type === 'video' ? 'videos' : media.type === 'audio' ? 'audios' : 'documents';
    const folder = tenantId ? `whatsapp/inbound/${tenantId}/${typeFolder}` : `whatsapp/inbound/${typeFolder}`;
    // Customers send passports and payment proofs here - never a public link.
    return await r2Service.uploadPrivateFile(buffer, media.fileName, media.mimetype, folder);
  } catch (err) {
    logger.warn({ err }, 'Could not download inbound WhatsApp media');
    return null;
  }
}

function clearReconnectTimer(tenantId) {
  const timer = reconnectTimers.get(tenantId);
  if (timer) {
    clearTimeout(timer);
    reconnectTimers.delete(tenantId);
  }
}

function closeSocketQuietly(sock) {
  if (!sock) return;
  try {
    sock.ev?.removeAllListeners?.();
    sock.end?.();
  } catch (e) {}
}

/**
 * Fetches live WhatsApp Web client revision first (Baileys' GitHub version
 * lookup can lag or fail), falling back cleanly on timeout/error.
 */
async function resolveWaSocketVersion(preferBaileysFallback = false) {
  const withTimeout = (promise, ms = 4000) => Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);

  if (!preferBaileysFallback && typeof fetchLatestWaWebVersion === 'function') {
    try {
      const wa = await withTimeout(fetchLatestWaWebVersion());
      if (wa?.isLatest && Array.isArray(wa.version)) {
        return { version: wa.version, isLatest: true, source: 'wa_web' };
      }
    } catch {
      // fall through to fetchLatestBaileysVersion
    }
  }

  const fb = await withTimeout(fetchLatestBaileysVersion(), 4000);
  if (fb && Array.isArray(fb.version)) {
    return { ...fb, source: 'baileys' };
  }
  return { version: [2, 3000, 1043857760], isLatest: false, source: 'default' };
}

/**
 * Initializes or gets the active WhatsApp Web Baileys socket for a tenant.
 */
async function initWhatsAppSession(tenantId, forceNew = false, { resetAuth = false, attempt = 0 } = {}) {
  if (!tenantId) throw new Error('tenantId is required');

  if (!forceNew && attempt === 0 && hasLiveSocket(tenantId)) {
    return activeSockets.get(tenantId).sock;
  }

  if (forceNew || attempt > 0) {
    clearReconnectTimer(tenantId);
  } else if (connectingSessions.has(tenantId)) {
    return connectingSessions.get(tenantId);
  }

  if (attempt === 0) {
    sessionErrors.delete(tenantId);
  }

  const connectPromise = (async () => {
    clearReconnectTimer(tenantId);

    const existing = activeSockets.get(tenantId);
    if (existing?.sock) {
      closeSocketQuietly(existing.sock);
    }
    activeSockets.delete(tenantId);

    const dbSession = await whatsappWebRepository.getSession(tenantId).catch(() => null);
    const shouldClearAuth = Boolean(
      resetAuth ||
      (forceNew && dbSession?.status === 'disconnected') ||
      (forceNew && !(await whatsappAuthState.isPaired(tenantId)))
    );

    if (shouldClearAuth) {
      authDisposers.get(tenantId)?.();
      authDisposers.delete(tenantId);
      authFlushers.delete(tenantId);
      await whatsappAuthState.clearAuthState(tenantId);
      try {
        fs.rmSync(getSessionPath(tenantId), { recursive: true, force: true });
      } catch (e) {}
    } else if (!(await whatsappAuthState.hasStoredCreds(tenantId))) {
      // A session that predates database storage still has its keys on disk.
      try {
        await whatsappAuthState.importFromDisk(tenantId, getSessionPath(tenantId));
      } catch (err) {
        logger.warn({ tenantId, err }, 'Could not import the on-disk WhatsApp session; a QR scan may be needed');
      }
    }

    const { state, saveCreds, flush: flushAuth, dispose: disposeAuth } = await whatsappAuthState.usePostgresAuthState(tenantId);
    authFlushers.set(tenantId, flushAuth);
    authDisposers.set(tenantId, disposeAuth);
    const { version, isLatest, source } = await resolveWaSocketVersion(attempt > 0);
    logger.info({ tenantId, version, isLatest, source, attempt }, 'Using Baileys version');

    const sockLogger = logger.child({ module: `baileys_${tenantId}` });
    sockLogger.level = 'warn';

    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, sockLogger),
      },
      printQRInTerminal: false,
      logger: sockLogger,
      browser: Browsers.macOS('Desktop'),
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 60000,
      keepAliveIntervalMs: 25000,
      qrTimeout: 60000,
      markOnlineOnConnect: true,
      getMessage: async (key) => {
        try {
          const meta = await whatsappWebRepository.getMessageMetaByWhatsAppId(tenantId, key?.id);
          if (!meta) return undefined;
          const result = { conversation: meta.message_text || '' };
          if (meta.message_secret) {
            result.messageContextInfo = {
              messageSecret: Buffer.from(meta.message_secret, 'base64'),
            };
          }
          return result;
        } catch {
          return undefined;
        }
      },
    });

    let hasReceivedQr = false;
    activeSockets.set(tenantId, { sock, qr: null, status: 'connecting', paired: Boolean(state.creds?.me?.id) });

    sock.ev.on('creds.update', async () => {
      if (state.creds?.me?.id) {
        const entry = activeSockets.get(tenantId);
        if (entry && entry.sock === sock) entry.paired = true;
      }
      await saveCreds();
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        hasReceivedQr = true;
        sessionErrors.delete(tenantId);
        try {
          const qrBase64 = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
          activeSockets.set(tenantId, { sock, qr: qrBase64, status: 'qrcode', paired: Boolean(state.creds?.me?.id) });
          await whatsappWebRepository.saveQrCode(tenantId, qrBase64);
        } catch (err) {
          logger.error({ err }, 'Error generating QR Code data URL');
        }
      }

      if (connection === 'close') {
        const currentEntry = activeSockets.get(tenantId);
        // Ignore close events emitted by an older socket already replaced by a newer attempt.
        if (currentEntry?.sock && currentEntry.sock !== sock) {
          closeSocketQuietly(sock);
          return;
        }

        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const wasReplaced = statusCode === DisconnectReason.connectionReplaced;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut && !wasReplaced;

        logger.warn(
          { tenantId, statusCode, shouldReconnect, wasReplaced, hasReceivedQr, attempt },
          'WhatsApp Web socket connection closed'
        );

        closeSocketQuietly(sock);

        if (wasReplaced) {
          clearReconnectTimer(tenantId);
          activeSockets.delete(tenantId);
          sessionErrors.set(tenantId, 'WhatsApp session was replaced by another connection. Please click Get a new QR code.');
          await whatsappWebRepository.setSessionStatus(tenantId, 'disconnected');
          logger.error(
            { tenantId },
            'WhatsApp session was taken over by another client. Not reconnecting - check for a second server instance or WhatsApp Web open elsewhere.'
          );
          return;
        }

        const paired = Boolean(state.creds?.me?.id);

        // If the handshake closed before ANY QR code arrived, retry cleanly up to 2 times
        // (e.g., transient 405/408/401 on stale keys or WA Web version mismatch) instead of
        // immediately telling the user "The QR code expired before it was scanned."
        if (!paired && !hasReceivedQr && attempt < 2) {
          disposeAuth();
          if (authDisposers.get(tenantId) === disposeAuth) authDisposers.delete(tenantId);
          if (authFlushers.get(tenantId) === flushAuth) authFlushers.delete(tenantId);
          activeSockets.set(tenantId, { sock: null, qr: null, status: 'connecting', paired: false });
          const timer = setTimeout(() => {
            reconnectTimers.delete(tenantId);
            initWhatsAppSession(tenantId, false, { resetAuth: true, attempt: attempt + 1 }).catch((err) => {
              logger.error({ err, tenantId, attempt: attempt + 1 }, 'WhatsApp pre-QR retry failed');
            });
          }, 700);
          reconnectTimers.set(tenantId, timer);
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          clearReconnectTimer(tenantId);
          disposeAuth();
          if (authDisposers.get(tenantId) === disposeAuth) authDisposers.delete(tenantId);
          if (authFlushers.get(tenantId) === flushAuth) authFlushers.delete(tenantId);
          try {
            await whatsappAuthState.clearAuthState(tenantId);
          } catch (err) {
            logger.warn({ tenantId, err }, 'Could not clear stored WhatsApp auth after logout');
          }
          try {
            fs.rmSync(getSessionPath(tenantId), { recursive: true, force: true });
          } catch (e) {}
          activeSockets.delete(tenantId);
          await whatsappWebRepository.markLoggedOut(tenantId);
        } else {
          const isRestart = statusCode === DisconnectReason.restartRequired;
          const nextStatus = isRestart ? 'connecting' : 'disconnected';

          if (!paired && !isRestart) {
            clearReconnectTimer(tenantId);
            activeSockets.delete(tenantId);
            if (!hasReceivedQr) {
              sessionErrors.set(
                tenantId,
                `Could not load QR code from WhatsApp (${statusCode || 'connection closed'}). Click "Get a new QR code" to retry.`
              );
            }
            await whatsappWebRepository.setSessionStatus(tenantId, 'disconnected').catch(() => {});
            logger.info({ tenantId, statusCode, hasReceivedQr }, 'WhatsApp pre-pairing session closed');
            return;
          }

          activeSockets.set(tenantId, { sock: null, qr: null, status: nextStatus, paired });
          await whatsappWebRepository.setSessionStatus(tenantId, nextStatus);
          if (shouldReconnect && !reconnectTimers.has(tenantId)) {
            const timer = setTimeout(() => {
              reconnectTimers.delete(tenantId);
              initWhatsAppSession(tenantId).catch((err) => {
                logger.error({ err, tenantId }, 'WhatsApp Web reconnect attempt failed');
              });
            }, isRestart ? 1000 : 5000);
            reconnectTimers.set(tenantId, timer);
          }
        }
      } else if (connection === 'open') {
        clearReconnectTimer(tenantId);
        sessionErrors.delete(tenantId);
        // sock.user.id is "919136520538:66@s.whatsapp.net" — jidNormalizedUser strips
        // the device suffix (:66) so cleanPhone only keeps the actual phone digits.
        const phoneNumber = cleanPhone(jidNormalizedUser(sock.user?.id || '').split('@')[0]);
        logger.info({ tenantId, phoneNumber }, 'WhatsApp Web connected successfully!');

        activeSockets.set(tenantId, { sock, qr: null, status: 'connected', paired: true });
        await whatsappWebRepository.markConnected(tenantId, phoneNumber);
      }
    });

    // Handle incoming messages
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;
      const isOfflineBacklog = type === 'append';

      for (const msg of messages) {
        if (!msg.message) {
          if (msg.messageStubType) {
            logger.warn(
              {
                tenantId,
                remoteJid: msg.key?.remoteJid,
                remoteJidAlt: msg.key?.remoteJidAlt,
                fromMe: msg.key?.fromMe,
                stubType: msg.messageStubType,
                stubParams: msg.messageStubParameters,
              },
              'WhatsApp message arrived without decrypted payload (stub)'
            );
          }
          continue;
        }

        const rawRemoteJid = msg.key.remoteJid;
        if (!rawRemoteJid) continue;

        if (
          isJidGroup(rawRemoteJid) ||
          isJidBroadcast(rawRemoteJid) ||
          isJidNewsletter(rawRemoteJid)
        ) {
          continue;
        }

        const dsmInner = msg.message?.deviceSentMessage?.message || null;
        const unwrappedMsg = normalizeMessageContent(dsmInner || msg.message) || msg.message;
        const directEditedWrapper =
          msg.message?.editedMessage || dsmInner?.editedMessage || null;
        const protocolMsg =
          unwrappedMsg?.protocolMessage ||
          directEditedWrapper?.message?.protocolMessage ||
          msg.message?.protocolMessage ||
          dsmInner?.protocolMessage ||
          null;
        if (protocolMsg?.type === proto.Message.ProtocolMessage.Type.REVOKE && protocolMsg?.key?.id) {
          await handleRemoteRevoke(tenantId, protocolMsg.key.id);
          continue;
        }
        if (protocolMsg?.type === proto.Message.ProtocolMessage.Type.MESSAGE_EDIT && (protocolMsg?.key?.id || msg.key?.id)) {
          await handleRemoteEdit(tenantId, protocolMsg.key?.id || msg.key.id, {
            editedMessage: { message: protocolMsg.editedMessage },
          });
          continue;
        }
        const secretEncMsg =
          unwrappedMsg?.secretEncryptedMessage ||
          msg.message?.secretEncryptedMessage ||
          dsmInner?.secretEncryptedMessage ||
          null;
        if (
          secretEncMsg?.targetMessageKey?.id &&
          secretEncMsg.secretEncType === proto.Message.SecretEncryptedMessage.SecretEncType.MESSAGE_EDIT
        ) {
          await handleSecretEncryptedEdit(tenantId, sock, msg, secretEncMsg);
          continue;
        }
        if (directEditedWrapper && msg.key?.id) {
          await handleRemoteEdit(tenantId, msg.key.id, { editedMessage: directEditedWrapper });
          continue;
        }

        const { senderJid, altJid, senderPhone, preferredSendJid } = await resolveMessageAddressing(sock, msg.key);
        const messageSecret = extractMessageSecretBase64(msg.message);
        const messageText = extractMessageText(msg);
        const pushName = String(msg.pushName || '').trim();
        const messageId = (msg.key?.id && String(msg.key.id).trim())
          ? String(msg.key.id).trim()
          : `in_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        const media = extractMediaInfo(msg);
        const quotedCtx = extractQuotedContext(msg);

        if (messageSecret && messageId) {
          cacheMessageSecret(tenantId, messageId, messageSecret, [
            msg.key?.remoteJid,
            msg.key?.remoteJidAlt,
            senderJid,
            altJid,
            preferredSendJid,
          ]);
        }

        if (!messageText && !media) {
          logger.info(
            { tenantId, senderPhone, messageKeys: Object.keys(msg.message || {}), unwrappedKeys: Object.keys(unwrappedMsg || {}) },
            'Skipping non-renderable WhatsApp message with no text or media'
          );
          continue;
        }

        if (msg.key.fromMe) {
          try {
            const mediaUrl = media ? await storeInboundMedia(sock, msg, media, tenantId) : null;
            await recordOwnOutgoingMessage(tenantId, {
              senderPhone,
              senderJid: preferredSendJid || senderJid,
              altJid,
              messageText,
              messageId,
              messageType: media ? media.type : 'text',
              mediaUrl,
              mediaFilename: media?.fileName || null,
              sentAt: msg.messageTimestamp ? Number(msg.messageTimestamp) : null,
              messageSecret,
              ...quotedCtx,
            });
          } catch (err) {
            logger.error({ err, tenantId, senderPhone }, 'Error recording message sent from the phone');
          }
          continue;
        }

        try {
          const mediaUrl = media ? await storeInboundMedia(sock, msg, media, tenantId) : null;

          const ageSeconds = msg.messageTimestamp
            ? Math.max(0, Math.floor(Date.now() / 1000) - Number(msg.messageTimestamp))
            : 0;
          const allowAiReply = !isOfflineBacklog || ageSeconds < AI_REPLY_MAX_AGE_SECONDS;

          if (isOfflineBacklog) {
            logger.info(
              { tenantId, senderPhone, ageSeconds, allowAiReply },
              'Recording a message that arrived while the session was offline'
            );
          }

          await processInboundMessage(tenantId, {
            senderJid: preferredSendJid || senderJid,
            altJid: altJid || (preferredSendJid !== senderJid ? senderJid : null),
            senderPhone,
            pushName,
            messageText,
            messageId,
            sock,
            messageType: media ? media.type : 'text',
            mediaUrl,
            mediaFilename: media?.fileName || null,
            allowAiReply,
            // The next message is read meanwhile: if it is from the same
            // customer it joins this reply, if not it need not wait for it.
            waitForReply: false,
            sentAt: msg.messageTimestamp ? Number(msg.messageTimestamp) : null,
            messageSecret,
            ad: adReferral.fromBaileys(getRawMessage(msg)),
            ...quotedCtx,
          });
        } catch (err) {
          logger.error({ err, tenantId, senderPhone }, 'Error processing inbound WhatsApp message');
        }
      }
    });

    // Handle message status ticks, edits (MESSAGE_EDIT), and revokes (REVOKE)
    sock.ev.on('messages.update', async (updates) => {
      for (const update of updates) {
        const targetId = update.key?.id;
        if (!targetId) continue;

        if (update.update?.status) {
          let statusStr = 'sent';
          if (update.update.status === 3) statusStr = 'delivered';
          if (update.update.status === 4) statusStr = 'read'; // Blue Ticks!

          try {
            await whatsappWebRepository.updateMessageStatus(tenantId, targetId, statusStr);
            try {
              const websocketService = require('./websocketService');
              websocketService.broadcastToTenant(tenantId, {
                type: 'WHATSAPP_MESSAGE_STATUS',
                messageId: targetId,
                status: statusStr,
              });
            } catch {}
          } catch (err) {
            logger.warn({ err, messageId: targetId }, 'Error updating message status');
          }
        }

        const isRevoke =
          update.update?.messageStubType === WAMessageStubType.REVOKE ||
          (update.update?.message === null &&
            Object.prototype.hasOwnProperty.call(update.update, 'message'));
        if (isRevoke) {
          await handleRemoteRevoke(tenantId, targetId);
          continue;
        }

        const updateRaw = update.update?.message;
        const updateDsmInner = updateRaw?.deviceSentMessage?.message || null;
        const updateUnwrapped = updateRaw
          ? (normalizeMessageContent(updateDsmInner || updateRaw) || updateRaw)
          : null;
        const updateProtocol =
          updateRaw?.editedMessage?.message?.protocolMessage ||
          updateRaw?.protocolMessage ||
          updateUnwrapped?.protocolMessage ||
          null;
        const editTargetId = updateProtocol?.key?.id || targetId;

        if (updateProtocol?.type === proto.Message.ProtocolMessage.Type.MESSAGE_EDIT && editTargetId) {
          await handleRemoteEdit(tenantId, editTargetId, {
            editedMessage: { message: updateProtocol.editedMessage },
          });
          continue;
        }
        if (updateRaw?.editedMessage || updateRaw?.protocolMessage?.editedMessage) {
          await handleRemoteEdit(tenantId, editTargetId, updateRaw);
          continue;
        }

        const updateSecretEnc =
          updateUnwrapped?.secretEncryptedMessage ||
          updateRaw?.secretEncryptedMessage ||
          updateDsmInner?.secretEncryptedMessage ||
          null;
        if (
          updateSecretEnc?.targetMessageKey?.id &&
          updateSecretEnc.secretEncType ===
            proto.Message.SecretEncryptedMessage.SecretEncType.MESSAGE_EDIT
        ) {
          await handleSecretEncryptedEdit(tenantId, sock, { key: update.key }, updateSecretEnc);
        }
      }
    });

    // Live customer "typing..." / "recording audio..." presence indicator
    sock.ev.on('presence.update', async ({ id: remoteJid, presences }) => {
      if (!remoteJid || isJidGroup(remoteJid) || isJidBroadcast(remoteJid) || isJidNewsletter(remoteJid)) return;
      const entry = presences?.[remoteJid] || Object.values(presences || {})[0];
      const rawPresence = entry?.lastKnownPresence;
      if (!rawPresence) return;
      try {
        const phone = await resolvePhoneFromJid(sock, remoteJid);
        const chat = await whatsappWebRepository.findChatByPhone(tenantId, phone, remoteJid);
        if (!chat) return;
        const websocketService = require('./websocketService');
        websocketService.broadcastToTenant(tenantId, {
          type: 'WHATSAPP_CUSTOMER_TYPING',
          chatId: chat.id,
          presence: (rawPresence === 'composing' || rawPresence === 'recording') ? rawPresence : 'paused',
        });
      } catch {}
    });

    // The agent's address book, so a message from family is not mistaken for an enquiry.
    sock.ev.on('contacts.upsert', (contacts) => { rememberAddressBook(sock, tenantId, contacts); });
    sock.ev.on('contacts.update', (contacts) => { rememberAddressBook(sock, tenantId, contacts); });
    sock.ev.on('messaging-history.set', ({ contacts }) => { rememberAddressBook(sock, tenantId, contacts); });

    return sock;
  })();

  connectingSessions.set(tenantId, connectPromise);
  try {
    return await connectPromise;
  } finally {
    if (connectingSessions.get(tenantId) === connectPromise) {
      connectingSessions.delete(tenantId);
    }
  }
}

/**
 * Records a message the linked WhatsApp account sent itself.
 *
 * Two things arrive on this path: replies the agent typed on their own phone,
 * and echoes of messages this server sent through the socket. The message_id
 * conflict makes the echo a no-op, so only genuine phone replies land.
 *
 * Deliberately limited to chats the CRM already knows. The linked number is
 * someone's real WhatsApp, full of personal conversations - creating a chat
 * for every number they message from their phone would fill the CRM with
 * people who are not customers.
 */
async function recordOwnOutgoingMessage(tenantId, { senderPhone, senderJid = null, altJid = null, messageText, messageId, messageType = 'text', mediaUrl = null, mediaFilename = null, sentAt = null, replyToMessageId = null, quotedSender = null, quotedText = null, isForwarded = false, messageSecret = null }) {
  const chat = await whatsappWebRepository.findChatByPhone(tenantId, senderPhone, senderJid, altJid);
  if (!chat) return;

  const inserted = await whatsappWebRepository.insertMessage(tenantId, {
    chatId: chat.id,
    messageId,
    direction: 'outbound',
    sender: 'agent',
    messageText,
    status: 'sent',
    messageType,
    mediaUrl,
    mediaFilename,
    sentAt,
    replyToMessageId,
    quotedSender,
    quotedText,
    isForwarded,
    messageSecret,
  });

  // Nothing inserted means this was the echo of a message the server sent, so
  // the chat row is already up to date and AI state must not be touched.
  if (!inserted.inserted) {
    if (messageSecret) {
      await whatsappWebRepository.saveMessageSecret(tenantId, messageId, messageSecret).catch(() => {});
    }
    return;
  }

  // A human answering from their phone is a human takeover, same as replying
  // in the app - so autopilot stands down and any escalation is cleared.
  await whatsappWebRepository.recordHumanReplyOnChat(chat.id, messageText || mediaPreview(messageType));

  try {
    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, {
      type: 'WHATSAPP_MESSAGE_RECEIVED',
      chatId: chat.id,
      phone: senderPhone,
      message: inserted.message || null,
    });
  } catch {}

  logger.info({ tenantId, chatId: chat.id }, 'Recorded a reply sent from the linked phone');

  if (messageText && messageText.trim().length > 1) {
    setImmediate(() => {
      require('./leadService').autoFillFromChatHistory(tenantId, senderPhone, { latestMessage: messageText }).catch(() => {});
    });
  }
}

/**
 * Handles inbound message processing, chat upsert, lead auto-creation, and Gemini AI auto-reply.
 */
/**
 * Creates the lead for a number that has just written in. A message that came
 * from a Meta ad is filed as Meta Ads, resolving the trip name from the ad's
 * headline, primary text (`body`), and first message against active packages.
 */
async function captureLeadFromWhatsapp(tenantId, { savedContactName = '', senderPhone, messageText, ad }) {
  let adInterest = '';
  if (ad) {
    const aiContextRepository = require('../repositories/aiContextRepository');
    const knownTitles = await aiContextRepository.listKnownTripTitles(tenantId).catch(() => []);
    adInterest = adReferral.resolveAdTripInterest(ad, messageText, knownTitles);
  }

  // Never copy random WhatsApp profile pushNames into leads.customer_name;
  // keep blank unless the phone contact is saved, entered manually, or AI-extracted.
  const cleanCustomerName = String(savedContactName || '').trim();

  const created = await whatsappWebRepository.createLeadFromWhatsapp(tenantId, ad
    ? {
      customerName: cleanCustomerName,
      phone: senderPhone,
      source: adReferral.AD_SOURCE,
      interest: adInterest,
      notes: adReferral.notesFor(ad, messageText),
    }
    : { customerName: cleanCustomerName, phone: senderPhone });

  if (ad && created.id) {
    await leadRepository.bulkInsertFollowUps(tenantId, [
      { leadUuid: created.id, note: adReferral.describe(ad), createdBy: 'WhatsApp' },
    ]);
  }
  return created;
}

/**
 * True for a number saved in the agent's phone that the CRM has never seen.
 * Only used when the agency has asked for it; see migration 023.
 */
async function isPersonalContact(tenantId, phone) {
  if (!(await whatsappWebRepository.getIgnoreSavedContacts(tenantId))) return false;
  return whatsappWebRepository.isSavedContact(tenantId, phone);
}

async function processInboundMessage(tenantId, { senderJid, altJid = null, senderPhone, pushName = '', messageText, messageId, sock, messageType = 'text', mediaUrl = null, mediaFilename = null, allowAiReply = true, sentAt = null, ad = null, replyToMessageId = null, quotedSender = null, quotedText = null, isForwarded = false, messageSecret = null, waitForReply = true }) {
  const cleanPushName = String(pushName || '').trim();
  const [savedContactName, isNonLead] = await Promise.all([
    whatsappWebRepository.getSavedContactName(tenantId, senderPhone),
    leadRepository.isNonLeadPhone(tenantId, senderPhone).catch(() => false),
  ]);
  // What the chat list shows. A caption when there is one, otherwise a short
  // stand-in so an attachment-only message is not a blank row.
  const preview = messageText || mediaPreview(messageType);
  // One at a time per customer: several first messages arriving together each
  // made their own lead, and the ones that lost the race to create the chat
  // were not stored at all.
  const arrival = await withKeyedLock(phoneLockKey(tenantId, senderPhone), async () => {
    let chat = await whatsappWebRepository.findChatByPhone(tenantId, senderPhone, senderJid, altJid);

    const isNewChat = !chat;
    if (!chat) {
      let leadId = isNonLead ? null : await whatsappWebRepository.findLeadIdByPhone(tenantId, senderPhone);

      if (!isNonLead && !leadId) {
        // Family and friends write to the same number customers do. A number
        // saved in the phone, never seen by the CRM, is not an enquiry: no chat
        // and no lead are made. An ad click is the exception - whoever taps an
        // ad is asking about a trip, whatever their name is saved as.
        if (!ad && await isPersonalContact(tenantId, senderPhone)) {
          logger.info({ tenantId, phone: senderPhone }, 'Ignoring a message from a saved personal contact');
          return null;
        }

        try {
          const created = await captureLeadFromWhatsapp(tenantId, { savedContactName, senderPhone, messageText, ad });
          leadId = created.id;
          logger.info({ tenantId, leadId: created.leadCode, phone: senderPhone, fromAd: Boolean(ad) }, 'Auto-created new lead from WhatsApp');
        } catch (e) {
          logger.warn({ err: e }, 'Failed to auto-create lead from WhatsApp');
        }
      } else if (!isNonLead && ad) {
        // A returning customer tapped an ad: keep the lead, note which trip.
        try {
          await leadRepository.bulkInsertFollowUps(tenantId, [{ leadUuid: leadId, note: adReferral.describe(ad), createdBy: 'WhatsApp' }]);
        } catch (e) {
          logger.warn({ err: e }, 'Could not note the ad on the existing lead');
        }
      }

      // A brand-new chat inherits the tenant's "autopilot for new chats" default
      // rather than being switched on unconditionally. Non-lead chats never enable AI.
      const aiDefault = isNonLead ? false : await whatsappWebRepository.getAutopilotDefault(tenantId);

      chat = await whatsappWebRepository.createChat(tenantId, {
        phone: senderPhone,
        jid: senderJid,
        customerName: '',
        pushName: cleanPushName,
        leadId,
        lastMessage: preview,
        aiEnabled: aiDefault,
      });
    } else {
      // If an existing chat has no linked lead yet, find or auto-create it now (unless marked Not a Lead)
      if (!isNonLead && !chat.lead_id) {
        let leadId = await whatsappWebRepository.findLeadIdByPhone(tenantId, senderPhone);
        if (!leadId) {
          try {
            const created = await captureLeadFromWhatsapp(tenantId, {
              savedContactName,
              senderPhone,
              messageText,
              ad,
            });
            leadId = created.id;
            logger.info({ tenantId, leadId: created.leadCode, phone: senderPhone }, 'Auto-created new lead from WhatsApp for existing chat');
          } catch (e) {
            logger.warn({ err: e }, 'Failed to auto-create lead from WhatsApp for existing chat');
          }
        }
        if (leadId) {
          await whatsappWebRepository.setChatLeadId(tenantId, chat.id, leadId);
          chat.lead_id = leadId;
        }
      }
    }

    const stored = await whatsappWebRepository.insertMessage(tenantId, {
      chatId: chat.id,
      messageId,
      direction: 'inbound',
      sender: 'customer',
      messageText,
      status: 'delivered',
      messageType,
      mediaUrl,
      mediaFilename,
      sentAt,
      replyToMessageId,
      quotedSender,
      quotedText,
      isForwarded,
      messageSecret,
    });

    if (stored.inserted && !isNewChat) {
      // jid is refreshed on every inbound message so a chat created before this
      // column existed (or one whose addressing WhatsApp has since migrated to
      // @lid) picks up a routable address the first time the customer writes in.
      await whatsappWebRepository.recordInboundOnChat(chat.id, {
        lastMessage: preview,
        pushName: cleanPushName,
        jid: senderJid,
      });
    }
    return { chat, stored };
  });
  if (!arrival) return;
  const { chat, stored } = arrival;

  // WhatsApp redelivers: the same message id arrives again after a reconnect,
  // and the offline backlog can replay one we already have. The insert is
  // idempotent, but everything below it is not - without this check a
  // redelivered message generated a second AI reply and the customer received
  // the same answer twice.
  if (!stored.inserted) {
    if (messageSecret) {
      await whatsappWebRepository.saveMessageSecret(tenantId, messageId, messageSecret).catch(() => {});
    }
    logger.debug({ tenantId, messageId }, 'Already-stored message redelivered; nothing further to do');
    return;
  }

  // Broadcast to tenant so live chat inbox and thread update in real-time
  try {
    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, {
      type: 'WHATSAPP_MESSAGE_RECEIVED',
      chatId: chat.id,
      phone: senderPhone,
      customerName: savedContactName || chat.customer_name || '',
      message: stored.message || stored,
    });
  } catch (wsErr) {
    logger.warn({ err: wsErr }, 'Failed to broadcast inbound WhatsApp message to tenant');
  }

  // "STOP" has to end it. A customer who cannot make the messages stop blocks
  // and reports the number instead, and block rate is what actually gets a
  // WhatsApp number banned.
  if (aiPolicy.isOptOutRequest(messageText)) {
    await whatsappWebRepository.setChatOptedOut(tenantId, chat.id, true);
    logger.info({ tenantId, chatId: chat.id }, 'Customer opted out; automated replies disabled for this chat');
    return;
  }

  // An earlier opt-out or Not-a-Lead mark still stands: keep chat live, skip automation.
  if (chat.opted_out === true || isNonLead) {
    logger.debug({ tenantId, chatId: chat.id, isNonLead }, 'Chat is opted out or Not a Lead; skipping automated reply');
    return;
  }

  // Send tenant's configured Default Welcome Message once on the first
  // inbound message of a brand-new conversation (skipped for stale offline
  // backlog messages). If it sends, skip AI auto-reply on this same message
  // so the customer never receives two back-to-back automated texts.
  const welcomeResult = await whatsappWelcomeService.trySendWelcomeMessage({
    tenantId,
    chat,
    senderPhone,
    customerName: pushName,
    allowAutoReply: allowAiReply,
    sock,
    senderJid,
  });

  // Every gate on an automated reply lives in whatsappAiPolicy, so this path
  // and the Meta webhook cannot drift apart on what the AI is allowed to do.
  const verdict = welcomeResult.sent
    ? { allowed: false, reason: 'default welcome message sent' }
    : await aiPolicy.canAiReply(tenantId, chat, {
        messageAgeSeconds: sentAt ? Math.max(0, Math.floor(Date.now() / 1000) - Number(sentAt)) : 0,
        isBacklog: !allowAiReply,
      });

  // Auto-fill lead details (trip destination, travelers, dates, name, pickup)
  // in BOTH AI Mode and Human Mode. A lightweight pre-filter inside
  // autoFillFromConversation skips greetings/acks ("hi", "ok") at zero AI cost.
  // One customer message is one credit: when the AI's answer to it was charged,
  // filling the lead from the same message is included.
  const fillLead = (coveredByReply) => {
    if (messageText && messageText.trim().length > 1) queueLeadAutoFill(tenantId, senderPhone, messageText, { coveredByReply });
  };

  if (!verdict.allowed) {
    logger.info({ tenantId, chatId: chat.id, reason: verdict.reason }, 'Skipping AI auto-reply');
    fillLead(false);
  } else if (!aiPolicy.claim(chat.id)) {
    // A reply to this chat is being written: its writer answers this one too.
    aiPolicy.noteMissed(chat.id, messageText);
    fillLead(true);
  } else {
    const answered = answerCustomer(tenantId, { chat, sock, senderJid, senderPhone, messageText }).then(fillLead);
    if (waitForReply) await answered;
  }
}

/** Everyone at the agency with the inbox open. Never throws. */
function tellInbox(tenantId, chat, event) {
  try {
    require('./websocketService').broadcastToTenant(tenantId, {
      chatId: chat.id,
      phone: chat.phone,
      customerName: chat.customer_name || 'Customer',
      ...event,
    });
  } catch (err) {
    logger.debug({ err, tenantId }, 'Could not update the open inbox');
  }
}

// After a reconnect many customers wait at once; answered all together, they
// would use up the AI's limit per minute and leave the number in one burst.
const REPLIES_AT_ONCE = 4;
const replySlots = new Map(); // tenantId -> { busy, waiting: [] }

/** Waits for a free slot. @returns {Promise<() => void>} call it when done */
async function takeReplySlot(tenantId) {
  const slots = replySlots.get(tenantId) || { busy: 0, waiting: [] };
  replySlots.set(tenantId, slots);
  if (slots.busy >= REPLIES_AT_ONCE) await new Promise((resolve) => { slots.waiting.push(resolve); });
  else slots.busy += 1;
  return () => {
    const next = slots.waiting.shift();
    if (next) return next(); // the slot passes on
    slots.busy -= 1;
    if (!slots.busy) replySlots.delete(tenantId);
    return undefined;
  };
}

async function handToHuman(tenantId, chat, reason) {
  await whatsappWebRepository.flagChatForHuman(chat.id, reason);
  logger.warn({ tenantId, chatId: chat.id, reason }, 'AI handed this chat to a human');
  tellInbox(tenantId, chat, { type: 'WHATSAPP_HUMAN_HANDOFF_TRIGGERED' });
  tellInbox(tenantId, chat, { type: 'WHATSAPP_MESSAGE_RECEIVED', needsHuman: true });
}

// Customers write in short lines. A moment's wait lets the next one arrive.
const BURST_WAIT_MS = 1500;
const MAX_REWRITES = 2;

/**
 * Writes one reply for everything the customer has said so far. A message that
 * arrives meanwhile is added and the reply written again, so they never get an
 * answer to half of what they asked. Costs one credit however often it is redone.
 */
async function writeReply(tenantId, chat, messageText) {
  let message = messageText;
  for (let attempt = 0; ; attempt += 1) {
    const more = aiPolicy.takeMissed(chat.id);
    if (more) message = `${message}\n${more}`.trim();
    const replyData = await generateAiReplyForChat(tenantId, chat.phone, message);
    if (attempt >= MAX_REWRITES || !aiPolicy.hasMissed(chat.id)) return replyData;
    if (replyData.charge) await require('./aiUsageService').refund(tenantId, replyData.charge);
  }
}

/** Whether the AI may still speak: an agent may have stepped in, or the customer said STOP. */
async function aiStillOn(tenantId, chatId) {
  const chat = await whatsappWebRepository.findChatById(tenantId, chatId);
  return Boolean(chat && chat.ai_enabled && !chat.needs_human && !chat.opted_out);
}

/**
 * Answers a customer over the linked phone. The caller holds the chat's claim;
 * it is released here. @returns {Promise<boolean>} whether a credit was spent
 */
async function answerCustomer(tenantId, { chat, sock, senderJid, senderPhone, messageText }) {
  const to = { ...chat, phone: senderPhone };
  let charge = null;
  let delivered = false;
  const giveCreditBack = async () => {
    if (charge) await require('./aiUsageService').refund(tenantId, charge).catch(() => {});
    charge = null;
  };
  const done = await takeReplySlot(tenantId);
  try {
    await sock.sendPresenceUpdate('composing', senderJid).catch(() => {});
    tellInbox(tenantId, to, { type: 'WHATSAPP_AI_TYPING', typing: true });
    await new Promise((resolve) => setTimeout(resolve, BURST_WAIT_MS));

    const replyData = await writeReply(tenantId, to, messageText);
    charge = replyData.charge || null;
    if (!(await aiStillOn(tenantId, chat.id))) {
      await giveCreditBack();
      logger.info({ tenantId, chatId: chat.id }, 'AI was switched off while it was writing - reply not sent');
      return false;
    }

    if (replyData.reply) {
      const sentResult = await sock.sendMessage(senderJid, { text: replyData.reply });
      delivered = true;
      const saved = await whatsappWebRepository.insertMessage(tenantId, {
        chatId: chat.id,
        messageId: sentResult?.key?.id || `out_${Date.now()}`,
        direction: 'outbound',
        sender: 'ai_bot',
        messageText: replyData.reply,
        status: 'sent',
      });
      await whatsappWebRepository.recordAiReplyOnChat(chat.id, replyData.reply);
      tellInbox(tenantId, to, { type: 'WHATSAPP_MESSAGE_RECEIVED', message: saved.message || saved });
    }
    // Before the PDF: whatever a person does while it is on its way must stand.
    if (replyData.needsHuman || !replyData.reply) {
      await handToHuman(tenantId, to, replyData.handoffReason || 'AI escalated: needs a human');
    }
    if (replyData.reply) await sendAiItineraryPdf(tenantId, { chat, phone: senderPhone, quotationId: replyData.sendPdfQuotationId });
  } catch (aiErr) {
    logger.error({ err: aiErr, tenantId, senderPhone }, 'Error sending AI WhatsApp auto-reply');
    if (!delivered) {
      await giveCreditBack();
      // The customer is still waiting, so someone has to see this chat.
      await handToHuman(tenantId, to, 'AI reply could not be sent').catch(() => {});
    }
  } finally {
    await sock.sendPresenceUpdate('paused', senderJid).catch(() => {});
    aiPolicy.release(chat.id);
    done();
    tellInbox(tenantId, to, { type: 'WHATSAPP_AI_TYPING', typing: false });
  }
  await answerMissedMessages(tenantId, chat.id, sock);
  return Boolean(charge);
}

/** Answers what came in after the last reply was already on its way. */
async function answerMissedMessages(tenantId, chatId, sock = null) {
  const message = aiPolicy.takeMissed(chatId);
  if (message === null) return;
  try {
    const chat = await whatsappWebRepository.findChatById(tenantId, chatId);
    if (!chat || !(await aiPolicy.canAiReply(tenantId, chat)).allowed) return;
    await sendAiCatchUpMessage(tenantId, chatId, { message, liveSock: sock });
  } catch (err) {
    logger.error({ err, tenantId, chatId }, 'Could not answer a message that arrived during a reply');
    await whatsappWebRepository.flagChatForHuman(chatId, 'AI reply could not be sent').catch(() => {});
  }
}

const autoFillChains = new Map();

function queueLeadAutoFill(tenantId, senderPhone, messageText, { coveredByReply = false } = {}) {
  const key = `${tenantId}:${senderPhone}`;
  const run = () => require('./leadService')
    .autoFillFromChatHistory(tenantId, senderPhone, { latestMessage: messageText, coveredByReply })
    .catch((fillErr) => {
      logger.warn({ err: fillErr, tenantId }, '[WhatsApp Web] Lead auto-fill from conversation failed');
    });
  const next = (autoFillChains.get(key) || Promise.resolve()).then(run);
  autoFillChains.set(key, next);
  next.finally(() => {
    if (autoFillChains.get(key) === next) autoFillChains.delete(key);
  });
}

/** Not after STOP, nor once an agent has taken over (which clears both flags). */
async function maySendItinerary(tenantId, chatId) {
  const chat = await whatsappWebRepository.findChatById(tenantId, chatId);
  return Boolean(chat && !chat.opted_out && (chat.ai_enabled || chat.needs_human));
}

/** Sends the itinerary PDF an AI reply asked for. Never throws: the text already went out. */
async function sendAiItineraryPdf(tenantId, { chat, phone, quotationId }) {
  if (!quotationId) return;
  try {
    await new Promise((resolve) => setTimeout(resolve, 900));
    if (!(await maySendItinerary(tenantId, chat.id))) return;
    const pdfRes = await require('./whatsappSendService').sendAiItinerary(tenantId, { chat, quotationId });
    if (pdfRes?.message) {
      require('./websocketService').broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_RECEIVED',
        chatId: chat.id,
        phone,
        customerName: chat.customer_name || 'Customer',
        message: pdfRes.message,
      });
    }
  } catch (pdfErr) {
    logger.warn({ err: pdfErr.message, tenantId, chatId: chat.id, quotationId }, 'AI itinerary PDF auto-send failed');
  }
}

/**
 * Produces an AI draft for one inbound message.
 *
 * Delegates to aiService.generateWhatsappReply, which already grounds the
 * model in the matching booking/lead, the agency's live packages with their
 * shareable itinerary links, and the recent conversation — and strips
 * [FALLBACK_HUMAN_NEEDED] via aiPolicy.parseAiHandoff so it never reaches a customer.
 */
async function generateAiReplyForChat(tenantId, phone, message) {
  try {
    const limits = await planService.getTenantPlanLimits(tenantId);
    if (limits?.isExpired) {
      logger.info({ tenantId }, 'Tenant subscription expired - skipping AI auto-reply');
      return { reply: null, needsHuman: false, handoffReason: 'AI is off: the plan has ended' };
    }
  } catch (e) {}

  // Zero-token fast-path for a customer's very first plain greeting ("Hi", "Hello").
  const fastGreeting = await aiService.tryFastGreetingReply(tenantId, { phone, message });
  if (fastGreeting) {
    return { reply: fastGreeting, needsHuman: false };
  }

  if (!aiService.isConfigured()) {
    logger.warn({ tenantId }, 'Gemini is not configured - skipping AI reply');
    return { reply: null, needsHuman: false, handoffReason: 'AI unavailable: check AI API key or billing' };
  }

  // The one point the model is called, so the one point an action is spent.
  const aiUsageService = require('./aiUsageService');
  const allowance = await aiUsageService.tryConsume(tenantId, 'autopilot_reply');
  if (!allowance.ok) {
    logger.info({ tenantId }, 'AI credits used up (monthly and wallet) - leaving the chat for a person');
    return { reply: null, needsHuman: false, handoffReason: 'AI credits are used up' };
  }

  try {
    const { reply } = await aiService.generateWhatsappReply(
      tenantId,
      { phone, message },
      { onHistoryError: (err) => logger.warn({ err, tenantId, phone }, 'Could not load chat history for AI context') }
    );

    const parsed = aiPolicy.parseAiDirectives(reply);
    if (parsed.reply) return { ...parsed, charge: allowance.charge };
    // Nothing reaches the customer, so it is not charged.
    await aiUsageService.refund(tenantId, allowance.charge);
    if (parsed.needsHuman) return parsed;
  } catch (err) {
    logger.error({ err, tenantId, phone }, 'Error generating AI WhatsApp reply');
    await aiUsageService.refund(tenantId, allowance.charge).catch(() => {});
  }
  // The customer is told someone will answer, instead of being left waiting.
  return { reply: aiPolicy.DEFAULT_HANDOFF_MESSAGE, needsHuman: true, handoffReason: 'AI could not answer: needs a human' };
}

function hasLiveSocket(tenantId) {
  const sock = activeSockets.get(tenantId)?.sock;
  return Boolean(sock?.user && sock?.ws?.isOpen !== false);
}

async function hasLiveOrResumableSocket(tenantId) {
  if (hasLiveSocket(tenantId)) return true;
  const stored = await whatsappWebRepository.getSession(tenantId);
  if (stored?.status === 'connected' || stored?.status === 'connecting') {
    try {
      await initWhatsAppSession(tenantId);
    } catch (err) {
      logger.warn({ err, tenantId }, 'Resume socket check failed');
    }
    return hasLiveSocket(tenantId);
  }
  return false;
}

/**
 * Sends an agent's message - text, an attachment, or both.
 *
 * An attachment with no caption is a normal thing to send, so messageText is
 * optional whenever there is media. The uploaded copy is kept in our own
 * storage as well, because the socket only hands back a WhatsApp media
 * reference and the CRM has to be able to render the thread later.
 */
async function sendManualMessage(tenantId, {
  chatId,
  phone,
  jid: storedJid,
  messageText,
  mediaBuffer,
  fileName,
  mimeType,
  userId = null,
  storedMediaRef = null,
  isVoiceNote = false,
  sender = 'agent',
  replyToMessageId = null,
  quotedSender = null,
  quotedText = null,
  quotedDirection = null,
  isForwarded = false,
}) {
  // Paced so a linked number never sends faster than a person could type.
  // This is not an official API, so there is no published limit to respect -
  // which is precisely why the behaviour has to look human. See
  // whatsappRateLimiter for the reasoning.
  await whatsappRateLimiter.acquire(tenantId);

  let socketData = activeSockets.get(tenantId);

  // A stored session whose socket is not live yet - after a server restart, or
  // once WhatsApp has dropped the connection - is worth one resume attempt
  // before giving up. Failing straight to "scan the QR code" made the agent
  // re-pair a session that only needed reconnecting.
  if (!socketData?.sock?.user) {
    const stored = await whatsappWebRepository.getSession(tenantId);
    if (stored?.status === 'connected' || stored?.status === 'connecting') {
      logger.info({ tenantId }, 'Send requested with no live socket - attempting resume');
      try {
        await initWhatsAppSession(tenantId);
      } catch (err) {
        logger.warn({ err, tenantId }, 'Resume before send failed');
      }
      socketData = activeSockets.get(tenantId);
    }
  }

  const sock = socketData?.sock;
  if (!sock?.user) {
    const err = new Error('WhatsApp is not connected right now. Open WhatsApp Live Chat and scan the QR code to reconnect.');
    err.status = 400;
    throw err;
  }

  const caption = (messageText || '').trim();
  const hasMedia = Boolean(mediaBuffer && mimeType);

  if (!hasMedia && !caption) {
    const err = new Error('Nothing to send. Type a message or attach a file.');
    err.status = 400;
    throw err;
  }

  // Prefer canonical phone-number routing whenever a real phone number is known
  // so a stale @lid from a previous pairing never strands outbound delivery on 1 tick.
  const phoneDigits = cleanPhone(phone);
  const normalizedStored = storedJid ? jidNormalizedUser(storedJid) : '';
  const storedIsLidForKnownPhone = Boolean(
    normalizedStored &&
    isLidUser(normalizedStored) &&
    phoneDigits.length >= 10 &&
    phoneDigits.length <= 13 &&
    phoneDigits !== cleanPhone(normalizedStored.split('@')[0])
  );
  const jid = (normalizedStored && !storedIsLidForKnownPhone) ? normalizedStored : getJidFromPhone(phone);
  const sendOpts = replyToMessageId
    ? {
        quoted: {
          key: {
            remoteJid: jid,
            fromMe: quotedDirection === 'outbound',
            id: replyToMessageId,
          },
          message: { conversation: quotedText || '' },
        },
      }
    : undefined;
  const fwdCtx = isForwarded ? { contextInfo: { isForwarded: true, forwardingScore: 1 } } : {};

  let sentResult;
  let messageType = 'text';
  let mediaUrl = storedMediaRef;

  if (hasMedia) {
    const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
    const isImage = cleanMime.startsWith('image/');
    const isAudio = cleanMime.startsWith('audio/');
    const isVideo = cleanMime.startsWith('video/');
    messageType = isImage ? 'image' : isAudio ? 'audio' : isVideo ? 'video' : 'document';

    // Stored before sending: if WhatsApp rejects the media we still want the
    // upload to have failed loudly here rather than leaving a message row
    // pointing at nothing. Skipped when the caller already stored the file.
    if (!mediaUrl) {
      try {
        const typeFolder = isImage ? 'images' : isAudio ? 'audios' : isVideo ? 'videos' : 'documents';
        const folder = `whatsapp/outbound/${tenantId}/${typeFolder}`;
        mediaUrl = await r2Service.uploadPrivateFile(mediaBuffer, fileName || 'attachment', cleanMime || mimeType, folder);
      } catch (err) {
        logger.error({ err, tenantId, chatId }, 'Could not store outgoing attachment');
      }
    }

    if (isImage) {
      sentResult = await sock.sendMessage(jid, { image: mediaBuffer, caption, ...fwdCtx }, sendOpts);
    } else if (isAudio) {
      // WhatsApp mobile requires OGG Opus for push-to-talk (ptt) voice notes;
      // non-OGG audio (MP3, M4A, AAC) must go as standard audio (ptt: false).
      const isOgg = cleanMime.includes('ogg');
      const ptt = Boolean(isOgg && (isVoiceNote || String(fileName || '').startsWith('voice-note-')));
      sentResult = await sock.sendMessage(jid, {
        audio: mediaBuffer,
        mimetype: isOgg ? 'audio/ogg; codecs=opus' : cleanMime,
        ptt,
        ...fwdCtx,
      }, sendOpts);
    } else if (isVideo) {
      sentResult = await sock.sendMessage(jid, {
        video: mediaBuffer,
        mimetype: cleanMime || 'video/mp4',
        caption,
        ...fwdCtx,
      }, sendOpts);
    } else {
      // Everything else goes as a document, which is what WhatsApp does for arbitrary files.
      sentResult = await sock.sendMessage(jid, {
        document: mediaBuffer,
        mimetype: mimeType,
        fileName: fileName || 'Attachment',
        caption,
        ...fwdCtx,
      }, sendOpts);
    }
  } else {
    sentResult = await sock.sendMessage(jid, { text: caption, ...fwdCtx }, sendOpts);
  }

  const messageId = sentResult?.key?.id || `out_${Date.now()}`;
  const isAiBot = sender === 'ai_bot';
  const outboundSecret = extractMessageSecretBase64(sentResult?.message);
  if (outboundSecret && messageId) {
    cacheMessageSecret(tenantId, messageId, outboundSecret, [jid, sentResult?.key?.remoteJid]);
  }

  const inserted = await whatsappWebRepository.insertMessage(tenantId, {
    chatId,
    messageId,
    direction: 'outbound',
    sender: isAiBot ? 'ai_bot' : 'agent',
    messageText: caption,
    status: 'sent',
    messageType,
    mediaUrl,
    mediaFilename: fileName || null,
    // Which team member sent it. A shared inbox that cannot answer that
    // question is not much use to whoever runs the agency.
    userId: isAiBot ? null : userId,
    replyToMessageId,
    quotedSender,
    quotedText,
    isForwarded,
    messageSecret: outboundSecret,
  });

  // An agent replying is the escalation being handled, so the flag clears here
  // rather than needing a separate "mark as done" step.
  // The chat list needs something readable when only a file was sent.
  const preview = caption || mediaPreview(messageType) || `📄 ${fileName || 'Document'}`;
  if (isAiBot) {
    await whatsappWebRepository.recordAiReplyOnChat(chatId, preview);
  } else {
    await whatsappWebRepository.recordHumanReplyOnChat(chatId, preview);
  }

  const resolvedMessage = inserted?.message
    ? { ...inserted.message, media_url: r2Service.resolveMediaUrl(inserted.message.media_url) }
    : inserted;

  try {
    const websocketService = require('./websocketService');
    websocketService.broadcastToTenant(tenantId, {
      type: 'WHATSAPP_MESSAGE_RECEIVED',
      chatId,
      phone,
      message: resolvedMessage,
    });
  } catch {}

  // The stored value is a private reference; callers pass this on to browsers.
  return {
    messageId,
    status: 'sent',
    mediaUrl: r2Service.resolveMediaUrl(mediaUrl),
    messageType,
    message: resolvedMessage,
  };
}

/**
 * Resolves live socket + canonical recipient JID for message-level actions (revoke / edit).
 */
async function resolveMessageActionContext(tenantId, { phone, jid: storedJid }) {
  let socketData = activeSockets.get(tenantId);
  if (!socketData?.sock?.user) {
    const stored = await whatsappWebRepository.getSession(tenantId);
    if (stored?.status === 'connected' || stored?.status === 'connecting') {
      try {
        await initWhatsAppSession(tenantId);
      } catch {}
      socketData = activeSockets.get(tenantId);
    }
  }
  const sock = socketData?.sock;
  if (!sock?.user) return null;

  const phoneDigits = cleanPhone(phone);
  const normalizedStored = storedJid ? jidNormalizedUser(storedJid) : '';
  const storedIsLidForKnownPhone = Boolean(
    normalizedStored &&
    isLidUser(normalizedStored) &&
    phoneDigits.length >= 10 &&
    phoneDigits.length <= 13 &&
    phoneDigits !== cleanPhone(normalizedStored.split('@')[0])
  );
  const jid = (normalizedStored && !storedIsLidForKnownPhone) ? normalizedStored : getJidFromPhone(phone);
  return { sock, jid };
}

/**
 * Syncs a remote WhatsApp revoke (from phone or customer) into CRM storage and live UI.
 */
async function handleRemoteRevoke(tenantId, whatsappMessageId) {
  if (!whatsappMessageId) return null;
  try {
    const deleted = await whatsappWebRepository.softDeleteByWhatsAppMessageId(tenantId, whatsappMessageId);
    if (!deleted) return null;
    try {
      const websocketService = require('./websocketService');
      websocketService.broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_DELETED',
        chatId: deleted.chat_id,
        id: deleted.id,
        messageId: deleted.message_id,
        deletedAt: deleted.deleted_at,
      });
    } catch {}
    return deleted;
  } catch (err) {
    logger.warn({ err, tenantId, whatsappMessageId }, 'Error syncing WhatsApp message revoke');
    return null;
  }
}

/**
 * Decrypts and applies an incoming SecretEncryptedMessage edit (MESSAGE_EDIT = 2)
 * using the original message's stored `messageSecret`.
 */
async function handleSecretEncryptedEdit(tenantId, sock, msg, secretEnc) {
  const targetKey = secretEnc?.targetMessageKey;
  const targetMsgId = targetKey?.id ? String(targetKey.id).trim() : '';
  if (!targetMsgId || !secretEnc?.encPayload || !secretEnc?.encIv) return null;

  try {
    const cacheEntry = messageSecretsCache.get(`${tenantId}:${targetMsgId}`);
    const dbMeta = await whatsappWebRepository.getMessageMetaByWhatsAppId(tenantId, targetMsgId);
    const secretBuf = toSecretBuffer(cacheEntry?.secretB64 || dbMeta?.message_secret);
    if (!secretBuf) {
      logger.warn(
        { tenantId, targetMsgId },
        'Received SecretEncryptedMessage edit but messageSecret is not stored for target message'
      );
      return null;
    }

    const lidMap = sock?.signalRepository?.lidMapping;
    const expandJids = async (jids = []) => {
      const expanded = [];
      for (const raw of jids) {
        if (!raw) continue;
        expanded.push(raw);
        const norm = jidNormalizedUser(String(raw));
        if (!norm) continue;
        expanded.push(norm);
        if (isLidUser(norm)) {
          const pn = await lidMap?.getPNForLID?.(norm).catch(() => null);
          if (pn) expanded.push(pn, jidNormalizedUser(pn));
        } else {
          const lid = await lidMap?.getLIDForPN?.(norm).catch(() => null);
          if (lid) expanded.push(lid, jidNormalizedUser(lid));
        }
      }
      return [...new Set(expanded.filter(Boolean))];
    };

    const remoteJids = [
      ...(cacheEntry?.jids || []),
      dbMeta?.chat_jid,
      dbMeta?.chat_phone ? getJidFromPhone(dbMeta.chat_phone) : null,
      msg?.key?.remoteJid,
      msg?.key?.remoteJidAlt,
      targetKey?.remoteJid,
      targetKey?.remoteJidAlt,
      targetKey?.participant,
      msg?.key?.participant,
      msg?.key?.participantAlt,
    ];

    const meJidsRaw = [
      sock?.user?.id,
      sock?.user?.lid,
      sock?.authState?.creds?.me?.id,
      sock?.authState?.creds?.me?.lid,
    ];

    const [expandedRemote, meJids] = await Promise.all([
      expandJids(remoteJids),
      expandJids(meJidsRaw),
    ]);

    const targetFromMe = Boolean(targetKey?.fromMe || dbMeta?.direction === 'outbound');
    const creatorCandidates = targetFromMe ? [...meJids, ...expandedRemote] : [...expandedRemote, ...meJids];
    const senderCandidates = (msg?.key?.fromMe || targetFromMe) ? [...meJids, ...expandedRemote] : [...expandedRemote, ...meJids];

    const decoded = decryptSecretEncryptedEdit(
      { encPayload: secretEnc.encPayload, encIv: secretEnc.encIv },
      { secretBuf, targetMsgId, creatorCandidates, senderCandidates }
    );
    if (!decoded) {
      logger.warn(
        { tenantId, targetMsgId, creatorCount: creatorCandidates.length, senderCount: senderCandidates.length },
        'Could not decrypt SecretEncryptedMessage edit with stored messageSecret'
      );
      return null;
    }

    return handleRemoteEdit(tenantId, targetMsgId, decoded);
  } catch (err) {
    logger.warn({ err, tenantId, targetMsgId }, 'Error handling SecretEncryptedMessage edit');
    return null;
  }
}

/**
 * Syncs a remote WhatsApp message edit (from phone or customer) into CRM storage and live UI.
 */
async function handleRemoteEdit(tenantId, whatsappMessageId, rawMessageContent) {
  if (!whatsappMessageId || !rawMessageContent) return null;
  try {
    const nextText = extractMessageText({ message: rawMessageContent });
    if (!nextText && nextText !== '') return null;
    const updated = await whatsappWebRepository.updateMessageTextByWhatsAppId(tenantId, whatsappMessageId, nextText);
    if (!updated) {
      logger.info({ tenantId, whatsappMessageId }, 'Remote WhatsApp edit target message was not found in CRM DB');
      return null;
    }
    try {
      const websocketService = require('./websocketService');
      websocketService.broadcastToTenant(tenantId, {
        type: 'WHATSAPP_MESSAGE_EDITED',
        chatId: updated.chat_id,
        id: updated.id,
        messageId: updated.message_id,
        messageText: updated.message_text,
        editedAt: updated.edited_at,
      });
    } catch {}
    logger.info({ tenantId, chatId: updated.chat_id, whatsappMessageId }, 'Synced remote WhatsApp message edit');
    return updated;
  } catch (err) {
    logger.warn({ err, tenantId, whatsappMessageId }, 'Error syncing WhatsApp message edit');
    return null;
  }
}

/**
 * Best-effort WhatsApp "Delete for Everyone" over the connected QR socket.
 */
async function deleteMessageForEveryone(tenantId, { phone, jid: storedJid, whatsappMessageId, fromMe = true }) {
  if (!whatsappMessageId) return false;
  const ctx = await resolveMessageActionContext(tenantId, { phone, jid: storedJid });
  if (!ctx) return false;

  try {
    await ctx.sock.sendMessage(ctx.jid, {
      delete: {
        remoteJid: ctx.jid,
        fromMe: Boolean(fromMe),
        id: String(whatsappMessageId),
      },
    });
    return true;
  } catch (err) {
    logger.warn({ err, tenantId, whatsappMessageId }, 'Failed to revoke WhatsApp message for everyone');
    return false;
  }
}

/**
 * Sends a WhatsApp text edit protocol message over the connected QR socket.
 */
async function editSentMessage(tenantId, { phone, jid: storedJid, whatsappMessageId, newText, fromMe = true }) {
  if (!whatsappMessageId) {
    const err = new Error('This message cannot be edited on WhatsApp.');
    err.status = 400;
    throw err;
  }
  const ctx = await resolveMessageActionContext(tenantId, { phone, jid: storedJid });
  if (!ctx) {
    const err = new Error('WhatsApp session is disconnected. Connect WhatsApp first to edit messages.');
    err.status = 503;
    throw err;
  }

  try {
    await ctx.sock.sendMessage(ctx.jid, {
      text: String(newText),
      edit: {
        remoteJid: ctx.jid,
        fromMe: Boolean(fromMe),
        id: String(whatsappMessageId),
      },
    });
    return true;
  } catch (err) {
    logger.warn({ err, tenantId, whatsappMessageId }, 'Failed to edit WhatsApp message');
    const outErr = new Error(err?.message || 'WhatsApp could not edit this message.');
    outErr.status = 502;
    throw outErr;
  }
}

async function disconnectSession(tenantId) {
  clearReconnectTimer(tenantId);
  authDisposers.get(tenantId)?.();
  authDisposers.delete(tenantId);
  const socketData = activeSockets.get(tenantId);
  if (socketData?.sock) {
    try {
      await socketData.sock.logout();
    } catch (e) {}
    closeSocketQuietly(socketData.sock);
  }
  activeSockets.delete(tenantId);
  whatsappRateLimiter.forget(tenantId);
  authFlushers.delete(tenantId);

  // The keys live in Postgres now; the directory is only cleared for tenants
  // linked before that change, so nothing stale is left behind on disk.
  await whatsappAuthState.clearAuthState(tenantId);
  try {
    fs.rmSync(getSessionPath(tenantId), { recursive: true, force: true });
  } catch (e) {}

  await whatsappWebRepository.markLoggedOut(tenantId);

  return { status: 'disconnected' };
}

/**
 * Fires once when an agent hands a live chat over to AI autopilot.
 *
 * Without this the AI stays silent until the customer happens to write again -
 * which, on a chat the agent just abandoned mid-thread, may be never. The
 * whole conversation is already in the prompt, so the reply picks up where the
 * agent left off rather than restarting the pitch.
 *
 * Deliberately does nothing when the last message was ours: the customer is
 * not waiting on us, and messaging them unprompted would read as spam.
 */
async function sendAiCatchUpMessage(tenantId, chatId, { message = null, liveSock = null } = {}) {
  const chat = await whatsappWebRepository.findChatById(tenantId, chatId);
  if (!chat) return { sent: false, reason: 'chat_not_found' };

  // Cloud API chats get their catch-up over Meta. This used to require the
  // QR socket, so handing a Cloud API conversation to the AI silently did
  // nothing at all.
  const onCloudApi = chat.transport === 'cloud_api';
  const socketData = activeSockets.get(tenantId);
  const sock = liveSock || socketData?.sock;
  // Same liveness test as sendManualMessage - a stored 'connected' row is not
  // a socket that can actually deliver.
  if (!onCloudApi && !sock?.user) return { sent: false, reason: 'not_connected' };

  const last = await whatsappWebRepository.getLastMessage(tenantId, chatId);
  if (!last) return { sent: false, reason: 'no_messages' };
  if (chat.opted_out) return { sent: false, reason: 'opted_out' };
  if (await leadRepository.isNonLeadPhone(tenantId, chat.phone)) return { sent: false, reason: 'not_a_lead' };
  // `message` came in while our last reply was going out, so it may not be the newest row.
  if (message === null && last.direction !== 'inbound') return { sent: false, reason: 'customer_not_waiting' };
  if (!(await require('./aiControlService').getControl(tenantId)).autopilotActive) {
    return { sent: false, reason: 'autopilot_off' };
  }

  // Toggling autopilot off and on again while the previous reply is still
  // being written would otherwise send the customer the same message twice.
  if (!aiPolicy.claim(chatId)) return { sent: false, reason: 'already_replying' };

  let charge = null;
  let delivered = false;
  try {
    // Same courtesy the inbound auto-reply already extends: the customer sees
    // "typing..." while the model reads the conversation, rather than a
    // silent gap followed by a sudden answer.
    const typingJid = chat.jid || getJidFromPhone(chat.phone);
    if (!onCloudApi) await sock.sendPresenceUpdate('composing', typingJid).catch(() => {});

    const replyData = await writeReply(tenantId, chat, message ?? last.message_text);
    charge = replyData.charge || null;
    if (!(await aiStillOn(tenantId, chatId))) {
      if (charge) await require('./aiUsageService').refund(tenantId, charge);
      return { sent: false, reason: 'ai_off' };
    }
    if (replyData.needsHuman) {
      // The agent handed this to AI, but AI judged it a human's job. Send any
      // brief handoff reply and hand it straight back rather than leaving
      // autopilot on.
      if (replyData.reply) {
        let handoffMsgId;
        if (onCloudApi) {
          const settingsService = require('./settingsService');
          const whatsappService = require('./whatsappService');
          const settings = await settingsService.getSettingsWithSecrets(tenantId);
          const result = await whatsappService.sendWhatsAppMessage(
            { phone: chat.phone, bookingId: 'CHAT' }, settings, null, replyData.reply
          );
          handoffMsgId = result?.messages?.[0]?.id || `out_${Date.now()}`;
        } else {
          const jid = chat.jid || getJidFromPhone(chat.phone);
          const sentResult = await sock.sendMessage(jid, { text: replyData.reply });
          handoffMsgId = sentResult?.key?.id || `out_${Date.now()}`;
        }
        delivered = true;
        await whatsappWebRepository.insertMessage(tenantId, {
          chatId,
          messageId: handoffMsgId,
          direction: 'outbound',
          sender: 'ai_bot',
          messageText: replyData.reply,
          status: 'sent',
        });
        await whatsappWebRepository.recordAiReplyOnChat(chatId, replyData.reply);
      }
      await whatsappWebRepository.flagChatForHuman(chatId, replyData.handoffReason || 'AI escalated: needs a human');
      await sendAiItineraryPdf(tenantId, { chat, phone: chat.phone, quotationId: replyData.sendPdfQuotationId });
      logger.warn({ tenantId, chatId }, 'AI declined takeover and escalated back to a human');
      try {
        const websocketService = require('./websocketService');
        websocketService.broadcastToTenant(tenantId, {
          type: 'WHATSAPP_HUMAN_HANDOFF_TRIGGERED',
          chatId,
          phone: chat.phone,
          customerName: chat.customer_name || 'Customer',
        });
        websocketService.broadcastToTenant(tenantId, {
          type: 'WHATSAPP_MESSAGE_RECEIVED',
          chatId,
          needsHuman: true,
        });
      } catch (e) {}
      return { sent: false, reason: 'needs_human' };
    }
    if (!replyData.reply) {
      await handToHuman(tenantId, chat, replyData.handoffReason || 'AI could not answer: needs a human');
      return { sent: false, reason: 'needs_human' };
    }

    let messageId;
    if (onCloudApi) {
      const settingsService = require('./settingsService');
      const whatsappService = require('./whatsappService');
      const settings = await settingsService.getSettingsWithSecrets(tenantId);
      const result = await whatsappService.sendWhatsAppMessage(
        { phone: chat.phone, bookingId: 'CHAT' }, settings, null, replyData.reply
      );
      messageId = result?.messages?.[0]?.id || `out_${Date.now()}`;
    } else {
      const jid = chat.jid || getJidFromPhone(chat.phone);
      const sentResult = await sock.sendMessage(jid, { text: replyData.reply });
      messageId = sentResult?.key?.id || `out_${Date.now()}`;
    }

    delivered = true;
    await whatsappWebRepository.insertMessage(tenantId, {
      chatId,
      messageId,
      direction: 'outbound',
      sender: 'ai_bot',
      messageText: replyData.reply,
      status: 'sent',
    });
    await whatsappWebRepository.recordAiReplyOnChat(chatId, replyData.reply);

    await sendAiItineraryPdf(tenantId, { chat, phone: chat.phone, quotationId: replyData.sendPdfQuotationId });

    logger.info({ tenantId, chatId }, 'AI autopilot sent a catch-up reply on takeover');
    return { sent: true, reply: replyData.reply };
  } catch (err) {
    if (!delivered) {
      if (charge) await require('./aiUsageService').refund(tenantId, charge).catch(() => {});
      // The customer is still waiting, so someone has to see this chat.
      await handToHuman(tenantId, chat, 'AI reply could not be sent').catch(() => {});
    }
    throw err;
  } finally {
    if (!onCloudApi && sock?.user) {
      await sock.sendPresenceUpdate('paused', chat.jid || getJidFromPhone(chat.phone)).catch(() => {});
    }
    aiPolicy.release(chatId);
    answerMissedMessages(tenantId, chatId, liveSock);
  }
}

// The CRM gives up on a request after 20 seconds. Writing a reply and sending
// a PDF can take longer, and the agent was then told the switch had failed.
const CATCH_UP_WAIT_MS = 6000;

/**
 * Starts the catch-up reply and waits only a moment for it. A slow one goes on
 * in the background and the open chat refreshes when it is done.
 */
async function startAiCatchUp(tenantId, chatId, { waitMs = CATCH_UP_WAIT_MS, send = sendAiCatchUpMessage } = {}) {
  let answered = false;
  const work = send(tenantId, chatId)
    .catch((err) => {
      logger.warn({ err, tenantId, chatId }, 'AI catch-up message failed after enabling autopilot');
      return { sent: false, reason: 'error' };
    })
    .then((result) => {
      if (answered) {
        require('./websocketService').broadcastToTenant(tenantId, { type: 'WHATSAPP_MESSAGE_RECEIVED', chatId });
      }
      return result;
    });
  let timer;
  const tooSlow = new Promise((resolve) => {
    timer = setTimeout(() => { answered = true; resolve({ sent: false, reason: 'in_progress' }); }, waitMs);
  });
  const result = await Promise.race([work, tooSlow]);
  clearTimeout(timer);
  return result;
}

/**
 * Replies to recent waiting customer conversations after "Give all to AI"
 * (Settings > AI Control) is pressed, spaced cleanly through the rate limiter.
 */
async function catchUpWaitingChats(tenantId, { limit = 100, hours = 12 } = {}) {
  const waitingIds = await whatsappWebRepository.listWaitingAiChatIds(tenantId, { limit, hours });
  let replied = 0;
  for (const chatId of waitingIds) {
    try {
      if (!(await aiStillOn(tenantId, chatId))) continue;
      await whatsappRateLimiter.acquire(tenantId);
      const res = await sendAiCatchUpMessage(tenantId, chatId);
      if (res?.sent) replied += 1;
    } catch (err) {
      logger.warn({ err, tenantId, chatId }, 'Catch-up AI reply failed for chat');
    }
  }
  return { checked: waitingIds.length, replied };
}

/**
 * The session's real state, as opposed to what the database remembers.
 *
 * Only a live socket can actually send, so 'connected' is reported only when
 * one exists. The stored row is a resume hint, not proof of a connection -
 * reporting it directly meant the inbox showed "Connected" while every send
 * failed with "WhatsApp is not connected", which is the worst of both. A
 * stored session with no live socket is 'connecting': we intend to resume it.
 */
async function getSessionStatus(tenantId) {
  const dbSession = await whatsappWebRepository.getSession(tenantId);
  const inMemory = activeSockets.get(tenantId);
  const hasLive = hasLiveSocket(tenantId);

  let status;
  if (hasLive) {
    status = 'connected';
  } else if (inMemory?.status && inMemory.status !== 'connected') {
    // Mid-handshake states the socket itself reported: qrcode, connecting.
    status = inMemory.status;
  } else if (dbSession?.status === 'connected' || dbSession?.status === 'connecting') {
    status = 'connecting';
  } else {
    status = dbSession?.status || 'disconnected';
  }

  return {
    status,
    canSend: hasLive,
    linking: Boolean(!hasLive && status === 'connecting' && (inMemory?.paired || dbSession?.status === 'connected')),
    qrError: !hasLive ? (sessionErrors.get(tenantId) || null) : null,
    qrCode: inMemory?.qr || dbSession?.qr_code_data || null,
    phoneNumber: dbSession?.phone_number || cleanPhone(jidNormalizedUser(inMemory?.sock?.user?.id || '').split('@')[0]) || '',
    connectedAt: dbSession?.connected_at || null,
    aiAutopilotEnabled: dbSession?.ai_autopilot_enabled === true,
    ignoreSavedContacts: dbSession?.ignore_saved_contacts === true,
  };
}

async function autoInitConnectedSessions() {
  try {
    const tenantIds = await whatsappWebRepository.listResumableTenantIds();

    // Spread the reconnections out. Every session used to be dialled at once,
    // so a restart with fifty linked agencies opened fifty WhatsApp
    // connections from one IP in the same second - which looks like an attack
    // rather than a deploy, and spikes memory while every auth state loads
    // together. A few seconds apart costs nothing and looks like what it is.
    logger.info({ sessions: tenantIds.length, gapMs: RESUME_STAGGER_MS }, 'Resuming WhatsApp sessions');

    for (let i = 0; i < tenantIds.length; i += 1) {
      const tenantId = tenantIds[i];
      setTimeout(() => {
        initWhatsAppSession(tenantId).catch((err) => {
          logger.warn({ tenantId, err }, 'Failed to auto-resume WhatsApp session');
        });
      }, i * RESUME_STAGGER_MS).unref?.();
    }
  } catch (err) {
    logger.error({ err }, 'Error checking sessions for auto-init');
  }
}

/**
 * Closes every WhatsApp socket cleanly, for shutdown.
 *
 * This matters most during a deploy. The platform starts the new container
 * before stopping the old one, so for a few seconds two processes hold a
 * socket for the same WhatsApp account - and WhatsApp allows exactly one,
 * kicking the loser with 440 (connectionReplaced). Letting the outgoing
 * process hang on until it is killed is what turned an ordinary deploy into a
 * disconnected inbox.
 *
 * `sock.end()`, never `sock.logout()`: end drops the connection, logout
 * unlinks the device from the phone and would force a fresh QR scan on every
 * single deploy - the exact opposite of the point.
 */
async function shutdownAllSessions() {
  for (const tenantId of [...reconnectTimers.keys()]) {
    clearReconnectTimer(tenantId);
  }
  const tenantIds = [...activeSockets.keys()];
  if (!tenantIds.length) return;

  logger.info({ sessions: tenantIds.length }, 'Closing WhatsApp sessions for shutdown');

  await Promise.all(
    tenantIds.map(async (tenantId) => {
      // Keys first: once the socket is gone there is nothing to persist for.
      const flushAuth = authFlushers.get(tenantId);
      if (flushAuth) {
        try {
          await flushAuth();
        } catch (err) {
          logger.warn({ tenantId, err }, 'Could not flush WhatsApp auth state on shutdown');
        }
      }

      const socketData = activeSockets.get(tenantId);
      try {
        socketData?.sock?.ev?.removeAllListeners();
        socketData?.sock?.end();
      } catch (err) {
        // Already closing or half-dead; nothing useful to do about it here.
      }
    })
  );

  activeSockets.clear();
  authFlushers.clear();
}

/**
 * Meta's answer to "do these Cloud API credentials work?", remembered per
 * tenant for a short while.
 *
 * The inbox asked this on every poll - a round trip to graph.facebook.com
 * (250-500ms) every few seconds from every open tab, which was the slowest
 * request on the page and a steady drain on Meta's rate limit. Credentials
 * are part of the key, so saving new ones is seen on the very next check.
 * A failed check is kept for less time so a recovered token shows quickly.
 */
const CLOUD_HEALTH_OK_TTL_MS = 60 * 1000;
const CLOUD_HEALTH_FAIL_TTL_MS = 15 * 1000;
const cloudHealthCache = new Map(); // tenantId -> { key, expiresAt, value }

async function getCloudHealthCached(tenantId, settings) {
  const whatsappService = require('./whatsappService');
  const key = require('crypto')
    .createHash('sha256')
    .update(`${settings?.whatsappPhoneNumberId || ''}|${settings?.whatsappAccessToken || ''}`)
    .digest('hex');

  const hit = cloudHealthCache.get(tenantId);
  if (hit && hit.key === key && hit.expiresAt > Date.now()) return hit.value;

  const value = await whatsappService.checkCloudApiHealth(settings);
  const ttl = value.healthy || !value.configured ? CLOUD_HEALTH_OK_TTL_MS : CLOUD_HEALTH_FAIL_TTL_MS;
  cloudHealthCache.set(tenantId, { key, expiresAt: Date.now() + ttl, value });
  return value;
}

/**
 * One answer to "what is actually connected, and what will a reply use?".
 *
 * Settings showed each channel separately and called the Cloud API
 * "Connected" whenever a token had ever been saved - true for an expired
 * token too - with nothing anywhere saying which of the two a new chat
 * would go out on. This is the whole picture, checked rather than assumed.
 */
async function getConnectionOverview(tenantId) {
  const settingsService = require('./settingsService');

  const [qr, settings, aiCounts, aiControl] = await Promise.all([
    getSessionStatus(tenantId),
    settingsService.getSettingsWithSecrets(tenantId),
    whatsappWebRepository.countChatsByAiState(tenantId),
    require('./aiControlService').getControl(tenantId),
  ]);
  const cloud = await getCloudHealthCached(tenantId, settings);

  // Mirrors whatsappSendService.chooseTransportForNewChat.
  const newChatsUse = qr.canSend ? 'qr' : (cloud.configured ? 'cloud_api' : null);

  return {
    qr: {
      status: qr.status,
      canSend: qr.canSend,
      phoneNumber: qr.phoneNumber || null,
      connectedAt: qr.connectedAt || null,
    },
    cloud: {
      ...cloud,
      phoneNumberId: settings?.whatsappPhoneNumberId || null,
      number: settings?.whatsappNumber || null,
    },
    routing: {
      newChatsUse,
      // Existing chats ignore the rule above - they reply on whichever
      // channel the customer's own last message arrived on.
      rule: 'existing-chats-follow-the-customer',
    },
    leads: {
      ignoreSavedContacts: Boolean(qr.ignoreSavedContacts),
      savedContacts: await whatsappWebRepository.countSavedContacts(tenantId),
    },
    ai: {
      // Off here means AI answers no chat, whatever each chat is set to.
      autopilotActive: aiControl.autopilotActive,
      autopilotForNewChats: Boolean(qr.aiAutopilotEnabled),
      chatsWithAiOn: aiCounts.aiOn,
      chatsNeedingHuman: aiCounts.needsHuman,
      totalChats: aiCounts.total,
    },
  };
}

module.exports = {
  // Exported for tests: these decide whether a message is recorded at all.
  extractMessageText,
  resolveMessageAddressing,
  processInboundMessage,
  rememberAddressBook,
  getConnectionOverview,
  shutdownAllSessions,
  initWhatsAppSession,
  getSessionStatus,
  hasLiveSocket,
  hasLiveOrResumableSocket,
  disconnectSession,
  sendManualMessage,
  deleteMessageForEveryone,
  editSentMessage,
  handleRemoteRevoke,
  handleRemoteEdit,
  decryptSecretEncryptedEdit,
  handleSecretEncryptedEdit,
  sendAiCatchUpMessage,
  startAiCatchUp,
  answerMissedMessages,
  maySendItinerary,
  catchUpWaitingChats,
  autoInitConnectedSessions,
};
