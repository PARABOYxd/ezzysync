const express = require('express');
const ctrl = require('../controllers/hotelController');
const { hotelValidators, seasonalRateValidators, allocationValidators } = require('../validators/hotelValidators');
const { requireAuth } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validate');
const { requirePermission } = require('../middleware/permissionMiddleware');

const router = express.Router();
router.use(requireAuth);

router.get('/', requirePermission('hotels', 'read'), ctrl.listHotels);
router.get('/:id', requirePermission('hotels', 'read'), ctrl.getHotelById);
router.get('/:id/availability', requirePermission('hotels', 'read'), ctrl.checkAvailability);
router.get('/:id/analytics', requirePermission('hotels', 'read'), ctrl.getAnalytics);
router.get('/:id/allocations', requirePermission('hotels', 'read'), ctrl.listAllocations);
router.post('/:id/allocations', requirePermission('hotels', 'update'), allocationValidators, validate, ctrl.createAllocation);
router.put('/:id/allocations/:allocId', requirePermission('hotels', 'update'), ctrl.updateAllocation);
router.delete('/:id/allocations/:allocId', requirePermission('hotels', 'update'), ctrl.deleteAllocation);
router.get('/:id/seasonal-rates', requirePermission('hotels', 'read'), ctrl.listSeasonalRates);
router.post('/:id/seasonal-rates', requirePermission('hotels', 'update'), seasonalRateValidators, validate, ctrl.saveSeasonalRate);
router.delete('/:id/seasonal-rates/:rateId', requirePermission('hotels', 'update'), ctrl.deleteSeasonalRate);
router.post('/', requirePermission('hotels', 'create'), hotelValidators, validate, ctrl.createHotel);
router.put('/:id', requirePermission('hotels', 'update'), hotelValidators, validate, ctrl.updateHotel);
router.delete('/:id', requirePermission('hotels', 'delete'), ctrl.deleteHotel);

module.exports = router;
