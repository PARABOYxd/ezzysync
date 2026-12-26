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
  STARTER: 199900,
  GROWTH: 449900,
};

/** Annual prices: 10 months' price for 12 months ("2 months free"). */
export const PLAN_ANNUAL_PRICES_PAISE = {
  STARTER: 1999000,
  GROWTH: 3999000,
};

/** Paise -> "₹4,499", matching how the app formats the same number. */
export function formatPaise(paise) {
  return inr.format(Math.round(paise / 100));
}

/** Bare rupee integers, for JSON-LD `price` fields which must not carry symbols. */
export const PLAN_PRICE_RUPEES = {
  STARTER: String(PLAN_PRICES_PAISE.STARTER / 100),
  GROWTH: String(PLAN_PRICES_PAISE.GROWTH / 100),
};

/** Display strings for prose and pricing cards. */
export const PLAN_PRICE_LABEL = {
  STARTER: formatPaise(PLAN_PRICES_PAISE.STARTER),
  GROWTH: formatPaise(PLAN_PRICES_PAISE.GROWTH),
};

export const PLAN_ANNUAL_PRICE_LABEL = {
  STARTER: formatPaise(PLAN_ANNUAL_PRICES_PAISE.STARTER),
  GROWTH: formatPaise(PLAN_ANNUAL_PRICES_PAISE.GROWTH),
};

/** "₹1,999/month" style strings, the form most of the copy uses. */
export const PLAN_PRICE_MONTHLY = {
  STARTER: `${PLAN_PRICE_LABEL.STARTER}/month`,
  GROWTH: `${PLAN_PRICE_LABEL.GROWTH}/month`,
};

/** Seats included per plan and the add-on seat price. */
export const PLAN_SEATS = {
  STARTER: { included: 3, max: 5, extraLabel: "₹499 / user / month" },
  GROWTH: { included: 10, max: null, extraLabel: "₹399 / user / month" },
};

/** Monthly AI Credits included per plan. */
export const PLAN_AI_CREDITS = {
  STARTER: 2000,
  GROWTH: 8000,
};

/**
 * AI Credits in terms a travel agent can picture: one customer chat is about
 * 10 AI replies, and filling the lead form from those messages is included.
 */
export const CREDITS_PER_CHAT = 10;
export const PLAN_AI_CHATS = {
  STARTER: PLAN_AI_CREDITS.STARTER / CREDITS_PER_CHAT,
  GROWTH: PLAN_AI_CREDITS.GROWTH / CREDITS_PER_CHAT,
};
export const AI_CHAT_NOTE = `1 customer chat ≈ ${CREDITS_PER_CHAT} AI replies, lead form filling included. You can switch Autopilot and lead auto-fill on or off anytime in Settings.`;

/**
 * Trial length. Mirrors DEFAULT_TRIAL_DAYS in backend/config/env.js and the
 * terms and refund policy. Every "free trial" mention reads this.
 */
export const TRIAL_DAYS = 14;
/** Days of normal use (without AI) after a plan or trial ends. Mirrors GRACE_DAYS in backend/config/planCatalog.js. */
export const GRACE_DAYS = 3;
export const TRIAL_AI_CREDITS = 300;
export const TRIAL_PLAN_NAME = "Growth";
export const TRIAL_LABEL = `${TRIAL_DAYS}-day free trial`;
/** The one reassurance line under trial CTAs. */
export const TRIAL_MICROCOPY = `${TRIAL_DAYS}-day free trial · ${TRIAL_AI_CREDITS} AI Credits included · No credit card required`;

/** Pay-as-you-go AI Credit top-up packs (wallet credits never expire). */
export const AI_WALLET_PACKS = [
  { id: "pack_500", credits: 500, price: "₹299", priceInPaise: 29900, perCredit: "₹0.60 / credit" },
  { id: "pack_1000", credits: 1000, price: "₹499", priceInPaise: 49900, perCredit: "₹0.50 / credit", popular: true },
  { id: "pack_2200", credits: 2200, price: "₹999", priceInPaise: 99900, perCredit: "₹0.45 / credit" },
];

/** What happens when a plan or trial ends. Enforced by backend/middleware/readOnlyAccess.js. */
export const PLAN_END_RULES = [
  { when: `First ${GRACE_DAYS} days`, what: "Your CRM keeps working as normal, with a daily reminder to renew. Only AI is paused." },
  { when: `After ${GRACE_DAYS} days`, what: "The account admin can still sign in, view everything and export data. Adding, editing and sending messages stop." },
  { when: "When you renew", what: "Everything opens again straight away. Your data and AI Wallet credits are kept, and new WhatsApp messages are still saved while your number stays connected." },
];

/** GST wording next to prices. Prices are shown before tax; 18% GST is added at checkout. */
export const PRICE_GST_NOTE = "+ 18% GST";

/** What each AI action costs in credits. Source: backend/services/aiUsageService.js. */
export const AI_CREDIT_COSTS = [
  { action: "AI reply, Autopilot reply or draft", credits: 1 },
  { action: "Lead auto-fill on its own", credits: 1 },
  { action: "PDF or ticket extraction", credits: 2 },
  { action: "AI day-wise itinerary", credits: 5 },
];

export const AI_ACTION_NOTE =
  "A reply, draft or lead auto-fill uses 1 credit (a reply and auto-fill on the same message use 1 in total, and auto-fill runs at most 3 times per customer), a PDF extraction 2, and a full AI itinerary 5. Monthly credits reset on the 1st; wallet top-ups never expire.";

/**
 * WhatsApp broadcast safety limits, the same on every plan. Mirrors
 * QR_DAILY_LIMIT / META_DAILY_LIMIT / MAX_RECIPIENTS in
 * backend/services/broadcastService.js (rolling 24h, 5-10s gap per message).
 */
export const BROADCAST_LIMITS = {
  qrPerDay: 200,
  cloudApiPerDay: 1000,
  perCampaign: 200,
};

export const BROADCAST_NOTE = `Broadcasts are capped at ${BROADCAST_LIMITS.qrPerDay} messages a day on WhatsApp QR and ${BROADCAST_LIMITS.cloudApiPerDay.toLocaleString("en-IN")} a day on the official Cloud API, sent with a 5–10 second gap between messages, so your number stays safe from WhatsApp bans.`;

/**
 * Every feature is available on every plan. Plans differ only in team size,
 * AI Credits and storage. Rendered under the plan cards.
 */
export const INCLUDED_FEATURES = [
  "Unlimited leads, customers and bookings",
  "Shared WhatsApp inbox (QR or Cloud API)",
  "WhatsApp AI Auto-Reply (Autopilot)",
  "AI day-wise itineraries & PDF extraction",
  "Branded quotes, GST invoices & vouchers",
  "Payments ledger with Razorpay links",
  `Bulk WhatsApp Broadcasts (${BROADCAST_LIMITS.qrPerDay}/day on QR, ${BROADCAST_LIMITS.cloudApiPerDay.toLocaleString("en-IN")}/day on Cloud API)`,
  "Group Tours, Hotels & Supplier Costing",
  "Meta Lead Ads, Google Sheets & Instagram sync",
  "Roles, lead pool & lead transfer",
  "Reports, exports & audit logs",
  "Follow-up reminders & team dashboard",
];

const n = (v) => v.toLocaleString("en-IN");

/** Plan cards: rendered by the pricing section and /pricing.md. */
export const PLANS = [
  {
    id: "STARTER",
    name: "Starter",
    blurb: "Every feature, for small agencies with a team of up to 3.",
    price: PLAN_PRICE_LABEL.STARTER,
    period: "/month",
    annual: `or ${PLAN_ANNUAL_PRICE_LABEL.STARTER}/year (2 months free)`,
    featuresIntro: "All features included, with:",
    features: [
      `3 team logins (extra ${PLAN_SEATS.STARTER.extraLabel}, up to ${PLAN_SEATS.STARTER.max})`,
      `${n(PLAN_AI_CREDITS.STARTER)} AI Credits / month (≈ ${n(PLAN_AI_CHATS.STARTER)} customer chats)`,
      "5 GB document storage",
    ],
    cta: "trial",
  },
  {
    id: "GROWTH",
    name: "Growth",
    blurb: "Every feature, with room for a bigger team and heavy AI use.",
    price: PLAN_PRICE_LABEL.GROWTH,
    period: "/month",
    annual: `or ${PLAN_ANNUAL_PRICE_LABEL.GROWTH}/year (2 months free)`,
    featuresIntro: "All features included, with:",
    features: [
      `10 team logins (extra ${PLAN_SEATS.GROWTH.extraLabel})`,
      `${n(PLAN_AI_CREDITS.GROWTH)} AI Credits / month (≈ ${n(PLAN_AI_CHATS.GROWTH)} customer chats)`,
      "25 GB document storage",
      "Priority WhatsApp support",
    ],
    cta: "trial",
    featured: true,
  },
  {
    id: "ENTERPRISE",
    name: "Enterprise",
    blurb: "For DMCs, high-volume operators and multi-branch agencies.",
    price: "Custom",
    period: "billed annually",
    featuresIntro: "All features included, with:",
    features: [
      "Unlimited logins and custom roles",
      "Multiple branches",
      "Custom AI Credit limits",
      "Help moving your Excel / CSV data",
      "Dedicated onboarding",
    ],
    cta: "contact",
  },
];
