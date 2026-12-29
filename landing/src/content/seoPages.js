/**
 * Content for /features/[slug] and /solutions/[slug].
 *
 * Each page targets one search intent and has to stand on its own: its own
 * problems, its own workflow, its own FAQ. Do not add a page here by copying
 * another one and swapping the keyword - near-duplicate pages compete with
 * each other and read as scaled spam. Every claim must match what the CRM
 * actually does today (see frontend/src/pages/HelpGuide.jsx).
 *
 * `related` holds site paths; they render as the "Related" links block.
 * Long-form copy (problem, workflow, worked example, extra FAQs) for some
 * pages lives in ./pageDepth.js and is merged in at the bottom of this file.
 */
import { withDepth } from "./pageDepth";
import { moreFeaturePages } from "./moreFeaturePages";

export const featurePages = [
  {
    slug: "lead-management",
    label: "Lead management",
    metaTitle: "Travel Lead Management Software for Agencies | EzzySync",
    metaDescription:
      "Capture travel inquiries from WhatsApp, Instagram, Meta lead ads, website forms and Google Sheets into one pipeline, and give every lead an owner.",
    h1: "Travel lead management that keeps every inquiry in one place",
    intro:
      "A traveler asks about Goa on WhatsApp, another replies to your Instagram ad in DMs, a third walks into the office. In EzzySync each of them ends up as a lead with a source, a destination, a budget and an owner — so nobody on your team has to ask “who is handling this?”",
    sections: [
      {
        title: "Every source lands in the same list",
        body: "WhatsApp messages, Instagram DMs, Facebook and Instagram lead ads, connected Google Sheets and website-form inquiries come in on their own. Walk-ins, calls and Google Ads leads are added in a few seconds, and your old Excel sheet comes across with a CSV import. Each lead keeps its source, so you can see which channel actually sends paying travelers.",
        points: ["WhatsApp (including click-to-WhatsApp ads), Instagram DMs, Meta lead ads, Google Sheets and website forms captured automatically", "Excel / CSV import for your existing leads", "Other sources - Google Ads, walk-ins, referrals - tagged on the lead"],
      },
      {
        title: "A pipeline you can see at a glance",
        body: "Drag leads across stages — New, Contacted, Qualified, Negotiating, Won or Lost — on a kanban board. Each column shows the total value sitting in it, so stuck inquiries are obvious.",
        points: ["Drag-and-drop stages", "Pipeline value per stage", "Filter by agent, customer, phone or package"],
      },
      {
        title: "Clear ownership for your team",
        body: "Assign each inquiry to a sales agent. Agents see their own leads; owners see everything and can reassign when someone is on leave.",
        points: ["Assign and reassign leads", "Filter the list by team member", "Role-based permissions per staff login"],
      },
    ],
    steps: [
      "Inquiry arrives on WhatsApp, Instagram, a lead ad or your website form, or is typed in by your staff",
      "Lead is created with source, destination and budget",
      "Assigned agent follows up and moves it through the pipeline",
      "Won leads turn into an itinerary, quote and booking",
    ],
    faqs: [
      {
        q: "Can I import leads I already have in Excel?",
        a: "Yes. Export your sheet as CSV and import it from the Leads page. Name, phone, destination and source columns are mapped into EzzySync leads.",
      },
      {
        q: "Can two agents accidentally work the same lead?",
        a: "Each lead has one assigned owner, and the list can be filtered by agent, so it is clear who is responsible. Owners can reassign a lead at any time.",
      },
      {
        q: "Does it show which lead source brings the most bookings?",
        a: "Every lead keeps its source. Export your leads to CSV and compare the source and stage columns to see which channel brings bookings, not just messages.",
      },
    ],
    related: ["/features/follow-up-automation", "/features/whatsapp-automation", "/solutions/travel-agencies"],
  },
  {
    slug: "whatsapp-automation",
    label: "WhatsApp CRM",
    metaTitle: "WhatsApp CRM for Travel Agents: Shared Inbox | EzzySync",
    metaDescription:
      "Run your agency's WhatsApp from one shared inbox. Connect the official Cloud API, assign chats to agents and send itineraries and quotes in one click.",
    h1: "A WhatsApp CRM built for travel agents",
    intro:
      "Most Indian travel inquiries start on WhatsApp — and most agencies still answer them from four different personal phones. EzzySync puts those chats in one inbox, links every conversation to its lead, and lets your team reply from the business number.",
    sections: [
      {
        title: "One number, the whole team",
        body: "Connect your own number through the official Meta WhatsApp Cloud API. Your agents reply from a shared inbox instead of their personal phones, so chats stay with the business when staff change.",
        points: ["Official Meta WhatsApp Cloud API", "Shared team inbox on every plan", "Chat history stays with the lead"],
      },
      {
        title: "Start quickly, upgrade later",
        body: "Not ready to set up the Cloud API? Smaller teams can start on EzzySync's shared number or link WhatsApp by scanning a QR code, then move to their own business number when they grow.",
        points: ["QR link to get started", "Switch to your own Cloud API number any time", "No per-message markup from EzzySync"],
      },
      {
        title: "Send the work, not just messages",
        body: "Share a day-wise itinerary link, a quote PDF or an invoice straight from the trip into the client's WhatsApp. From the follow-up list, one tap opens the chat without saving the number.",
        points: ["Itinerary and quote links in one click", "Invoice on WhatsApp after booking", "Open a chat from any lead or follow-up"],
      },
    ],
    steps: [
      "Connect your business number (Cloud API) or link by QR",
      "Incoming chats show up in the shared inbox, tied to their lead",
      "Agents reply, share itineraries and quotes from the same screen",
      "Confirmed trips get invoices and vouchers on WhatsApp",
    ],
    faqs: [
      {
        q: "Do I need the official WhatsApp Business API?",
        a: "Not to start. You can link WhatsApp by QR or use EzzySync's shared number. For a team inbox on your own number, connect the official Meta WhatsApp Cloud API from Settings.",
      },
      {
        q: "Does EzzySync charge per WhatsApp message?",
        a: "No. Meta's own conversation charges apply to Cloud API numbers; EzzySync adds no markup on top.",
      },
      {
        q: "Can several agents reply from the same number?",
        a: "Yes. On Starter up to 3 logins and on Growth up to 10 share one number, and each chat is linked to the lead and its assigned agent.",
      },
    ],
    related: ["/features/lead-management", "/features/itinerary-builder", "/blog/whatsapp-business-api-travel-agency-setup-guide"],
  },
  {
    slug: "itinerary-builder",
    label: "Itinerary builder",
    metaTitle: "Travel Itinerary Builder with PDF & Link Quotes | EzzySync",
    metaDescription:
      "Build day-wise itineraries with hotels, sightseeing, transfers and flights. Add your price and share it with the client as a branded PDF or a mobile link.",
    h1: "Travel itinerary software for day-wise plans and quotes",
    intro:
      "Rebuilding the same Kerala or Kashmir plan in Word for every client eats hours. In EzzySync you lay out the trip day by day once, price it, and share it as a clean PDF or a link the client opens on their phone.",
    sections: [
      {
        title: "Plan the trip day by day",
        body: "Add sightseeing, hotel stays, transfers and flight details to each day. Duplicate a past itinerary to start the next similar trip in minutes instead of from a blank page.",
        points: ["Per-day sightseeing, hotels, transfers, flights", "Duplicate any itinerary as a template", "Inclusions and exclusions on every plan"],
      },
      {
        title: "Price it in the same place",
        body: "Set one package price, or a different price for each pickup point. Costing templates keep hotel, flight, transport and other cost per person, so you see the margin before you send.",
        points: ["One package price, or a price per pickup point", "Saved per-person costing for repeat trips", "Your cost is never shown to the client"],
      },
      {
        title: "Share it the way clients read it",
        body: "Send a public link that opens cleanly on a phone, or download a PDF on your letterhead. Change the plan later and the same link shows the new version.",
        points: ["Mobile web link and PDF", "Your logo and agency details", "Acceptance status per quote"],
      },
    ],
    steps: [
      "Pick the lead and destination",
      "Lay out days, hotels and transfers — or duplicate a past trip",
      "Set the package price, or one per pickup point",
      "Share the link or PDF on WhatsApp and track acceptance",
    ],
    faqs: [
      {
        q: "Can I try the itinerary builder without an account?",
        a: "Yes. The free itinerary builder on this site creates a day-wise plan you can download as a PDF, with no login.",
      },
      {
        q: "Is there an AI itinerary generator?",
        a: "Yes, on every plan; a full AI itinerary uses 5 AI Credits. Enter the destination, number of days and travel style, and it drafts a day-wise plan you then edit before sending.",
      },
      {
        q: "Can I reuse itineraries for popular destinations?",
        a: "Duplicate any saved itinerary and adjust dates, hotels and pricing for the new client.",
      },
    ],
    related: ["/free-itinerary-builder", "/features/booking-management", "/blog/chatgpt-itinerary-travel-agents"],
  },
  {
    slug: "follow-up-automation",
    label: "Follow-up reminders",
    metaTitle: "Travel Follow-up Software — Never Miss a Lead | EzzySync",
    metaDescription:
      "See which travel leads need a call or message today. Set follow-up dates, get reminded on the day and reach clients in one tap by call, WhatsApp or email.",
    h1: "Follow-up software so travel leads don't go cold",
    intro:
      "Most lost bookings aren't lost to a cheaper price — they're lost because nobody called back on Thursday. EzzySync gives every agent a list of who needs a follow-up today, and a one-tap way to reach them.",
    sections: [
      {
        title: "Today's list, ready every morning",
        body: "Set a follow-up date on any lead. On the day it's due, it shows up in the follow-up view, grouped into priority today, new leads, pending leads and leads where no action was taken yet.",
        points: ["Priority today", "New leads with no contact yet", "Pending and no-action-taken buckets"],
      },
      {
        title: "Contact the client in one tap",
        body: "Call, WhatsApp or email shortcuts sit on every follow-up. WhatsApp opens the chat directly — no need to save the number to your phone first.",
        points: ["Call, WhatsApp and email shortcuts", "Open WhatsApp without saving the contact", "Mark done when the task is complete"],
      },
      {
        title: "Managers see who is slipping",
        body: "Filter follow-ups by team member to see whose list is piling up, and reassign leads before they go cold.",
        points: ["Filter by assigned agent", "Reassign overdue leads", "Full activity history on each lead"],
      },
    ],
    steps: [
      "Agent sets the next follow-up date after each conversation",
      "On the due day, the lead appears in the follow-up list",
      "One tap to call or WhatsApp; mark it done",
      "Manager reviews overdue follow-ups by agent",
    ],
    faqs: [
      {
        q: "Does EzzySync send the follow-up message automatically?",
        a: "No. EzzySync reminds your agent and opens the chat in one tap; the agent sends the message. Two things can go out on their own if you switch them on: a welcome message to a new WhatsApp chat, and departure and balance reminders on confirmed bookings.",
      },
      {
        q: "Can I see follow-ups for only one team member?",
        a: "Yes. The follow-up list can be filtered by assigned agent.",
      },
    ],
    related: ["/features/lead-management", "/features/whatsapp-automation", "/blog/automate-travel-agency-follow-ups"],
  },
  {
    slug: "booking-management",
    label: "Booking management",
    metaTitle: "Travel Booking Management Software for Agencies | EzzySync",
    metaDescription:
      "Turn won leads into bookings, track hotel confirmations and voucher numbers, record advance and balance payments, and send branded invoices.",
    h1: "Travel booking management, from confirmed quote to invoice",
    intro:
      "Once a client says yes, the real work starts: hotel confirmations, vouchers, advances, balances and an invoice. EzzySync keeps all of it on the booking, so nothing lives in a separate sheet.",
    sections: [
      {
        title: "Bookings that fill themselves",
        body: "Convert the lead and the booking form is pre-filled with the customer, trip and price. Link each hotel and room category from your hotel list.",
        points: ["Create a booking from an itinerary", "Hotel and room category per stay", "Upcoming trips view by departure date"],
      },
      {
        title: "Hotel confirmations and vouchers",
        body: "Track each hotel reservation as pending or confirmed, store the voucher number, and send the voucher to the client.",
        points: ["Pending / confirmed status per hotel", "Voucher ID on each booking", "Driver duty slips for transfers"],
      },
      {
        title: "Payments and invoices",
        body: "Record the advance and every instalment against the booking and see the balance due before travel. Every booking has an invoice with your logo, GSTIN and terms, ready to send by email or WhatsApp.",
        points: ["Advance, instalments and balance due", "Invoice with your GSTIN, UPI ID and QR code", "Optional balance reminders 7 and 2 days before departure"],
      },
    ],
    steps: [
      "Client says yes to the quote",
      "Booking is created from the itinerary",
      "Hotels confirmed, vouchers issued, advance recorded",
      "Invoice sent; balance tracked until travel",
    ],
    faqs: [
      {
        q: "Does EzzySync calculate GST on the invoice?",
        a: "No. The invoice prints your GSTIN and the package total you entered, with the amount paid and the balance. It does not split out CGST, SGST or IGST, so raise the tax invoice from your accounting software if you need that split.",
      },
      {
        q: "Can I record part payments?",
        a: "Yes. Each booking keeps a log of advance and instalment receipts and shows the balance still due.",
      },
      {
        q: "Can I track what a trip costs me?",
        a: "Log expenses against a trip and use costing templates for your common packages, so you can see the margin on each booking.",
      },
    ],
    related: ["/features/itinerary-builder", "/solutions/tour-operators", "/blog/streamline-travel-agency-billing"],
  },
  {
    slug: "customer-management",
    label: "Customer management",
    metaTitle: "Customer Management for Travel Agencies | EzzySync",
    metaDescription:
      "Keep each traveller's contact details, past trips, quotes, bookings and payments on one profile, so repeat customers get a better second trip.",
    h1: "Customer management for travel agencies",
    intro:
      "A family that went to Kerala with you last winter is your cheapest next booking. EzzySync keeps each traveler's history on one profile, so whoever picks up the phone knows who they're talking to.",
    sections: [
      {
        title: "One profile per traveler",
        body: "Contact details, every lead, itinerary, booking and invoice for a customer sit on their profile. Search by name, email or phone.",
        points: ["Search by name, email or phone", "All trips and quotes on one page", "Payment history per customer"],
      },
      {
        title: "Repeat business without digging",
        body: "When a past customer messages again, pull up what they booked, which hotels they stayed in and what they paid — and quote the next trip with that in mind.",
        points: ["Past destinations and hotels", "Previous budgets", "Linked WhatsApp conversation"],
      },
      {
        title: "Your data stays yours",
        body: "Each agency's data is isolated from every other account, staff access is controlled per login, and your bookings can be exported to CSV whenever you want.",
        points: ["Per-login permissions", "Agency data isolated from other accounts", "Bookings export to CSV"],
      },
    ],
    steps: [
      "Customer is created from their first lead",
      "Every quote, booking and payment is added to their profile",
      "Repeat inquiry? Open the profile and quote with full context",
    ],
    faqs: [
      {
        q: "Can I restrict what each staff member can see?",
        a: "Yes. Team permissions are set per login from the Team page.",
      },
      {
        q: "Can I get my data out?",
        a: "Yes. Bookings can be exported to CSV from the Bookings page at any time.",
      },
    ],
    related: ["/features/lead-management", "/features/booking-management", "/solutions/small-travel-businesses"],
  },
];

featurePages.push({
  slug: "automation",
  label: "Automation",
  metaTitle: "Travel Agency Automation: What to Automate | EzzySync",
  metaDescription:
    "What a travel agency can automate: lead capture, follow-up lists, bookings, invoices and balance reminders - and what a person should still do.",
  h1: "Travel agency automation, without losing the personal touch",
  intro:
    "Travellers book with the agent who replies fast and remembers the details. Automation should take the retyping, chasing and calculating off your team so they can do exactly that. Here is what EzzySync automates, step by step - and what it deliberately leaves to a person.",
  sections: [
    {
      title: "Automated: getting the inquiry in",
      body: "New inquiries from WhatsApp, Instagram DMs, Meta lead ads, Google Sheets and your website form land as leads with their source, instead of being copied from chats into a sheet. Old Excel lists come across in one CSV import.",
      points: ["Leads created from WhatsApp, Instagram, lead ads, Google Sheets and website forms", "Source kept on every lead", "One-time Excel / CSV import"],
    },
    {
      title: "Automated: the paperwork",
      body: "The booking total is worked out from travellers and price. A converted lead pre-fills the booking, the booking pre-fills the invoice, and clients can get departure and balance reminders before they travel (you switch these on in Settings).",
      points: ["Booking total and balance worked out for you", "Lead → booking → invoice without retyping", "Departure and balance reminders before travel"],
    },
    {
      title: "Automated: remembering",
      body: "Every lead with a follow-up date shows up on the day it's due, grouped by priority, with a one-tap WhatsApp, call or email button. Nothing depends on someone's memory or a sticky note.",
      points: ["Daily follow-up list per agent", "Priority / new / pending / no-action buckets", "Full history on each lead"],
    },
    {
      title: "Left to your team, on purpose",
      body: "EzzySync reminds your agent to follow up and opens the chat - it does not fire off follow-up messages on its own. A generic automated nudge is how travellers learn to ignore an agency; a two-line personal message after checking their dates is how you win the booking.",
      points: ["Follow-up messages are sent by your agent", "AI itinerary drafts are edited before sending", "Pricing decisions stay with you"],
    },
  ],
  steps: [
    "Inquiry arrives and becomes a lead automatically",
    "Agent builds the itinerary and sends the priced quote",
    "Accepted quote becomes a booking without retyping",
    "Payments are logged; invoice goes out on WhatsApp",
  ],
  faqs: [
    {
      q: "Does EzzySync send automatic follow-up messages?",
      a: "No. It shows each agent who to follow up today and opens the WhatsApp chat in one tap; the agent writes the message. Once a trip is booked, departure and balance reminders can go out on their own; you switch them on in Settings.",
    },
    {
      q: "What is the quickest win from automating a travel agency?",
      a: "Getting every inquiry into one list with an owner and a follow-up date. Most agencies lose more bookings to forgotten follow-ups than to price.",
    },
    {
      q: "Do I need the WhatsApp Business API to automate?",
      a: "Lead capture, reminders, quotes and invoices work without it. The official WhatsApp Cloud API adds a shared team inbox on your own number.",
    },
  ],
  related: ["/features/lead-management", "/features/follow-up-automation", "/pricing"],
});

export const solutionPages = [
  {
    slug: "travel-agencies",
    label: "Travel agencies",
    metaTitle: "Travel Agency CRM Software in India | EzzySync",
    metaDescription:
      "CRM for travel agencies selling holiday packages: shared WhatsApp inbox, lead pipeline, day-wise itineraries, quotes and payment tracking in one tool.",
    h1: "CRM software for travel agencies",
    intro:
      "Retail travel agencies live on volume: dozens of package inquiries a week, most of them on WhatsApp, each needing a quick quote. EzzySync is set up for exactly that loop — inquiry, itinerary, quote, follow-up, booking.",
    pains: [
      { title: "Inquiries split across staff phones", body: "When an agent is on leave, their chats go with them." },
      { title: "Quotes rebuilt from scratch", body: "The same Goa or Dubai package retyped in Word for every client." },
      { title: "No view of the pipeline", body: "You only find out a lead went cold when the client books elsewhere." },
    ],
    fit: [
      { title: "Shared WhatsApp inbox", body: "Every chat is on the business number and tied to a lead.", href: "/features/whatsapp-automation" },
      { title: "Reusable itineraries", body: "Duplicate a past package and send a new quote in minutes.", href: "/features/itinerary-builder" },
      { title: "Daily follow-up list", body: "Each agent sees who to call today.", href: "/features/follow-up-automation" },
    ],
    plan: "Growth — up to 10 logins, unlimited leads, your own WhatsApp number.",
    faqs: [
      {
        q: "How long does it take to set up for an agency?",
        a: "The workspace is ready in minutes. Import your Excel leads, add your team and letterhead, and send your first quote the same day. Connecting your own WhatsApp Cloud API number takes a short setup in Meta's developer portal.",
      },
      {
        q: "Is EzzySync only for domestic packages?",
        a: "No. It works for domestic and international trips — itineraries, quotes and invoices are the same for Goa or Dubai.",
      },
    ],
    related: ["/features/lead-management", "/compare/zoho", "/blog/best-travel-agency-crm-software-india-2026"],
  },
  {
    slug: "tour-operators",
    label: "Tour operators & DMCs",
    metaTitle: "Tour Operator CRM & Software for DMCs | EzzySync",
    metaDescription:
      "Tour operator software for fixed departures and custom tours: group batches, hotel cost and selling rates, trip costing, vouchers and invoices.",
    h1: "Tour operator software for departures, hotels and costing",
    intro:
      "Tour operators and DMCs carry more moving parts than a retail agency: group departures, contracted hotel rates, driver duty slips and margins that disappear if one cost is missed. EzzySync keeps the operations side next to the sales side.",
    pains: [
      { title: "Hotel rates in a separate sheet", body: "Cost and selling prices drift apart from what gets quoted." },
      { title: "Group departures tracked by hand", body: "Seats and bookings for each departure spread across files." },
      { title: "Margins found out too late", body: "Trip costs are totalled after travel, not before quoting." },
    ],
    fit: [
      { title: "Group tour batches", body: "Set up fixed departures and see seats filled against capacity.", href: "/features/group-tour-management" },
      { title: "Hotel inventory", body: "Room categories, contacts, and cost vs selling rates per property.", href: "/features/itinerary-builder" },
      { title: "Trip costing and expenses", body: "Costing templates and expenses per trip to protect your margin.", href: "/features/trip-costing" },
    ],
    plan: "Growth for teams up to 10; Enterprise for multi-branch operators.",
    faqs: [
      {
        q: "Can I manage fixed group departures?",
        a: "Yes. Create a tour batch for each departure with its seat capacity, link bookings to it, and see how many seats are filled.",
      },
      {
        q: "Can I store contracted hotel rates?",
        a: "Yes. Each hotel in your inventory has room categories with separate cost and selling prices, plus multiple contacts such as sales and reservations.",
      },
    ],
    related: ["/features/booking-management", "/features/itinerary-builder", "/pricing"],
  },
  {
    slug: "travel-consultants",
    label: "Independent travel consultants",
    metaTitle: "CRM for Independent Travel Consultants & Planners | EzzySync",
    metaDescription:
      "A simple CRM for solo travel consultants: track inquiries, build day-wise itineraries, send professional quotes and invoices, and remember every follow-up.",
    h1: "A CRM for independent travel consultants",
    intro:
      "Working on your own, you are sales, operations and accounts at once. EzzySync's Starter plan gives you one place for inquiries, itineraries, quotes and payments — without the setup a big CRM needs.",
    pains: [
      { title: "Everything is in your head", body: "Who needs a call back, who paid, who's waiting for a revised plan." },
      { title: "Quotes that look homemade", body: "Word documents don't match the agencies you compete with." },
      { title: "Evenings lost to admin", body: "Invoices and payment follow-ups done after the actual work." },
    ],
    fit: [
      { title: "Follow-up reminders", body: "Your list of who to contact, every morning.", href: "/features/follow-up-automation" },
      { title: "Professional quotes", body: "Day-wise itinerary and price on your letterhead.", href: "/features/itinerary-builder" },
      { title: "Invoices and payments", body: "Advance, balance and invoice on the booking.", href: "/features/booking-management" },
    ],
    plan: "Starter — the full CRM with 3 logins (room for an assistant later), unlimited leads, itineraries, quotes, invoices and 2,000 AI Credits a month.",
    faqs: [
      {
        q: "Do I need a GST number to use EzzySync?",
        a: "No. You can create itineraries and quotes without one. Your GSTIN is printed on invoices once you add it in Settings.",
      },
      {
        q: "Can I upgrade when I hire someone?",
        a: "Yes. Starter already has 3 logins, and Growth takes you to 10; your leads and bookings stay as they are.",
      },
    ],
    related: ["/free-itinerary-builder", "/features/follow-up-automation", "/pricing"],
  },
  {
    slug: "small-travel-businesses",
    label: "Small travel businesses",
    metaTitle: "Travel Software for Small Teams of 2–5 | EzzySync",
    metaDescription:
      "Travel software for small teams: assign leads, share one WhatsApp number, set staff permissions and see bookings and payments in one dashboard.",
    h1: "Travel software for small teams of 2 to 5",
    intro:
      "Once a second person joins, the WhatsApp-and-Excel setup starts to crack: two people reply to the same client, nobody knows which sheet is current. EzzySync gives a small team one shared system without enterprise complexity.",
    pains: [
      { title: "Double replies and dropped chats", body: "Nobody is sure who owns which client." },
      { title: "The owner is the bottleneck", body: "Every quote and payment question goes through one person." },
      { title: "No numbers you trust", body: "Revenue, pending payments and expenses live in different places." },
    ],
    fit: [
      { title: "Lead assignment", body: "Every inquiry has one owner; reassign in a click.", href: "/features/lead-management" },
      { title: "Staff permissions", body: "Give each login access to what they need.", href: "/features/customer-management" },
      { title: "Dashboard", body: "Bookings, monthly revenue, pending payments and expenses together.", href: "/features/reports" },
    ],
    plan: "Growth — up to 10 team logins on one shared WhatsApp number.",
    faqs: [
      {
        q: "What happens to a lead when a staff member leaves?",
        a: "Leads, chats and bookings belong to the agency account. Before removing a staff login you reassign their leads to someone else.",
      },
      {
        q: "Can I track office expenses too?",
        a: "Yes. Log expenses by category and link them to a trip or keep them general, alongside your bookings and revenue.",
      },
    ],
    related: ["/features/lead-management", "/features/whatsapp-automation", "/pricing"],
  },
  {
    slug: "outbound-travel-agencies",
    label: "International & outbound agencies",
    metaTitle: "CRM for Outbound & International Travel Agencies | EzzySync",
    metaDescription:
      "Software for Indian agencies selling international packages: flight-inclusive itineraries, long follow-up cycles, instalment tracking and hotel vouchers.",
    h1: "CRM for outbound and international travel agencies",
    intro:
      "Dubai, Bali, Thailand and Europe packages carry bigger tickets, longer lead times and more paperwork than a weekend in Goa. EzzySync keeps the long sales cycle, the flight-inclusive itinerary and every instalment in one place.",
    pains: [
      { title: "Long cycles, cold leads", body: "A Europe inquiry can take weeks to close, and it goes quiet if nobody follows up on time." },
      { title: "Itineraries without the flights", body: "Flights sit in one email, hotels in another document, and the client gets three attachments." },
      { title: "Instalments nobody is adding up", body: "An advance, a visa-time payment and a final balance, spread over months and three bank screenshots." },
    ],
    fit: [
      { title: "Flight-inclusive day-wise plans", body: "Add flights, transfers, hotels and sightseeing to one itinerary and share it as a PDF or mobile link.", href: "/features/itinerary-builder" },
      { title: "Every instalment on the booking", body: "Each payment has its method, date and reference, and the balance is always worked out.", href: "/features/payment-tracking" },
      { title: "Follow-ups for long cycles", body: "Every open international lead has an owner and a next follow-up date.", href: "/features/follow-up-automation" },
    ],
    plan: "Growth for sales teams of up to 10; Starter for up to 3.",
    faqs: [
      {
        q: "Can EzzySync add TCS to invoices for overseas packages?",
        a: "No. EzzySync doesn't calculate GST or TCS. The invoice shows your GSTIN, the package total, the amount paid and the balance; tax on overseas packages is worked out in your accounting software with your accountant.",
      },
      {
        q: "Can I put flights in the itinerary?",
        a: "Yes. The itinerary builder takes flight details along with day-wise sightseeing, transfers and hotels, so the client gets one document.",
      },
      {
        q: "Does EzzySync handle visa applications?",
        a: "No. There is no visa module. EzzySync covers the inquiry, itinerary, quote, invoice, payments and vouchers for the trip.",
      },
    ],
    related: ["/features/itinerary-builder", "/blog/streamline-travel-agency-billing", "/pricing"],
  },
  {
    slug: "honeymoon-specialists",
    label: "Honeymoon specialists",
    metaTitle: "CRM for Honeymoon Travel Specialists | EzzySync",
    metaDescription:
      "For agencies that sell honeymoon packages: quote several hotel options, revise itineraries fast, track the couple's approval and collect the advance.",
    h1: "A CRM for honeymoon package specialists",
    intro:
      "Honeymoon couples compare hotels, ask for three revisions and decide together, often months ahead of the wedding. EzzySync keeps every version of the plan, the approval status and the advance on one booking, so the sale doesn't stall between revisions.",
    pains: [
      { title: "Revision after revision", body: "Each change to the resort or the room type means rebuilding the quote from scratch." },
      { title: "Decisions that drift", body: "Couples go quiet for weeks around the wedding, and nobody remembers to check back." },
      { title: "Advances to chase", body: "Bookings are made months out, and the balance due before travel is easy to lose track of." },
    ],
    fit: [
      { title: "Reusable destination plans", body: "Start from a saved Maldives or Bali plan and change only what the couple asked for.", href: "/features/itinerary-builder" },
      { title: "Approval tracking", body: "See which quotes the client has approved and which are still waiting.", href: "/features/itinerary-builder" },
      { title: "Advance and balance per booking", body: "Log the advance and every instalment, and see what is due before travel.", href: "/features/booking-management" },
    ],
    plan: "Starter for a planner with up to 2 helpers; Growth when a bigger team handles couples.",
    faqs: [
      {
        q: "Can I send a couple more than one hotel option?",
        a: "Yes. Build the itinerary with the options they asked about and share it as a PDF or mobile link. Revising a saved plan is quicker than starting a new one.",
      },
      {
        q: "Can I keep a saved honeymoon itinerary for a destination?",
        a: "Yes. Save destination templates and reuse them for the next couple, changing only the dates, hotels and price.",
      },
    ],
    related: ["/features/itinerary-builder", "/free-itinerary-builder", "/blog/chatgpt-itinerary-travel-agents"],
  },
  {
    slug: "corporate-travel",
    label: "Corporate travel desks",
    metaTitle: "CRM for Agencies Handling Corporate Travel | EzzySync",
    metaDescription:
      "For travel agencies serving corporate clients: one profile per traveller, invoices with your GSTIN, part payments and vouchers for offsites and trips.",
    h1: "CRM for travel agencies that handle corporate travel",
    intro:
      "Corporate clients send repeat requests from the same people, expect a proper invoice every time and often pay in parts. EzzySync gives the agency behind those trips one record per traveller and a clean paper trail per booking.",
    pains: [
      { title: "Repeat travellers, retyped every time", body: "The same employees' details are entered again for each trip." },
      { title: "Invoices the accounts team rejects", body: "Missing GST details or inconsistent invoice numbers mean rework." },
      { title: "Part payments across trips", body: "It's hard to see which payment covers which booking." },
    ],
    fit: [
      { title: "One profile per traveller", body: "Past trips, quotes, bookings and payments on each traveller's profile.", href: "/features/customer-management" },
      { title: "Invoices with your GSTIN", body: "Your logo, GSTIN, terms and footer on every invoice, downloadable as PDF.", href: "/features/travel-agency-invoicing" },
      { title: "Receipts per booking", body: "Log several part payments against a booking and see the balance.", href: "/features/booking-management" },
    ],
    plan: "Growth for a team of up to 10; Enterprise for multi-branch corporate desks.",
    faqs: [
      {
        q: "Does EzzySync manage employee travel approvals or expense policies?",
        a: "No. EzzySync is a CRM for the travel agency, not a corporate booking tool. It handles the agency's inquiries, itineraries, quotes, invoices, payments and vouchers for those trips.",
      },
      {
        q: "Can I record several payments against one corporate booking?",
        a: "Yes. Log each part payment as a receipt on the booking and the balance updates.",
      },
    ],
    related: ["/features/customer-management", "/features/booking-management", "/contact"],
  },
];

featurePages.push(...moreFeaturePages);

/** How the features are grouped on /features and in the footer. */
export const featureGroups = [
  { title: "Leads and WhatsApp", slugs: ["lead-management", "whatsapp-automation", "ai-whatsapp-chatbot", "whatsapp-broadcast", "follow-up-automation", "customer-management"] },
  { title: "Itineraries and quotes", slugs: ["itinerary-builder", "ai-itinerary-generator", "trip-costing"] },
  { title: "Bookings and operations", slugs: ["booking-management", "hotel-inventory", "group-tour-management", "travel-vouchers", "b2b-travel-agents"] },
  { title: "Money", slugs: ["travel-agency-invoicing", "payment-tracking", "reports"] },
  { title: "Team and automation", slugs: ["team-management", "automation"] },
];

// Merge the long-form copy from ./pageDepth.js into the pages that have it.
featurePages.forEach((p, i) => (featurePages[i] = withDepth(`/features/${p.slug}`, p)));
solutionPages.forEach((p, i) => (solutionPages[i] = withDepth(`/solutions/${p.slug}`, p)));

export const featuresByGroup = featureGroups.map((g) => ({ ...g, pages: g.slugs.map((s) => featurePages.find((p) => p.slug === s)) }));

export const getFeaturePage = (slug) => featurePages.find((p) => p.slug === slug);
export const getSolutionPage = (slug) => solutionPages.find((p) => p.slug === slug);
