const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/aiWalletController');

const router = express.Router();

/**
 * The AI Wallet. Reading the balance is open to the whole team (the AI meter
 * shows it to everyone); buying credits is the agency owner's call, like the
 * plan itself. Razorpay's webhook for wallet orders arrives on the existing
 * /api/payments/webhook and is routed by the order's `kind`.
 */
function requireAdmin(req, res, next) {
  if (req.user?.role === 'ADMIN' || req.user?.isSuperAdmin) return next();
  return res.status(403).json({
    message: 'Only the account admin can buy AI credits. Please ask your admin to top up.',
    code: 'ADMIN_ONLY',
  });
}

router.use(requireAuth);
router.get('/', ctrl.getWallet);
router.post('/create-order', requireAdmin, ctrl.createOrder);
router.post('/verify', requireAdmin, ctrl.verify);

module.exports = router;
