const { body } = require('express-validator');
const { isValidPhone } = require('./phone');
const { LEAD_STAGES } = require('../models/leadSchema');

const MAX_TRAVELERS = 500;

const isValidTravelers = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_TRAVELERS;
};

const MESSAGES = {
  phone: 'A valid phone number is required.',
  travelers: `Travelers must be a whole number between 1 and ${MAX_TRAVELERS}.`,
  stage: 'Unknown lead stage.',
};

const leadValidators = [
  body('phone').custom(isValidPhone).withMessage(MESSAGES.phone),
  body('travelers').optional({ values: 'falsy' }).custom(isValidTravelers).withMessage(MESSAGES.travelers),
  body('stage').optional({ values: 'falsy' }).isIn(LEAD_STAGES).withMessage(MESSAGES.stage),
];

/**
 * Checks an edit against the stored lead and returns the first problem, or
 * null. Only fields that actually change are judged: the edit form sends
 * every field back, and an old lead with an odd stored value must still be
 * editable elsewhere.
 */
function findLeadUpdateProblem(existing, updates) {
  const changed = (field) => updates[field] !== undefined
    && String(updates[field] ?? '').trim() !== String(existing[field] ?? '').trim();

  if (changed('phone') && !isValidPhone(updates.phone)) return MESSAGES.phone;
  if (changed('travelers') && updates.travelers && !isValidTravelers(updates.travelers)) return MESSAGES.travelers;
  if (changed('stage') && !LEAD_STAGES.includes(updates.stage)) return MESSAGES.stage;
  return null;
}

module.exports = { leadValidators, findLeadUpdateProblem };
