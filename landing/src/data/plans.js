/**
 * Plan pricing for the marketing site.
 *
 * The real source of truth is `backend/config/planCatalog.js` - that is what
 * Razorpay charges and what the app renders. The landing site is a separate
 * deployment and is statically generated for SEO, so it cannot import backend
 * code and should not depend on the API being reachable at build time. It
 * keeps this one mirror instead.
 *
 * One mirror, not eight: before this file, the same numbers were typed into
 * the pricing section, the JSON-LD on two pages, the terms page, the refund
 * policy, the blog index and a blog post. Running
 * `node scripts/check-plan-prices.mjs` from the repo root compares this file
 * against the backend catalog and exits non-zero if they have drifted, so
 * changing a price stays a two-file job that cannot be half-done.
 */

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const PLAN_PRICES_PAISE = {
  SOLO: 99900,
  PRO: 249900,
};

/** Paise -> "₹2,499", matching how the app formats the same number. */
export function formatPaise(paise) {
  return inr.format(Math.round(paise / 100));
}

/** Bare rupee integers, for JSON-LD `price` fields which must not carry symbols. */
export const PLAN_PRICE_RUPEES = {
  SOLO: String(PLAN_PRICES_PAISE.SOLO / 100),
  PRO: String(PLAN_PRICES_PAISE.PRO / 100),
};

/** Display strings for prose and pricing cards. */
export const PLAN_PRICE_LABEL = {
  SOLO: formatPaise(PLAN_PRICES_PAISE.SOLO),
  PRO: formatPaise(PLAN_PRICES_PAISE.PRO),
};

/** "₹999/month" style strings, the form most of the copy uses. */
export const PLAN_PRICE_MONTHLY = {
  SOLO: `${PLAN_PRICE_LABEL.SOLO}/month`,
  PRO: `${PLAN_PRICE_LABEL.PRO}/month`,
};

/**
 * Trial length. Mirrors DEFAULT_TRIAL_DAYS in backend/config/env.js (default
 * 30) and the terms and refund policy. Every "free trial" mention reads this.
 */
export const TRIAL_DAYS = 30;
export const TRIAL_LABEL = `${TRIAL_DAYS}-day free trial`;
/** The one reassurance line under trial CTAs. */
export const TRIAL_MICROCOPY = `${TRIAL_DAYS}-day free trial · No credit card required · Cancel anytime`;

/**
 * GST wording next to prices. Razorpay is charged exactly the plan price
 * (backend/services/paymentService.js reads priceInPaise and adds nothing),
 * so the price on the card is what the customer pays: "incl. GST". If tax is
 * ever added on top at checkout, change this to "+18% GST" in one place.
 */
export const PRICE_GST_NOTE = "incl. GST";

/**
 * What one "AI action" is. Source: backend/services/aiUsageService.js.
 */
export const AI_ACTION_NOTE =
  "One AI action is one AI-generated reply, draft, itinerary, PDF extraction or lead auto-fill. The allowance resets on the 1st of each month.";

/** Plan cards: rendered by the pricing section and /pricing.md. */
export const PLANS = [
  {
    name: "Solo Agent",
    blurb: "Every feature, for one travel consultant.",
    price: PLAN_PRICE_LABEL.SOLO,
    period: "/month",
    // Everything Agency Growth has; the only difference is the team.
    features: [
      "1 login (just you)",
      "Unlimited leads and bookings",
      "Your own number on the official WhatsApp Cloud API",
      "Day-wise itineraries, quotations and invoices",
      "500 AI actions a month",
      "Razorpay payments matched to bookings",
    ],
    cta: "trial",
  },
  {
    name: "Agency Growth",
    blurb: "For agencies with a sales team.",
    price: PLAN_PRICE_LABEL.PRO,
    period: "/month",
    features: [
      "Up to 5 team logins",
      "Unlimited leads and bookings",
      "Your own number on the official WhatsApp Cloud API",
      "Team inbox on one shared number",
      "2,000 AI actions a month",
      "Razorpay payments matched to bookings",
      "Your letterhead on quotes and PDFs",
    ],
    cta: "trial",
    featured: true,
  },
  {
    name: "Enterprise & DMCs",
    blurb: "For high-volume operators and multi-branch agencies.",
    price: "Custom",
    period: "billed annually",
    features: [
      "Unlimited logins and roles",
      "Multiple branches",
      "Custom WhatsApp workflows",
      "Help moving your Excel / CSV data",
      "Dedicated onboarding",
    ],
    cta: "contact",
  },
];
