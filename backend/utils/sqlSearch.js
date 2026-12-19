/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters (`%`, `_`, `\`).
 */
function escapeLike(str = '') {
  return String(str).replace(/[\\%_]/g, '\\$&');
}

/**
 * Strips spaces, dashes, and parentheses from a phone string and normalizes
 * standard Indian / international numbers to a canonical E.164-like format
 * (`+91XXXXXXXXXX` for Indian 10-digit / 0-prefixed / 91-prefixed numbers).
 */
function canonicalPhone(phone = '') {
  const raw = String(phone || '').trim().replace(/^p:\s*/i, '');
  if (!raw) return '';
  const hasPlus = raw.startsWith('+');
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';

  // International dialing prefix "00..." -> treat same as "+..."
  if (!hasPlus && raw.startsWith('00') && digits.length >= 12) {
    digits = digits.slice(2);
    if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
    return `+${digits}`;
  }

  // Indian trunk zero + 10 digits (e.g. 09876543210 -> +919876543210)
  if (!hasPlus && digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }

  // Standard 10-digit mobile/landline without country code -> +91XXXXXXXXXX
  if (!hasPlus && digits.length === 10) {
    return `+91${digits}`;
  }

  // 12 digits with 91 country code (with or without '+') -> +91XXXXXXXXXX
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }

  // Explicit international number with '+' (e.g. +14155551234, +971501234567)
  if (hasPlus) {
    return `+${digits}`;
  }

  return digits;
}

/**
 * Last 10 digits of a phone string (or all digits if shorter than 10),
 * used for fallback suffix matching across legacy and WhatsApp formats.
 */
function phoneLast10(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Backward-compatible alias that now delegates to canonicalPhone().
 */
function cleanPhoneValue(phone = '') {
  return canonicalPhone(phone);
}

/**
 * Builds a parameterized ILIKE token predicate with wildcard escaping and
 * digit-normalized phone matching when the token has at least 4 digits.
 */
function buildTokenPredicate({ token, searchTarget, phoneExpr = null, values, nextParamIndex }) {
  const idx = nextParamIndex();
  values.push(`%${escapeLike(token)}%`);
  const textClause = `${searchTarget} ILIKE $${idx} ESCAPE '\\'`;

  const digits = String(token).replace(/\D/g, '');
  if (phoneExpr && digits.length >= 4) {
    const phoneIdx = nextParamIndex();
    values.push(`%${digits}%`);
    return `(${textClause} OR regexp_replace(COALESCE(${phoneExpr}, ''), '[^0-9]', '', 'g') LIKE $${phoneIdx})`;
  }
  return textClause;
}

const UNASSIGNED_FILTER_VALUE = '__unassigned__';

function isUnassignedFilterValue(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return normalized === UNASSIGNED_FILTER_VALUE || normalized === 'unassigned';
}

/**
 * Builds a parameterized SQL predicate matching either unassigned (NULL/blank)
 * rows when `value` is the unassigned sentinel, or a case-insensitive substring
 * match otherwise.
 */
function buildAssignedPredicate({ columnExpr, value, values, nextParamIndex }) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return null;
  if (isUnassignedFilterValue(trimmed)) {
    return `NULLIF(TRIM(${columnExpr}), '') IS NULL`;
  }
  const idx = nextParamIndex();
  values.push(`%${escapeLike(trimmed)}%`);
  return `${columnExpr} ILIKE $${idx} ESCAPE '\\'`;
}

module.exports = {
  escapeLike,
  canonicalPhone,
  phoneLast10,
  cleanPhoneValue,
  buildTokenPredicate,
  UNASSIGNED_FILTER_VALUE,
  isUnassignedFilterValue,
  buildAssignedPredicate,
};
