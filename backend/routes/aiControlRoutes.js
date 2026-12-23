const express = require('express');
const ctrl = require('../controllers/aiControlController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireAdmin } = require('../middleware/permissionMiddleware');

const router = express.Router();
router.use(requireAuth);
router.get('/', ctrl.get);
// These switches decide what the agency's credits are spent on.
router.put('/', requireAdmin, ctrl.update);
router.post('/dismiss-notice', requireAdmin, ctrl.dismissNotice);

module.exports = router;
