import { useEffect, useState } from 'react';

/**
 * Tracks mobile visualViewport height and top offset so fixed shells, drawers,
 * and modals shrink cleanly above the on-screen keyboard on iOS & Android.
 */
export function useMobileViewport() {
  const [viewportBox, setViewportBox] = useState(null);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return undefined;

    const syncViewport = () => {
      if (window.innerWidth >= 768) {
        setViewportBox(null);
        return;
      }
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      setViewportBox({
        height: Math.round(vv.height),
        top: Math.max(0, Math.round(vv.offsetTop)),
      });
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, []);

  return viewportBox;
}

/**
 * Ensures focused form fields inside mobile scrollable containers stay visible
 * above the software keyboard once it animates into view.
 */
export function scrollFocusedInputIntoView(e) {
  if (typeof window === 'undefined' || window.innerWidth >= 768) return;
  const target = e?.target;
  if (!target || typeof target.matches !== 'function') return;
  if (!target.matches('input, textarea, select')) return;
  setTimeout(() => {
    try {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch {
      /* ignore */
    }
  }, 160);
}
