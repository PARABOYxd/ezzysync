import React, { Suspense, useState } from 'react';

/**
 * Renders a lazily loaded drawer or modal only once it has been opened.
 *
 * Until then its code is not downloaded at all, which keeps it out of the
 * first page load. After the first open it stays mounted, so closing still
 * plays the exit animation and reopening is instant.
 */
export default function MountWhenOpened({ open, children }) {
  const [opened, setOpened] = useState(Boolean(open));
  if (open && !opened) setOpened(true);
  if (!opened) return null;
  return <Suspense fallback={null}>{children}</Suspense>;
}
