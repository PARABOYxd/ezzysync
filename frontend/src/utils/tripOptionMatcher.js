/**
 * Builds a deduplicated list of trip names from quotations and active tour batches,
 * preserving first-seen casing (quotations take precedence over batch names).
 */
export function buildUniqueTripNames(quotations = [], batches = []) {
  const seen = new Set();
  const names = [];

  const pushName = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    names.push(clean);
  };

  for (const q of Array.isArray(quotations) ? quotations : []) {
    pushName(q?.trip_name || q?.tripName);
  }
  for (const b of Array.isArray(batches) ? batches : []) {
    if (b?.deleted) continue;
    pushName(b?.tripName || b?.trip_name || b?.name);
  }

  return names;
}

/**
 * Case-insensitive trimmed match against available trip names.
 * Returns the canonical option value, or '' if no match exists.
 */
export function findMatchingTripTitle(value, tripTitles = []) {
  const needle = String(value || '').trim().toLowerCase();
  if (!needle) return '';
  for (const title of Array.isArray(tripTitles) ? tripTitles : []) {
    const clean = String(title || '').trim();
    if (clean.toLowerCase() === needle) return clean;
  }
  return '';
}

/**
 * Normalizes quotation pickup options (string or object variants) into [{ location, price }].
 */
export function normalizePickupOptions(rawOptions) {
  if (!Array.isArray(rawOptions)) return [];
  return rawOptions
    .map((p) => {
      if (!p) return null;
      if (typeof p === 'string') {
        const loc = p.trim();
        return loc ? { location: loc, price: null } : null;
      }
      const loc = String(p.location || p.pickupPoint || p.name || '').trim();
      if (!loc) return null;
      const numericPrice = p.price != null && p.price !== '' && !Number.isNaN(Number(p.price))
        ? Number(p.price)
        : null;
      return { location: loc, price: numericPrice };
    })
    .filter(Boolean);
}

/**
 * Case-insensitive trimmed match for a pickup value against normalized pickup options.
 */
export function findMatchingPickup(value, pickupOptions = []) {
  const needle = String(value || '').trim().toLowerCase();
  if (!needle) return '';
  const match = (Array.isArray(pickupOptions) ? pickupOptions : []).find(
    (p) => String(p?.location || '').trim().toLowerCase() === needle
  );
  return match ? match.location : '';
}
