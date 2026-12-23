/**
 * The one place a plan's price, name and feature list is written down.
 *
 * Everything else derives from here: Razorpay charges `priceInPaise`, and the
 * app's plan modal and trial-expired paywall render `priceLabel` and
 * `features` straight off `GET /api/plans/catalog`. Before this file existed
 * the same numbers were typed out in eight places, and they had already
 * drifted - the AI Tools page offered an upgrade labelled "₹999" while the
 * order it created charged ₹2,499, because it never passed a planId and the
 * backend defaulted to PRO.
 *
 * Changing a price means changing it here, once. The only copies left outside
 * this file are the marketing and legal pages on the landing site, which are
 * static prose and take no payments.
 */

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/**
 * Paise -> "₹2,499". Whole rupees only: every plan is priced in round rupees,
 * and a trailing ".00" in a pricing card reads like a mistake.
 */
function formatPaise(paise) {
  return inr.format(Math.round(paise / 100));
}

/**
 * Prices are before GST. Razorpay is charged price + 18% GST (see withGst),
 * and every price label says "+ GST" so the card and the checkout agree.
 */
const GST_RATE = 0.18;

/**
 * Days after a plan or trial ends during which everything except AI keeps
 * working. After that the account is view-only until it is renewed.
 */
const GRACE_DAYS = 3;

/** Paise -> { base, gst, total }, GST rounded to the nearest paisa. */
function withGst(basePaise) {
  const base = Math.round(Number(basePaise));
  const gst = Math.round(base * GST_RATE);
  return { base, gst, total: base + gst };
}

const ALL_FEATURES_NOTE = { label: 'Every feature included', included: true };

const PLANS = [
  {
    id: 'STARTER',
    name: 'Starter',
    // Ordering, not just labelling: a paid plan is never silently replaced by
    // one that ranks lower. See getPlanRank below.
    rank: 2,
    tagline: 'Every feature, for small agencies with a team of up to 3.',
    priceInPaise: 199900,
    annualPriceInPaise: 1999000,
    period: 'month',
    seats: 3,
    maxSeats: 5,
    extraSeatLabel: '₹499 / user / month',
    aiCreditsPerMonth: 2000,
    highlight: false,
    features: [
      ALL_FEATURES_NOTE,
      { label: '3 team logins (extra ₹499/user, up to 5)', included: true },
      { label: '2,000 AI Credits / month', included: true },
      { label: 'WhatsApp AI Autopilot & broadcasts', included: true },
      { label: 'Group tours, hotels & supplier costing', included: true },
      { label: '5 GB document storage', included: true },
    ],
  },
  {
    id: 'GROWTH',
    name: 'Growth',
    rank: 4,
    tagline: 'Every feature, with room for a bigger team and heavy AI use.',
    priceInPaise: 449900,
    annualPriceInPaise: 3999000,
    period: 'month',
    seats: 10,
    maxSeats: null,
    extraSeatLabel: '₹399 / user / month',
    aiCreditsPerMonth: 8000,
    highlight: true,
    badge: 'Most Popular',
    features: [
      ALL_FEATURES_NOTE,
      { label: '10 team logins (extra ₹399/user)', included: true },
      { label: '8,000 AI Credits / month (4× Starter)', included: true },
      { label: 'WhatsApp AI Autopilot & broadcasts', included: true },
      { label: 'Group tours, hotels & supplier costing', included: true },
      { label: '25 GB storage · priority WhatsApp support', included: true },
    ],
  },
  {
    // Legacy plans: no longer sold, but a tenant already on one keeps renewing
    // it at the price they signed up for (see canBuyPlan). Their limits live
    // in the plans table exactly as before.
    id: 'SOLO',
    name: 'Solo Agent',
    rank: 1,
    legacy: true,
    tagline: 'Legacy plan: core travel CRM for one consultant.',
    priceInPaise: 99900,
    annualPriceInPaise: null,
    period: 'month',
    seats: 1,
    aiCreditsPerMonth: 500,
    highlight: false,
    features: [
      { label: '1 login', included: true },
      { label: '500 AI Credits / month', included: true },
    ],
  },
  {
    id: 'PRO',
    name: 'Agency Growth (legacy)',
    rank: 3,
    legacy: true,
    tagline: 'Legacy plan: up to 5 logins.',
    priceInPaise: 249900,
    annualPriceInPaise: null,
    period: 'month',
    seats: 5,
    aiCreditsPerMonth: 2000,
    highlight: false,
    features: [
      { label: 'Up to 5 logins', included: true },
      { label: '2,000 AI Credits / month', included: true },
    ],
  },
  {
    // Quoted per deal, so it has no price and no checkout - the card links to
    // sales instead. `priceInPaise: null` is what marks it unbuyable; nothing
    // downstream should special-case the id.
    id: 'ENTERPRISE',
    name: 'Enterprise',
    rank: 5,
    tagline: 'For DMCs, high-volume operators and multi-branch agencies.',
    priceInPaise: null,
    annualPriceInPaise: null,
    priceLabel: 'Custom',
    period: 'year',
    highlight: false,
    contactUrl:
      'https://wa.me/918104665986?text=Hi%2C%20I%20want%20to%20discuss%20EzzySync%20Enterprise%20Plan',
    features: [
      ALL_FEATURES_NOTE,
      { label: 'Unlimited logins & custom roles', included: true },
      { label: 'Multi-branch management', included: true },
      { label: 'Custom AI Credit limits', included: true },
      { label: 'Dedicated onboarding', included: true },
    ],
  },
];

/** Every plan id that is a paid subscription, legacy included (for admin/reporting queries). */
const PAID_PLAN_IDS = ['STARTER', 'GROWTH', 'SOLO', 'PRO', 'PRO_ACTIVE', 'ENTERPRISE'];

/** Plan ids a super admin may assign. */
// Ids a super admin may set. PRO_ACTIVE stays in PAID_PLAN_IDS only so an old
// row would still read as paid; it has no plans row, so it is not assignable.
const ASSIGNABLE_PLAN_IDS = ['FREE', 'STARTER', 'GROWTH', 'SOLO', 'PRO', 'ENTERPRISE'];

const BILLING_CYCLES = ['month', 'year'];

/**
 * Prepaid AI Credit packs for the AI Wallet. Ids and prices mirror
 * landing/src/data/plans.js (checked by scripts/check-plan-prices.mjs).
 */
const AI_WALLET_PACKS = [
  { id: 'pack_500', credits: 500, priceInPaise: 29900 },
  { id: 'pack_1000', credits: 1000, priceInPaise: 49900, popular: true },
  { id: 'pack_2200', credits: 2200, priceInPaise: 99900 },
];

/** AI fills in one customer's lead details at most this many times. */
const MAX_AUTOFILLS_PER_LEAD = 3;

/**
 * What each AI action costs in credits. Anything not listed costs 1.
 * Keys are the `feature` names passed to aiUsageService.tryConsume.
 */
const AI_CREDIT_COSTS = {
  autopilot_reply: 1,
  reply_draft: 1,
  whatsapp_reply: 1,
  lead_autofill: 1,
  ticket_parse: 2,
  itinerary_pdf: 2,
  pdf_extract: 2,
  itinerary_generate: 5,
};

function getAiCreditCost(feature) {
  const cost = AI_CREDIT_COSTS[feature];
  return Number.isInteger(cost) && cost > 0 ? cost : 1;
}

/**
 * The catalog as the frontend consumes it: every plan already carries the
 * exact strings to print, so no client has to know that prices are stored in
 * paise, how GST is added, or that Indian digit grouping is 2,499.
 */
function getPlanCatalog() {
  return PLANS.map((plan) => {
    const purchasable = plan.priceInPaise !== null;
    const monthly = purchasable ? withGst(plan.priceInPaise) : null;
    const annual = plan.annualPriceInPaise ? withGst(plan.annualPriceInPaise) : null;
    return {
      ...plan,
      legacy: plan.legacy === true,
      priceLabel: plan.priceLabel || (purchasable ? formatPaise(plan.priceInPaise) : 'Custom'),
      totalWithGstLabel: monthly ? formatPaise(monthly.total) : null,
      annualPriceLabel: annual ? formatPaise(plan.annualPriceInPaise) : null,
      annualTotalWithGstLabel: annual ? formatPaise(annual.total) : null,
      gstNote: purchasable ? '+ 18% GST' : null,
      purchasable,
    };
  });
}

/** Wallet packs as the frontend prints them. */
function getWalletPackCatalog() {
  return AI_WALLET_PACKS.map((pack) => {
    const { gst, total } = withGst(pack.priceInPaise);
    return {
      ...pack,
      popular: pack.popular === true,
      priceLabel: formatPaise(pack.priceInPaise),
      gstLabel: formatPaise(gst),
      totalWithGstLabel: formatPaise(total),
      perCreditLabel: `₹${(pack.priceInPaise / 100 / pack.credits).toFixed(2)} / credit`,
    };
  });
}

function findPlan(planId) {
  return PLANS.find((p) => p.id === planId) || null;
}

/**
 * The amount (before GST) for one billing cycle of a plan, or null when the
 * plan isn't sold online or isn't sold on that cycle (legacy plans are
 * monthly only).
 */
function getPlanPricePaise(planId, cycle = 'month') {
  const plan = findPlan(planId);
  if (!plan) return null;
  if (cycle === 'year') return plan.annualPriceInPaise ?? null;
  if (cycle === 'month') return plan.priceInPaise;
  return null;
}

/** Plan ids a new customer can check out with (legacy plans excluded). */
function getPurchasablePlanIds() {
  return PLANS.filter((p) => p.priceInPaise !== null && !p.legacy).map((p) => p.id);
}

function isLegacyPlan(planId) {
  return findPlan(planId)?.legacy === true;
}

/**
 * Whether a tenant may check out this plan. Legacy plans can only be renewed
 * by a tenant that is (or was, before lapsing) on that same plan.
 */
function canBuyPlan(planId, { currentPlanId = null, lapsedPlanId = null } = {}) {
  const plan = findPlan(planId);
  if (!plan || plan.priceInPaise === null) return false;
  if (!plan.legacy) return true;
  return currentPlanId === planId || lapsedPlanId === planId;
}

function getWalletPack(packId) {
  return AI_WALLET_PACKS.find((p) => p.id === packId) || null;
}

/**
 * How much plan a tenant has, as a comparable number.
 *
 * Used to stop a cheaper purchase from overwriting a better plan that is still
 * running. That is not hypothetical - it happened to this project's own
 * account: a SOLO payment replaced an active PRO plan, and nothing anywhere
 * questioned it, because upgrade and downgrade went through the identical
 * code path.
 *
 * Anything unrecognised ranks 0, below every real plan, so an unknown id can
 * never be treated as an upgrade.
 */
function getPlanRank(planId) {
  const plan = PLANS.find((p) => p.id === planId);
  return plan?.rank || 0;
}

module.exports = {
  getPlanCatalog,
  getWalletPackCatalog,
  getPlanPricePaise,
  getPurchasablePlanIds,
  getPlanRank,
  formatPaise,
  withGst,
  findPlan,
  isLegacyPlan,
  canBuyPlan,
  getWalletPack,
  getAiCreditCost,
  GST_RATE,
  GRACE_DAYS,
  MAX_AUTOFILLS_PER_LEAD,
  PAID_PLAN_IDS,
  ASSIGNABLE_PLAN_IDS,
  BILLING_CYCLES,
  AI_WALLET_PACKS,
  AI_CREDIT_COSTS,
};
