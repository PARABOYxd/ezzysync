import {
  AI_WALLET_PACKS,
  EXTRA_SEAT_PRICE_LABEL,
  PLAN_PRICE_MONTHLY,
  TRIAL_AI_CREDITS,
  TRIAL_DAYS,
} from "./plans";

// Answers: plain, at most two sentences, and only what the product does today.
export const faqData = [
  {
    q: "What is EzzySync?",
    a: "EzzySync is a travel CRM for Indian travel agencies and tour operators. It keeps WhatsApp and Instagram inquiries in one pipeline, builds day-wise itineraries and GST quotes, and tracks every payment and voucher.",
    category: "general",
  },
  {
    q: "Can I import my existing Excel leads?",
    a: "Yes. Upload your Excel or CSV file and the leads land in your pipeline, ready to assign.",
    category: "feature",
  },
  {
    q: "Can multiple team members use EzzySync?",
    a: `Yes. Solo Agent has 1 login, Agency Growth includes up to 5 logins (extra seats at ${EXTRA_SEAT_PRICE_LABEL}), and Enterprise has unlimited logins with roles.`,
    category: "feature",
  },
  {
    q: "Can I connect my WhatsApp Business number?",
    a: "Yes. Connect your own number through Meta's official WhatsApp Cloud API in Settings, and we add no markup to Meta's message rates.",
    category: "feature",
  },
  {
    q: "How does Meta WhatsApp integration work?",
    a: "EzzySync uses Meta's official WhatsApp Cloud API with your own credentials. Chats land in a shared team inbox on Agency Growth, and automatic alerts go out for events such as a new inquiry or a payment.",
    category: "feature",
  },
  {
    q: "Can I create quotations and itineraries?",
    a: "Yes. Build a day-wise itinerary with hotels, sightseeing and transfers, then share it as a PDF or mobile link with GST worked out on the quote.",
    category: "feature",
  },
  {
    q: "Can I track payments?",
    a: "Yes. Log every advance and instalment against the booking and see what is still due. Razorpay payments are matched to the booking automatically.",
    category: "feature",
  },
  {
    q: "Can I export my data?",
    a: "Yes. Your data is yours, and your bookings export to CSV whenever you want.",
    category: "feature",
  },
  {
    q: "How does the trial work?",
    a: `You get ${TRIAL_DAYS} days of full Agency Growth access with ${TRIAL_AI_CREDITS} AI Credits included, and no card required. When it ends, pick Solo Agent or Agency Growth to continue; nothing is charged automatically.`,
    category: "pricing",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. There is no lock-in and plans don't auto-renew, so you simply stop paying; to move to a smaller plan, email support and we switch you at the end of your paid month.",
    category: "pricing",
  },
  {
    q: "What is an AI Credit & what happens when monthly credits finish?",
    a: `One AI Credit equals one AI reply, itinerary draft, PDF extraction, or lead auto-fill. Your core CRM never stops if monthly credits run out—you can top up your AI Wallet anytime (${AI_WALLET_PACKS.map((p) => `${p.price} for ${p.credits.toLocaleString("en-IN")}`).join(", ")} credits), and wallet credits never expire.`,
    category: "pricing",
  },
  {
    q: "What is the difference between Solo Agent and Agency Growth?",
    a: `Solo Agent (${PLAN_PRICE_MONTHLY.SOLO}) gives 1 consultant core CRM, 1-on-1 WhatsApp Live Chat, quotes/invoices, and 500 AI Credits/month. Agency Growth (${PLAN_PRICE_MONTHLY.PRO}) unlocks 5 team logins, 2,000 AI Credits/month, WhatsApp AI Autopilot, Bulk Broadcasts, Group Tours & Supplier Costing, and Meta/Google Sheets auto-sync.`,
    category: "pricing",
  },
  {
    q: "How long does setup take?",
    a: "A few minutes: import your leads, add your team and send your first quote the same day. Connecting your own WhatsApp Cloud API number takes a short extra setup in Meta's developer portal.",
    category: "general",
  },
];

export const comparisonRows = [
  {
    feature: "Lead tracking",
    spreadsheet: "Manual rows, easy to lose or overwrite",
    genericCrm: "Generic deal stages, no travel context",
    ezzysync: "Purpose-built pipeline: Confirmed, Completed, Cancelled, Refunded",
  },
  {
    feature: "Itinerary building",
    spreadsheet: "Retyped from scratch for every client",
    genericCrm: "Not supported, needs a separate document",
    ezzysync: "Day-wise builder with hotels, flights, sightseeing",
  },
  {
    feature: "Invoicing",
    spreadsheet: "Manual Word/Excel templates",
    genericCrm: "Usually requires a third-party billing add-on",
    ezzysync: "One-click auto-generated PDF invoices",
  },
  {
    feature: "Client updates",
    spreadsheet: "Copy-pasted manually into chat apps",
    genericCrm: "Generic email sequences, not WhatsApp-native",
    ezzysync: "Automated WhatsApp Cloud API alerts",
  },
  {
    feature: "Multi-agency data isolation",
    spreadsheet: "Shared files, no access control",
    genericCrm: "Depends on plan/configuration",
    ezzysync: "Strict multi-tenant isolation by default",
  },
];
