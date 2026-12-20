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
export const TRIAL_AI_CREDITS = 100;
export const TRIAL_LABEL = `${TRIAL_DAYS}-day free trial`;
/** The one reassurance line under trial CTAs. */
export const TRIAL_MICROCOPY = `${TRIAL_DAYS}-day free trial · ${TRIAL_AI_CREDITS} AI Credits included · No credit card required`;

export const EXTRA_SEAT_PRICE_LABEL = "₹399 / user / month";

/** Pay-as-you-go AI Credit top-up packs (wallet credits never expire). */
export const AI_WALLET_PACKS = [
  { id: "pack_500", credits: 500, price: "₹299", priceInPaise: 29900, perCredit: "₹0.60 / credit" },
  { id: "pack_1000", credits: 1000, price: "₹499", priceInPaise: 49900, perCredit: "₹0.50 / credit", popular: true },
  { id: "pack_2500", credits: 2500, price: "₹999", priceInPaise: 99900, perCredit: "₹0.40 / credit" },
];

/**
 * GST wording next to prices. Razorpay is charged exactly the plan price
 * (backend/services/paymentService.js reads priceInPaise and adds nothing),
 * so the price on the card is what the customer pays: "incl. GST". If tax is
 * ever added on top at checkout, change this to "+18% GST" in one place.
 */
export const PRICE_GST_NOTE = "incl. GST";

/**
 * What one "AI Credit" is. Source: backend/services/aiUsageService.js.
 */
export const AI_ACTION_NOTE =
  "1 AI Credit = 1 AI reply, itinerary draft, PDF extraction, or lead auto-fill. Monthly credits reset on the 1st of each month; wallet top-up credits never expire.";

/** Plan cards: rendered by the pricing section and /pricing.md. */
export const PLANS = [
  {
    name: "Solo Agent",
    blurb: "Core travel CRM for one independent travel consultant.",
    price: PLAN_PRICE_LABEL.SOLO,
    period: "/month",
    features: [
      "1 login (just you)",
      "Unlimited leads and bookings",
      "WhatsApp Live Chat (1-on-1)",
      "Day-wise itineraries, quotations and invoices",
      "500 AI Credits / month",
      "Razorpay payments matched to bookings",
    ],
    cta: "trial",
  },
  {
    name: "Agency Growth",
    blurb: "Full AI automation & team inbox for growing agencies.",
    price: PLAN_PRICE_LABEL.PRO,
    period: "/month",
    features: [
      "Up to 5 team logins (₹399/user/mo extra)",
      "2,000 AI Credits / month",
      "WhatsApp AI Auto-Reply (Autopilot)",
      "Bulk WhatsApp Broadcasts",
      "Group Tours & Supplier Costing",
      "Meta Lead Ads & Google Sheets Auto-Sync",
      "Branded PDFs, GST quotes & invoices",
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
