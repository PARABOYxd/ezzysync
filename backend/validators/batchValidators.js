const { body } = require('express-validator');

const batchValidators = [
  body('name').notEmpty().withMessage('Batch name is required.'),
  body('tripName').notEmpty().withMessage('Trip name is required.'),
  body('departureDate').notEmpty().withMessage('Departure date is required.'),
  body('totalCapacity').isInt({ min: 0 }).withMessage('Total capacity must be a non-negative number.'),
  body('pricePerPerson').optional({ values: 'falsy' }).isFloat({ min: 0, max: 1e9 })
    .withMessage('Price per person must be a number of 0 or more.'),
];

module.exports = { batchValidators };
