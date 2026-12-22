/**
 * Serializes one CSV cell with formula-injection protection.
 * Strings starting with `=`, `+`, `-`, `@`, tab, or CR are prefixed with `'`
 * so Excel/Sheets never evaluate untrusted input as a formula.
 */
function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Builds a UTF-8 CSV document (with BOM for clean Excel opening) from headers and row arrays.
 */
function buildCsv(headers = [], rows = [], { bom = false } = {}) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  const body = lines.join('\n');
  return bom ? `\uFEFF${body}` : body;
}

module.exports = { csvCell, buildCsv };
