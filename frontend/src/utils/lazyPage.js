import { lazy } from 'react';

const RELOAD_KEY = 'ezzy_chunk_reload_at';

export async function clearSwCachesAndReload() {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
    }
    if (typeof window !== 'undefined' && window.caches?.keys) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => {})));
    }
  } catch {
    // Ignore cleanup errors and proceed with reload
  }
  window.location.reload();
}

export function isChunkLoadError(err) {
  const msg = String(err?.message || err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('MIME type of "text/html"')
  );
}

/**
 * React.lazy for a route page, safe across deploys.
 *
 * Each page is its own file now, so a tab that stayed open through a deploy
 * asks for chunk names that no longer exist and the import fails ("Failed to
 * fetch dynamically imported module"). Clears stale Workbox SW caches and
 * reloads once to pick up the new build; the timestamp stops infinite loops.
 */
export default function lazyPage(importer) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      let last = 0;
      try { last = Number(sessionStorage.getItem(RELOAD_KEY) || 0); } catch { /* storage blocked */ }
      if (Date.now() - last > 30_000) {
        try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* storage blocked */ }
        await clearSwCachesAndReload();
        return new Promise(() => {});
      }
      throw err;
    }
  });
}
