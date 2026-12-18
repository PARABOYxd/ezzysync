/**
 * Downloads a media URL (including cross-origin signed /media/... URLs) as a
 * local file without navigating the current SPA tab away. Falls back to
 * opening ?download=1 in a new tab if fetch is blocked.
 */
export async function downloadMediaFile(url, fileName = 'attachment') {
  if (!url) return;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Download request failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName || 'attachment';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  } catch {
    const sep = url.includes('?') ? '&' : '?';
    window.open(`${url}${sep}download=1`, '_blank', 'noopener,noreferrer');
  }
}
