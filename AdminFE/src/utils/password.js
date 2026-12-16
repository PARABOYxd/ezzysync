// No look-alike characters (0/O, 1/l/I): these get read out and retyped.
const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '@#$!'];

export function generatePassword() {
  const pick = (max) => window.crypto.getRandomValues(new Uint32Array(1))[0] % max;
  const all = SETS.join('');
  const chars = SETS.map((set) => set[pick(set.length)]);
  while (chars.length < 12) chars.push(all[pick(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
