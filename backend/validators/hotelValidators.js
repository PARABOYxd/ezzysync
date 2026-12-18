const { body } = require('express-validator');

const hotelValidators = [
  body('name').notEmpty().withMessage('Hotel name is required.'),
  body('city').notEmpty().withMessage('City name is required.'),
  body('propertyType').optional().isIn(['own', 'vendor']).withMessage('Property type must be own or vendor.'),
];

const seasonalRateValidators = [
  body('seasonName').trim().notEmpty().withMessage('Season name is required.'),
  body('startDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid start date (YYYY-MM-DD) is required.'),
  body('endDate').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid end date (YYYY-MM-DD) is required.')
    .custom((value, { req }) => {
      if (req.body?.startDate && value < req.body.startDate) {
        throw new Error('End date must be on or after start date.');
      }
      return true;
    }),
  body('adjustmentType').optional().isIn(['fixed', 'percent']).withMessage('Adjustment type must be fixed or percent.'),
];

const allocationValidators = [
  body('roomType').trim().notEmpty().withMessage('Room category is required.'),
  body('checkIn').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid check-in date (YYYY-MM-DD) is required.'),
  body('checkOut').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Valid check-out date (YYYY-MM-DD) is required.')
    .custom((value, { req }) => {
      if (req.body?.checkIn && value <= req.body.checkIn) {
        throw new Error('Check-out date must be after check-in date.');
      }
      return true;
    }),
  body('sourceType').optional().isIn(['vendor_b2b', 'direct_walkin', 'crm_lead_hold', 'blocked'])
    .withMessage('Invalid allocation source type.'),
];

module.exports = { hotelValidators, seasonalRateValidators, allocationValidators };
