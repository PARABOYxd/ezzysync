/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters (`%`, `_`, `\`).
 */
function escapeLike(str = '') {
  return String(str).replace(/[\\%_]/g, '\\$&');
}

/**
 * Strips spaces, dashes, and parentheses from a phone string while keeping an optional leading '+'.
 */
function cleanPhoneValue(phone = '') {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return raw.replace(/\s+/g, '');
  return hasPlus ? `+${digits}` : digits;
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

module.exports = {
  escapeLike,
  cleanPhoneValue,
  buildTokenPredicate,
};
