/**
 * A trip name as a customer should see it.
 *
 * Trips made from an uploaded PDF are often named after the file, so customers
 * were sent "Harshil 2N3D acmetours.pdf compressed". The agency's own name glued
 * to ".pdf" goes too, when it matches the company name.
 */
function cleanTripName(name, companyName = '') {
  const original = String(name || '').replace(/\s+/g, ' ').trim();
  if (!/\.pdf\b/i.test(original)) return original;
  const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const company = squash(companyName);
  const cleaned = original
    .replace(/(\S*)\.pdf\b/gi, (_, word) => (company && squash(word) === company ? '' : word))
    .replace(/(?:[\s_-]*(?:\bcompressed\b|\bcopy\b|\(\d+\)))+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || original;
}

module.exports = { cleanTripName };
