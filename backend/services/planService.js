const { query } = require('../config/db');
const env = require('../config/env');
const planRepository = require('../repositories/planRepository');
const { findPlan, GRACE_DAYS } = require('../config/planCatalog');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The trial is the Growth plan (every feature, 10 logins) with a small AI
 * allowance: a trial is for trying, and AI is the one per-use cost.
 */
const TRIAL_AI_ACTIONS = 300;
const TRIAL_MAX_TEAM_MEMBERS = 10;

const BROCHURE_PDF_LIMITS = {
  FREE: 5,
  TRIAL: 10,
  SOLO: 20,
  STARTER: 50,
  PRO: 100,
  GROWTH: 100,
  ENTERPRISE: 500,
};

const PDF_DOWNLOAD_LIMITS = {
  FREE: 0,
  TRIAL: 10,
  SOLO: 50,
  STARTER: 100,
  PRO: 200,
  GROWTH: 200,
  ENTERPRISE: 1000,
};

function getMaxBrochurePdfsForPlan(planId) {
  const key = String(planId || 'FREE').toUpperCase().trim();
  if (key === 'SUSPENDED' || key === 'PAUSED' || key === 'EXPIRED') return 0;
  if (BROCHURE_PDF_LIMITS[key] !== undefined) return BROCHURE_PDF_LIMITS[key];
  if (key.startsWith('SOLO')) return BROCHURE_PDF_LIMITS.SOLO;
  if (key.startsWith('FREE')) return BROCHURE_PDF_LIMITS.FREE;
  return 100;
}

function getMaxPdfDownloadsForPlan(planId) {
  const key = String(planId || 'FREE').toUpperCase().trim();
  if (key === 'SUSPENDED' || key === 'PAUSED' || key === 'EXPIRED') return 0;
  if (PDF_DOWNLOAD_LIMITS[key] !== undefined) return PDF_DOWNLOAD_LIMITS[key];
  if (key.startsWith('SOLO')) return PDF_DOWNLOAD_LIMITS.SOLO;
  if (key.startsWith('FREE')) return PDF_DOWNLOAD_LIMITS.FREE;
  return 200;
}

/**
 * The days right after a plan or trial ends: everything the plan had, minus
 * AI. `lapsedPlanId` is set as for an expired plan, so renewal and switching
 * to any other plan are offered the same way.
 */
function withGrace(limits, { endedAt, lapsedPlanId = null }) {
  const graceEndsAt = new Date(new Date(endedAt).getTime() + GRACE_DAYS * DAY_MS);
  return {
    ...limits,
    canUseAi: false,
    aiActionsPerMonth: 0,
    inGrace: true,
    graceEndsAt: graceEndsAt.toISOString(),
    graceDaysLeft: Math.max(1, Math.ceil((graceEndsAt.getTime() - Date.now()) / DAY_MS)),
    lapsedPlanId,
    expiresAt: new Date(endedAt).toISOString(),
  };
}

/** The paid time is over, whether or not the grace days are still running. */
function hasPlanEnded(limits) {
  return limits?.isExpired === true || limits?.inGrace === true;
}

/**
 * View-only: the plan ended and so did the grace days. Suspended and paused
 * accounts have their own handling and are not included.
 */
function isReadOnly(limits) {
  return limits?.isExpired === true && !limits.isSuspended && !limits.isPaused;
}

async function getTenantPlanLimits(tenantId) {
  // 1. Fetch tenant created_at, plan_id, and lifecycle flags
  const { rows } = await query(
    'SELECT plan_id, created_at, is_suspended, is_paused, trial_extended_days, plan_expires_at, extra_seats FROM tenants WHERE id = $1',
    [tenantId]
  );
  const tenant = rows[0];

  // If agency account is suspended by Super Admin -> Full lockout!
  if (tenant?.is_suspended) {
    return {
      id: 'SUSPENDED',
      name: 'Account Suspended',
      maxBookings: 0,
      maxTeamMembers: 0,
      maxBrochurePdfs: 0,
      maxPdfDownloads: 0,
      canDownloadInvoice: false,
      canSendWhatsapp: false,
      canConnectGmail: false,
      canViewAuditLogs: false,
      canExportReports: false,
      canUseAi: false,
      aiActionsPerMonth: 0,
      isTrial: false,
      isExpired: true,
      isSuspended: true,
    };
  }

  // If subscription is paused by Super Admin -> Temporary freeze!
  if (tenant?.is_paused) {
    return {
      id: 'PAUSED',
      name: 'Subscription Paused',
      maxBookings: 0,
      maxTeamMembers: 0,
      maxBrochurePdfs: 0,
      maxPdfDownloads: 0,
      canDownloadInvoice: false,
      canSendWhatsapp: false,
      canConnectGmail: false,
      canViewAuditLogs: false,
      canExportReports: false,
      canUseAi: false,
      aiActionsPerMonth: 0,
      isTrial: false,
      isExpired: true,
      isPaused: true,
    };
  }

  // Determine trial / plan expiration time:
  // If an explicit plan_expires_at is set (by Super Admin or billing), respect it!
  // Otherwise calculate from created_at + (defaultTrialDays + trial_extended_days).
  let trialEndTime;
  if (tenant?.plan_expires_at) {
    trialEndTime = new Date(tenant.plan_expires_at).getTime();
  } else {
    const totalTrialDays = Number(env.defaultTrialDays || 14) + (Number(tenant?.trial_extended_days) || 0);
    const createdTime = tenant?.created_at ? new Date(tenant.created_at).getTime() : Date.now();
    trialEndTime = createdTime + (totalTrialDays * 24 * 60 * 60 * 1000);
  }

  const isWithinTrial = Date.now() < trialEndTime;
  const isTrialGrace = !isWithinTrial && Date.now() < trialEndTime + GRACE_DAYS * DAY_MS;
  const trialDaysLeft = Math.max(0, Math.ceil((trialEndTime - Date.now()) / (24 * 60 * 60 * 1000)));

  // Within the free trial -> the Growth plan's features.
  if ((isWithinTrial || isTrialGrace) && (!tenant?.plan_id || tenant.plan_id === 'FREE' || tenant.plan_id === 'TRIAL')) {
    const trial = {
      id: 'TRIAL',
      name: isTrialGrace ? 'Trial Ended' : `Growth Trial (${trialDaysLeft}d left)`,
      maxBookings: -1,
      maxTeamMembers: TRIAL_MAX_TEAM_MEMBERS,
      maxBrochurePdfs: getMaxBrochurePdfsForPlan('TRIAL'),
      maxPdfDownloads: getMaxPdfDownloadsForPlan('TRIAL'),
      canDownloadInvoice: true,
      canSendWhatsapp: true,
      canConnectGmail: true,
      canViewAuditLogs: true,
      canExportReports: true,
      canUseAi: true,
      aiActionsPerMonth: TRIAL_AI_ACTIONS,
      isTrial: true,
      isExpired: false,
      trialDaysLeft,
      expiresAt: tenant?.plan_expires_at || new Date(trialEndTime).toISOString(),
    };
    return isTrialGrace ? withGrace(trial, { endedAt: trialEndTime }) : trial;
  }

  // If trial has expired and tenant has not subscribed to any paid plan -> Lockout!
  if (!isWithinTrial && (!tenant?.plan_id || tenant.plan_id === 'FREE' || tenant.plan_id === 'TRIAL')) {
    return {
      id: 'EXPIRED',
      name: 'Trial Expired',
      maxBookings: 0,
      maxTeamMembers: 0,
      maxBrochurePdfs: 0,
      maxPdfDownloads: 0,
      canDownloadInvoice: false,
      canSendWhatsapp: false,
      canConnectGmail: false,
      canViewAuditLogs: false,
      canExportReports: false,
      canUseAi: false,
      aiActionsPerMonth: 0,
      isTrial: false,
      isExpired: true,
      expiresAt: tenant?.plan_expires_at || new Date(trialEndTime).toISOString(),
    };
  }

  const plan = await planRepository.getTenantPlan(tenantId);

  // A paid plan whose month (and grace days) has run out is locked exactly
  // like a lapsed trial. Until plan_expires_at existed there was nothing to check here: one
  // payment bought the plan for good.
  if (!plan || (plan.plan_has_expired && !plan.plan_in_grace)) {
    return {
      id: 'EXPIRED',
      name: plan ? 'Subscription Expired' : 'Trial Expired',
      maxBookings: 0,
      maxTeamMembers: 0,
      maxBrochurePdfs: 0,
      maxPdfDownloads: 0,
      canDownloadInvoice: false,
      canSendWhatsapp: false,
      canConnectGmail: false,
      canViewAuditLogs: false,
      canExportReports: false,
      canUseAi: false,
      aiActionsPerMonth: 0,
      isTrial: false,
      isExpired: true,
      // Which plan lapsed, so the paywall can offer to renew that one rather
      // than making them pick again from scratch.
      lapsedPlanId: plan?.id || null,
      expiresAt: plan?.plan_expires_at || null,
    };
  }

  // Seats bought on top of the plan (set by support) add to its included
  // logins. -1 (unlimited) stays unlimited.
  const extraSeats = Math.max(0, Number(tenant?.extra_seats) || 0);
  const includedSeats = Number(plan.max_team_members);
  const catalogEntry = findPlan(plan.id);

  const limits = {
    id: plan.id,
    name: catalogEntry?.name || plan.name,
    isLegacy: catalogEntry?.legacy === true,
    maxBookings: plan.max_bookings,
    maxTeamMembers: includedSeats < 0 ? -1 : includedSeats + extraSeats,
    includedTeamMembers: includedSeats,
    extraSeats,
    maxBrochurePdfs: getMaxBrochurePdfsForPlan(plan.id),
    maxPdfDownloads: getMaxPdfDownloadsForPlan(plan.id),
    canDownloadInvoice: plan.can_download_invoice,
    canSendWhatsapp: plan.can_send_whatsapp,
    canConnectGmail: plan.can_connect_gmail,
    canViewAuditLogs: plan.can_view_audit_logs,
    canExportReports: plan.can_export_reports,
    canUseAi: plan.can_use_ai,
    aiActionsPerMonth: plan.can_use_ai ? Number(plan.ai_actions_per_month ?? 0) : 0,
    isTrial: false,
    isExpired: false,
    expiresAt: plan.plan_expires_at || null,
  };
  return plan.plan_in_grace
    ? withGrace(limits, { endedAt: plan.plan_expires_at, lapsedPlanId: plan.id })
    : limits;
}

async function checkFeatureAccess(tenantId, featureKey) {
  const limits = await getTenantPlanLimits(tenantId);
  return !!limits[featureKey];
}

async function checkUsageLimit(tenantId, resource) {
  const limits = await getTenantPlanLimits(tenantId);
  
  if (resource === 'bookings') {
    const limit = limits.maxBookings;
    if (limit === -1) return true; // unlimited
    
    // Count active bookings (excluding deleted ones)
    const count = await planRepository.countActiveBookings(tenantId);
    return count < limit;
  }
  
  if (resource === 'teamMembers') {
    const limit = limits.maxTeamMembers;
    if (limit === -1) return true; // unlimited
    
    // Count total users for this tenant (excluding admins, or just team members)
    // Typically, the admin themselves count, or just extra team members.
    // Let's count users where role = 'TEAM_MEMBER'
    const count = await planRepository.countTeamMembers(tenantId);
    return count < limit;
  }

  if (resource === 'brochurePdfs') {
    const limit = limits.maxBrochurePdfs;
    if (limit === -1) return true;
    const count = await planRepository.countBrochurePdfs(tenantId);
    return count < limit;
  }
  
  return true;
}

module.exports = {
  TRIAL_AI_ACTIONS,
  TRIAL_MAX_TEAM_MEMBERS,
  getMaxBrochurePdfsForPlan,
  getMaxPdfDownloadsForPlan,
  getTenantPlanLimits,
  hasPlanEnded,
  isReadOnly,
  checkFeatureAccess,
  checkUsageLimit,
};
