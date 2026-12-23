import { useEffect, useRef } from 'react';

/**
 * Loads the next page when the end of a scrolling list comes near.
 *
 * Put `rootRef` on the element that scrolls and `sentinelRef` on an element
 * after the last row. `itemCount` re-arms the check after each page, so a page
 * too short to fill the panel is followed by the next one. Pass
 * `enabled: false` while a page is loading, after an error, or at the end.
 */
export default function useInfiniteScroll({ enabled, itemCount, onLoadMore, margin = 300 }) {
  const rootRef = useRef(null);
  const sentinelRef = useRef(null);
  const onLoadMoreRef = useRef(onLoadMore);

  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  });

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!enabled || !sentinel || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) onLoadMoreRef.current(); },
      { root: rootRef.current, rootMargin: `0px 0px ${margin}px 0px` }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [enabled, itemCount, margin]);

  return { rootRef, sentinelRef };
}
