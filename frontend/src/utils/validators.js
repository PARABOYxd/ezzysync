export const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value || '');
// At least seven real digits: the pattern alone accepts "-------".
export const isValidPhone = (value) => /^[0-9+\-\s()]{7,15}$/.test(value || '') && String(value).replace(/\D/g, '').length >= 7;
export const isValidGST = (value) => !value ? true : /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i.test(value);

