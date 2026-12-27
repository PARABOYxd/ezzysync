import { useEffect, useRef } from 'react';

/** Runs `fn` now and then every `ms`, but not while the browser tab is hidden. */
export function usePolling(fn, ms, enabled = true) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    const tick = () => { if (!document.hidden) latest.current(); };
    tick();
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms, enabled]);
}
