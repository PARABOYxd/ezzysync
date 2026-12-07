/**
 * Triggers a client-side download from a Blob while handling mobile browsers
 * (Android Chrome & iOS Safari/PWA) cleanly: avoids synchronous URL revocation
 * before the browser finishes reading the Blob, and opens iOS Safari viewers.
 */
export function triggerBlobDownload(blob, fileName = 'document.pdf') {
  const url = URL.createObjectURL(blob);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator?.platform === 'MacIntel' && navigator?.maxTouchPoints > 1);

  if (isIos) {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      window.location.assign(url);
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60000);
}
