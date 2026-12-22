// Kept in step with backend/config/planCatalog.js and AdminBE/routes.js.
// Every app reads the same tenants table, so they must agree on plan ids.

export const TRIAL_DAYS = 14;

export const PAID_PLAN_IDS = ['STARTER', 'GROWTH', 'SOLO', 'PRO', 'PRO_ACTIVE', 'ENTERPRISE'];

export const PLAN_LABELS = {
  STARTER: 'Starter',
  GROWTH: 'Growth',
  ENTERPRISE: 'Enterprise',
  SOLO: 'Solo (legacy)',
  PRO: 'Agency Growth (legacy)',
  PRO_ACTIVE: 'Pro Active (legacy)',
};

/** Options for "assign a plan" selects. `trialValue` is TRIAL or FREE per form. */
export const planOptions = (trialValue = 'TRIAL') => [
  { value: trialValue, label: 'Free Trial (Default)' },
  { value: 'STARTER', label: 'Starter (3 logins)' },
  { value: 'GROWTH', label: 'Growth (10 logins)' },
  { value: 'ENTERPRISE', label: 'Enterprise' },
  { value: 'SOLO', label: 'Solo (legacy)' },
  { value: 'PRO', label: 'Agency Growth (legacy)' },
];

export const isPaidPlan = (planId) => PAID_PLAN_IDS.includes(planId);

export const planLabel = (planId) => PLAN_LABELS[planId] || planId || 'Free Trial';

export const formatPaise = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
