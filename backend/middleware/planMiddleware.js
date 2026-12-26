const jwt = require('jsonwebtoken');
const env = require('../config/env');
const planService = require('../services/planService');

/**
 * A lapsed subscription and a lapsed trial both land here, and telling a
 * paying customer their "free trial" ended is both wrong and alarming.
 */
function planEndedBody(limits) {
  const paid = Boolean(limits.lapsedPlanId);
  return {
    message: paid
      ? 'Your plan has ended, so AI is paused. Renew your plan to use it again.'
      : 'Your free trial has ended, so AI is paused. Choose a plan to use it again.',
    code: paid ? 'SUBSCRIPTION_EXPIRED' : 'TRIAL_EXPIRED',
    expired: true,
  };
}

function requireFeature(featureKey) {
  return async (req, res, next) => {
    try {
      const limits = await planService.getTenantPlanLimits(req.user.tenantId);
      if (limits[featureKey]) {
        return next();
      }
      if (planService.hasPlanEnded(limits)) {
        return res.status(403).json(planEndedBody(limits));
      }
      return res.status(403).json({
        message: `This feature is locked under your current plan. Please upgrade to access this feature.`,
        code: 'FEATURE_LOCKED',
        feature: featureKey
      });
    } catch (err) {
      next(err);
    }
  };
}

function requireUsageLimit(resource) {
  return async (req, res, next) => {
    try {
      const allowed = await planService.checkUsageLimit(req.user.tenantId, resource);
      if (allowed) {
        return next();
      }
      return res.status(403).json({
        message: `You have reached the usage limit for ${resource} on your current plan. Please upgrade to increase your limits.`,
        code: 'USAGE_LIMIT_EXCEEDED',
        resource
      });
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Spends the AI credits a route costs (monthly allowance first, then the AI
 * Wallet) before it runs. A call that then fails on our side (5xx - the model
 * timed out, the provider was down) is given back to the same buckets, so an
 * agent is never charged for our failure; one that fails on theirs (bad
 * input) still counts, as the model ran.
 */
function requireAiAllowance(feature) {
  return async (req, res, next) => {
    try {
      const aiUsageService = require('../services/aiUsageService');
      const result = await aiUsageService.tryConsume(req.user.tenantId, feature);
      if (!result.ok) {
        return res.status(result.reason === 'plan' ? 403 : 429).json({
          message: aiUsageService.limitMessage(result),
          code: result.reason === 'plan' ? 'FEATURE_LOCKED' : 'AI_LIMIT_REACHED',
          used: result.used,
          limit: result.limit,
          resetsOn: result.resetsOn,
          cost: result.cost,
          walletCredits: result.walletCredits ?? 0,
        });
      }
      res.on('finish', () => {
        if (res.statusCode >= 500) aiUsageService.refund(req.user.tenantId, result.charge);
      });
      next();
    } catch (err) {
      next(err);
    }
  };
}

async function requireActiveSubscription(req, res, next) {
  try {
    let tenantId = req.user?.tenantId;

    if (!tenantId) {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
      if (token) {
        try {
          const decoded = jwt.verify(token, env.jwtSecret);
          tenantId = decoded.tenantId;
        } catch (_) {}
      }
    }

    if (!tenantId) {
      return next(); // Unauthenticated requests are handled by requireAuth downstream
    }

    const limits = await planService.getTenantPlanLimits(tenantId);
    if (planService.hasPlanEnded(limits)) {
      return res.status(403).json(planEndedBody(limits));
    }
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requireFeature,
  requireUsageLimit,
  requireAiAllowance,
  requireActiveSubscription,
};
