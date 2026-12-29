/**
 * Long-form copy for pages that were too thin to rank: the audience's
 * problem, how EzzySync fits their day, a worked example and extra FAQs.
 * Keyed by site path and merged into the page data in seoPages.js and
 * comparePages.js; /solutions and /contact read it directly.
 *
 * Rules (same as seo/product-facts.md):
 * - Claim only what the product does today. No TCS calculation, no automatic
 *   follow-up messages, no rankings, customer counts or unverified statistics.
 * - Worked examples are illustrations, not case studies: no customer names.
 *   GST, totals, per-person prices and balances are computed by
 *   components/seo/DeepDive.js from `base`, `pax` and `advance`.
 * - Copy is unique per page. Don't paste a paragraph from one page into another.
 * - Inline links use [text](/path) and render as internal links.
 */
import { PLAN_PRICE_LABEL } from "@/data/plans";

export const pageDepth = {
  /* ------------------------------------------------------------ solutions */
  "/solutions/travel-agencies": {
    story: {
      problem: [
        "A retail agency selling holiday packages runs on speed. A family asks about Goa at 9pm, a couple wants Manali options by tomorrow, and an Instagram ad brings in twenty chats over a weekend. Each one needs a reply, a plan and a price before the traveller asks the agency down the road.",
        "The tools most agencies start with weren't built for that loop. Chats sit on whichever phone received them, the package lives in a Word file that gets retyped for every client, and the only follow-up system is someone's memory. When the person who handled the inquiry is busy or on leave, the lead simply waits.",
      ],
      workflowTitle: "How an agency's day runs in EzzySync",
      workflow: [
        "Inquiries from WhatsApp, Instagram DMs and your website form land in one lead list with their source, destination and budget, and each gets an owner. The chats come into a [shared WhatsApp inbox](/features/whatsapp-automation) on your business number, so any agent can pick up a conversation with its history attached.",
        "To quote, the agent duplicates a saved package in the [itinerary builder](/features/itinerary-builder), changes the dates, hotels and pax, and sends a PDF or mobile link with the package price on it. Every open lead gets a follow-up date, and each morning the [follow-up list](/features/follow-up-automation) shows who to call, with one tap to open the chat. When the client says yes, the lead converts to a booking with the advance and balance on it. Plans start at Starter; see [pricing](/pricing) for what each includes.",
      ],
    },
    example: {
      title: "A Goa family package, from chat to advance",
      brief: "A family of four (2 adults, 2 children) messages on WhatsApp asking for Goa, 3 nights / 4 days in late December, with a beach-side hotel and airport transfers.",
      baseLabel: "Goa 3N/4D package, 4 pax",
      base: 48000,
      pax: 4,
      advance: 15000,
      balanceLabel: "Balance due 7 days before travel",
      steps: [
        "Day 1, evening: the chat becomes a lead tagged WhatsApp, Goa, ₹50,000 budget, assigned to an agent.",
        "Day 1, within the hour: the agent duplicates last month's Goa plan, swaps the hotel and sends the quote as a mobile link.",
        "Day 3: the lead is on the follow-up list; the agent messages from the list and answers a question about the room type.",
        "Day 4: the client says yes; the lead is converted to a booking and the ₹15,000 advance is logged.",
      ],
    },
    faqs: [
      {
        q: "Can several agents reply from the same WhatsApp number?",
        a: "Yes, on every plan. Your number runs on the official WhatsApp Cloud API with a shared team inbox, and every chat is linked to its lead.",
      },
      {
        q: "Can I reuse a package I sell every month?",
        a: "Yes. Duplicate any saved itinerary, change the days, hotels and price, and share the new version as a link or PDF.",
      },
      {
        q: "Which plan suits a retail agency?",
        a: "Starter if up to three people handle clients; Growth for teams of up to ten or heavy AI use. Both include every feature and unlimited leads and bookings.",
      },
    ],
    related: ["/features/whatsapp-automation", "/features/itinerary-builder", "/features/follow-up-automation", "/pricing"],
  },

  "/solutions/tour-operators": {
    story: {
      problem: [
        "A tour operator or DMC sells the same product many times over: a fixed Kerala departure, a Rajasthan circuit, a set of contracted hotels. The margin depends on every cost being right, and the costs change by season, by room category and by how many seats actually sell.",
        "Usually those numbers live in separate places. Hotel tariffs sit in one sheet, the departure's seat count in another, and the quote is built in a third file. A rate updated in one place and not the other, or a departure that fills more slowly than planned, shows up as a thin margin only after the trip has run.",
      ],
      workflowTitle: "Operations next to sales, in one system",
      workflow: [
        "Your [hotel inventory](/features/hotel-inventory) holds each property's room categories with separate cost and selling rates, plus sales and reservations contacts. Pick a hotel on a booking and the nightly rate comes from it, season included. Fixed departures are set up as [tour batches](/features/group-tour-management) with a seat capacity, and every booking linked to a batch updates the seats filled.",
        "Once a booking is confirmed, [booking management](/features/booking-management) tracks each hotel's confirmation status and voucher number, generates driver duty slips and records the advance and instalments. Expenses are logged against the trip, and [costing templates](/features/trip-costing) for your regular packages show the margin before you quote, not after. Multi-branch operators can talk to us about Enterprise on the [pricing page](/pricing).",
      ],
    },
    example: {
      title: "A Kerala fixed departure: seats, rates and margin",
      brief: "A 6 nights / 7 days Kerala departure with 24 seats, sold at ₹27,000 per person before GST. Your cost per seat from contracted hotel, houseboat and transport rates is ₹21,500. Eighteen seats are booked.",
      baseLabel: "18 seats × ₹27,000",
      base: 486000,
      pax: 18,
      steps: [
        "The departure is a tour batch: 24 seats, 18 filled, 6 still open.",
        "Each booking links to the batch and carries its own advance and balance.",
        "Hotel stays show pending or confirmed with a voucher number per property.",
        "Costing: ₹27,000 − ₹21,500 leaves ₹5,500 a seat, or ₹99,000 across 18 seats before overheads.",
      ],
      note: "GST shown at 5% for tour-operator packages (SAC 998555). Confirm the rate that applies to your business with your accountant.",
    },
    faqs: [
      {
        q: "Can I send hotel vouchers and driver duty slips from a booking?",
        a: "Yes. Each booking holds the hotel and room per stay with a confirmation status and voucher number, and driver duty slips are generated from it.",
      },
      {
        q: "Can I see my margin before I send a quote?",
        a: "Yes. Use costing templates for your regular packages and log expenses per trip, so cost and selling price are side by side.",
      },
      {
        q: "Does EzzySync connect to hotel or flight booking systems?",
        a: "No. There is no GDS or supplier booking integration. You keep your contracted rates in the hotel inventory and record confirmations on the booking.",
      },
    ],
    related: ["/features/b2b-travel-agents", "/features/booking-management", "/features/itinerary-builder", "/features/lead-management", "/pricing"],
  },

  "/solutions/travel-consultants": {
    story: {
      problem: [
        "An independent consultant does everything: answers the inquiry, researches the hotels, builds the plan, sends the invoice and chases the balance. Most of it happens on a phone between other tasks, which means the details live in chats, screenshots and memory.",
        "That works until it doesn't. A client asks for a revision and the old version is three chats back. A follow-up slips past the date the client said they'd decide. A quote goes out as a Word file next to an agency that sends a polished PDF. None of it is about skill; it's about having no system behind the work.",
      ],
      workflowTitle: "A one-person agency, organised",
      workflow: [
        "On Starter every inquiry becomes a lead with a follow-up date, and the [follow-up list](/features/follow-up-automation) tells you each morning who is due, with one tap to open the WhatsApp chat. Nothing depends on remembering.",
        "Quotes come from the [itinerary builder](/features/itinerary-builder): day-wise plans with hotels, transfers and sightseeing, your price on top, shared as a PDF or mobile link. When the client says yes, the booking keeps the advance, the instalments and the balance, and the [invoice](/features/travel-agency-invoicing) with your GSTIN comes from the same record. Starter includes 3 logins and unlimited leads; the [pricing page](/pricing) lists everything in it.",
      ],
    },
    example: {
      title: "A Rajasthan trip for a couple, quoted and tracked",
      brief: "A couple asks for Jaipur, Jodhpur and Udaipur, 5 nights / 6 days in February, heritage hotels and a private car.",
      baseLabel: "Rajasthan 5N/6D, 2 pax",
      base: 62000,
      pax: 2,
      advance: 20000,
      steps: [
        "You add the lead from the chat, with a follow-up date two days out.",
        "You build the day-wise plan, add the three hotels and the car, and share the quote link.",
        "On the follow-up day the lead is on your list; the couple asks to swap the Udaipur hotel and you send a revised version.",
        "They accept; the booking records the ₹20,000 advance and shows the balance until it is paid.",
      ],
    },
    faqs: [
      {
        q: "Is EzzySync too much for one person?",
        a: "No. Starter works the same for one person as for three, and you can ignore the team features. Leads, itineraries, quotes and payments work the same way.",
      },
      {
        q: "Can I try it before paying?",
        a: "Yes. Every plan starts with a free trial and no card is needed, so you can run real inquiries through it first.",
      },
    ],
    related: ["/features/follow-up-automation", "/features/itinerary-builder", "/features/booking-management", "/pricing"],
  },

  "/solutions/small-travel-businesses": {
    story: {
      problem: [
        "The jump from one person to three is where most small travel businesses feel the strain. The owner used to know every client. Now two staff reply on WhatsApp, quotes go out without the owner seeing them, and the Excel sheet has three versions saved on three laptops.",
        "The symptoms are familiar: a client gets two different prices from two people, a lead goes cold because each person assumed the other had it, and the month-end question \"how much is still owed to us?\" takes an afternoon to answer. The business has grown; the tools haven't.",
      ],
      workflowTitle: "One shared system for a team of 2 to 5",
      workflow: [
        "Every inquiry has one owner in [lead management](/features/lead-management), and the owner of the business can reassign it in a click. The whole team works from one WhatsApp number through the [shared inbox](/features/whatsapp-automation), so the client always talks to the agency, not to one person's phone.",
        "Each staff login has its own permissions, and the dashboard shows bookings, monthly revenue and pending payments together. Expenses are logged by category, per trip or general. When someone leaves, their leads are reassigned before the login is removed, so nothing goes with them. Starter covers 3 logins and Growth 10; see [pricing](/pricing).",
      ],
    },
    example: {
      title: "A group of six to Manali, handled by a team of three",
      brief: "Six friends ask for Manali, 4 nights / 5 days in May, at ₹14,500 per person before GST. The inquiry arrives on the shared WhatsApp number while the owner is travelling.",
      baseLabel: "Manali 4N/5D, 6 pax × ₹14,500",
      base: 87000,
      pax: 6,
      advance: 30000,
      steps: [
        "The inquiry lands as a lead and is assigned to the agent who handles Himachal.",
        "The agent sends the quote from a saved Manali plan; the owner sees it on the lead without asking.",
        "The group pays ₹30,000 as an advance; it is logged on the booking.",
        "The dashboard's pending payments shows the balance until the group pays the rest.",
      ],
    },
    faqs: [
      {
        q: "Can I see what each team member is working on?",
        a: "Yes. Filter leads and follow-ups by team member, and each lead shows its owner and history.",
      },
      {
        q: "Do we need separate WhatsApp numbers for each agent?",
        a: "No. The team shares one business number through the team inbox, and chats stay linked to their leads.",
      },
    ],
    related: ["/features/lead-management", "/features/whatsapp-automation", "/features/customer-management", "/pricing"],
  },

  "/solutions/outbound-travel-agencies": {
    story: {
      problem: [
        "International packages are a different sale from a domestic weekend. The ticket size is larger, the client compares several agencies, and the decision can take weeks while they check leave, visas and prices. An inquiry that isn't followed up on time quietly goes to whoever called last.",
        "The paperwork is heavier too. Flights, hotels and transfers come from different suppliers, and clients expect one clear document, not three attachments. On top of that, the advance often has to be collected well before travel, and the balance tracked until the departure date.",
      ],
      workflowTitle: "Long sales cycles, kept on track",
      workflow: [
        "Every open international lead has an owner and a next follow-up date, and the [follow-up list](/features/follow-up-automation) brings it back on the day it is due, however many weeks the client takes. The lead keeps the full history, so whoever calls knows what was quoted last.",
        "The [itinerary builder](/features/itinerary-builder) takes flights, transfers, hotels and day-wise sightseeing in one plan, shared as a PDF or mobile link. Once the client confirms, [booking management](/features/booking-management) records the advance and each instalment and shows what is due before departure, with an invoice from the booking. Compare plans on the [pricing page](/pricing).",
      ],
    },
    example: {
      title: "A Bali honeymoon-season package, quoted two months out",
      brief: "A couple asks for Bali, 6 nights / 7 days with flights from Mumbai, about two months before travel.",
      baseLabel: "Bali 6N/7D incl. flights, 2 pax",
      base: 146000,
      pax: 2,
      advance: 50000,
      steps: [
        "Week 1: the inquiry becomes a lead and the agent sends a flight-inclusive day-wise plan.",
        "Weeks 2 to 4: three follow-ups come up on the list; one revision swaps the Ubud villa.",
        "Week 5: the couple confirms and pays a ₹50,000 advance, logged on the booking.",
        "Before departure: the balance is on the booking until it is paid, and hotel vouchers are recorded per stay.",
      ],
      note: "GST shown at 5% for tour-operator packages (SAC 998555). Tax collected at source (TCS) on overseas packages is not part of this example; confirm what applies with your accountant.",
    },
    faqs: [
      {
        q: "Can I keep a ready Dubai or Thailand plan to reuse?",
        a: "Yes. Save an itinerary per destination and duplicate it for each client, changing only the dates, hotels, flights and price.",
      },
    ],
    related: ["/features/itinerary-builder", "/features/follow-up-automation", "/features/booking-management", "/pricing"],
  },

  "/solutions/honeymoon-specialists": {
    story: {
      problem: [
        "Selling honeymoons means selling to two people who decide together, usually while planning a wedding. They want to compare resorts, ask about room upgrades and transfers, and come back after the family has weighed in. A quote can go through three or four versions before anyone says yes.",
        "Each revision costs time if the plan has to be rebuilt by hand, and between revisions the couple can go quiet for weeks. Then, because these trips are often booked months ahead, the balance due before travel is easy to lose track of in a busy wedding season.",
      ],
      workflowTitle: "Revisions without rebuilding",
      workflow: [
        "Start from a saved destination plan in the [itinerary builder](/features/itinerary-builder), change the resort or room type the couple asked about, and send a new version as a PDF or mobile link. The lead's stage shows which couples have confirmed and which are still deciding.",
        "Every couple gets a next follow-up date, so a quiet lead comes back on the [follow-up list](/features/follow-up-automation) instead of being forgotten. When they confirm, [booking management](/features/booking-management) holds the advance, the instalments and the balance due before travel. See the [pricing page](/pricing) for Starter and Growth.",
      ],
    },
    example: {
      title: "An Andaman honeymoon with two resort options",
      brief: "A couple asks for Andaman, 5 nights / 6 days in November, and wants to compare a standard room with a sea-view room. Option A comes to ₹78,000 and option B to ₹92,000 before GST; they choose B.",
      baseLabel: "Andaman 5N/6D, sea-view, 2 pax",
      base: 92000,
      pax: 2,
      advance: 30000,
      balanceLabel: "Balance due 15 days before travel",
      steps: [
        "You duplicate your saved Andaman plan and send both options.",
        "The couple goes quiet during wedding preparations; the lead returns on your follow-up list a week later.",
        "They pick the sea-view option and approve the revised quote.",
        "The ₹30,000 advance is logged and the booking shows the balance due before travel.",
      ],
    },
    faqs: [
      {
        q: "Can I see which couples have confirmed?",
        a: "Yes, from the pipeline. Your agent moves the lead to Won when the couple confirms, so approved honeymoons and open ones sit in different columns. The quote link itself has no accept button.",
      },
      {
        q: "Can I record the advance months before the trip?",
        a: "Yes. Log the advance and each instalment on the booking whenever they are paid, and the balance updates.",
      },
    ],
    related: ["/features/itinerary-builder", "/features/follow-up-automation", "/features/booking-management", "/pricing"],
  },

  "/solutions/corporate-travel": {
    story: {
      problem: [
        "Agencies that handle corporate travel deal with repeat clients and stricter paperwork. The same company sends requests for the same employees again and again, the accounts team expects a correct invoice every time, and payment often comes in parts or after the trip.",
        "When traveller details are retyped for each trip and invoices are made by hand, errors creep in: a wrong GSTIN, an invoice number out of sequence, a part payment applied to the wrong booking. Each mistake means a rejected invoice and a delayed payment.",
      ],
      workflowTitle: "Repeat requests, clean paperwork",
      workflow: [
        "Each traveller has one profile in [customer management](/features/customer-management) with past trips, quotes, bookings and payments, so a repeat request starts with the details already there. The quote for an offsite or a team trip comes from the [itinerary builder](/features/itinerary-builder) with a per-person price.",
        "Confirmed trips become bookings in [booking management](/features/booking-management), where invoices carry your GSTIN, terms and footer and download as PDF. EzzySync does not work out the GST split, so if a client needs one, raise that tax invoice from your accounting software. Part payments are logged as receipts against the right booking, and the balance is always visible. Enterprise covers multi-branch desks; see [pricing](/pricing).",
      ],
    },
    example: {
      title: "A team offsite in Jaipur, paid in two parts",
      brief: "A company books a 2 nights / 3 days offsite in Jaipur for 18 employees at ₹11,000 per person before GST, paying half on confirmation and the rest after the trip.",
      baseLabel: "Jaipur 2N/3D offsite, 18 pax",
      base: 198000,
      pax: 18,
      advance: 100000,
      advanceLabel: "Paid on confirmation",
      balanceLabel: "Due after the trip",
      steps: [
        "The request comes from a returning client; their profile already has past trips and billing details.",
        "You send a quote with the per-person price; the company approves it by email.",
        "The booking gets an invoice with your GSTIN, and the first payment is logged against it.",
        "After the trip, the second payment is logged against the same booking and the balance reaches zero.",
      ],
    },
    faqs: [
      {
        q: "Can I keep invoice numbers in my own series?",
        a: "The number is made from the booking ID (INV-, then the booking ID), so each booking has one. You set the invoice title, colour, terms and footer in Settings; a custom number series is not available.",
      },
      {
        q: "Can I find all trips for one traveller?",
        a: "Yes. Search by name, phone or email and the profile lists their trips, quotes, bookings and payments.",
      },
    ],
    related: ["/features/customer-management", "/features/booking-management", "/features/itinerary-builder", "/pricing"],
  },

  /* ------------------------------------------------------------- features */
  "/features/lead-management": {
    story: {
      problemTitle: "Inquiries arrive everywhere; bookings come from one list",
      problem: [
        "A travel agency's inquiries don't arrive in one place. A WhatsApp message after an ad, an Instagram DM, a website form at midnight, a walk-in, a referral who calls the owner directly. Each lands with whoever happened to see it, and the only shared record is an Excel sheet someone updates when they remember.",
        "That's where bookings leak. Two agents answer the same client, a DM sits unread over the weekend, and nobody can say which channel actually brings paying travellers.",
      ],
      workflowTitle: "From first message to a won lead",
      workflow: [
        "WhatsApp messages (including from click-to-WhatsApp ads), Instagram DMs, Facebook and Instagram lead ad forms, connected Google Sheets and your website form become leads on their own. Walk-ins, calls, referrals and Google Ads leads are added in seconds and tagged with their source, and your old sheet comes in by CSV. The [integrations page](/integrations) shows how each one connects. Each lead has a destination, a budget and one owner, and agents reply from the [shared WhatsApp inbox](/features/whatsapp-automation).",
        "Leads move across a drag-and-drop pipeline with the total value per stage, so stuck inquiries stand out. If you are still working from a sheet, start with our [free lead tracker and routine](/blog/how-to-manage-travel-agency-leads). Every open lead gets a next date on the [follow-up list](/features/follow-up-automation), and a won lead turns into an itinerary and quote in the [itinerary builder](/features/itinerary-builder). Every plan includes unlimited leads; see [pricing](/pricing).",
      ],
    },
    example: {
      title: "A Ladakh inquiry from an Instagram DM",
      brief: "A couple replies to your Ladakh reel in Instagram DMs on a Saturday night, asking about 6 nights / 7 days in July with a budget around ₹60,000.",
      baseLabel: "Ladakh 6N/7D, 2 pax",
      base: 58000,
      pax: 2,
      advance: 20000,
      steps: [
        "Saturday: the DM becomes a lead tagged Instagram, Ladakh, ₹60,000, and is assigned to the agent who sells the Himalayas.",
        "Monday: the agent gathers dates and room preferences and moves it to Qualified.",
        "Tuesday: the quote goes out and the lead's value shows in that stage's total.",
        "Thursday: the couple pays the advance; the lead is marked Won and the source report counts one more Instagram booking.",
      ],
    },
    faqs: [
      {
        q: "Can leads from Facebook lead ads or Google Ads come in automatically?",
        a: "Facebook and Instagram lead ads: yes. Connect your Facebook page once and every lead form submission becomes a lead, shared across your team or sent to one agent. Google Ads has no direct connection; add those leads by hand, by CSV, or through a connected Google Sheet.",
      },
      {
        q: "Can I change the pipeline stages?",
        a: "Leads move through stages such as New, Contacted, Qualified, Negotiating, Future Plan, Won and Lost by drag and drop, with the total value shown for each stage.",
      },
    ],
    related: ["/features/whatsapp-automation", "/features/follow-up-automation", "/features/itinerary-builder", "/pricing"],
  },

  "/features/whatsapp-automation": {
    story: {
      problemTitle: "WhatsApp is where travellers book, and where chats get lost",
      problem: [
        "Indian travellers ask about trips on WhatsApp first. For most agencies that means the conversation happens on an agent's personal phone: the photos, the budget, the change of dates, the screenshot of the payment. The agency only knows what the agent remembers to tell it.",
        "The cost shows up later. When the agent is on leave the client waits; when they leave the company the chat history goes with them; and when two people message the same client, the client hears two different prices. None of that is visible until a booking is lost.",
      ],
      workflowTitle: "One business number, every chat on its lead",
      workflow: [
        "Connect your own number through the official Meta WhatsApp Cloud API, and your team replies from a shared inbox. Each chat is linked to its lead in [lead management](/features/lead-management), so whoever opens it sees the source, budget, owner and history.",
        "From the same screen agents share a day-wise plan or quote PDF from the [itinerary builder](/features/itinerary-builder), and after the client confirms, the invoice from [booking management](/features/booking-management) goes to the same chat. EzzySync adds no per-message markup; Meta's own conversation charges apply. For the words themselves, copy from our [WhatsApp message templates for travel agents](/blog/whatsapp-message-templates-travel-agents). Plans are on the [pricing page](/pricing).",
      ],
    },
    example: {
      title: "A Darjeeling trip handled by two agents on one number",
      brief: "Three friends message your business number about Darjeeling and Gangtok, 5 nights / 6 days in October. The first agent goes on leave halfway through.",
      baseLabel: "Darjeeling & Gangtok 5N/6D, 3 pax",
      base: 45000,
      pax: 3,
      advance: 15000,
      steps: [
        "The chat opens in the shared inbox and is linked to a new lead with its owner.",
        "The agent sends the day-wise plan as a mobile link from the same screen.",
        "The agent goes on leave; the lead is reassigned and the second agent reads the full chat before replying.",
        "The group confirms; the ₹15,000 advance is logged and the invoice is sent to the same WhatsApp chat.",
      ],
    },
    faqs: [
      {
        q: "Can I message a client who hasn't written in the last 24 hours?",
        a: "On an official Cloud API number, only with a message template Meta has approved. EzzySync shows when the 24-hour window has closed and lets you pick an approved template. The client should also have agreed to hear from you on WhatsApp.",
      },
      {
        q: "What happens to the chats if an agent leaves?",
        a: "Chats belong to the agency's number and stay linked to their leads. Reassign the agent's leads and the next person sees the full history.",
      },
      {
        q: "Can I send itineraries and invoices on WhatsApp?",
        a: "Yes. Share itinerary links, quote PDFs and invoices to the client's WhatsApp from the lead or booking.",
      },
    ],
    related: ["/features/lead-management", "/features/itinerary-builder", "/features/booking-management", "/pricing"],
  },

  "/features/itinerary-builder": {
    story: {
      problemTitle: "The quote is the sale, and it takes too long to build",
      problem: [
        "A traveller usually asks two or three agencies for the same trip. The one that replies first with a clear day-wise plan and a believable price is often the one that gets the booking. Yet in most agencies the itinerary is rebuilt in Word or Canva for every client, and every small change means editing it again.",
        "The price is the other half. Hotel rates sit in a separate sheet, GST is worked out on a calculator, and the per-person figure is done by hand. A slip in any of them either loses money or loses the client's trust.",
      ],
      workflowTitle: "Plan, price and send from one screen",
      workflow: [
        "Start from the lead in [lead management](/features/lead-management), or duplicate a saved plan for the same destination. Lay out each day with sightseeing, hotel stays, transfers and flights, plus inclusions and exclusions. Hotel cost and selling rates come from your hotel inventory, so the margin is visible before you send.",
        "Set one package price, or a price per pickup point. Share a link that opens cleanly on a phone, or a PDF with your agency details. EzzySync shows the price you enter and does not add GST to it. When the client confirms, the trip and price carry into [booking management](/features/booking-management). Compare plans on the [pricing page](/pricing), or try the [free itinerary builder](/free-itinerary-builder) without an account.",
      ],
    },
    example: {
      title: "A Meghalaya family trip, quoted and revised",
      brief: "A family of four asks for Shillong, Cherrapunji and Dawki, 5 nights / 6 days in March. After the first quote they ask to swap one hotel.",
      baseLabel: "Meghalaya 5N/6D, 4 pax",
      base: 64000,
      pax: 4,
      advance: 20000,
      steps: [
        "You duplicate your saved Meghalaya plan and change the dates and pax.",
        "Each day lists sightseeing, the hotel and the transfer; inclusions and exclusions are already there.",
        "You enter the final per-person price, tax included, and share the quote as a mobile link.",
        "The family asks for a different Shillong hotel; you swap it, the price recalculates, and they accept the new version.",
      ],
    },
    faqs: [
      {
        q: "Can I show inclusions and exclusions on the quote?",
        a: "Yes. Every itinerary has inclusions and exclusions, and they appear on the PDF and the mobile link.",
      },
    ],
    related: ["/features/ai-itinerary-generator", "/features/booking-management", "/features/lead-management", "/features/follow-up-automation", "/pricing"],
  },

  "/features/follow-up-automation": {
    story: {
      problemTitle: "Most lost bookings were never followed up",
      problem: [
        "Travellers rarely decide on the first quote. They compare, check dates with family and go quiet for a few days. The agency that checks back at the right moment, with something useful to say, usually wins. The one that waits for the client to come back usually doesn't.",
        "In practice, follow-ups live in a notebook, a column in Excel or an agent's head. Busy weeks push them aside, and nobody can see which agent has twenty overdue calls until the leads have already gone cold.",
      ],
      workflowTitle: "Every agent's list, every morning",
      workflow: [
        "After each conversation the agent sets the next follow-up date on the lead in [lead management](/features/lead-management). On that day it appears on their list, grouped into priority today, new leads, pending leads and leads with no action taken, with one tap to call, open WhatsApp or email.",
        "EzzySync reminds and opens the chat; the agent writes the message, so the follow-up sounds like a person, not a broadcast. Managers filter the list by agent and reassign leads that are slipping. Quotes to follow up on come from the [itinerary builder](/features/itinerary-builder), and chats sit in the [shared WhatsApp inbox](/features/whatsapp-automation). Follow-ups are on every plan; see [pricing](/pricing).",
      ],
    },
    example: {
      title: "A Thailand quote that needed three follow-ups",
      brief: "A couple asks for Phuket and Krabi, 5 nights / 6 days with flights, about six weeks before travel. They compare three agencies before deciding.",
      baseLabel: "Thailand 5N/6D incl. flights, 2 pax",
      base: 118000,
      pax: 2,
      advance: 40000,
      steps: [
        "Day 1: the quote goes out and the agent sets a follow-up for Day 3.",
        "Day 3: the lead is on the priority list; one tap opens WhatsApp and the agent answers a question about the Krabi hotel.",
        "Day 7: the next follow-up comes up; the couple asks for a later flight and gets a revised quote the same hour.",
        "Day 9: a final check-in; they accept and pay the ₹40,000 advance.",
      ],
      note: "GST shown at 5% for tour-operator packages (SAC 998555). Tax collected at source (TCS) on overseas packages is not part of this example.",
    },
    faqs: [
      {
        q: "What are the follow-up buckets?",
        a: "Priority today, new leads with no contact yet, pending leads and leads where no action has been taken, so the agent knows where to start.",
      },
      {
        q: "Do I need to save a client's number to message them?",
        a: "No. The WhatsApp shortcut opens the chat directly, without saving the number to your phone.",
      },
      {
        q: "Is there a history of past follow-ups?",
        a: "Yes. Each lead keeps its full activity history, so anyone picking it up can see what was said and when.",
      },
    ],
    related: ["/features/lead-management", "/features/whatsapp-automation", "/features/itinerary-builder", "/pricing"],
  },

  "/features/booking-management": {
    story: {
      problemTitle: "The work after the yes",
      problem: [
        "A client saying yes is the start of the paperwork, not the end. Hotels have to be confirmed one by one, vouchers issued, transfers arranged, the advance recorded and the balance chased before travel. Then an invoice has to go out with the right amounts on it.",
        "When that lives in a mix of emails, a payments column in Excel and a Word invoice template, details slip: a hotel left on pending, an instalment recorded twice, an invoice number out of sequence. Each one is small; together they cost money and trust.",
      ],
      workflowTitle: "One booking holds the whole trip",
      workflow: [
        "Convert the lead and the booking is pre-filled with the customer, the trip from your [itinerary builder](/features/itinerary-builder) and the price. Each stay gets its hotel and room category, a pending or confirmed status and a voucher number, and driver duty slips cover the transfers. The upcoming trips view lists departures by date.",
        "Advances and instalments are logged with method, date and reference, and the balance due is always visible. Invoices carry your logo, GSTIN and terms and go out as PDF, by email or on WhatsApp. Every booking sits on the traveller's profile in [customer management](/features/customer-management). See [pricing](/pricing) for plans.",
      ],
    },
    example: {
      title: "A Varanasi family trip from yes to invoice",
      brief: "A family of five confirms Varanasi and Sarnath, 3 nights / 4 days, with two hotels and airport transfers.",
      baseLabel: "Varanasi 3N/4D, 5 pax",
      base: 40000,
      pax: 5,
      advance: 12000,
      steps: [
        "The lead is converted to a booking; both hotels are added with room categories.",
        "The first hotel confirms and its voucher number is saved; the second stays pending until the next day.",
        "The ₹12,000 advance is logged; a driver duty slip is generated for the airport pickup.",
        "The invoice goes out on WhatsApp with your GSTIN on it, and the balance stays on the booking until it's paid.",
      ],
    },
    faqs: [
      {
        q: "Can I see all trips departing this week?",
        a: "Yes. The upcoming trips view lists bookings by departure date.",
      },
    ],
    related: ["/features/itinerary-builder", "/features/customer-management", "/features/lead-management", "/pricing"],
  },

  "/features/automation": {
    story: {
      problemTitle: "Most agency busywork is retyping and remembering",
      problem: [
        "Look at a week in a typical agency and much of the time goes to work that isn't selling: copying a chat into a sheet, retyping the same trip into an itinerary, then a booking, then an invoice; adding up who has paid what; and trying to remember who needed a call back.",
        "Automating all of it isn't the answer either. Travellers notice a canned message. The useful question is which steps a system should do every time, and which should stay with a person.",
      ],
      workflowTitle: "What runs on its own, and what doesn't",
      workflow: [
        "Inquiries from WhatsApp, Instagram DMs and your website form become leads in [lead management](/features/lead-management) without copying. A converted lead fills the booking, the booking total is travellers times price, the booking fills the invoice, and, once you switch them on, departure and balance reminders go out from [booking management](/features/booking-management).",
        "Remembering is automated too: due leads appear on the [follow-up list](/features/follow-up-automation) every morning. Writing to a client who is still deciding is not. The agent sends the follow-up, edits AI itinerary drafts before they go out, and sets the price. Compare what each plan includes on the [pricing page](/pricing).",
      ],
    },
    example: {
      title: "A Dubai package with nothing retyped",
      brief: "A couple asks for Dubai, 4 nights / 5 days with flights, desert safari and a Burj Khalifa visit.",
      baseLabel: "Dubai 4N/5D incl. flights, 2 pax",
      base: 130000,
      pax: 2,
      advance: 50000,
      steps: [
        "Automatic: the WhatsApp message becomes a lead with its source.",
        "Person: the agent builds the plan and sets the per-person price. Automatic: the booking total and the balance due.",
        "Automatic: the converted lead fills the booking and then the invoice. Person: the agent writes the follow-up that closed it.",
        "Person: the agent logs the ₹50,000 advance. Automatic: the balance updates and, with reminders switched on, the couple is reminded 7 days and 2 days before departure.",
      ],
      note: "GST shown at 5% for tour-operator packages (SAC 998555). Tax collected at source (TCS) on overseas packages is not part of this example.",
    },
    faqs: [
      {
        q: "Can EzzySync send payment reminders automatically?",
        a: "Yes, if you switch on automatic reminders in Settings; they are off until you do. A trip with a balance due then gets a payment reminder 7 days and 2 days before departure, and the traveller gets a departure reminder 3 days and 1 day before, on WhatsApp and email. On an official Cloud API number, WhatsApp allows these only if the client messaged you in the last 24 hours; email goes out either way.",
      },
    ],
    related: ["/features/ai-itinerary-generator", "/features/lead-management", "/features/follow-up-automation", "/features/booking-management", "/pricing"],
  },

  "/features/customer-management": {
    story: {
      problemTitle: "Past customers are the easiest booking you're not making",
      problem: [
        "A traveller who booked with you once already trusts you. Yet in most agencies their history is scattered: the old quote is in a chat, the invoice in an email, and the hotel they loved is in someone's memory. When they message again a year later, the agent starts from zero.",
        "Starting from zero costs more than time. The client has to repeat their preferences, the agent may quote a hotel they didn't like, and the personal touch that brought them back is lost.",
      ],
      workflowTitle: "Every trip on one profile",
      workflow: [
        "A customer profile is created from their first lead, and every itinerary, booking, invoice and payment after that is added to it. Search by name, phone or email and the whole history is on one page, alongside the linked WhatsApp conversation.",
        "That history feeds the next sale. Start the new quote in the [itinerary builder](/features/itinerary-builder) knowing their past destinations, hotels and budget, and track the new trip in [booking management](/features/booking-management). Permissions are set per staff login, each agency's data is isolated from other accounts, and bookings export to CSV. Customer profiles are on every plan; see [pricing](/pricing).",
      ],
    },
    example: {
      title: "A repeat family, quoted with their history",
      brief: "A family of four that travelled to Kerala with you last year messages again, this time asking for Coorg, 3 nights / 4 days. Their profile shows the Kerala homestay they rated highly and the budget they spent.",
      baseLabel: "Coorg 3N/4D, 4 pax",
      base: 42000,
      pax: 4,
      advance: 12000,
      steps: [
        "You search their phone number; the profile shows last year's Kerala booking and payments.",
        "You pick a Coorg homestay in the same style and price band, and send the quote.",
        "They accept the first version; the booking is added to the same profile.",
        "The advance is logged, and next year's inquiry starts with two trips of history.",
      ],
    },
    faqs: [
      {
        q: "Is a customer created automatically from a lead?",
        a: "Yes. The customer profile is created from their first lead, and later leads, quotes and bookings attach to it.",
      },
      {
        q: "Can I see a customer's WhatsApp conversation on their profile?",
        a: "Yes. The linked WhatsApp conversation is shown with the customer's trips and quotes.",
      },
      {
        q: "Can I find a customer by phone number?",
        a: "Yes. Search customers by name, phone or email, and the profile opens with all their trips.",
      },
    ],
    related: ["/features/lead-management", "/features/booking-management", "/features/itinerary-builder", "/pricing"],
  },

  /* ------------------------------------------------------------- compare */
  "/compare/excel": {
    story: {
      problemTitle: "Where the spreadsheet starts to cost you",
      problem: [
        "Excel and WhatsApp are free, flexible and already on everyone's phone. For a consultant handling a few inquiries a month, they are enough. The trouble starts quietly as volume grows: a sheet that only one person updates, follow-up dates nobody sees, and quotes rebuilt in Word every time a client changes a hotel.",
        "The cost doesn't show up as a bill. It shows up as the booking that went elsewhere because nobody called back on Thursday, or the half hour spent finding who still owes a balance. Those are the moments to compare the two honestly.",
      ],
      workflowTitle: "What changes when you move across",
      workflow: [
        "Your existing sheet comes across as a CSV import, so the switch doesn't start from zero. From then on, new inquiries from WhatsApp, Instagram and your website form become leads on their own, each with an owner, as described in [lead management](/features/lead-management).",
        `Follow-up dates stop living in a column: the [follow-up list](/features/follow-up-automation) shows who is due each morning. Quotes come from the [itinerary builder](/features/itinerary-builder) as a link or PDF, and payments are recorded on the booking. Starter costs ${PLAN_PRICE_LABEL.STARTER} a month after the free trial; see [pricing](/pricing).`,
      ],
    },
    example: {
      title: "One Ooty inquiry, two ways",
      brief: "A family of four asks for Ooty, 3 nights / 4 days, and wants one change to the hotel after the first quote.",
      baseLabel: "Ooty 3N/4D, 4 pax",
      base: 36000,
      pax: 4,
      advance: 10000,
      steps: [
        "Excel: the chat is copied into the sheet; in EzzySync it becomes a lead with its source and an owner.",
        "Excel: the quote is rebuilt in Word for the hotel change; in EzzySync the saved plan is edited and the same link shows the new version.",
        "Excel: the follow-up depends on someone remembering; in EzzySync it appears on the due day.",
        "Excel: the advance is a UPI screenshot in the chat; in EzzySync it is logged on the booking with the balance.",
      ],
    },
    faqs: [
      {
        q: "Will my team need training to move off Excel?",
        a: "Most of the work is the same: add a lead, build a plan, send a quote. The difference is that it happens in one shared place instead of separate files.",
      },
      {
        q: "Can I keep using WhatsApp the way I do now?",
        a: "Yes. Clients still message you on WhatsApp; the chats are linked to leads, and you can share itineraries, quotes and invoices back to the client's WhatsApp.",
      },
      {
        q: "What does it cost compared with Excel?",
        a: `Excel is free. EzzySync starts at ${PLAN_PRICE_LABEL.STARTER} a month on Starter after the free trial, which covers a team of up to 3; Growth is for up to 10.`,
      },
    ],
    related: ["/features/lead-management", "/features/follow-up-automation", "/features/itinerary-builder", "/pricing"],
  },

  "/compare/generic-crm": {
    story: {
      problemTitle: "Good CRMs, built for a different sale",
      problem: [
        "General-purpose CRMs are mature products, and for many businesses they are the right choice. They model a sale as a contact, a deal and a pipeline, which fits software, real estate or B2B services well.",
        "A travel sale has more pieces. The deal is a day-wise itinerary with hotels, transfers and inclusions; the price may differ by pickup point; and after the client says yes there are hotel confirmations, vouchers, an advance and a balance. In a generic CRM each of those becomes a custom field, a separate app or a spreadsheet beside the CRM.",
      ],
      workflowTitle: "What a travel CRM has built in",
      workflow: [
        "In EzzySync the deal is the itinerary. The [itinerary builder](/features/itinerary-builder) holds the day-wise plan, hotels, flights and inclusions, with the price, and you send it as a PDF or mobile link. The [hotel inventory](/features/hotel-inventory) and [bookings](/features/booking-management) keep cost and selling rates, confirmation status, voucher numbers and part payments.",
        "Leads still move through a drag-and-drop pipeline with values per stage, and WhatsApp chats are linked to leads through the [shared inbox](/features/whatsapp-automation). What you give up is the deep marketing automation and email campaigns of a general CRM. Prices are flat per plan; see [pricing](/pricing).",
      ],
    },
    example: {
      title: "A Sikkim trip in a generic CRM versus EzzySync",
      brief: "Three friends book Gangtok and Pelling, 6 nights / 7 days, staying in three hotels.",
      baseLabel: "Sikkim 6N/7D, 3 pax",
      base: 54000,
      pax: 3,
      advance: 18000,
      steps: [
        "Generic CRM: a deal with a value; the itinerary is a document attached to it. EzzySync: the itinerary is the deal.",
        "Generic CRM: the balance is worked out in a calculator. EzzySync: total and balance are calculated on the booking.",
        "Generic CRM: three hotel confirmations tracked in notes. EzzySync: status and voucher number per hotel on the booking.",
        "Generic CRM: payments in accounting software. EzzySync: advance and balance on the booking.",
      ],
    },
    faqs: [
      {
        q: "Can EzzySync import contacts from my current CRM?",
        a: "Yes. Export your contacts or leads as CSV and import them from the Leads page.",
      },
      {
        q: "Does EzzySync integrate with Zoho, HubSpot or Tally?",
        a: "No. EzzySync does not integrate with other CRMs or accounting software today; bookings can be exported to CSV.",
      },
      {
        q: "Is a generic CRM ever the better choice for a travel business?",
        a: "Yes, if you sell a standard product at a fixed price, rely on email campaigns, and have someone to configure and maintain the CRM.",
      },
    ],
    related: ["/compare/hellogtx", "/features/itinerary-builder", "/features/booking-management", "/features/whatsapp-automation", "/pricing"],
  },

  "/compare/telecrm": {
    story: {
      problemTitle: "A calling CRM and a travel CRM solve different problems",
      problem: [
        "TeleCRM is built around telecalling: lead lists, call logging and follow-up for sales teams that work the phone. If your agency's sales are mostly outbound calls to lead lists, that focus is a real strength.",
        "Most Indian travel agencies sell differently. Inquiries arrive on WhatsApp and Instagram, every sale needs a custom day-wise itinerary with a price, and the work continues after the sale with hotel vouchers, advances and balances. Those steps sit outside a calling CRM and end up in Word, Excel and chat threads.",
      ],
      workflowTitle: "What EzzySync covers for a travel agency",
      workflow: [
        "Inquiries from WhatsApp, Instagram DMs and your website form become leads with an owner, and the [follow-up list](/features/follow-up-automation) shows each agent who is due today with one tap to call or open WhatsApp. EzzySync reminds; your agent writes the message.",
        "From there the [itinerary builder](/features/itinerary-builder) produces the day-wise plan and quote, and [booking management](/features/booking-management) holds confirmations, vouchers, driver duty slips, the advance and the balance. Your own number runs on the official WhatsApp Cloud API. Plans are on the [pricing page](/pricing); check TeleCRM's own site for its current plans and features.",
      ],
    },
    example: {
      title: "A Kashmir inquiry from a click-to-WhatsApp ad",
      brief: "A family of four taps your Kashmir ad and messages on WhatsApp asking for Srinagar, Gulmarg and Pahalgam, 5 nights / 6 days.",
      baseLabel: "Kashmir 5N/6D, 4 pax",
      base: 68000,
      pax: 4,
      advance: 25000,
      steps: [
        "The WhatsApp message becomes a lead tagged with the ad source and assigned to an agent.",
        "The agent sends a day-wise plan with the final price, as a mobile link.",
        "The follow-up comes up two days later; one tap opens the chat and the family confirms.",
        "The booking records the ₹25,000 advance, hotel confirmations and the balance.",
      ],
    },
    faqs: [
      {
        q: "Can I move my leads from TeleCRM to EzzySync?",
        a: "Yes. Export your leads as CSV from your current tool and import them from the Leads page in EzzySync.",
      },
      {
        q: "Does EzzySync have a built-in dialler or call recording?",
        a: "No. EzzySync opens a call in one tap from the lead or follow-up list, but it has no dialler or call recording.",
      },
      {
        q: "Does EzzySync send follow-up messages automatically?",
        a: "No. It lists who is due each day and opens the WhatsApp chat in one tap; your agent writes and sends the message.",
      },
      {
        q: "Which is better if my team mostly makes outbound calls?",
        a: "A calling-first CRM may suit you better. EzzySync is built for WhatsApp-led travel sales with itineraries, quotes and bookings.",
      },
    ],
    related: ["/compare/sembark", "/features/follow-up-automation", "/features/itinerary-builder", "/features/booking-management", "/pricing"],
  },

  "/compare/zoho": {
    story: {
      problemTitle: "Zoho CRM is powerful; travel needs it configured",
      problem: [
        "Zoho CRM is a capable, widely used general-purpose CRM with a large ecosystem of companion apps. For a business that wants to design its own modules, fields and automations, that flexibility is the reason to choose it.",
        "For a travel agency, the flexibility means building travel yourself. Itineraries, hotel rates with cost and selling price, priced travel quotes, vouchers and part payments all have to be modelled with custom modules or separate apps, and someone has to maintain them as the business changes.",
      ],
      workflowTitle: "Travel workflows ready on day one",
      workflow: [
        "EzzySync starts with the travel pieces in place: a lead pipeline with values per stage, the [itinerary builder](/features/itinerary-builder) for day-wise plans and quotes, and [booking management](/features/booking-management) for confirmations, vouchers, advances and invoices with your GSTIN.",
        "WhatsApp is the main channel: your own number on the official Cloud API, and a [shared team inbox](/features/whatsapp-automation) with chats linked to leads. What EzzySync doesn't offer is Zoho's breadth of apps, custom modules or email marketing. Pricing is flat per plan with no add-ons to buy; see [pricing](/pricing), and check Zoho's site for its current editions.",
      ],
    },
    example: {
      title: "A Singapore family holiday, start to finish",
      brief: "A family of four asks for Singapore, 4 nights / 5 days with flights, Sentosa and two theme parks.",
      baseLabel: "Singapore 4N/5D incl. flights, 4 pax",
      base: 220000,
      pax: 4,
      advance: 80000,
      steps: [
        "The inquiry becomes a lead on the pipeline with its value and owner.",
        "The agent builds the flight-inclusive day-wise plan and sends the quote as a PDF.",
        "After one revision the family confirms; the lead is converted to a booking.",
        "The ₹80,000 advance is logged, vouchers are recorded per hotel and the invoice is sent.",
      ],
      note: "GST shown at 5% for tour-operator packages (SAC 998555). Tax collected at source (TCS) on overseas packages is not part of this example.",
    },
    faqs: [
      {
        q: "Can I import my Zoho CRM leads?",
        a: "Yes. Export them as CSV from Zoho and import them from the Leads page in EzzySync.",
      },
      {
        q: "How long does it take to set up EzzySync?",
        a: "The workspace is ready in minutes: import your leads, add your team and send a quote the same day. Connecting your own WhatsApp Cloud API number takes a short setup in Meta's developer portal.",
      },
      {
        q: "Does EzzySync do email marketing like Zoho?",
        a: "No. EzzySync is built around WhatsApp, itineraries, bookings and payments. Keep an email tool if campaigns matter to you.",
      },
      {
        q: "Does EzzySync connect to Zoho Books?",
        a: "No. EzzySync makes booking invoices itself but does not integrate with Zoho Books or other accounting software; bookings export to CSV.",
      },
    ],
    related: ["/compare/telecrm", "/features/itinerary-builder", "/features/booking-management", "/features/whatsapp-automation", "/pricing"],
  },

  /* ---------------------------------------------- /solutions and /contact */
  "/solutions": {
    story: {
      problemTitle: "One CRM, different travel businesses",
      problem: [
        "A retail agency, a DMC, a solo consultant and a five-person team all sell travel, but their days look different. The agency needs speed on WhatsApp, the operator needs rates and departures, the consultant needs fewer things to remember, and the team needs clear ownership.",
        "EzzySync is one product for all of them. The difference is which parts you lean on and which plan fits: Starter for up to three logins, Growth for up to ten, and Enterprise for multi-branch operators.",
      ],
      workflowTitle: "Which parts matter for whom",
      workflow: [
        "Agencies selling packages lean on the [shared WhatsApp inbox](/features/whatsapp-automation) and the [follow-up list](/features/follow-up-automation). Tour operators and DMCs lean on [hotel inventory](/features/hotel-inventory), [tour batches](/features/group-tour-management) and [booking management](/features/booking-management). Consultants and honeymoon planners lean on the [itinerary builder](/features/itinerary-builder) to quote and revise quickly.",
        "Small teams and corporate desks lean on lead ownership, staff permissions and customer profiles. Every plan includes unlimited leads and bookings, day-wise itineraries, quotes and invoices; compare them on the [pricing page](/pricing).",
      ],
    },
    example: {
      title: "The same Kashmir inquiry, three businesses",
      brief: "Four friends ask for Kashmir, 5 nights / 6 days at ₹18,000 per person before GST. A consultant quotes it alone on Starter; an agency assigns it to the agent for north India on Growth; an operator adds the group to an existing Kashmir departure.",
      baseLabel: "Kashmir 5N/6D, 4 pax",
      base: 72000,
      pax: 4,
      steps: [
        "Consultant: the lead, quote and follow-up are on one person's list.",
        "Agency: the lead has an owner, and the chat is in the team inbox on one number.",
        "Operator: the booking links to a tour batch and fills four seats.",
        "All three: the quote carries a per-person price, and the booking tracks the advance and balance.",
      ],
    },
    faqs: [
      {
        q: "Is EzzySync only for large agencies?",
        a: "No. Starter is for teams of up to three, Growth for up to ten, and Enterprise for multi-branch operators.",
      },
      {
        q: "Can I change plans as my business grows?",
        a: "Yes. Move from Starter to Growth when your team grows past three; your leads and bookings stay as they are.",
      },
      {
        q: "Does EzzySync work for domestic and international trips?",
        a: "Yes. Itineraries, quotes, bookings and invoices work the same way for domestic and international packages.",
      },
      {
        q: "Do I need to install anything?",
        a: "No. EzzySync is a web app that works in the browser on a laptop or phone.",
      },
    ],
    related: ["/features/lead-management", "/features/itinerary-builder", "/features/booking-management", "/pricing"],
  },

  "/contact": {
    story: {
      problemTitle: "What a walkthrough covers",
      problem: [
        "A walkthrough is a 15-minute screen share with our team, built around how your agency already works. Bring a real inquiry and we take it from the first WhatsApp message to a day-wise itinerary, a quote and a booking with an advance logged.",
        "We also look at what you have today: your Excel or CSV lead list and how it imports, who on your team needs a login and with which permissions, and whether you want your own number on the WhatsApp Cloud API. You leave knowing which plan fits and what the first week of setup looks like.",
        "Tour operators and DMCs usually want to see the operations side as well: hotel inventory with cost and selling rates, fixed departures as tour batches, and vouchers and driver duty slips from a booking. Tell us in the form what you sell, and we shape the walkthrough around it.",
      ],
      workflowTitle: "Who to talk to, and how",
      workflow: [
        "For a demo or a question about plans, message us on WhatsApp or use the form on this page; we reply within 24 hours. For a multi-branch operation or a large data move, ask about Enterprise, which includes help moving your Excel or CSV data and dedicated onboarding.",
        "If you'd rather explore first, start the free trial with no card, or read how the [itinerary builder](/features/itinerary-builder), [lead management](/features/lead-management) and [WhatsApp inbox](/features/whatsapp-automation) work. Plan prices are on the [pricing page](/pricing).",
      ],
    },
    example: {
      title: "Bring an inquiry like this to your demo",
      brief: "A family of three (2 adults, 1 child) asks for Kerala, 4 nights / 5 days covering Munnar and Alleppey, with a houseboat night. In the demo we build it with you.",
      baseLabel: "Kerala 4N/5D, 3 pax",
      base: 52000,
      pax: 3,
      advance: 15000,
      steps: [
        "Add the inquiry as a lead with its source, budget and owner.",
        "Build the day-wise plan with the Munnar hotel, the houseboat and transfers.",
        "Send the quote as a mobile link and set a follow-up date.",
        "Convert the lead to a booking and log the advance.",
      ],
    },
    faqs: [
      {
        q: "How long is the walkthrough?",
        a: "About 15 minutes on a screen share, longer if you want to go through your own data.",
      },
      {
        q: "Is the walkthrough free?",
        a: "Yes. There is no charge and no card needed, for the walkthrough or the free trial.",
      },
      {
        q: "Can you help move our existing leads?",
        a: "Yes. Leads import from an Excel or CSV file, and Enterprise includes help moving your data.",
      },
      {
        q: "Do I need to prepare anything for the walkthrough?",
        a: "No, but a real inquiry from this week makes it more useful. If you have an Excel lead list, keep it handy so we can look at the import.",
      },
      {
        q: "How quickly will you reply?",
        a: "Within 24 hours, on WhatsApp or by phone, whichever you used to reach us.",
      },
    ],
    related: ["/features/itinerary-builder", "/features/lead-management", "/features/whatsapp-automation", "/pricing"],
  },
};

/** Merge long-form copy into a page object: story, example, extra FAQs, related. */
export function withDepth(path, page) {
  const d = pageDepth[path];
  if (!d) return page;
  return {
    ...page,
    story: d.story,
    example: d.example,
    faqs: [...(page.faqs || []), ...(d.faqs || [])],
    related: d.related || page.related,
  };
}
