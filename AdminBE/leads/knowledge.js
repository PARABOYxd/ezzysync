/**
 * What the AI may say about EzzySync. Copied from landing/src/data/plans.js and
 * landingData.js; the numbers are checked against backend/config/planCatalog.js
 * by tests/leads.test.js, so a price change cannot be forgotten here.
 */
const PLANS = [
  { name: 'Starter', month: 1999, year: 19990, logins: 3, maxLogins: 5, extraLogin: 499, credits: 2000, storageGb: 5 },
  { name: 'Growth', month: 4499, year: 39990, logins: 10, maxLogins: null, extraLogin: 399, credits: 8000, storageGb: 25 },
];
const CREDIT_PACKS = [[500, 299], [1000, 499], [2200, 999]];
const GST_PERCENT = 18;
const TRIAL = { days: 14, credits: 300 };
const GRACE_DAYS = 3;

const inr = (n) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const withGst = (n) => Math.round(n * (100 + GST_PERCENT)) / 100;

const FACTS = [
  'EzzySync is a travel CRM for Indian travel agencies and tour operators. Website: https://ezzysync.com',
  'It keeps WhatsApp and Instagram enquiries in one pipeline, builds day-wise itineraries and GST quotes (PDF or mobile link), and tracks every payment and voucher.',
  ...PLANS.map((p) =>
    `${p.name} plan: ${inr(p.month)} a month or ${inr(p.year)} a year (cheaper than paying monthly), plus ${GST_PERCENT}% GST. ` +
    `With GST that is ${inr(withGst(p.month))} a month or ${inr(withGst(p.year))} a year. ` +
    `${p.logins} team logins, extra login ${inr(p.extraLogin)} per user a month${p.maxLogins ? ` (up to ${p.maxLogins} in total)` : ''}, ` +
    `${p.credits.toLocaleString('en-IN')} AI Credits a month (about ${p.credits / 10} customer chats), ${p.storageGb} GB storage.`),
  'Enterprise plan: custom price, for many branches or very large teams. Unlimited logins. A person from the team gives the price.',
  'Every feature is on every plan. Plans differ only in logins, AI Credits and storage.',
  'Features: WhatsApp team inbox, WhatsApp AI Autopilot replies, bulk WhatsApp broadcasts, day-wise itineraries and quotes, GST invoices, bookings, payments with Razorpay links, group tours, hotels and supplier costing, Meta Lead Ads, Google Sheets and Instagram sync, lead pool and transfer, follow-up reminders, team roles, reports and CSV export.',
  `Free trial: ${TRIAL.days} days with full Growth access and ${TRIAL.credits} AI Credits. No card needed and nothing is charged automatically.`,
  `When a trial or plan ends: for ${GRACE_DAYS} days everything except AI keeps working. After that the admin can still view and export data. Nothing is deleted.`,
  'Plans do not renew automatically and there is no lock-in.',
  `Extra AI Credits that never expire: ${CREDIT_PACKS.map(([credits, price]) => `${credits.toLocaleString('en-IN')} for ${inr(price)}`).join(', ')}, plus GST.`,
  'Leads can be imported from Excel or CSV. Setup takes a few minutes, and the first quote can go out the same day.',
  'WhatsApp can be connected by QR code or through Meta\'s official WhatsApp Cloud API. EzzySync adds no charge to Meta\'s message rates.',
  'To start: fill the free trial or walkthrough form on https://ezzysync.com. The team checks the details and opens the account.',
];

/** Every rupee amount the AI may write. The small ones only next to what they are the price of. */
const planPrices = new Set(PLANS.flatMap((p) => [p.month, p.year, withGst(p.month), withGst(p.year)]));
const packPrices = new Set(CREDIT_PACKS.flatMap(([, price]) => [price, withGst(price)]));
const loginPrices = new Set(PLANS.map((p) => p.extraLogin));

function isOurPrice(amount, reply) {
  return planPrices.has(amount)
    || (packPrices.has(amount) && /credit/i.test(reply))
    || (loginPrices.has(amount) && /login|user|seat|member/i.test(reply));
}

module.exports = { PLANS, CREDIT_PACKS, GST_PERCENT, TRIAL, GRACE_DAYS, FACTS, isOurPrice };
