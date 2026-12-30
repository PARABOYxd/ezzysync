const repository = require('./repository');

/**
 * Baileys' login keys, kept in Postgres: a server's disk is wiped by every
 * deploy, which would mean scanning the QR code again each time.
 *
 * Reads come from memory. Writes go to memory at once and to the database in
 * small batches; the login itself (creds) is written straight away.
 */
const FLUSH_DELAY_MS = 200;

async function openAuthState({ initAuthCreds, BufferJSON, proto }) {
  const encode = (value) => JSON.stringify(value, BufferJSON.replacer);
  const id = (category, keyId) => `${category}:${keyId}`;
  const cache = new Map();
  for (const row of await repository.loadAuth()) {
    try {
      cache.set(id(row.category, row.key_id), JSON.parse(row.value, BufferJSON.reviver));
    } catch {
      // An unreadable key counts as missing: WhatsApp agrees on a new one.
    }
  }
  const creds = cache.get('creds:me') || initAuthCreds();

  let pending = new Map(); // id -> { category, keyId, value } where value null means delete
  let timer = null;
  let running = Promise.resolve();
  let closed = false;

  function flush() {
    clearTimeout(timer);
    timer = null;
    // One write at a time, in order, so an older value never lands last.
    running = running.then(async () => {
      if (closed || !pending.size) return;
      const batch = pending;
      pending = new Map();
      const entries = [...batch.values()];
      try {
        await repository.deleteAuth(entries.filter((e) => e.value === null));
        await repository.saveAuth(entries.filter((e) => e.value !== null));
      } catch (err) {
        console.error('[Leads] Could not save WhatsApp keys, will retry:', err.message);
        for (const [key, entry] of batch) if (!pending.has(key)) pending.set(key, entry);
        schedule(2000);
      }
    });
    return running;
  }

  function schedule(delay = FLUSH_DELAY_MS) {
    if (closed || timer) return;
    timer = setTimeout(flush, delay);
    timer.unref();
  }

  return {
    creds,
    isPaired: () => Boolean(creds.me?.id),
    keys: {
      get: (type, ids) => {
        const found = {};
        for (const keyId of ids) {
          let value = cache.get(id(type, keyId));
          if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
          if (value !== undefined) found[keyId] = value;
        }
        return found;
      },
      set: (data) => {
        if (closed) return;
        for (const [category, values] of Object.entries(data)) {
          for (const [keyId, value] of Object.entries(values)) {
            if (value) cache.set(id(category, keyId), value);
            else cache.delete(id(category, keyId));
            pending.set(id(category, keyId), { category, keyId, value: value ? encode(value) : null });
          }
        }
        schedule();
      },
    },
    saveCreds: () => {
      if (closed) return running;
      pending.set('creds:me', { category: 'creds', keyId: 'me', value: encode(creds) });
      return flush();
    },
    flush,
    /** After a logout: nothing still waiting may be written back. */
    close: () => {
      closed = true;
      clearTimeout(timer);
      pending.clear();
      return running;
    },
  };
}

module.exports = { openAuthState };
