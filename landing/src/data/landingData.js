import {
  AI_WALLET_PACKS,
  BROADCAST_LIMITS,
  GRACE_DAYS,
  PLAN_AI_CHATS,
  PLAN_AI_CREDITS,
  PLAN_ANNUAL_PRICE_LABEL,
  PLAN_SEATS,
  PLAN_PRICE_MONTHLY,
  TRIAL_AI_CREDITS,
  TRIAL_DAYS,
} from "./plans";

const num = (v) => v.toLocaleString("en-IN");

// Answers: plain, at most two sentences, and only what the product does today.
export const faqData = [
  {
    q: "What is EzzySync?",
    a: "EzzySync is a travel CRM for Indian travel agencies and tour operators. It keeps WhatsApp and Instagram inquiries in one pipeline, builds day-wise itineraries and quotes, and tracks every payment and voucher.",
    category: "general",
  },
  {
    q: "Can I import my existing Excel leads?",
    a: "Yes. Upload your Excel or CSV file and the leads land in your pipeline, ready to assign.",
    category: "feature",
  },
  {
    q: "Can multiple team members use EzzySync?",
    a: `Yes. Starter includes 3 logins (extra seats ${PLAN_SEATS.STARTER.extraLabel}, up to ${PLAN_SEATS.STARTER.max}), Growth includes 10 logins (extra seats ${PLAN_SEATS.GROWTH.extraLabel}), and Enterprise has unlimited logins with custom roles.`,
    category: "feature",
  },
  {
    q: "Can I connect my WhatsApp Business number?",
    a: "Yes. Connect your own number through Meta's official WhatsApp Cloud API in Settings, and we add no markup to Meta's message rates.",
    category: "feature",
  },
  {
    q: "How does Meta WhatsApp integration work?",
    a: "EzzySync uses Meta's official WhatsApp Cloud API with your own credentials. Chats land in a shared team inbox on every plan, and agents can send itineraries, quotes and vouchers from the same screen.",
    category: "feature",
  },
  {
    q: "Can I create quotations and itineraries?",
    a: "Yes. Build a day-wise itinerary with hotels, sightseeing and transfers, then share it as a PDF or mobile link with your price on it.",
    category: "feature",
  },
  {
    q: "Can I track payments?",
    a: "Yes. Log every advance and instalment against the booking and see what is still due. Switch on automatic reminders and clients with a balance hear from you 7 days and 2 days before departure.",
    category: "feature",
  },
  {
    q: "Can I export my data?",
    a: "Yes. Your data is yours, and your bookings export to CSV whenever you want.",
    category: "feature",
  },
  {
    q: "How much does EzzySync travel CRM cost?",
    a: `Starter is ${PLAN_PRICE_MONTHLY.STARTER} and Growth is ${PLAN_PRICE_MONTHLY.GROWTH}, plus 18% GST. Pay yearly and you get 2 months free: ${PLAN_ANNUAL_PRICE_LABEL.STARTER} or ${PLAN_ANNUAL_PRICE_LABEL.GROWTH} a year; Enterprise is custom.`,
    category: "pricing",
  },
  {
    q: "Are any features locked on the Starter plan?",
    a: "No. Every feature, including WhatsApp AI Autopilot, bulk broadcasts, group tours, supplier costing and Meta Lead Ads / Google Sheets sync, is on every plan; plans differ only in team logins, AI Credits and storage.",
    category: "pricing",
  },
  {
    q: "What is the difference between Starter and Growth?",
    a: `Starter has ${PLAN_SEATS.STARTER.included} logins, ${num(PLAN_AI_CREDITS.STARTER)} AI Credits a month and 5 GB storage; Growth has ${PLAN_SEATS.GROWTH.included} logins, ${num(PLAN_AI_CREDITS.GROWTH)} AI Credits a month (4× Starter) and 25 GB. Pick Starter for a team of up to 3 and Growth for a bigger team or heavy AI use.`,
    category: "pricing",
  },
  {
    q: "How does the free trial work?",
    a: `You get ${TRIAL_DAYS} days of full Growth access with ${TRIAL_AI_CREDITS} AI Credits, and no card is required. When it ends, choose Starter or Growth, monthly or yearly; nothing is charged automatically.`,
    category: "pricing",
  },
  {
    q: "What happens when my plan or trial ends?",
    a: `For ${GRACE_DAYS} days the CRM works as normal with only AI paused; after that the account admin can view and export data, but not add, edit or send. Nothing is deleted, and renewing opens everything again with your data and wallet credits intact.`,
    category: "pricing",
  },
  {
    q: "How do AI Credits work?",
    a: "An AI reply, message draft or lead auto-fill uses 1 credit, a PDF or ticket extraction 2, and a full AI day-wise itinerary 5; a reply and auto-fill on the same message use 1 credit in total. Monthly plan credits reset on the 1st of each month and are used before wallet credits.",
    category: "pricing",
  },
  {
    q: "How many customer chats do my AI Credits cover?",
    a: `About ${num(PLAN_AI_CHATS.STARTER)} customer chats a month on Starter and ${num(PLAN_AI_CHATS.GROWTH)} on Growth, counting roughly 10 AI replies per chat with lead form filling included. You can switch Autopilot and lead auto-fill on or off anytime, and an AI feature that is off uses no credits.`,
    category: "pricing",
  },
  {
    q: "What is the AI Wallet and what happens when credits run out?",
    a: `The AI Wallet is a top-up of extra credits that never expire: ${AI_WALLET_PACKS.map((p) => `${num(p.credits)} for ${p.price}`).join(", ")} (+ GST). If AI credits run out, your CRM, leads, quotes and manual WhatsApp chats keep working.`,
    category: "pricing",
  },
  {
    q: "How many WhatsApp broadcast messages can I send per day?",
    a: `Up to ${BROADCAST_LIMITS.qrPerDay} messages a day on WhatsApp QR and ${num(BROADCAST_LIMITS.cloudApiPerDay)} a day on the official Cloud API, on every plan. Messages go out with a 5–10 second gap so your number stays safe from WhatsApp bans.`,
    category: "pricing",
  },
  {
    q: "Can I add more users to my plan?",
    a: `Yes. Extra users cost ${PLAN_SEATS.STARTER.extraLabel} on Starter (up to ${PLAN_SEATS.STARTER.max} in total) and ${PLAN_SEATS.GROWTH.extraLabel} on Growth.`,
    category: "pricing",
  },
  {
    q: "Is GST included in the price?",
    a: "No. Prices are shown before tax, and 18% GST is added at checkout.",
    category: "pricing",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. There is no lock-in and plans don't auto-renew, so you simply stop paying; to move to a smaller plan, email support and we switch you at the end of your paid period.",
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
