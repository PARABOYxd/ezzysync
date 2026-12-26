const { body } = require('express-validator');

const batchValidators = [
  body('name').notEmpty().withMessage('Batch name is required.'),
  body('tripName').notEmpty().withMessage('Trip name is required.'),
  body('departureDate').notEmpty().withMessage('Departure date is required.'),
  body('boardingEndDate')
    .optional({ values: 'falsy' })
    .custom((value, { req }) => {
      const start = String(req.body.departureDate || '').slice(0, 10);
      const end = String(value || '').slice(0, 10);
      if (start && end && end < start) {
        throw new Error('Last boarding date cannot be earlier than departure start date.');
      }
      return true;
    }),
  body('totalCapacity').isInt({ min: 0 }).withMessage('Total capacity must be a non-negative number.'),
  body('pricePerPerson').optional({ values: 'falsy' }).isFloat({ min: 0, max: 1e9 })
    .withMessage('Price per person must be a number of 0 or more.'),
];

module.exports = { batchValidators };
