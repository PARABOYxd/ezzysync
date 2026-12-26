const { body } = require('express-validator');

const { isValidPhone } = require('./phone');

// One @, nothing but non-space non-@ either side. \S+@\S+ let "a@@b.com"
// and "a@b@c.com" through, and the voucher email then bounced.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STATUSES_REQUIRING_FULL_DETAILS = ['Booked', 'Completed'];

/**
 * Booking creation defaults travelStatus to 'Booked' downstream if it's
 * omitted, so create-time validation has to assume the same default -
 * otherwise simply not sending travelStatus skipped every conditional check
 * below even though the booking still ends up 'Booked'. Updates arrive as
 * partial patches and have no such default to reason about, since an update
 * can't remove an already-required field.
 */
function requiresFullDetails(req, { withDefault }) {
  const status = withDefault ? (req.body.travelStatus || 'Booked') : req.body.travelStatus;
  return STATUSES_REQUIRING_FULL_DETAILS.includes(status);
}

function requiredWhenBooked(field, message, { withDefault }) {
  return body(field).custom((value, { req }) => {
    if (requiresFullDetails(req, { withDefault }) && !value) {
      throw new Error(message);
    }
    return true;
  });
}

function optionalEmail() {
  return body('email').custom((value) => {
    const trimmed = typeof value === 'string' ? value.trim() : value;
    if (trimmed && !EMAIL_PATTERN.test(trimmed)) {
      throw new Error('Enter a valid email address, or leave it blank.');
    }
    return true;
  });
}

function numericWhenBooked(field, min, message, { withDefault }) {
  return body(field).custom((value, { req }) => {
    if (requiresFullDetails(req, { withDefault })) {
      const num = Number(value);
      if (isNaN(num) || num < min) {
        throw new Error(message);
      }
    }
    return true;
  });
}

// An advance taken at creation is the opening balance the ledger then adds
// to, so it has to be a real, non-negative amount.
const advancePaid = body('paid')
  .optional({ values: 'falsy' })
  .isFloat({ min: 0, max: 1e12 })
  .withMessage('Amount paid must be a number of 0 or more.');

// Every booking has at least one traveller, whatever its status: a
// "Confirming" booking for 0 people was saved with a total of 0.
const travellerCount = body('members')
  .optional()
  .custom((value) => Number.isInteger(Number(value)) && Number(value) >= 1)
  .withMessage('Travelers must be a whole number of at least 1.');

const nonNegativeGenderCount = (field, label) =>
  body(field)
    .optional({ values: 'falsy' })
    .custom((value) => {
      const n = Number(value);
      return Number.isInteger(n) && n >= 0 && n <= 500;
    })
    .withMessage(`${label} must be a whole number between 0 and 500.`);

const nonNegativeMoney = (field, label) =>
  body(field)
    .optional({ values: 'falsy' })
    .isFloat({ min: 0, max: 1e12 })
    .withMessage(`${label} must be a number of 0 or more.`);

const b2bValidators = [
  body('bookingType').optional().isIn(['own', 'b2b']).withMessage('Booking type must be own or b2b.'),
  body('b2bPartnerName').custom((value, { req }) => {
    if (req.body.bookingType === 'b2b' && !String(value || '').trim()) {
      throw new Error('B2B Partner / Vendor name is required for B2B bookings.');
    }
    return true;
  }),
  nonNegativeMoney('guestCollectAmount', 'Collect from guest amount'),
  nonNegativeMoney('guestCollectedAmount', 'Collected from guest amount'),
];

const createBookingValidators = [
  // Left out entirely means one person, as the booking form defaults to.
  body('members').default(1),
  travellerCount,
  nonNegativeGenderCount('boysCount', 'Boys count'),
  nonNegativeGenderCount('girlsCount', 'Girls count'),
  ...b2bValidators,
  advancePaid,
  body('phone').custom(isValidPhone).withMessage('A valid phone number is required.'),
  requiredWhenBooked('customerName', 'Customer name is required when status is Booked or Completed.', { withDefault: true }),
  optionalEmail(),
  requiredWhenBooked('trip', 'Trip name is required when status is Booked or Completed.', { withDefault: true }),
  requiredWhenBooked('departure', 'Departure date is required when status is Booked or Completed.', { withDefault: true }),
  body('departure').optional({ values: 'falsy' }).custom((value) => {
    if (value) {
      const today = new Date().toISOString().split('T')[0];
      const valStr = typeof value === 'string' ? value.slice(0, 10) : '';
      if (valStr && valStr < today) {
        throw new Error('Departure date must be today or in the future.');
      }
    }
    return true;
  }),
  numericWhenBooked('members', 1, 'Members must be at least 1 when status is Booked or Completed.', { withDefault: true }),
  numericWhenBooked('pricePerPerson', 0, 'Price per person must be a positive number when status is Booked or Completed.', { withDefault: true }),
];

const updateBookingValidators = [
  travellerCount,
  nonNegativeGenderCount('boysCount', 'Boys count'),
  nonNegativeGenderCount('girlsCount', 'Girls count'),
  ...b2bValidators,
  requiredWhenBooked('customerName', 'Customer name is required when status is Booked or Completed.', { withDefault: false }),
  body('phone').optional().custom(isValidPhone).withMessage('A valid phone number is required.'),
  optionalEmail(),
  numericWhenBooked('members', 1, 'Members must be at least 1 when status is Booked or Completed.', { withDefault: false }),
  numericWhenBooked('pricePerPerson', 0, 'Price per person must be a positive number when status is Booked or Completed.', { withDefault: false }),
];

module.exports = { createBookingValidators, updateBookingValidators };
