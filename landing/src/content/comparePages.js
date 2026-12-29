/**
 * Data-driven comparison pages at /compare/[slug]. (Zoho and TeleCRM have
 * their own hand-built pages.) Keep every row verifiable: what EzzySync
 * does must match seo/product-facts.md, and what the alternative does must
 * be true of it in general, not a worst case. Each page also says honestly
 * when the alternative is enough. Long-form copy (problem, workflow, worked
 * example, extra FAQs) is merged in from ./pageDepth.js.
 */
import { withDepth } from "./pageDepth";
import { PLAN_ANNUAL_PRICE_LABEL, PLAN_PRICE_MONTHLY, PLAN_SEATS, PRICE_GST_NOTE } from "@/data/plans";

export const comparePages = [
  {
    slug: "excel",
    label: "Travel CRM vs Excel",
    other: "Excel + WhatsApp",
    metaTitle: "Travel CRM vs Excel: When to Switch | EzzySync",
    metaDescription:
      "Excel and WhatsApp work for a small agency - until follow-ups, quotes and payments slip. A side-by-side look at what changes when you move to a travel CRM.",
    h1: "Travel CRM vs Excel: when is a spreadsheet no longer enough?",
    intro:
      "Most Indian travel agencies start with an Excel sheet and a WhatsApp number, and that's a sensible start. The question isn't whether Excel is bad; it's the point at which it starts costing you bookings.",
    rows: [
      ["New inquiries", "WhatsApp, Instagram DM and website-form inquiries become leads on their own", "Someone copies each chat into the sheet"],
      ["Who owns a lead", "Every lead has one assigned agent", "Whoever remembers; often unclear"],
      ["Follow-ups", "Due follow-ups listed every morning, one tap to WhatsApp", "Depends on memory or a separate reminder app"],
      ["Itinerary & quote", "Day-wise builder with saved plans, PDF or link on your letterhead", "Word/Canva file rebuilt for each change"],
      ["Payments", "Advance, instalments and balance due per booking", "UPI screenshots in chats, a separate column"],
      ["Team working together", "Shared inbox and pipeline, per-login permissions", "One file, overwrites, version confusion"],
      ["Cost", `From ${PLAN_PRICE_MONTHLY.STARTER} after a free trial`, "Free"],
    ],
    enough: [
      "You handle roughly 10-20 inquiries a month, alone.",
      "You rarely send more than one version of a quote.",
      "You don't collect advances and balances in instalments.",
    ],
    switchWhen: [
      "More than one person replies to clients.",
      "You've lost a booking because nobody followed up.",
      "Building a quote takes longer than the client is willing to wait.",
      "You can't answer \"who still owes us money?\" in under a minute.",
    ],
    faqs: [
      {
        q: "Can I move my Excel leads into EzzySync?",
        a: "Yes. Save the sheet as CSV and import it from the Leads page; name, phone, destination and source columns become leads.",
      },
      {
        q: "Is a travel CRM worth it for a small agency?",
        a: "If you're alone with a handful of inquiries a month, Excel is fine. Once a second person handles clients or follow-ups start slipping, a CRM usually pays for itself with one saved booking.",
      },
    ],
    related: ["/features/lead-management", "/features/follow-up-automation", "/solutions/travel-consultants"],
  },
  {
    slug: "generic-crm",
    label: "Travel CRM vs Generic CRM",
    other: "Generic CRM",
    metaTitle: "Travel CRM vs Generic CRM (Zoho, HubSpot) | EzzySync",
    metaDescription:
      "Generic CRMs handle contacts and deals, not itineraries, travel quotes or vouchers. What a travel CRM adds, and when a generic one is enough.",
    h1: "Travel CRM vs generic CRM: what travel agencies actually need",
    intro:
      "Zoho, HubSpot, Freshsales and similar CRMs are built for any sales team - software, real estate, education. They're excellent at contacts, deals and email. Travel sales need a few things they don't have out of the box.",
    rows: [
      ["Contacts, deals, pipeline", "Yes", "Yes - usually more customisable"],
      ["Day-wise itinerary builder", "Built in, with PDF and mobile link", "Not built in; needs custom fields or a separate tool"],
      ["Price by pickup point", "Built into the itinerary quote", "A custom field or a separate quote for each city"],
      ["Hotel inventory with cost vs selling rate", "Built in", "Custom module or spreadsheet"],
      ["Hotel vouchers & driver duty slips", "From the booking", "Not available"],
      ["WhatsApp team inbox", "Official Cloud API, chats linked to leads", "Often an add-on or third-party integration"],
      ["Setup for a travel agency", "Ready on day one", "Weeks of configuration, often a consultant"],
      ["Marketing automation, email campaigns", "Not the focus", "Usually strong"],
    ],
    enough: [
      "You mostly sell one standard product with a fixed price.",
      "Email campaigns matter more to you than WhatsApp.",
      "You have someone who can configure and maintain the CRM.",
    ],
    switchWhen: [
      "Every sale needs a custom day-wise itinerary.",
      "Quotes need a day-wise plan, pickup-wise prices and inclusions/exclusions.",
      "Bookings need hotel confirmations, vouchers and balance tracking.",
      "Your clients talk to you on WhatsApp, not email.",
    ],
    faqs: [
      {
        q: "Can't I just customise Zoho or HubSpot for travel?",
        a: "You can add custom fields and modules, but itineraries, travel quotes, vouchers and hotel rates end up as workarounds you maintain yourself. A travel CRM has them built in.",
      },
      {
        q: "Does EzzySync replace email marketing tools?",
        a: "No. EzzySync is built around leads, WhatsApp, itineraries, bookings and payments. Keep your email tool if campaigns are a big part of your marketing.",
      },
    ],
    related: ["/compare/zoho", "/compare/telecrm", "/features/itinerary-builder"],
  },
  /*
   * Travel-CRM competitors. `checked` holds the date and the public pages every
   * "theirs" cell was read from. Re-read those pages before changing a row, and
   * never list something as missing unless their own site says so.
   */
  {
    slug: "sembark",
    label: "EzzySync vs Sembark",
    other: "Sembark",
    metaTitle: "Sembark Alternative: EzzySync vs Sembark (2026) | EzzySync",
    metaDescription:
      "Looking for a Sembark alternative? Compare pricing, setup, WhatsApp, itineraries, supplier contracting and trial, and see when Sembark is the better choice.",
    h1: "EzzySync vs Sembark: which travel CRM fits your agency?",
    intro:
      "Both are built for Indian travel businesses. Sembark goes deep on supplier contracting and tour operations for DMCs. EzzySync is for WhatsApp-led agencies and tour operators who want public prices and a start today. Here is an honest split.",
    rows: [
      ["Made for", "Travel agencies, tour operators and small DMCs selling on WhatsApp", "DMCs, inbound and outbound tour operators, B2B hotel consolidators"],
      ["Price on the website", `Yes: Starter ${PLAN_PRICE_MONTHLY.STARTER}, Growth ${PLAN_PRICE_MONTHLY.GROWTH} (${PRICE_GST_NOTE})`, "On request, through a form"],
      ["How you pay", `Flat plan with ${PLAN_SEATS.STARTER.included} or ${PLAN_SEATS.GROWTH.included} logins included, monthly or yearly`, "Per user, monthly, plus a one-time setup fee"],
      ["Getting started", "Sign up yourself; 14-day trial, no card", "Guided onboarding and configuration by their team"],
      ["WhatsApp", "Shared inbox on your number, AI replies and broadcasts on every plan", "WhatsApp Business Cloud API integration"],
      ["Itineraries", "Day-wise builder with AI drafts and PDF reading on every plan", "Itinerary builder with contracted rates; AI builder and importer listed as add-ons"],
      ["Hotel contracts", "Room categories, cost and selling rates, seasonal prices, room calendar", "Supplier contracting with bulk upload, meal-plan rates and transport billing rules"],
      ["Supplier ledger", "Vendor bills per trip, paid or pending; B2B partner balances", "Suppliers ledger listed as a feature"],
      ["Visa management and call tracking", "Not available", "Listed as features"],
    ],
    enoughTitle: "Choose Sembark if…",
    enough: [
      "You are a DMC with hundreds of contracted hotels and rate sheets to upload in bulk.",
      "You need visa management, click-to-call tracking or a full suppliers ledger.",
      "You want a team to configure the software around your process, and the setup fee is fine.",
    ],
    switchTitle: "Choose EzzySync if…",
    switchWhen: [
      "Most of your inquiries arrive on WhatsApp and Instagram, and speed of reply decides the sale.",
      "You want to see the price before talking to anyone.",
      "You'd like to test with your own leads this afternoon, without a setup call.",
      "You run fixed departures and want seats, roster and profit per batch.",
    ],
    checked: {
      on: "29 December 2026",
      sources: [["pricing", "https://sembark.com/pricing/"], ["features", "https://sembark.com/travel-software/features/"], ["integrations", "https://sembark.com/travel-software/integrations/"]],
    },
    faqs: [
      { q: "Is EzzySync cheaper than Sembark?", a: `Sembark doesn't publish its price, so we can't say. EzzySync Starter is ${PLAN_PRICE_MONTHLY.STARTER} with ${PLAN_SEATS.STARTER.included} logins and no setup fee. Ask Sembark for a quote for the same number of users, including setup, and compare the first-year total.` },
      { q: "Can I move from Sembark to EzzySync?", a: "Leads can be imported from Excel or CSV, up to 2,000 rows in a file. Itineraries saved as PDF can be read into the builder by AI. Hotel contracts have to be entered again." },
      { q: "Does EzzySync have a supplier contracting module like Sembark's?", a: "Not to that depth. EzzySync keeps room categories, cost and selling rates and seasonal prices. It has no bulk rate upload and no per-kilometre transport billing." },
      { q: "Which one is better for a small agency?", a: "If two or three people sell packages on WhatsApp, EzzySync is quicker to start and its price is known. If you are a DMC serving other agents with many contracted suppliers, see a Sembark demo too." },
    ],
    related: ["/compare/hellogtx", "/solutions/tour-operators", "/features/hotel-inventory", "/pricing"],
  },
  {
    slug: "hellogtx",
    label: "EzzySync vs helloGTX",
    other: "helloGTX",
    metaTitle: "helloGTX Alternative: EzzySync vs helloGTX (2026) | EzzySync",
    metaDescription:
      "Looking for a helloGTX alternative? Compare plans, users, WhatsApp AI, itineraries, GST, booking engines and trial, and see when helloGTX suits you better.",
    h1: "EzzySync vs helloGTX: a CRM or a full travel platform?",
    intro:
      "helloGTX covers a lot of ground: CRM, portals, booking engines, visa and accounts. EzzySync does the CRM part, from WhatsApp inquiry to voucher and balance, at a lower entry price. Which one is right depends on how much of the rest you need.",
    rows: [
      ["Made for", "Travel agencies and tour operators selling packages", "Agencies, DMCs, B2B companies, visa companies and OTAs"],
      ["Entry price", `Starter ${PLAN_PRICE_MONTHLY.STARTER}, or ${PLAN_ANNUAL_PRICE_LABEL.STARTER} a year (${PRICE_GST_NOTE})`, "Startup from ₹32,500 a year"],
      ["Users on the entry plan", `${PLAN_SEATS.STARTER.included} logins`, "Up to 2 users"],
      ["Larger teams", `Growth: ${PLAN_SEATS.GROWTH.included} logins for ${PLAN_PRICE_MONTHLY.GROWTH}`, "Professional: unlimited users, price on request"],
      ["Monthly billing", "Yes", "Entry price is listed per year"],
      ["WhatsApp AI and shared inbox", "Every plan", "WhatsApp API, team inbox and AI chatbot listed as features"],
      ["GST and TCS calculation", "No; the invoice prints your GSTIN", "Listed: service-wise GST and TCS"],
      ["Flight and hotel booking engines, payment gateway", "No", "Listed as modules"],
      ["Visa module, call tracking", "No", "Listed as features"],
      ["Setup time", "Sign up and start the same day", "3 to 10 days for implementation and training"],
    ],
    enoughTitle: "Choose helloGTX if…",
    enough: [
      "You want your own booking engine with live flight or hotel prices.",
      "You sell to sub-agents who need a login, wallet and credit limit.",
      "You need GST and TCS worked out inside the same system.",
      "Visa processing is a large part of your business.",
    ],
    switchTitle: "Choose EzzySync if…",
    switchWhen: [
      "You sell packages and need leads, itineraries, bookings and payments, not a portal.",
      "You want to pay monthly and stop when you like.",
      "Three people need logins from the first day.",
      "You'd like every feature on the cheapest plan instead of choosing modules.",
    ],
    checked: {
      on: "29 December 2026",
      sources: [["pricing", "https://www.hellogtx.com/pricing"], ["features", "https://www.hellogtx.com/travel-crm-features"]],
    },
    faqs: [
      { q: "What does each cost for a team of three for a year?", a: `EzzySync Starter includes ${PLAN_SEATS.STARTER.included} logins at ${PLAN_ANNUAL_PRICE_LABEL.STARTER} a year plus 18% GST. helloGTX lists its Startup plan from ₹32,500 a year for up to 2 users, so for three you would ask them about Professional.` },
      { q: "Does EzzySync have a booking engine or B2B portal?", a: "No. It has no live flight or hotel search and no login for sub-agents. It keeps accounts for partner agencies, which your own team manages." },
      { q: "Does EzzySync calculate GST like helloGTX?", a: "No. EzzySync prints your GSTIN on the invoice but doesn't calculate GST or TCS. If you need that in the CRM, helloGTX lists it as a feature." },
      { q: "Can I try both?", a: "Yes, and you should. EzzySync has a 14-day trial without a card. For helloGTX, ask their team for a demo. Take the same real inquiry through both." },
    ],
    related: ["/compare/sembark", "/solutions/travel-agencies", "/features/ai-whatsapp-chatbot", "/pricing"],
  },
];

/**
 * Named-competitor pages. They have their own routes (app/compare/telecrm,
 * app/compare/zoho) so they are kept out of comparePages, which drives
 * /compare/[slug]. Say only what is true of the other product in general,
 * and send readers to its own site for plans and prices.
 */
export const vendorComparePages = [
  {
    slug: "telecrm",
    label: "EzzySync vs TeleCRM",
    other: "TeleCRM",
    metaTitle: "EzzySync vs TeleCRM: Travel CRM Comparison (2026)",
    metaDescription:
      "EzzySync vs TeleCRM for Indian travel agencies: WhatsApp Cloud API, day-wise itineraries, invoices and pricing compared side by side.",
    h1: "EzzySync vs TeleCRM for travel agencies",
    intro:
      "TeleCRM is a telecalling CRM; EzzySync is a travel CRM. If you're looking for a TeleCRM alternative for a travel agency, here is how the two compare for WhatsApp-led package sales, and when a calling CRM is still the better fit.",
    rows: [
      ["Built for", "Travel agencies, tour operators and DMCs", "Sales teams that work the phone"],
      ["Calling", "One-tap call from a lead or follow-up; no dialler or call recording", "Calling is the core of the product"],
      ["WhatsApp", "Your own number on the official Cloud API: shared team inbox on every plan", "Offered; check TeleCRM's plans for details"],
      ["Day-wise itinerary builder", "Built in, shared as a PDF or mobile link", "Not a travel itinerary tool"],
      ["Price by pickup point", "Built into the itinerary quote", "Not travel-specific"],
      ["Hotel inventory, vouchers, duty slips", "Built in", "Not travel-specific"],
      ["Advance and balance per booking", "Built in", "Not travel-specific"],
      ["Fixed-departure tour batches", "Built in", "Not travel-specific"],
      ["Pricing", `Starter ${PLAN_PRICE_MONTHLY.STARTER}, Growth ${PLAN_PRICE_MONTHLY.GROWTH} (${PRICE_GST_NOTE})`, "See TeleCRM's pricing page"],
    ],
    enough: [
      "Most of your sales are outbound calls to lead lists.",
      "You need a dialler, call recording or call analytics.",
      "Itineraries and bookings already live in a system you're happy with.",
    ],
    switchWhen: [
      "Most inquiries arrive on WhatsApp or Instagram.",
      "Every sale needs a custom day-wise itinerary with a price.",
      "Hotel confirmations, vouchers and part payments are tracked by hand.",
      "Your team retypes the same details in a CRM, Word and Excel.",
    ],
    faqs: [],
    related: [],
  },
  {
    slug: "zoho",
    label: "EzzySync vs Zoho CRM",
    other: "Zoho CRM",
    metaTitle: "EzzySync vs Zoho CRM for Travel Agencies (2026)",
    metaDescription:
      "EzzySync vs Zoho CRM for travel agencies: setup time, WhatsApp, day-wise itineraries, invoices and cost compared for Indian tour operators.",
    h1: "EzzySync vs Zoho CRM for travel agencies",
    intro:
      "Zoho CRM is a flexible, general-purpose CRM. EzzySync is a CRM built for travel sales. Here is how they compare for an Indian agency or tour operator, including where Zoho is the better choice.",
    rows: [
      ["Built for", "Travel agencies, tour operators and DMCs", "Any industry, configured per business"],
      ["Setup for travel", "Travel workflows ready on sign-up", "Custom modules and fields, often with a consultant"],
      ["Day-wise itinerary builder", "Built in, shared as a PDF or mobile link", "Not built in"],
      ["Price by pickup point", "Built into the itinerary quote", "A custom field or separate quotes; yours to configure"],
      ["Hotel inventory with cost vs selling rate", "Built in", "Custom module or a separate app"],
      ["Vouchers, duty slips, tour batches", "Built in", "Not built in"],
      ["WhatsApp", "Your own number on the official Cloud API; team inbox on every plan", "Through integrations; check Zoho's editions"],
      ["Customisation, apps, email marketing", "Limited; focused on travel", "Extensive"],
      ["Pricing", `Flat per plan from ${PLAN_PRICE_MONTHLY.STARTER} (${PRICE_GST_NOTE})`, "Per user, by edition; see Zoho's pricing page"],
    ],
    enough: [
      "You want to design your own modules, fields and automations.",
      "Email campaigns and other Zoho apps are central to how you work.",
      "You have someone to configure and maintain the CRM.",
    ],
    switchWhen: [
      "You'd rather not build itineraries and vouchers as custom modules.",
      "Your clients talk to you on WhatsApp more than email.",
      "Quotes need a day-wise plan, pickup-wise prices and inclusions on every sale.",
      "You want one flat price instead of per-user editions and add-ons.",
    ],
    faqs: [],
    related: [],
  },
];

// Merge the long-form copy from ./pageDepth.js.
comparePages.forEach((p, i) => (comparePages[i] = withDepth(`/compare/${p.slug}`, p)));
vendorComparePages.forEach((p, i) => (vendorComparePages[i] = withDepth(`/compare/${p.slug}`, p)));

export const getComparePage = (slug) => comparePages.find((p) => p.slug === slug);
export const getVendorComparePage = (slug) => vendorComparePages.find((p) => p.slug === slug);
