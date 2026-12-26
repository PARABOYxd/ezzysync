const express = require('express');
const { requireAuth } = require('../middleware/authMiddleware');
const planService = require('../services/planService');
const aiControlService = require('../services/aiControlService');
const planRepository = require('../repositories/planRepository');
const { getPlanCatalog, getWalletPackCatalog, AI_CREDIT_COSTS } = require('../config/planCatalog');

const router = express.Router();

/**
 * What the plans cost and what each one includes.
 *
 * Deliberately above `requireAuth`: the trial-expired paywall renders for a
 * user whose session is technically fine, but the landing site has no session
 * at all, and pricing is public information either way. Nothing tenant-
 * specific is in the response - that is what `/me` below is for.
 *
 * Every price shown anywhere in the app comes from here, so a card can never
 * advertise a number that differs from the one Razorpay charges.
 */
router.get('/catalog', (req, res) => {
  // Prices change rarely; a short cache keeps the paywall instant without
  // pinning a stale price for long after an actual change.
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ plans: getPlanCatalog(), walletPacks: getWalletPackCatalog(), aiCreditCosts: AI_CREDIT_COSTS });
});

router.use(requireAuth);

/**
 * The tenant's plan limits alongside what they have actually used.
 *
 * Before this existed the frontend had no way to read a plan, so Sidebar,
 * DashboardLayout, Profile and Team each hardcoded their own rules off the
 * planId string - which is why they drifted apart and one of them ended up
 * showing "Trial Expired" over a live paid plan. Everything plan-related
 * should read from here instead of re-deriving it.
 */
router.get('/me', async (req, res, next) => {
  try {
    const { tenantId } = req.user;
    const limits = await planService.getTenantPlanLimits(tenantId);

    const [seatsUsed, bookingsUsed, brochurePdfsUsed, aiUsage, pdfUsage, billingCycle, aiControl] = await Promise.all([
      planRepository.countTeamMembers(tenantId),
      planRepository.countActiveBookings(tenantId),
      planRepository.countBrochurePdfs(tenantId),
      require('../services/aiUsageService').getUsage(tenantId),
      require('../services/pdfDownloadUsageService').getUsage(tenantId),
      planRepository.getLatestBillingCycle(tenantId),
      aiControlService.getControl(tenantId, limits),
    ]);

    res.json({
      plan: {
        id: limits.id,
        name: limits.name,
        isTrial: limits.isTrial === true,
        isExpired: limits.isExpired === true,
        trialDaysLeft: limits.trialDaysLeft !== undefined ? limits.trialDaysLeft : null,
        expiresAt: limits.expiresAt || null,
        lapsedPlanId: limits.lapsedPlanId || null,
        // Just after the end date: all but AI works until graceEndsAt, then
        // the account is view-only (isReadOnly).
        inGrace: limits.inGrace === true,
        graceEndsAt: limits.graceEndsAt || null,
        graceDaysLeft: limits.graceDaysLeft ?? null,
        isReadOnly: planService.isReadOnly(limits),
        isLegacy: limits.isLegacy === true,
        // Only meaningful on a paid plan; a trial has no cycle.
        billingCycle: limits.isTrial || limits.isExpired ? null : billingCycle || 'month',
      },
      limits: {
        maxTeamMembers: limits.maxTeamMembers,
        includedTeamMembers: limits.includedTeamMembers ?? limits.maxTeamMembers,
        extraSeats: limits.extraSeats ?? 0,
        maxBookings: limits.maxBookings,
        maxBrochurePdfs: limits.maxBrochurePdfs ?? 5,
        maxPdfDownloads: limits.maxPdfDownloads ?? 0,
        canUseAi: limits.canUseAi,
        aiActionsPerMonth: limits.aiActionsPerMonth ?? 0,
        canDownloadInvoice: limits.canDownloadInvoice,
        canSendWhatsapp: limits.canSendWhatsapp,
        canConnectGmail: limits.canConnectGmail,
        canViewAuditLogs: limits.canViewAuditLogs,
        canExportReports: limits.canExportReports,
      },
      usage: {
        teamMembers: seatsUsed,
        bookings: bookingsUsed,
        brochurePdfs: brochurePdfsUsed,
        pdfDownloads: pdfUsage.used,
        pdfDownloadsResetOn: pdfUsage.resetsOn,
        // This month's AI credits used, for the meter on the plan page and the
        // AI buttons, plus the prepaid AI Wallet balance spent after them.
        aiActions: aiUsage.used,
        aiActionsResetOn: aiUsage.resetsOn,
        aiWalletCredits: aiUsage.walletCredits,
        aiAlert: aiUsage.alert,
      },
      // The switches over AI that runs on its own (Settings > AI Control).
      aiControl,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
