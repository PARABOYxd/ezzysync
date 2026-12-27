const { randomUUID } = require('node:crypto');
const repository = require('./repository');
const { openAuthState } = require('./whatsappAuth');
const { normalizePhone } = require('./phone');

/**
 * The admin's own WhatsApp number, linked by QR code (Baileys).
 * One number, one connection. It has nothing to do with the agencies' numbers
 * in the CRM: separate code, separate tables, separate login keys.
 *
 * Baileys is loaded only when a number is linked, so an admin server that
 * does not use WhatsApp does not pay for it in memory.
 */
const RECONNECT_MS = [2000, 5000, 15000, 30000, 60000];
const SEND_TIMEOUT_MS = 25000;
const FALLBACK_VERSION = [2, 3000, 1043857760];

let loadBaileys = () => import('@whiskeysockets/baileys');
let onMessage = async () => {};

// status: off | connecting | qr | connected
let state = { status: 'off', qr: null, phone: '', error: '' };
let current = null; // { sock, auth, baileys }
let generation = 0; // rises with every connect and disconnect, so late events of an old socket are ignored
let reconnectTimer = null;
let attempts = 0;

class WhatsappError extends Error {}

const silentLogger = { level: 'silent', child: () => silentLogger };
for (const method of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) silentLogger[method] = () => {};

function dropSocket() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  const old = current;
  current = null;
  if (!old) return;
  try {
    old.sock.ev.removeAllListeners();
    old.sock.end();
  } catch {
    // Already closed.
  }
}

async function findVersion(baileys) {
  const timeout = new Promise((resolve) => { setTimeout(resolve, 5000).unref(); });
  try {
    const found = await Promise.race([baileys.fetchLatestWaWebVersion(), timeout]);
    if (found?.isLatest && Array.isArray(found.version)) return found.version;
  } catch {
    // Offline or changed: use the known version.
  }
  return FALLBACK_VERSION;
}

function retryLater(mine) {
  const delay = RECONNECT_MS[Math.min(attempts, RECONNECT_MS.length - 1)];
  attempts += 1;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (mine === generation) open().catch((err) => console.error('[Leads] WhatsApp reconnect failed:', err.message));
  }, delay);
  reconnectTimer.unref();
}

async function onClosed(mine, auth, baileys, error) {
  const code = error?.output?.statusCode;
  const { DisconnectReason } = baileys;
  const wasPaired = auth.isPaired();
  dropSocket();
  console.warn('[Leads] WhatsApp connection closed, code', code);

  if (code === DisconnectReason.loggedOut) {
    await auth.close();
    await repository.clearAuth();
    await repository.setLinked(false);
    if (mine === generation) state = { status: 'off', qr: null, phone: '', error: wasPaired ? 'WhatsApp was unlinked from the phone. Scan the QR code to link it again.' : '' };
    return;
  }
  await auth.flush();
  if (mine !== generation) return;
  if (code === DisconnectReason.connectionReplaced) {
    // Another server took over (normal during a deploy). Fighting back would make both drop for ever.
    state = { ...state, status: 'off', qr: null, error: 'WhatsApp was opened by another admin server. Click Connect to use it here.' };
    return;
  }
  if (!wasPaired && code !== DisconnectReason.restartRequired) {
    const reason = state.status === 'qr' ? 'The QR code expired. Click Connect for a new one.' : 'Could not reach WhatsApp. Try again.';
    state = { status: 'off', qr: null, phone: '', error: reason };
    return;
  }
  state = { ...state, status: 'connecting', qr: null };
  if (code === DisconnectReason.restartRequired) attempts = 0;
  retryLater(mine);
}

async function open() {
  dropSocket();
  generation += 1;
  const mine = generation;
  state = { ...state, status: 'connecting', qr: null, error: '' };
  try {
    const baileys = await loadBaileys();
    const auth = await openAuthState(baileys);
    const version = await findVersion(baileys);
    if (mine !== generation) return;

    const sock = baileys.makeWASocket({
      version,
      auth: { creds: auth.creds, keys: baileys.makeCacheableSignalKeyStore(auth.keys, silentLogger) },
      logger: silentLogger,
      browser: baileys.Browsers.macOS('Desktop'),
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      // The phone keeps getting its own notifications.
      markOnlineOnConnect: false,
      qrTimeout: 60000,
      // A phone that could not open a message asks for it again; without this it keeps "Waiting for this message".
      getMessage: async (key) => {
        const text = await repository.getSentText(key?.id).catch(() => null);
        return text ? { conversation: text } : undefined;
      },
    });
    current = { sock, auth, baileys };
    const live = () => mine === generation;
    const safely = (name, fn) => (...args) => {
      if (!live()) return;
      Promise.resolve(fn(...args)).catch((err) => console.error(`[Leads] WhatsApp ${name} failed:`, err.message));
    };

    sock.ev.on('creds.update', safely('login save', () => auth.saveCreds()));
    sock.ev.on('connection.update', safely('connection', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        const image = await require('qrcode').toDataURL(qr, { width: 320, margin: 2 });
        if (live()) state = { ...state, status: 'qr', qr: image, error: '' };
      }
      if (connection === 'open') {
        attempts = 0;
        const phone = baileys.jidNormalizedUser(sock.user?.id || '').split('@')[0];
        state = { status: 'connected', qr: null, phone, error: '' };
        await repository.setLinked(true, phone);
      }
      if (connection === 'close') await onClosed(mine, auth, baileys, lastDisconnect?.error);
    }));
    sock.ev.on('contacts.upsert', safely('contacts', (list) => rememberContacts(sock, baileys, list)));
    sock.ev.on('contacts.update', safely('contacts', (list) => rememberContacts(sock, baileys, list)));
    sock.ev.on('messaging-history.set', safely('contacts', ({ contacts }) => rememberContacts(sock, baileys, contacts)));
    sock.ev.on('messages.upsert', safely('message', ({ messages, type }) => {
      if (type === 'notify' || type === 'append') return receive(sock, baileys, messages);
      return undefined;
    }));
    sock.ev.on('messages.update', safely('ticks', async (updates) => {
      const names = { 2: 'sent', 3: 'delivered', 4: 'read', 5: 'read' };
      for (const { key, update } of updates) {
        if (key?.id && names[update?.status]) await repository.setMessageStatus(key.id, names[update.status]);
      }
    }));
  } catch (err) {
    console.error('[Leads] Could not start WhatsApp:', err);
    if (mine !== generation) return;
    state = { ...state, status: 'connecting', qr: null, error: '' };
    if ((await repository.getSession()).linked) retryLater(mine);
    else state = { status: 'off', qr: null, phone: '', error: 'Could not reach WhatsApp. Try again.' };
  }
}

// ----------------------------------------------------------------- receiving

const digitsOf = (baileys, jid) => baileys.jidNormalizedUser(jid).split('@')[0].replace(/\D/g, '');

/**
 * The phone number and address of a chat. WhatsApp may name people by a hidden
 * id (…@lid) in place of their number; the number is then looked up, and stays
 * empty when WhatsApp does not tell it.
 */
async function resolveAddress(sock, baileys, key) {
  const jid = baileys.jidNormalizedUser(key.remoteJid);
  if (!baileys.isLidUser(jid)) return { phone: digitsOf(baileys, jid), jid };
  const other = key.remoteJidAlt || key.senderPn;
  if (other && !baileys.isLidUser(other)) return { phone: digitsOf(baileys, other), jid: baileys.jidNormalizedUser(other) };
  const known = await sock.signalRepository?.lidMapping?.getPNForLID?.(jid).catch(() => null);
  return known ? { phone: digitsOf(baileys, known), jid: baileys.jidNormalizedUser(known) } : { phone: '', jid };
}

async function rememberContacts(sock, baileys, contacts) {
  const saved = [];
  for (const contact of contacts || []) {
    // `name` is what the phone's owner typed; people without it are not in the address book.
    if (!contact?.name || !contact.id || !/@(s\.whatsapp\.net|lid)$/.test(contact.id)) continue;
    const { phone } = await resolveAddress(sock, baileys, { remoteJid: contact.phoneNumber || contact.id });
    if (phone) saved.push({ phone, name: contact.name });
  }
  await repository.saveContacts(saved);
}

const MEDIA = [
  ['imageMessage', '📷 Photo'], ['videoMessage', '🎥 Video'], ['audioMessage', '🎤 Voice message'], ['documentMessage', '📄 Document'],
  ['stickerMessage', 'Sticker'], ['locationMessage', '📍 Location'], ['contactMessage', '👤 Contact'], ['contactsArrayMessage', '👤 Contacts'],
];

/** A message as text. Files are named, not downloaded: they are opened on the phone. */
function readText(baileys, message) {
  const sentByUs = message?.deviceSentMessage?.message;
  const m = baileys.normalizeMessageContent(sentByUs || message);
  if (!m || m.protocolMessage || m.reactionMessage) return '';
  const words = m.conversation || m.extendedTextMessage?.text || m.buttonsResponseMessage?.selectedDisplayText || m.templateButtonReplyMessage?.selectedDisplayText;
  if (words) return words.trim();
  const media = MEDIA.find(([type]) => m[type]);
  if (!media) return '';
  const content = m[media[0]];
  return [media[1], content.fileName, content.caption].filter(Boolean).join(' · ').trim();
}

// Messages are handled one after another, so two from one new person make one lead.
let line = Promise.resolve();
function receive(sock, baileys, messages) {
  for (const msg of messages) {
    line = line.then(() => receiveOne(sock, baileys, msg)).catch((err) => console.error('[Leads] Could not save a WhatsApp message:', err.message));
  }
  return line;
}

async function receiveOne(sock, baileys, msg) {
  const from = msg.key?.remoteJid;
  // Only one-to-one chats: no groups, channels or status updates.
  if (!from || !msg.key.id || !/@(s\.whatsapp\.net|lid|c\.us)$/.test(from)) return;
  const text = readText(baileys, msg.message).slice(0, 8000);
  if (!text) return;
  const { phone, jid } = await resolveAddress(sock, baileys, msg.key);
  if (phone && state.phone && phone === state.phone) return; // "Message yourself"
  // WhatsApp counts in whole seconds. A message from just now gets our own clock, so it sorts after what we sent a moment ago.
  const sentAt = Number(msg.messageTimestamp) * 1000;
  const isOld = sentAt > 0 && Date.now() - sentAt > 3000;
  await onMessage({
    phone,
    jid,
    fromMe: Boolean(msg.key.fromMe),
    name: msg.key.fromMe ? '' : String(msg.pushName || '').trim().slice(0, 120),
    text,
    waMessageId: msg.key.id,
    at: new Date(isOld ? sentAt : Date.now()),
  });
}

// ------------------------------------------------------------------- sending

function requireConnected() {
  if (state.status !== 'connected' || !current) throw new WhatsappError('WhatsApp is not connected. Connect it first, then send.');
  return current;
}

function withTimeout(promise, ms, message) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new WhatsappError(message)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The WhatsApp address of a phone number, or null when it has no WhatsApp. */
async function findJid(phone) {
  const { sock } = requireConnected();
  const number = normalizePhone(phone);
  if (!number) return null;
  const [found] = (await withTimeout(sock.onWhatsApp(number), SEND_TIMEOUT_MS, 'WhatsApp did not answer. Try again.')) || [];
  return found?.exists ? found.jid : null;
}

/** An id chosen before sending, so the message is on record even if the server stops half-way. */
function newMessageId() {
  const { sock, baileys } = requireConnected();
  return baileys.generateMessageIDV2?.(sock.user?.id) || `3EB0${randomUUID().replace(/-/g, '').slice(0, 18).toUpperCase()}`;
}

async function sendText(jid, text, messageId) {
  const { sock } = requireConnected();
  await withTimeout(sock.sendMessage(jid, { text }, { messageId }), SEND_TIMEOUT_MS, 'timeout');
}

// ------------------------------------------------------------------- control

async function connect() {
  if (['connecting', 'qr', 'connected'].includes(state.status)) return;
  attempts = 0;
  await open();
}

async function disconnect() {
  const old = current;
  generation += 1;
  current = null;
  clearTimeout(reconnectTimer);
  state = { status: 'off', qr: null, phone: '', error: '' };
  if (old) {
    await withTimeout(Promise.resolve(old.sock.logout()), 8000, 'timeout').catch(() => {});
    await old.auth.close();
    try {
      old.sock.ev.removeAllListeners();
      old.sock.end();
    } catch {
      // Already closed.
    }
  }
  await repository.clearAuth();
  await repository.setLinked(false);
}

/** On server start: goes back online if a number was linked. */
async function resume() {
  if ((await repository.getSession()).linked) await open();
}

/** On server stop: saves the keys and hangs up. Never logs out, which would need a new QR scan. */
async function shutdown() {
  const old = current;
  generation += 1;
  await old?.auth.flush();
  dropSocket();
}

module.exports = {
  connect, disconnect, resume, shutdown, findJid, newMessageId, sendText, WhatsappError,
  getState: () => ({ ...state }),
  setMessageHandler: (fn) => { onMessage = fn; },
  /** Tests replace the WhatsApp library, so they can never send a real message. */
  setLoader: (fn) => { loadBaileys = fn; },
};
