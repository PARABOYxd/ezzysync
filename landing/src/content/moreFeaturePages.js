/**
 * Feature pages added 29 Dec 2026, one per CRM module that had no page of its
 * own. Merged into featurePages in ./seoPages.js; same rules as that file:
 * one search intent per page, nothing copied between pages, and every claim
 * checked against the CRM code (allowed claims: seo/product-facts.md).
 *
 * Extra fields on top of seoPages.js:
 * - table: { title, intro?, head: [], rows: [[]] } - facts specific to the page.
 * - example.rows: [[label, value]] - figures for examples that aren't a priced
 *   package. The last row is shown as the result.
 * FAQ answers are plain text: no markdown links.
 */
import { BROADCAST_LIMITS, PLAN_AI_CREDITS } from "@/data/plans";

const n = (v) => v.toLocaleString("en-IN");

export const moreFeaturePages = [
  {
    slug: "ai-whatsapp-chatbot",
    label: "AI WhatsApp replies",
    metaTitle: "AI WhatsApp Chatbot for Travel Agencies | EzzySync",
    metaDescription:
      "AI that answers new WhatsApp inquiries from your own saved trips and prices, collects travel details, fills the lead and hands over to your team when unsure.",
    h1: "An AI WhatsApp chatbot that knows your trips",
    intro:
      "Someone asks for a Chopta trek at 11pm. Autopilot replies with your trip, your price and your itinerary link, asks for dates and group size, and leaves a filled lead for the morning. If it isn't sure, it stops and calls a person.",
    sections: [
      {
        title: "Answers come from your saved trips",
        body: "There is no script or decision tree to draw. Autopilot reads the itineraries you have saved: names, prices per pickup point, departure days, inclusions. A reply that contains a price or fact not found in your data is not sent; the chat goes to your team.",
        points: ["Uses your saved itineraries and prices", "Shares the itinerary link or your own PDF brochure", "Never offers a discount you didn't set"],
      },
      {
        title: "It collects the details, then fills the lead",
        body: "Trip, number of travellers, travel date, pickup city and name are asked for together, not one by one. Lead auto-fill then writes them into the CRM, and only into fields that are still empty, so nothing your agent typed is overwritten.",
        points: ["Asks only for what is missing", "Fills name, trip, travellers and date on the lead", "Leaves a visible note of what it filled"],
      },
      {
        title: "You decide where it runs",
        body: "Autopilot has one ON/OFF switch for the agency and another on every chat. By default it answers people who message you for the first time; older conversations stay with your team until you hand them over.",
        points: ["Agency-wide switch and per-chat switch", "Stops when a customer writes STOP", "Off means no AI and no credits used"],
      },
    ],
    steps: [
      "Save your trips with prices, pickup points and departure days",
      "Switch Autopilot on in Settings, under AI Control",
      "New inquiries get a reply and a lead is filled in",
      "Chats that need a person are flagged for your team",
    ],
    table: {
      title: "What the AI handles, and what it leaves to you",
      head: ["Customer asks", "Autopilot", "Your team"],
      rows: [
        ["Which trips do you have?", "Lists your saved trips by name", ""],
        ["Price and itinerary for a trip", "Sends the price per pickup point and the link or PDF", ""],
        ["What is included?", "Answers from the saved inclusions", "Anything not written in the itinerary"],
        ["Can you give a discount?", "Doesn't agree to one", "Decides the final price"],
        ["A route or hotel you haven't saved", "Hands the chat over", "Builds the custom plan"],
        ["I have already booked, when is pickup?", "Answers from the booking if it is there", "Changes to the booking"],
      ],
    },
    story: {
      problemTitle: "The first reply decides who gets the booking",
      problem: [
        "Travel inquiries don't follow office hours. They come after dinner, on Sundays and in a rush right after an Instagram reel does well. The traveller has usually messaged two or three agencies, and most of the first messages are the same: price, dates, what's included.",
        "Menu-style chatbots (\"press 1 for domestic\") answer quickly but say nothing useful, and a general AI bot may invent a price. For an agency both are a problem: one loses the customer, the other makes a promise you have to keep.",
      ],
      workflowTitle: "How it fits with your agents",
      workflow: [
        "Autopilot works inside the same [shared WhatsApp inbox](/features/whatsapp-automation) your team uses. Every AI message is visible in the chat, an agent can take over at any point, and a chat marked for a human stays quiet until someone replies. Numbers you mark as \"not a lead\" are left alone, and on a QR-linked number so are your saved personal contacts.",
        "It is only as good as the trips you save. Ten itineraries with clear prices, pickup points and inclusions in the [itinerary builder](/features/itinerary-builder) will answer most first questions. From there the lead sits in your [pipeline](/features/lead-management) with an owner and a follow-up date, and a person closes the sale.",
      ],
    },
    example: {
      title: "What a month of AI replies costs",
      brief: `One AI reply uses 1 AI Credit; filling the lead from the same message costs nothing extra. A typical first chat takes about 10 replies. Starter includes ${n(PLAN_AI_CREDITS.STARTER)} credits a month.`,
      rows: [
        ["New chats answered by AI", "120"],
        ["AI replies per chat (about)", "10"],
        ["Credits used", "1,200"],
        ["Left on Starter this month", n(PLAN_AI_CREDITS.STARTER - 1200)],
      ],
      steps: [
        "11:05pm: a traveller asks for the Chopta trek price. Autopilot sends the Delhi and Rishikesh prices with the itinerary link.",
        "11:07pm: they reply \"6 people, next Friday, Delhi\". The lead now has trip, group size, date and pickup.",
        "11:09pm: they ask for a private camp that isn't in the plan. The chat is flagged for a person.",
        "9:15am: the agent opens the chat, reads the history and quotes the private option.",
      ],
      note: "If credits run out, chats wait for your team as usual. You can add credits from the AI Wallet; see [pricing](/pricing).",
    },
    faqs: [
      { q: "Is it a rule-based chatbot or AI?", a: "It is AI. You don't build menus or flows. It writes each reply from the customer's message, the chat history and the trips and prices you have saved." },
      { q: "Can the AI quote a wrong price?", a: "It is told to use only your saved data, and each reply is checked before sending. If it contains a price or fact that isn't in your data, the reply is held back and the chat is handed to your team. Keep your saved prices current, because those are what it will quote." },
      { q: "Which language does it reply in?", a: "It understands messages in Hindi and Hinglish and replies in simple English." },
      { q: "Does it work with a QR-linked number?", a: "Yes. Autopilot works on a number linked by QR and on the official WhatsApp Cloud API." },
      { q: "Will it message my old customers?", a: "No. It only replies to people who write to you, and by default only in new chats. Older chats stay manual until you switch AI on for them." },
    ],
    related: ["/features/whatsapp-automation", "/features/lead-management", "/blog/whatsapp-api-pricing-travel-agencies", "/pricing"],
  },
  {
    slug: "ai-itinerary-generator",
    label: "AI itinerary generator",
    metaTitle: "AI Itinerary Generator for Travel Agents | EzzySync",
    metaDescription:
      "Turn one line of notes or an old PDF into an editable day-wise itinerary with inclusions, exclusions and pickup prices. You check it, brand it and send it.",
    h1: "AI itinerary generator made for travel agents",
    intro:
      "Type \"5N/6D Kerala, honeymoon, houseboat, pickup Kochi\" and get a complete day-wise draft you can edit. Or upload the PDF you have been sending for two years and get the same trip back as fields you can change.",
    sections: [
      {
        title: "From a line of notes to a full plan",
        body: "Give the destination, the number of days (1 to 15) and any preferences. The draft has a title and description for every day, highlights, inclusions, exclusions, pickup options and departure days, all in the same form you would fill by hand.",
        points: ["Up to 15 days in one go", "Prices you type in the notes are kept as they are", "Every field stays editable before you save"],
      },
      {
        title: "Upload a PDF, get an editable trip",
        body: "Most agencies already have good itineraries, locked inside PDFs. Upload one (up to 10 MB) and the AI reads the trip name, price, days, inclusions and pickup points into the builder. You can keep sharing the original PDF, the new link, or both.",
        points: ["Reads your existing brochures", "Keep the original PDF attached", "Useful for moving a whole catalogue across"],
      },
      {
        title: "It reads tickets and chats too",
        body: "When you add a booking, paste a client's message or upload a ticket PDF. The AI picks out the name, phone, trip, date, travellers, price and advance and fills the form for you to check.",
        points: ["Paste text or upload a PDF", "Fills the booking form, doesn't save it", "You confirm before anything is stored"],
      },
    ],
    steps: [
      "Write the trip in one line, or upload an old PDF",
      "AI fills the days, inclusions, exclusions and pickups",
      "You correct hotels, timings and the price",
      "Share the branded link or PDF with the client",
    ],
    table: {
      title: "ChatGPT or an AI builder inside your CRM?",
      head: ["", "A general AI chat", "EzzySync"],
      rows: [
        ["What you get", "Text to copy and format", "A filled itinerary form"],
        ["Branding", "Paste into Word or Canva", "Your logo and contact details on the link and PDF"],
        ["Next version", "Ask again, paste again", "Edit one day; the same link updates"],
        ["After the client says yes", "Retype into a booking", "Trip and price carry into the booking"],
        ["Facts, timings and prices", "You must check them", "You must check them"],
        ["Cost", "Free or a monthly subscription", "5 credits per itinerary, 2 per PDF, from your plan"],
      ],
    },
    story: {
      problemTitle: "The plan is ready in your head; typing it takes an hour",
      problem: [
        "An experienced agent can describe a Himachal circuit in a minute. Turning it into a clean document with day titles, meals, inclusions and terms is what takes the evening. So agents reuse an old file, forget to change the hotel name on day three, and the client notices.",
        "General AI tools help with words, but the result lands in a chat window. Someone still has to format it, add the logo, set the price, and do it all again when the client wants one night less.",
      ],
      workflowTitle: "Where AI helps and where you stay in charge",
      workflow: [
        "The AI writes the first draft; you own the facts. Check road timings, entry rules, hotel names and seasonal closures, because an AI draft can be wrong and the client will hold you to it. If you didn't give a price, treat the suggested one as a placeholder and set your own.",
        "Once saved, the plan behaves like any other in the [itinerary builder](/features/itinerary-builder): duplicate it, change it, share it on WhatsApp. It also becomes something [Autopilot](/features/ai-whatsapp-chatbot) can quote from. For prompts and a checking routine, read our guide to [using ChatGPT for itineraries](/blog/chatgpt-itinerary-travel-agents). Without an account you can try the [free itinerary builder](/free-itinerary-builder).",
      ],
    },
    example: {
      title: "Moving 30 old PDFs into the CRM",
      brief: "An agency has 30 package PDFs and wants them searchable, editable and ready for AI replies. Reading a PDF uses 2 credits; writing a new plan uses 5.",
      rows: [
        ["30 PDFs × 2 credits", "60"],
        ["10 new AI itineraries × 5 credits", "50"],
        ["Total AI Credits", "110"],
        ["Share of Starter's monthly credits", `${((110 / PLAN_AI_CREDITS.STARTER) * 100).toFixed(1)}%`],
      ],
      steps: [
        "Upload each PDF from the new itinerary screen and let the AI read it.",
        "Compare the days, price and pickup points with the original and save.",
        "Fill the gaps the PDF never had, such as departure days or exclusions.",
        "From now on, duplicate and edit instead of opening a design file.",
      ],
    },
    faqs: [
      { q: "Is the AI itinerary ready to send as it is?", a: "Treat it as a draft. Check hotels, distances, timings, permits and the price before you share it. The AI writes a sensible plan, but it doesn't check live availability or road conditions." },
      { q: "How many credits does it use?", a: "A full AI itinerary uses 5 AI Credits and reading a PDF or ticket uses 2. Both come out of the credits in your plan first." },
      { q: "Can I get the client's PDF with my own branding?", a: "Yes. The saved itinerary is shared as a mobile link or a PDF with your agency's logo and contact details." },
      { q: "Can it plan trips longer than 15 days?", a: "Not in one go. Generate up to 15 days, then add further days by hand in the builder." },
      { q: "Does it book hotels or flights?", a: "No. It writes the plan. You book with your suppliers and record confirmations and voucher numbers on the booking." },
    ],
    related: ["/features/itinerary-builder", "/free-itinerary-builder", "/blog/chatgpt-itinerary-travel-agents", "/templates/tour-package-cost-calculator"],
  },
  {
    slug: "whatsapp-broadcast",
    label: "WhatsApp broadcasts",
    metaTitle: "WhatsApp Broadcast Software for Travel Agents | EzzySync",
    metaDescription:
      "Send offers and trip updates to selected leads or a whole tour batch on WhatsApp. Paced sending, daily safety limits, and replies that open in your team inbox.",
    h1: "WhatsApp broadcasts for travel agencies",
    intro:
      "Tell everyone who asked about Kashmir that the tulip dates are out, or tell 40 travellers the bus now leaves at 6. Pick the leads, pick a template, and see who received it, read it and replied.",
    sections: [
      {
        title: "Send to the people who asked",
        body: "Filter your leads by trip, departure date, priority or agent and select the ones who should hear from you. Each message can carry the customer's name and trip, so it reads as a reply to their inquiry, not a flyer.",
        points: ["Choose recipients from your filtered lead list", `Up to ${BROADCAST_LIMITS.perCampaign} people in one broadcast`, "Preview with the first recipient's details"],
      },
      {
        title: "Message a whole departure at once",
        body: "From a tour batch you can write to everyone who has booked, or to the leads still deciding on that departure. A pickup change goes to the roster in one step.",
        points: ["Confirmed travellers in the batch", "Leads linked to the batch", "Cancelled bookings are left out"],
      },
      {
        title: "Paced, limited and visible",
        body: "On a QR-linked number, messages go out one at a time with a 5 to 10 second gap. Both kinds of number stop at a daily limit. The history shows delivered, read, failed and replied for each person, and you can cancel whatever hasn't gone out yet.",
        points: [`${n(BROADCAST_LIMITS.qrPerDay)} a day on a QR-linked number`, `${n(BROADCAST_LIMITS.cloudApiPerDay)} a day on the official Cloud API`, "Cancel the remaining messages at any time"],
      },
    ],
    steps: [
      "Write a template, or get it approved by Meta for Cloud API",
      "Filter leads and select who should get it",
      "Check the preview and send",
      "Replies open as normal chats for your team",
    ],
    table: {
      title: "QR-linked number or Cloud API for broadcasts?",
      head: ["", "QR-linked number", "Official Cloud API"],
      rows: [
        ["Daily limit in EzzySync", `${n(BROADCAST_LIMITS.qrPerDay)} messages in 24 hours`, `${n(BROADCAST_LIMITS.cloudApiPerDay)} messages in 24 hours`],
        ["Template approval by Meta", "Not needed", "Needed for people who haven't written in the last 24 hours"],
        ["Meta's message charges", "None", "Yes, by Meta's rate card; EzzySync adds nothing"],
        ["Risk to your number", "Higher: WhatsApp doesn't allow bulk messages from ordinary accounts", "Lower: this is the route Meta provides, within its quality limits"],
        ["Good for", "Trip updates to people who know you", "Regular offers to a large opted-in list"],
      ],
    },
    story: {
      problemTitle: "Why most travel broadcasts are ignored",
      problem: [
        "The usual method is a phone, a broadcast list and a poster image sent to everyone. It only reaches people who saved your number, nobody can say who read it, and customers who went to Kerala last month get a Kerala offer.",
        "Bulk-sender tools solve the reach and create a bigger problem: hundreds of identical messages in a few minutes is what gets a business number reported and blocked. Losing the number means losing every open conversation on it.",
      ],
      workflowTitle: "A broadcast that starts conversations",
      workflow: [
        "Start from the lead list, not a phone book. \"Asked about Ladakh in June\" is a list of 30 people who want to hear from you, and it takes two filters in [lead management](/features/lead-management). A short message with one date, one price and one question works better than a poster.",
        "Replies come into the [shared inbox](/features/whatsapp-automation) linked to the lead, so the agent sees what the person asked for earlier. For wording, copy from our [WhatsApp message templates](/blog/whatsapp-message-templates-travel-agents); for the rules on consent and frequency, read [WhatsApp marketing for travel agents](/blog/whatsapp-marketing-for-travel-agents).",
      ],
    },
    example: {
      title: "Filling the last seats of a weekend departure",
      brief: "A Rishikesh batch leaves on Friday with 9 seats open. The agency writes to 80 leads who asked about it in the last two months.",
      rows: [
        ["Leads selected", "80"],
        ["Gap between messages", "5 to 10 seconds"],
        ["Time to send all", "about 7 to 13 minutes"],
        ["Left of the QR daily limit", n(BROADCAST_LIMITS.qrPerDay - 80)],
      ],
      steps: [
        "Filter leads by trip and take out those marked Won or Lost.",
        "Pick a template with the name, date and price; check the preview.",
        "Send; the messages go out in the background while the team works.",
        "Reply to answers from the inbox and link the bookings to the batch.",
      ],
    },
    faqs: [
      { q: "Can my number get blocked for broadcasting?", a: "Yes, any number can if people report it. The gaps and daily limits lower the risk but don't remove it. Write only to people who contacted you, keep it relevant, and use the official Cloud API for regular campaigns." },
      { q: "Do I need Meta-approved templates?", a: "On the Cloud API, yes, for anyone who hasn't messaged you in the last 24 hours. You can submit templates to Meta from Settings and see their approval status there. A QR-linked number doesn't use Meta templates." },
      { q: "What if I select more people than the daily limit allows?", a: "One broadcast takes up to 200 people, and the total in 24 hours is capped by how your number is connected. Send the rest the next day." },
      { q: "How do I handle people who don't want messages?", a: "If someone writes STOP, Autopilot stops replying to them. Broadcasts go to whoever you select, so mark such leads and leave them out of your selection." },
      { q: "Can I schedule a broadcast for later?", a: "No. A broadcast starts when you send it. You can cancel the messages that haven't gone out." },
    ],
    related: ["/features/whatsapp-automation", "/features/group-tour-management", "/blog/whatsapp-marketing-for-travel-agents", "/blog/whatsapp-message-templates-travel-agents"],
  },
  {
    slug: "hotel-inventory",
    label: "Hotel inventory & rates",
    metaTitle: "Hotel Inventory Software for Tour Operators | EzzySync",
    metaDescription:
      "Keep contracted hotel rates, seasonal prices and room availability in one calendar. See cost and selling rate per night and stop double-booking your own rooms.",
    h1: "Hotel inventory and contracted rates for tour operators",
    intro:
      "Your Manali property has eight deluxe rooms, a Christmas rate and three agents selling it. EzzySync keeps rooms, seasonal prices and every stay on one calendar, so a quote uses the right rate and a room is sold once.",
    sections: [
      {
        title: "Own rooms and vendor hotels, side by side",
        body: "Add the properties you own or lease and the partner hotels you buy from. Each has room categories with a cost price and a selling price, photos, and separate contacts for sales and reservations.",
        points: ["Own property or vendor hotel", "Cost and selling rate per room category", "Several contacts per hotel"],
      },
      {
        title: "Seasonal rates that apply themselves",
        body: "Add a season with dates and either a fixed nightly rate or a percentage up or down, for one room type or for all. When a stay crosses into the season, each night is priced on its own date.",
        points: ["Fixed rate or percentage change", "For one room category or the whole property", "Night-by-night price for mixed stays"],
      },
      {
        title: "A room calendar for every kind of stay",
        body: "Bookings from the CRM appear on the calendar by themselves. Add walk-ins, partner agency bookings, holds for a lead still deciding, and rooms blocked for repair. If your own property is full for those dates, the booking is stopped before it is saved.",
        points: ["Hold, confirmed, checked-in, checked-out", "Walk-in, partner, CRM booking or maintenance block", "Overbooking check on your own rooms"],
      },
    ],
    steps: [
      "Add the hotel with room categories, counts and rates",
      "Add seasons such as Diwali, Christmas and off-season",
      "Pick the hotel on a booking; dates and rates are checked",
      "Read occupancy, revenue and profit per room type",
    ],
    table: {
      title: "What the calendar keeps track of",
      head: ["Entry", "Use it for", "Holds the room?"],
      rows: [
        ["CRM booking", "A traveller booked through your agency", "Yes, until it is cancelled"],
        ["Lead hold", "A client who needs a day to decide", "Yes, until you release it"],
        ["Partner agency", "Rooms sold to another agent at an agreed rate", "Yes"],
        ["Direct or walk-in", "Guests who book with the property", "Yes"],
        ["Block", "Repairs or owner's use", "Yes"],
        ["Cancelled", "Keeps the record of what happened", "No, the room is free again"],
      ],
    },
    story: {
      problemTitle: "The rate sheet is always one version behind",
      problem: [
        "Contracted rates arrive as PDFs, WhatsApp photos and phone calls. Someone types them into a sheet, someone else quotes from last season's copy, and the gap comes out of your margin on the day of check-in.",
        "Availability is harder. If you lease rooms or run a camp, a paper register can't tell an agent in another city that the last deluxe room went ten minutes ago.",
      ],
      workflowTitle: "Rates, rooms and bookings in one place",
      workflow: [
        "Ask each hotel for a tariff in the same layout; our free [hotel rate sheet](/templates/hotel-rate-sheet) has the columns to send them. Enter the room categories and seasons once. When an agent adds the hotel to a [booking](/features/booking-management), EzzySync checks the dates against the calendar and works out the nightly rate.",
        "After the season, open the property and choose a date range. You see occupied room-nights, revenue, cost and profit by room category and by where the booking came from, which is the information you need before signing next year's contract. The [hotel voucher](/features/travel-vouchers) for each stay is made from the same record.",
      ],
    },
    example: {
      title: "Three nights that cross into Christmas",
      brief: "A deluxe room sells at ₹4,000 a night. A Christmas season from 24 December to 1 January adds 25%. A guest stays from 23 to 26 December.",
      rows: [
        ["23 December, normal rate", "₹4,000"],
        ["24 December, +25%", "₹5,000"],
        ["25 December, +25%", "₹5,000"],
        ["Room total, 3 nights", "₹14,000"],
      ],
      steps: [
        "The base rate and the season are saved once on the property.",
        "The agent picks the room category and the dates.",
        "Each night is priced on its own date, so nobody averages it by hand.",
        "The stay goes on the calendar and the room count drops for those nights.",
      ],
    },
    faqs: [
      { q: "Is this a hotel PMS or channel manager?", a: "No. It is room inventory for tour operators and agencies. It doesn't sync with Booking.com, MakeMyTrip or other OTAs, and it has no front-desk billing." },
      { q: "Does it stop overbooking?", a: "For properties you mark as your own, yes: a booking that needs more rooms than are free on those dates is refused. For vendor hotels the hotel controls availability, so you record the confirmation status and number instead." },
      { q: "Can I upload rates from Excel?", a: "Not today. Hotels, room categories and seasons are entered in the app. Leads can be imported from Excel; hotel rates can't." },
      { q: "Can my agents see the cost price?", a: "By default a staff login can open the hotel list. The admin can switch off hotel access for any person, and then the rate list doesn't open for them." },
      { q: "Does it show live hotel prices from the internet?", a: "No. Prices are the contracted rates you enter. There is no connection to a hotel booking API." },
    ],
    related: ["/features/travel-vouchers", "/features/booking-management", "/templates/hotel-rate-sheet", "/solutions/tour-operators"],
  },
  {
    slug: "group-tour-management",
    label: "Group tours & batches",
    metaTitle: "Group Tour Management Software: Fixed Departures | EzzySync",
    metaDescription:
      "Run fixed departures with seats filled and left, a live roster, pickup points, a coordinator cash sheet and profit per batch. Link bookings and leads.",
    h1: "Group tour management software for fixed departures",
    intro:
      "Friday's bus has 24 seats, 17 are paid for and three families are still thinking. A tour batch shows that in one screen, with the roster, pickup points, pending money and profit for that departure.",
    sections: [
      {
        title: "Seats filled, seats left, seats likely",
        body: "Create a batch with a date, a trip and a seat capacity. Linked bookings count as confirmed seats. Leads linked to the batch are counted separately, so you know how many more seats may fill before you add a second bus.",
        points: ["Confirmed, remaining and possible seats", "Male and female traveller count for room sharing", "Warning before you go over capacity"],
      },
      {
        title: "A roster the coordinator can use",
        body: "Each traveller's phone, pickup point, room category, vehicle and driver sit on the roster. Download it as CSV, or copy a cash sheet for the coordinator that lists what to collect on the trip and hides the rate you gave to partner agencies.",
        points: ["Roster download as CSV", "Coordinator cash sheet to paste into WhatsApp", "Partner rates are never on the cash sheet"],
      },
      {
        title: "Profit for the departure, not just the booking",
        body: "Costs that belong to the whole bus, such as the vehicle, guide and campsite, are logged against the batch. EzzySync adds them to the costs on each booking and shows revenue, received, pending and net profit for that date.",
        points: ["Shared costs on the batch", "Paid and pending for the whole group", "Net profit per departure"],
      },
    ],
    steps: [
      "Create the batch from a saved itinerary with date and seats",
      "Link bookings; matching ones by date and trip are suggested",
      "Message the roster and copy the cash sheet",
      "Log shared costs and see the profit for the departure",
    ],
    story: {
      problemTitle: "One sheet per departure, and every sheet is different",
      problem: [
        "Weekend trek and bus operators run several departures at once. Each has its own Excel file, a WhatsApp group and a list of screenshots of advances. When someone moves from this Friday to next Friday, three places need changing and one gets missed.",
        "The numbers that matter are the ones hardest to find on Thursday night: how many seats are really confirmed, who gets on at which pickup point, and how much cash the coordinator should come back with.",
      ],
      workflowTitle: "From open seats to final count",
      workflow: [
        "Name the batch (\"Delhi Bus 1\"), pick the itinerary and set the seats. If guests board on two dates, for example Delhi on the 26th and Rishikesh on the 27th, add the last boarding date and bookings on either date are suggested for linking. You can still go over capacity on purpose; EzzySync warns you first.",
        "To fill the last seats, send a [WhatsApp broadcast](/features/whatsapp-broadcast) to the leads linked to the batch. If other agencies send you guests, their travellers join the same roster, and what each agency owes is kept under [B2B partners](/features/b2b-travel-agents). Costs and margin are covered in [trip costing](/features/trip-costing).",
      ],
    },
    example: {
      title: "A 24-seat Manali departure, the night before",
      brief: "Seventeen seats are booked at ₹8,500. Each traveller costs ₹5,400 in stay, food and transfers, and the bus costs ₹18,000 for the group.",
      rows: [
        ["Revenue, 17 × ₹8,500", "₹1,44,500"],
        ["Cost per traveller, 17 × ₹5,400", "₹91,800"],
        ["Bus, logged on the batch", "₹18,000"],
        ["Net profit for the departure", "₹34,700"],
      ],
      steps: [
        "The batch shows 17 confirmed, 7 left, and 5 possible seats from three leads.",
        "Two leads confirm on Thursday; their bookings are linked and the count moves to 21.",
        "The coordinator gets the cash sheet with names, pickup points and amounts to collect.",
        "The roster gets one message with the bus number and boarding time.",
      ],
    },
    faqs: [
      { q: "Can one booking have several travellers?", a: "Yes. A booking for four people takes four seats in the batch." },
      { q: "Can I move a traveller to another date?", a: "Yes. Remove the booking from one batch and link it to the other. Seats update on both." },
      { q: "Does it assign bus seat numbers or room-mates?", a: "No. It counts seats and shows room category and traveller gender on the roster. Seat numbers and room pairs are decided by you." },
      { q: "Can customers book a seat online themselves?", a: "No. There is no public booking engine. Inquiries come in as leads and your team converts them to bookings." },
      { q: "Can I use it for private group tours too?", a: "Yes. A batch works for any departure with several bookings. For one family or one company, a normal booking is enough." },
    ],
    related: ["/features/whatsapp-broadcast", "/features/trip-costing", "/features/b2b-travel-agents", "/solutions/tour-operators"],
  },
  {
    slug: "b2b-travel-agents",
    label: "B2B partner accounts",
    metaTitle: "B2B Travel Agent Ledger & Partner Accounts | EzzySync",
    metaDescription:
      "Track guests sent by partner agencies: your B2B rate, cash collected, transfers and the net balance with each partner. Rates stay off guest paperwork.",
    h1: "B2B travel agent accounts without the month-end argument",
    intro:
      "Another agency sends you four guests, pays part of it by transfer and asks your driver to collect the rest. EzzySync keeps the rate, the cash and the transfers together and shows who owes whom.",
    sections: [
      {
        title: "Mark a booking as B2B",
        body: "Choose the partner agency, enter the rate you agreed per person and the amount your coordinator should collect from the guest. The guest's name and phone stay on the booking for pickup and coordination.",
        points: ["B2B rate and guest amount kept apart", "Partner names suggested as you type", "Guests join the same tour batch as your own"],
      },
      {
        title: "One running balance per partner",
        body: "The partner list shows bookings, travellers, the amount billed, cash collected from their guests, transfers in both directions and the net balance. Open a partner to see every booking and entry behind the number.",
        points: ["Billed, collected and transferred", "Net balance: they owe you, or you owe them", "Settlements with method, reference and date"],
      },
      {
        title: "Your rate stays between the two of you",
        body: "EzzySync doesn't send invoices, balance reminders or departure reminders to a B2B guest, because the guest belongs to the other agency. The coordinator's cash sheet leaves out the B2B rate as well.",
        points: ["No invoice sent to the partner's guest", "No automatic reminders to the partner's guest", "Rate hidden from the coordinator's sheet"],
      },
    ],
    steps: [
      "Add the booking as B2B with the partner and agreed rate",
      "Enter what the coordinator collects from the guest",
      "Record transfers received or paid",
      "Settle the net balance and note the UTR",
    ],
    table: {
      title: "How the net balance is worked out",
      intro: "A positive balance means the partner owes you. A negative one means you owe the partner.",
      head: ["Entry", "Effect on the balance"],
      rows: [
        ["B2B amount billed for the booking", "Adds"],
        ["Cash your team collected from the partner's guests", "Reduces"],
        ["Amount the partner paid on the booking", "Reduces"],
        ["Settlement received from the partner", "Reduces"],
        ["Settlement you paid to the partner", "Adds"],
      ],
    },
    story: {
      problemTitle: "Both sides keep a list, and the lists don't match",
      problem: [
        "Selling seats through other agencies is how many operators fill a departure. It also creates the messiest accounts in the business: some partners pay in full, some let the guest pay on arrival, and some do both on the same booking.",
        "By the end of the month the totals are spread over chats, a notebook and the coordinator's memory. Nobody is cheating; the two lists were simply written at different times.",
      ],
      workflowTitle: "Settle from one screen",
      workflow: [
        "Because the guest's booking, the seat in the [tour batch](/features/group-tour-management) and the partner's account are the same record, there is nothing to copy across. When the coordinator returns, enter what was collected from each guest and the partner balance moves on its own.",
        "Before a call with a partner, open their page and read out the bookings one by one. Record the settlement with its UTR and the balance returns to zero. Direct customers are handled separately in [payment tracking](/features/payment-tracking).",
      ],
    },
    example: {
      title: "Four guests from a partner agency",
      brief: "You agreed ₹6,000 per person with the partner for four guests. The partner sold the trip for more and asks you to collect ₹20,000 from the guests on the bus.",
      rows: [
        ["B2B amount, 4 × ₹6,000", "₹24,000"],
        ["Transfer from the partner", "− ₹10,000"],
        ["Cash collected from guests", "− ₹20,000"],
        ["Net balance: you owe the partner", "₹6,000"],
      ],
      steps: [
        "The booking is saved as B2B with the rate and the amount to collect.",
        "The partner's ₹10,000 transfer is recorded on the booking.",
        "The coordinator collects ₹20,000 and hands it in; it is entered against the guest.",
        "You send ₹6,000 to the partner, record it with the UTR, and the balance is zero.",
      ],
    },
    faqs: [
      { q: "Do partner agencies get their own login or portal?", a: "No. EzzySync is used by your team only. Partners don't log in, search packages or book online. If you need a white-label B2B portal with agent wallets, choose a product built for that." },
      { q: "Can a partner be a customer in some bookings and a supplier in others?", a: "Settlements can go both ways, so you can record money you received from a partner and money you paid to them. Supplier costs for hotels and vehicles are recorded as expenses." },
      { q: "Can I send the partner a statement?", a: "There is no statement PDF yet. The partner page lists every booking and settlement, and the bookings list exports to CSV." },
      { q: "Will the guest see my B2B rate?", a: "No. Invoices and reminders aren't sent for B2B bookings, and the coordinator's cash sheet shows only the amount to collect." },
    ],
    related: ["/features/group-tour-management", "/features/payment-tracking", "/features/booking-management", "/solutions/tour-operators"],
  },
  {
    slug: "travel-agency-invoicing",
    label: "Invoicing",
    metaTitle: "Travel Agency Invoice Software with UPI QR | EzzySync",
    metaDescription:
      "Every booking gets a branded invoice with your logo, GSTIN, amount paid, balance due, UPI ID and QR code. Send it on WhatsApp or email. See what it doesn't do.",
    h1: "Travel agency invoice software that starts from the booking",
    intro:
      "Save a booking and its invoice is ready: traveller, trip, price, amount paid, balance, your GSTIN and a QR code to pay. Send it on WhatsApp in one tap, or let it go out on its own.",
    sections: [
      {
        title: "No separate billing step",
        body: "The invoice reads the booking. Change the number of travellers or log a payment, and the next copy shows the new total and balance. Its number comes from the booking ID, so invoice and trip can always be matched.",
        points: ["Travellers × price, paid, balance due", "Departure date and pickup point", "One invoice number per booking"],
      },
      {
        title: "Looks like your agency",
        body: "Pick one of three layouts and your brand colour, and set the title, terms and footer. Your logo, address and GSTIN come from Settings, with a preview while you edit.",
        points: ["Modern, classic boxed or minimalist layout", "Your own terms and conditions", "Show or hide the GSTIN"],
      },
      {
        title: "The client can pay from it",
        body: "Your account name, UPI ID and payment QR code are printed on the PDF. The client scans and pays you directly; the money doesn't pass through EzzySync.",
        points: ["UPI ID and QR code on every invoice", "WhatsApp, email or PDF download", "Your own message text for each"],
      },
    ],
    steps: [
      "Add your logo, GSTIN, UPI ID and QR code in Settings",
      "Save a booking; the invoice is ready",
      "Send it by WhatsApp or email, or switch on auto-send",
      "Log the payment; the next copy shows the new balance",
    ],
    table: {
      title: "What the invoice covers, and what it doesn't",
      intro: "Most travel agencies need both: an invoice the client understands, and tax records the accountant can file from. EzzySync does the first.",
      head: ["Item", "In EzzySync"],
      rows: [
        ["Agency name, logo, address and GSTIN", "Yes"],
        ["Traveller, trip, quantity, rate and total", "Yes"],
        ["Amount paid and balance due", "Yes"],
        ["UPI ID and QR code", "Yes"],
        ["CGST, SGST or IGST split", "No, use your accounting software"],
        ["TCS on overseas packages", "No"],
        ["E-invoice (IRN) or GST return files", "No"],
        ["Your own invoice number series", "No, the number follows the booking ID"],
      ],
    },
    story: {
      problemTitle: "The invoice is where copying mistakes show",
      problem: [
        "An invoice made in Word starts as last week's invoice. The name changes, the date changes, and the balance from the previous client stays. The traveller spots it before you do.",
        "It also goes out of date. After the second instalment the client asks for a fresh copy, and somebody has to find the file, fix the numbers and export it again.",
      ],
      workflowTitle: "Working alongside your accountant",
      workflow: [
        "Use the EzzySync invoice for the client: what they bought, what they paid, what is left. If you are registered under GST, your accountant will usually need a tax invoice with the tax shown separately, and that belongs in accounting software. Our [GST guide for travel agents](/blog/streamline-travel-agency-billing) explains what such an invoice must show, and the free [travel invoice format](/templates/travel-invoice-format) works out CGST, SGST or IGST in Excel.",
        "At month end, export your bookings to CSV with totals and payments and hand that over. Instalments and overdue balances are covered in [payment tracking](/features/payment-tracking).",
      ],
    },
    example: {
      title: "One Kerala booking, two copies of the invoice",
      brief: "Four travellers at ₹18,500 each, tax included in the price. The client pays ₹20,000 to confirm and ₹30,000 a month later.",
      rows: [
        ["4 travellers × ₹18,500", "₹74,000"],
        ["Paid on confirmation (first copy)", "₹20,000"],
        ["Paid later (second copy)", "₹30,000"],
        ["Balance due on the second copy", "₹24,000"],
      ],
      steps: [
        "The booking is saved; the invoice shows ₹54,000 due and goes out on WhatsApp.",
        "The client scans the QR code and pays the second instalment.",
        "The agent logs it with the UPI reference.",
        "The new copy shows ₹50,000 paid and ₹24,000 due. Nothing was retyped.",
      ],
    },
    faqs: [
      { q: "Is it a GST invoice?", a: "It prints your GSTIN, but it doesn't calculate or split GST. If you need a tax invoice with CGST, SGST or IGST, make it in your accounting software or with our free Excel format." },
      { q: "Can invoices be sent automatically?", a: "Yes. In Settings you can switch on automatic sending by email, by WhatsApp or both when a new booking is saved. Both are off until you turn them on." },
      { q: "Can I change the invoice number format?", a: "Not at the moment. The number is INV followed by the booking ID." },
      { q: "Does the client's payment update the invoice by itself?", a: "No. The client pays to your own UPI ID or bank account, and your team logs the payment on the booking." },
      { q: "Can I invoice a partner agency?", a: "Client invoices are turned off for B2B bookings so your rate isn't sent to the guest by mistake. The amount is tracked in the partner's account." },
    ],
    related: ["/features/payment-tracking", "/features/booking-management", "/templates/travel-invoice-format", "/blog/streamline-travel-agency-billing"],
  },
  {
    slug: "payment-tracking",
    label: "Payment tracking",
    metaTitle: "Travel Agency Payment Tracking & Balance Due | EzzySync",
    metaDescription:
      "Log every advance and instalment with method and UTR, see the balance due before each departure, and switch on polite reminders 7 and 2 days ahead of travel.",
    h1: "Payment tracking for advances, instalments and balances",
    intro:
      "A booking is rarely paid in one go. EzzySync keeps each payment on the trip it belongs to and shows the balance, so nobody boards the bus with ₹12,000 still pending that you find out about on Monday.",
    sections: [
      {
        title: "Every payment has a record",
        body: "Log the amount, date, method and reference when money arrives. Cash, UPI, bank transfer, card and cheque are kept apart, and the booking's paid and balance figures change straight away.",
        points: ["Cash, UPI, bank transfer, card, cheque", "UTR or transaction reference", "A check before you record more than is due"],
      },
      {
        title: "See who still owes, by departure",
        body: "The upcoming trips list shows each departure with its pending amount next to it. The people leaving this week with a balance are the calls to make today.",
        points: ["Pending payments on the dashboard", "Upcoming departures with the balance", "Your agents see their own bookings"],
      },
      {
        title: "Reminders, when you want them",
        body: "Switch on automatic reminders and EzzySync writes to clients with a balance 7 days and 2 days before departure, by WhatsApp and email. Or send one yourself from the booking.",
        points: ["7 and 2 days before departure", "Off until you switch them on", "Never sent to a partner agency's guests"],
      },
    ],
    steps: [
      "Save the booking with the total and the advance",
      "Log each instalment with its reference",
      "Check balances for this week's departures",
      "Send a reminder, or let the automatic one go",
    ],
    story: {
      problemTitle: "The money is in the bank; the question is whose it is",
      problem: [
        "Clients pay on UPI and send a screenshot to whichever agent they know. The bank statement shows ₹15,000 from a name nobody recognises. Three days later someone asks the client for money they have already paid.",
        "The opposite mistake costs more. A balance that was \"to be paid before travel\" is remembered after the trip, when you have no reason left to give and the client has no hurry.",
      ],
      workflowTitle: "A simple payment routine",
      workflow: [
        "Agree the stages when you quote, for example 30% to confirm, 40% a month before and the rest a week before departure, and write them in the terms of the [itinerary](/features/itinerary-builder). When a screenshot arrives in the chat, log it at once from the customer panel next to the conversation, with the UTR.",
        "Once a day, look at departures in the next ten days that still have a balance. Send the current [invoice](/features/travel-agency-invoicing) with the QR code, so that the amount and the way to pay reach the client together. What you owe hotels and drivers is separate; that is in [trip costing](/features/trip-costing).",
      ],
    },
    example: {
      title: "A Kashmir booking paid in three parts",
      brief: "Four travellers at ₹22,000 each. The client pays an advance by UPI, a second part by bank transfer and the rest before travel.",
      rows: [
        ["Booking total, 4 × ₹22,000", "₹88,000"],
        ["Advance, UPI", "− ₹25,000"],
        ["Second payment, bank transfer", "− ₹30,000"],
        ["Balance before departure", "₹33,000"],
      ],
      steps: [
        "The advance is logged with the UTR from the screenshot.",
        "The second transfer is logged; the balance changes to ₹33,000.",
        "Seven days before departure the client gets a reminder with the amount.",
        "The last payment brings the balance to zero and the status to paid.",
      ],
    },
    faqs: [
      { q: "Can clients pay online through EzzySync?", a: "No. EzzySync doesn't collect money from travellers. Clients pay to your own UPI ID, QR code or bank account, and you record it." },
      { q: "Are the reminders automatic?", a: "Only if you turn them on in Settings. Then clients with a balance are reminded 7 and 2 days before departure. On an official Cloud API number, WhatsApp delivers them only if the client wrote to you in the last 24 hours, so email is used as well." },
      { q: "Can I correct a payment entered by mistake?", a: "Yes. Delete the wrong entry from the booking's payment list and add the right one. The balance is recalculated." },
      { q: "Does it match bank statements automatically?", a: "No. There is no bank connection. Saving the UTR with each payment makes manual checking quick." },
    ],
    related: ["/features/travel-agency-invoicing", "/features/booking-management", "/features/trip-costing", "/blog/streamline-travel-agency-billing"],
  },
  {
    slug: "travel-vouchers",
    label: "Hotel & cab vouchers",
    metaTitle: "Hotel & Cab Voucher Software for Travel Agents | EzzySync",
    metaDescription:
      "Make branded hotel vouchers and driver duty slips from the booking: guest, dates, meal plan, confirmation number, vehicle and driver. Send as PDF on WhatsApp.",
    h1: "Hotel vouchers and cab duty slips, made from the booking",
    intro:
      "The guest reaches reception at midnight and shows a voucher with the right dates, room, meal plan and confirmation number. EzzySync makes it from the booking, on your letterhead, and sends it on WhatsApp.",
    sections: [
      {
        title: "Hotel voucher for every stay",
        body: "A trip with three hotels has three stays on the booking, each with check-in and check-out, room category, meal plan, status and the hotel's confirmation number. The voucher prints them with the lead guest and number of travellers.",
        points: ["Several hotels on one trip", "EP, CP, MAP and AP meal plans", "Confirmed or pending shown clearly"],
      },
      {
        title: "Cab voucher that doubles as a duty slip",
        body: "Enter the vehicle type and number, the driver's name and mobile, and the pickup time and places. The guest knows who is coming, and the driver has the guest's name and pickup point.",
        points: ["Driver name, mobile and vehicle", "Pickup time, pickup and drop points", "Special instructions for the driver"],
      },
      {
        title: "Download it or send it in the chat",
        body: "Make the PDF from the booking or from the customer panel beside the WhatsApp conversation. If WhatsApp doesn't accept the message, EzzySync tells you it wasn't sent, so nobody assumes the guest has it.",
        points: ["PDF with your logo and contact details", "Send to the client's WhatsApp in one step", "Clear message if sending fails"],
      },
    ],
    steps: [
      "Add the hotel stays and transport to the booking",
      "Enter the confirmation number when the hotel replies",
      "Download the PDF and check it once",
      "Send the voucher on WhatsApp before departure",
    ],
    table: {
      title: "Meal plan codes on a hotel voucher",
      intro: "Hotels in India use these short codes. Writing the wrong one is a common reason for an argument at breakfast.",
      head: ["Code", "Name", "What the guest gets"],
      rows: [
        ["EP", "European Plan", "Room only"],
        ["CP", "Continental Plan", "Room and breakfast"],
        ["MAP", "Modified American Plan", "Room, breakfast and one main meal, usually dinner"],
        ["AP", "American Plan", "Room and all three meals"],
      ],
    },
    story: {
      problemTitle: "Small mistakes that reach the front desk",
      problem: [
        "Vouchers are usually typed at the end, by someone tired, from an email the hotel sent weeks ago. A check-out date one day short or CP written instead of MAP turns into a phone call from an unhappy guest and a cost you absorb.",
        "Driver details are worse. They are known only the night before, travel by forwarded message, and the guest ends up with two numbers and no idea which one is right.",
      ],
      workflowTitle: "A voucher routine that works",
      workflow: [
        "Mark each stay as pending when you request it and confirmed when the number arrives. Before sending, check four things: guest name as on the ID, dates, meal plan and confirmation number. The hotels come from your [hotel list](/features/hotel-inventory), so names and room categories are spelled the same way every time.",
        "Send the hotel voucher when the balance is paid, and the cab voucher the evening before pickup. If you don't use EzzySync yet, our free [hotel voucher format](/templates/hotel-voucher-format) in Word has the same fields.",
      ],
    },
    example: {
      title: "A 4-night Kerala trip with three stays",
      brief: "Two adults, Kochi to Alleppey. Two hotels have confirmed; the houseboat hasn't.",
      rows: [
        ["Munnar, 2 nights, CP", "Confirmed"],
        ["Thekkady, 1 night, MAP", "Confirmed"],
        ["Alleppey houseboat, 1 night, AP", "Pending"],
        ["Vouchers ready to send", "2 of 3"],
      ],
      steps: [
        "The pending stay stands out on the booking, so the agent calls the houseboat first.",
        "The confirmation number is added and the status changes.",
        "The hotel voucher is sent on WhatsApp three days before travel.",
        "The driver's name and vehicle number go out as a cab voucher the evening before.",
      ],
    },
    faqs: [
      { q: "Will hotels accept a voucher made by my agency?", a: "Hotels go by their own confirmation. A voucher works when the hotel has confirmed the booking to you and its confirmation number is printed on it." },
      { q: "Does EzzySync book the hotel or the cab?", a: "No. You book with your suppliers. EzzySync records the confirmation and makes the documents." },
      { q: "Can I make flight or activity vouchers?", a: "The two voucher types are hotel and transport. Flight details can go in the itinerary." },
      { q: "Can the driver see the price?", a: "No. Vouchers carry travel details only, not the package price or your cost." },
    ],
    related: ["/features/hotel-inventory", "/features/booking-management", "/templates/hotel-voucher-format", "/features/whatsapp-automation"],
  },
  {
    slug: "trip-costing",
    label: "Trip costing & expenses",
    metaTitle: "Tour Costing Software: Trip Expenses & Profit | EzzySync",
    metaDescription:
      "Save cost per person for each trip, log vendor bills as paid or pending, and see profit per booking and per departure. The client never sees your cost.",
    h1: "Tour costing software that shows profit per trip",
    intro:
      "A full bus can still lose money. EzzySync puts hotel, transport and other costs next to what the client pays, so you know the margin before you quote and the real profit after the trip.",
    sections: [
      {
        title: "Costing templates for trips you repeat",
        body: "Save the hotel, flight, transport and other cost per person for a trip, once per vendor or version. Pick the template when you build the itinerary or the booking and the costs are filled in.",
        points: ["Four cost heads per person", "Several versions of the same trip", "Update once when a vendor changes the rate"],
      },
      {
        title: "Vendor bills with a status",
        body: "Log each expense with the vendor, category and amount, and mark it paid or pending. Link it to a private booking, a group departure, or general overheads such as office rent.",
        points: ["Paid and pending vendor bills", "Linked to a booking, a batch or overheads", "Search by title or vendor"],
      },
      {
        title: "Profit where you make decisions",
        body: "Each booking shows revenue less cost, and the figure turns red when the price is below the cost. The analytics page adds it up by month, trip and team member.",
        points: ["Profit per booking and per departure", "A loss shows in red on the booking", "Visible only to the account admin"],
      },
    ],
    steps: [
      "Save a costing template for each trip you sell",
      "Use it when you price a quote or booking",
      "Log vendor bills as they arrive",
      "Compare planned margin with actual profit",
    ],
    story: {
      problemTitle: "Turnover is easy to see; profit isn't",
      problem: [
        "Most agencies know how much came in this month. Fewer can say what a Spiti trip earned after the extra night, the driver's allowance and the tyre that burst near Kaza. Those costs arrive after the trip, on paper, and never meet the booking they belong to.",
        "So prices are set by looking at what others charge, and discounts are given without knowing how much room there is.",
      ],
      workflowTitle: "Cost first, price second",
      workflow: [
        "Start from the cost per person, add your margin, then decide the selling price. The free [tour package cost calculator](/templates/tour-package-cost-calculator) does this for one trip, online or in Excel. In EzzySync the same figures are kept as a template and used for every booking of that trip.",
        "Contracted room rates sit in [hotel inventory](/features/hotel-inventory). Shared costs, such as a bus or a trek leader, are logged once on the [tour batch](/features/group-tour-management), not split by hand. For the bigger picture, open [reports](/features/reports).",
      ],
    },
    example: {
      title: "Planned margin against actual profit",
      brief: "Twenty travellers go to Manali at ₹14,500 each. The template says ₹10,500 per person. On the way a landslide forces a second vehicle for ₹6,000.",
      rows: [
        ["Revenue, 20 × ₹14,500", "₹2,90,000"],
        ["Planned cost, 20 × ₹10,500", "₹2,10,000"],
        ["Extra vehicle, logged on the trip", "₹6,000"],
        ["Actual profit (planned: ₹80,000)", "₹74,000"],
      ],
      steps: [
        "Hotel ₹5,200, transport ₹3,900 and other ₹1,400 per person come from the template.",
        "The planned margin is ₹4,000 per person before anything is sold.",
        "The vehicle bill is logged as pending and marked paid when settled.",
        "The trip ends ₹6,000 below plan, and you know exactly why.",
      ],
    },
    faqs: [
      { q: "Can my sales team see costs and profit?", a: "Profit is shown to the account admin. Billing analytics is off for staff logins by default, and access to expenses is set per person." },
      { q: "Is it a full accounting package?", a: "No. It has no balance sheet, bank reconciliation or tax returns, and it doesn't connect to Tally or Zoho Books. It answers one question: did this trip make money?" },
      { q: "Can I record costs in dollars or baht?", a: "Amounts are in rupees. Convert the supplier's quote at the rate you expect to pay and enter that." },
      { q: "Does the client ever see my cost?", a: "No. The itinerary link, PDF, invoice and vouchers don't contain cost or margin." },
    ],
    related: ["/templates/tour-package-cost-calculator", "/features/hotel-inventory", "/features/group-tour-management", "/features/reports"],
  },
  {
    slug: "team-management",
    label: "Team & permissions",
    metaTitle: "Travel Agency Staff Management: Roles & Leads | EzzySync",
    metaDescription:
      "Give each agent their own login, decide what they can see and do, share unassigned leads from a pool, and transfer leads with a note when someone is away.",
    h1: "Team management for a travel sales desk",
    intro:
      "Four people answer the same number and nobody is sure who has the Bali couple. EzzySync gives each person a login, their own leads and clear limits, and gives the owner the full view.",
    sections: [
      {
        title: "Each person sees their own work",
        body: "By default a staff member sees the leads, bookings, chats and follow-ups assigned to them. Turn on \"view all\" for a senior, or take away delete rights from a trainee, one section at a time.",
        points: ["Rights to view, add, edit and delete", "Own records or everyone's", "Protected phone numbers on bookings"],
      },
      {
        title: "A pool for leads without an owner",
        body: "Unassigned leads wait in a shared pool. The first agent to claim one gets it, and a second click on the same lead is refused, so two people never call the same client.",
        points: ["Claim a lead in one click", "Only one agent can win it", "Everyone sees the pool count change"],
      },
      {
        title: "Hand over properly",
        body: "Going on leave? Transfer the lead to a colleague, or to the pool, with a note. The other person accepts or declines, and the lead stays with you until they do.",
        points: ["A handover note is required", "Accept, decline or cancel", "Move all leads before removing a login"],
      },
    ],
    steps: [
      "Add a login for each team member",
      "Set what they can see and change",
      "Assign leads, or let agents claim from the pool",
      "Compare leads, bookings and revenue by person",
    ],
    table: {
      title: "Default rights for a new staff login",
      intro: "The admin can change any of these per person.",
      head: ["Section", "Staff can", "Staff can't, until you allow it"],
      rows: [
        ["Leads", "Add, view own, edit", "Delete, view everyone's"],
        ["Bookings", "Add, view own, edit", "Delete, change the phone number, view everyone's"],
        ["Itineraries and hotels", "Add, view, edit, delete", ""],
        ["Invoices", "View, download, email", ""],
        ["Expenses", "Add, view, edit", "Delete"],
        ["WhatsApp", "Reply in own chats", "Connect or unlink the number, view all chats"],
        ["Revenue analytics", "", "View"],
      ],
    },
    story: {
      problemTitle: "What a shared password costs",
      problem: [
        "Small teams start with one login that everybody uses. It works until something goes wrong: a lead is deleted, a price is changed, and there is no way to know by whom.",
        "The other risk is the day an agent leaves. If chats are on a personal phone and leads are in a private sheet, the clients leave too.",
      ],
      workflowTitle: "Setting up a team in an afternoon",
      workflow: [
        "Create the logins, keep the default rights for the first week, then open up only what people ask for. Decide who may connect or unlink the [WhatsApp number](/features/whatsapp-automation), because unlinking it stops everyone. Leads from Meta forms and Google Sheets can be shared equally or sent to one person as they arrive.",
        "When someone leaves, choose who takes over their leads and remove the login; it stops working at once. Chats stay in the shared inbox. Starter includes 3 logins and Growth 10; extra seats are on the [pricing page](/pricing). To see how each person is doing, open [reports](/features/reports).",
      ],
    },
    faqs: [
      { q: "Can an agent download my whole lead list?", a: "Lead and booking exports follow the person's rights. An agent who sees only their own leads can export only those." },
      { q: "What happens to leads when I remove someone?", a: "You choose a colleague to take them over before the login is removed. Nothing is deleted with the person." },
      { q: "Can I hide client phone numbers from staff?", a: "You can stop staff from changing the phone number on a booking. Numbers can't be masked, because agents need them to call and message." },
      { q: "Does it track attendance, calls or location?", a: "No. It covers leads, bookings, chats and follow-ups. There is no call recording, GPS or payroll." },
      { q: "Can one agent work from phone and laptop?", a: "Yes. EzzySync runs in the browser on both with the same login." },
    ],
    related: ["/features/lead-management", "/features/reports", "/features/follow-up-automation", "/pricing"],
  },
  {
    slug: "reports",
    label: "Reports & dashboard",
    metaTitle: "Travel Agency Reports: Sales, Profit & Team | EzzySync",
    metaDescription:
      "See revenue, supplier cost and profit by month, trip and team member, plus bookings, pending payments and upcoming departures. Built from live bookings.",
    h1: "Travel agency reports from your live bookings",
    intro:
      "Which trip earned the most this season? Who converted the most leads? How much is still pending? The answers come from the bookings your team already entered, with no month-end sheet to prepare.",
    sections: [
      {
        title: "A dashboard for the morning",
        body: "Bookings, revenue and pending payments with a comparison to the previous 30 days, the next departures, recent bookings and your most popular trips.",
        points: ["Last 30 days against the 30 before", "Upcoming departures", "Bookings per month as a chart"],
      },
      {
        title: "Revenue, cost and profit your way",
        body: "Filter by booking date, departure month, trip or team member. The ledger lists revenue, supplier cost and profit by month or by year. Cancelled bookings are left out.",
        points: ["Filter by booked-on or departure date", "Most booked and most profitable trip", "Monthly and yearly ledger"],
      },
      {
        title: "How each person is doing",
        body: "For every team member: leads handled, leads closed, bookings and revenue. It is a fair starting point for a review, because everybody is counted the same way.",
        points: ["Leads and closed leads per person", "Bookings and revenue per person", "Hidden from staff unless you allow it"],
      },
    ],
    steps: [
      "Enter leads, bookings and costs as you work",
      "Open the dashboard for today's position",
      "Filter analytics by trip, month or person",
      "Export leads or bookings to CSV for deeper analysis",
    ],
    table: {
      title: "Which report answers your question?",
      head: ["Question", "Where to look"],
      rows: [
        ["How much is still to be collected?", "Dashboard, pending payments"],
        ["Which departures are coming up?", "Upcoming trips, by date range"],
        ["Which trip makes the most profit?", "Analytics, top performing trip"],
        ["Which month was the best this year?", "Analytics, ledger by month"],
        ["Which agent closes the most?", "Analytics, team table"],
        ["Which source brings buyers?", "Leads CSV export, source and stage columns"],
        ["Did Friday's bus make money?", "Tour batch, net profit"],
        ["How full was my property in May?", "Hotel, analytics for the date range"],
      ],
    },
    story: {
      problemTitle: "Reports that arrive too late to help",
      problem: [
        "When the numbers are collected by hand, they describe last month. The trip that wasn't selling has already run half empty, and the season's best package was noticed in June.",
        "The second problem is trust. If two people prepare the report from two sheets, the meeting is spent on whose number is right.",
      ],
      workflowTitle: "Three checks that take ten minutes",
      workflow: [
        "Every morning: pending payments and departures this week. Every Monday: new leads against won leads for each person, so you can move leads from someone who is overloaded; the tools for that are in [team management](/features/team-management).",
        "Every month: profit by trip. Raise the price or renegotiate the ones with a thin margin, and promote the ones that earn. Profit is only as accurate as the costs you enter, so set up [trip costing](/features/trip-costing) first.",
      ],
    },
    example: {
      title: "Popular isn't the same as profitable",
      brief: "In one month an agency sells 40 seats to Goa and 22 to Kedarnath. Goa looks like the winner until cost is added.",
      rows: [
        ["Goa: 40 × ₹1,100 margin", "₹44,000"],
        ["Kedarnath: 22 × ₹2,600 margin", "₹57,200"],
        ["Most booked trip", "Goa"],
        ["Most profitable trip", "Kedarnath"],
      ],
      steps: [
        "Both trips have costs saved from their templates.",
        "Analytics names Goa as most booked and Kedarnath as top performing.",
        "The owner moves part of the ad budget to Kedarnath.",
        "Next month the same screen shows whether it worked.",
      ],
    },
    faqs: [
      { q: "Can I export reports?", a: "You can export leads and bookings to CSV, with the filters you have applied, and build anything further in Excel. The charts themselves don't export." },
      { q: "Can I build custom reports?", a: "There is no report designer. You get the filters described here and the CSV export." },
      { q: "Do staff see the agency's revenue?", a: "No, revenue analytics is off for staff logins until you allow it. A staff dashboard always shows that person's own bookings only." },
      { q: "Are refunds and cancellations counted?", a: "Cancelled bookings are left out of revenue in analytics." },
    ],
    related: ["/features/trip-costing", "/features/team-management", "/features/payment-tracking", "/features/automation"],
  },
];
