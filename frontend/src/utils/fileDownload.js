/**
 * Triggers a direct OS/browser download from a server-signed HTTPS URL with
 * `Content-Disposition: attachment`. Works reliably across Android Chrome/PWA,
 * iOS Safari/PWA, and Desktop without creating `blob:` URLs or redirecting.
 */
export function triggerDirectDownload(downloadUrl, fileName = 'document.pdf') {
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = fileName;
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1500);
}
