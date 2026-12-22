const PHONE_PATTERN = /^[0-9+\-\s()]{7,15}$/;

/**
 * The pattern alone accepts "-------" or seven spaces, and those are then
 * stored as an empty number. A phone needs at least seven real digits.
 */
function isValidPhone(value) {
  const phone = String(value ?? '');
  return PHONE_PATTERN.test(phone) && phone.replace(/\D/g, '').length >= 7;
}

module.exports = { isValidPhone };
