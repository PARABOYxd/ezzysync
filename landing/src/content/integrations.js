/**
 * Content for /integrations. One page on purpose: the connections share one
 * search intent ("does it work with what I use"), and a page per tool would
 * be thin. Every line must match what the CRM does today (Settings screens in
 * frontend/src/components/settings) and seo/product-facts.md. Things that are
 * NOT connected are listed too, so nobody buys on a wrong assumption.
 */
export const INTEGRATIONS_UPDATED = "2026-12-29";

export const integrationGroups = [
  {
    title: "Where your inquiries come from",
    intro: "Connect these once and new inquiries become leads without anyone copying them.",
    items: [
      {
        name: "WhatsApp Cloud API",
        does: "Your own business number on Meta's official API, with one shared inbox for the whole team. A new chat becomes a lead, including chats from click-to-WhatsApp ads.",
        need: "A Meta business account and a number for the API. Meta's message charges apply; EzzySync adds nothing on top.",
        href: "/features/whatsapp-automation",
      },
      {
        name: "WhatsApp by QR code",
        does: "Link the number you already use by scanning a code, the way you link WhatsApp Web. Good for starting the same day.",
        need: "The phone with that WhatsApp number. This is not Meta's official API, so keep bulk messages modest.",
        href: "/features/whatsapp-automation",
      },
      {
        name: "Instagram DMs",
        does: "Direct messages to your agency's account arrive as leads tagged Instagram, so a reply to a reel doesn't stay in one person's phone.",
        need: "Your agency's Instagram login.",
        href: "/blog/convert-instagram-leads-travel-agents",
      },
      {
        name: "Meta lead ads",
        does: "When someone fills in a lead form on Facebook or Instagram, the lead appears with the ad's name. Set a trip per page or form, and share leads evenly across the team or send them to one agent.",
        need: "Admin access to the Facebook page. Message us before you rely on it for a campaign and we'll check the connection with you.",
        href: "/features/lead-management",
      },
      {
        name: "Google Sheets",
        does: "Point EzzySync at a sheet and new rows become leads. You match the columns once and choose how often it checks, from every 5 to every 60 minutes.",
        need: "A Google sign-in. The sheet stays private and EzzySync can only read it, never change it.",
        href: "/features/lead-management",
      },
      {
        name: "Your website form",
        does: "Copy a ready form from Settings and paste it into your website. Each submission becomes a lead with the destination the visitor typed.",
        need: "Access to edit your website, or the person who manages it.",
        href: "/features/lead-management",
      },
      {
        name: "Excel and CSV",
        does: "Upload your old inquiry sheet and choose which column is which before anything is saved. Up to 2,000 rows per file.",
        need: "A sheet with at least a name and a phone number. Our [free lead tracker](/blog/how-to-manage-travel-agency-leads) already has matching columns.",
        href: "/compare/excel",
      },
    ],
  },
  {
    title: "What goes out to your client",
    intro: "Everything leaves under your agency's name, not ours.",
    items: [
      {
        name: "Itineraries, quotes and vouchers on WhatsApp",
        does: "Send a day-wise plan as a mobile link or PDF, and hotel or cab vouchers as PDF, into the client's chat.",
        need: "Any of the WhatsApp connections above.",
        href: "/features/itinerary-builder",
      },
      {
        name: "UPI ID and QR code on invoices",
        does: "Your own UPI ID and payment QR print on the invoice, so the client pays you directly. Your team logs the payment and the balance updates.",
        need: "Your UPI ID and a QR image from your bank or UPI app.",
        href: "/features/booking-management",
      },
      {
        name: "Bookings to CSV",
        does: "Export bookings with the columns you choose, for your accountant or your own reports.",
        need: "Nothing to connect.",
        href: "/features/booking-management",
      },
    ],
  },
];

export const notConnected = [
  ["Google Ads lead forms", "Send them to a Google Sheet and connect the sheet, or add them by CSV."],
  ["Payment gateways for client payments", "Clients pay your UPI or bank account; you log the payment on the booking."],
  ["Tally and other accounting software", "Export bookings to CSV and send invoices as PDF."],
  ["GDS, flight or hotel booking systems", "Keep your contracted hotel rates in EzzySync and record confirmations on the booking."],
];

export const integrationFaqs = [
  {
    q: "Do integrations cost extra?",
    a: "No. Every connection on this page is on every plan. Meta charges for messages on a Cloud API number under its own rates, and EzzySync adds no markup.",
  },
  {
    q: "Do I need a developer to connect them?",
    a: "For most of them, no. You sign in or scan a code from the Settings page. The website form is a piece of code to paste, and the WhatsApp Cloud API needs a Meta business account; we can help you with both.",
  },
  {
    q: "What happens if the same person writes on two channels?",
    a: "Google Sheet and lead ad entries are checked by phone number, so a number you already have is not added again as a new lead. Instagram doesn't share phone numbers, so add the number to the lead when the client gives it.",
  },
  {
    q: "Can EzzySync change or delete things in my Google Sheet?",
    a: "No. The permission you give is read-only. You can disconnect it any time from Settings.",
  },
];
