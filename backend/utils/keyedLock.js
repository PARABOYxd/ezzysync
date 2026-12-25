const chains = new Map();

/**
 * Runs work with the same key one after the other; other keys are not held up.
 * Per process, which is what a single-node deployment needs.
 */
async function withKeyedLock(key, work) {
  const run = (chains.get(key) || Promise.resolve()).catch(() => {}).then(work);
  chains.set(key, run);
  try {
    return await run;
  } finally {
    if (chains.get(key) === run) chains.delete(key);
  }
}

/** One key per customer, however their number is written. */
const phoneLockKey = (tenantId, phone) => `${tenantId}:${String(phone || '').replace(/\D/g, '').slice(-10) || phone}`;

module.exports = { withKeyedLock, phoneLockKey };
