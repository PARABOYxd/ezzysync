const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Appends crash-proof, index-friendly ISO YYYY-MM-DD departure filtering onto
 * `whereClauses` and `values`. Handles single-date (`departureDate`) and
 * range/month (`departureFrom` / `departureTo`) through one query path backed
 * by partial B-tree indexes on `LEFT(column, 10)`.
 */
function appendDepartureDateFilter({
  columnExpr,
  whereClauses,
  values,
  departureDate = '',
  departureFrom = '',
  departureTo = '',
}) {
  const single = ISO_DATE_RE.test(String(departureDate || '').trim())
    ? String(departureDate).trim()
    : '';
  const from = ISO_DATE_RE.test(String(departureFrom || '').trim())
    ? String(departureFrom).trim()
    : single;
  const to = ISO_DATE_RE.test(String(departureTo || '').trim())
    ? String(departureTo).trim()
    : single;

  if (!from && !to) return;

  // Guard with ISO regex so blank or free-text values never crash date casts
  // or sneak past lexical bounds.
  whereClauses.push(`${columnExpr} ~ '^\\d{4}-\\d{2}-\\d{2}'`);

  if (from && to && from === to) {
    values.push(from);
    whereClauses.push(`LEFT(${columnExpr}, 10) = $${values.length}`);
    return;
  }

  if (from) {
    values.push(from);
    whereClauses.push(`LEFT(${columnExpr}, 10) >= $${values.length}`);
  }

  if (to) {
    values.push(to);
    whereClauses.push(`LEFT(${columnExpr}, 10) <= $${values.length}`);
  }
}

module.exports = { appendDepartureDateFilter, ISO_DATE_RE };
