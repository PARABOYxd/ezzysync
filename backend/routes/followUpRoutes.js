const express = require('express');
const ctrl = require('../controllers/followUpController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requirePermission } = require('../middleware/permissionMiddleware');

const router = express.Router();
router.use(requireAuth);

router.get('/', requirePermission('followUps', 'read'), ctrl.list);
router.get('/unscheduled', requirePermission('followUps', 'read'), ctrl.listUnscheduled);
router.get('/completed', requirePermission('followUps', 'read'), ctrl.listCompleted);
router.patch('/:id/done', requirePermission('followUps', 'update'), ctrl.markDone);
router.patch('/:id/reschedule', requirePermission('followUps', 'update'), ctrl.reschedule);

module.exports = router;
