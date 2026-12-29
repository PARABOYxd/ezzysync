/**
 * Free files at /templates and /templates/[slug]. Each page answers one
 * "format" or "calculator" search and is useful without EzzySync. Files live
 * in public/downloads and are made by scripts/seo/make-templates.py.
 * FAQ answers are plain text; `use` and `note` may contain [links](/path).
 */
export const TEMPLATES_UPDATED = "2026-12-29";

export const templates = [
  {
    slug: "tour-package-cost-calculator",
    label: "Tour package cost calculator",
    kind: "Excel and online",
    file: "tour-package-cost-calculator.xlsx",
    calculator: true,
    card: "Work out cost, margin, GST and price per person, and see how the price changes when fewer people join.",
    metaTitle: "Tour Package Cost Calculator: Free Online & Excel | EzzySync",
    metaDescription:
      "Free tour package cost calculator. Enter hotel, meals, vehicle and margin to get the price per person with GST, or download the Excel sheet. No login needed.",
    h1: "Tour package cost calculator, online and in Excel",
    intro:
      "Enter what the hotel, meals, vehicle and guide cost you, add your margin, and read the price to quote per person. Change the group size and see why ten people can't travel at the price you gave for twelve.",
    contentsTitle: "What goes into the price",
    contents: [
      ["Rooms", "Travellers divided by people per room, rounded up, times nights. Seven people on triple sharing need three rooms, not two and a bit."],
      ["Meals", "Per person per day, for one more day than the number of nights."],
      ["Activities and entry", "Permits, boat rides, tickets: anything each person pays for."],
      ["Shared costs", "The vehicle, driver, guide and trek leader. These stay the same whether six or twelve people travel."],
      ["Margin", "Added on top of cost. A 20% margin on cost is 16.7% of the selling price, so know which one you mean."],
      ["GST", "Set to 5% as a starting point. Change it to the rate your accountant has confirmed for you."],
    ],
    useTitle: "How to price a tour package",
    use: [
      "List the costs that depend on people (rooms, meals, tickets) and those that don't (vehicle, guide) separately. This is the step most price mistakes come from.",
      "Divide the shared costs by the number of people you expect, not the number of seats. If a 12-seater usually leaves with 9, price it for 9.",
      "Add your margin, then GST, and round up to a clean figure such as ₹10,999.",
      "Check the price at the smallest group you would still run. If you'd lose money there, set a minimum group size in your terms.",
      "Put the price in a proper quote. Our guide on [how to make a travel quotation](/blog/how-to-make-a-travel-quotation) shows the layout.",
    ],
    upgradeTitle: "When a sheet per trip gets tiring",
    upgrade:
      "EzzySync keeps cost per person as a template for each trip and uses it on every quote and booking, then compares it with the vendor bills you log. See [trip costing and expenses](/features/trip-costing).",
    faqs: [
      { q: "How do I calculate the cost of a tour package per person?", a: "Add rooms, meals, activities and shared costs such as the vehicle and guide. Divide by the number of travellers. Add your margin and GST to get the selling price per person." },
      { q: "What margin should a tour operator add?", a: "There is no fixed figure. It depends on the season, destination, competition and how much service you include. Decide the profit you need per departure after overheads, then work back to a percentage." },
      { q: "Is GST on tour packages always 5%?", a: "No. 5% without input tax credit is common for tour operators, but other treatments exist, and rules change. Confirm the rate and method for your business with your accountant." },
      { q: "Is what I type in the calculator saved?", a: "No. The calculation happens in your browser and the numbers aren't sent to us. Download the Excel file if you want to keep them." },
    ],
    related: ["/features/trip-costing", "/blog/how-to-make-a-travel-quotation", "/templates/hotel-rate-sheet", "/free-itinerary-builder"],
  },
  {
    slug: "hotel-voucher-format",
    label: "Hotel voucher format",
    kind: "Word",
    file: "hotel-voucher-format.docx",
    card: "An editable one-page voucher with guest, stay, meal plan, confirmation number and payment note.",
    metaTitle: "Hotel Voucher Format in Word: Free Download | EzzySync",
    metaDescription:
      "Free hotel voucher format in Word for travel agents. Guest details, stay dates, room type, meal plan, confirmation number and payment terms on one page.",
    h1: "Hotel voucher format for travel agents (Word)",
    intro:
      "A clean one-page voucher your guest can show at check-in. Replace the sample details, add your logo and save it as a PDF. No sign-up needed.",
    contentsTitle: "What a hotel voucher must show",
    contents: [
      ["Voucher number and date", "Your own reference, so you can find it when the hotel calls."],
      ["Hotel name, address and phone", "The full address. Chain hotels often have two properties in one city."],
      ["Hotel confirmation number", "The most important line. Without it the voucher is only your word."],
      ["Lead guest and number of guests", "As on the ID proof, with adults and children and the children's ages."],
      ["Check-in, check-out and nights", "Write all three. A mismatch is easier to notice."],
      ["Room category, rooms and extra bed", "In the hotel's words: \"Deluxe Valley View\", not just \"Deluxe\"."],
      ["Meal plan", "EP room only, CP with breakfast, MAP with breakfast and dinner, AP with all meals."],
      ["Who pays what", "\"Room and breakfast paid by the agency. Extras to be paid by the guest directly.\""],
    ],
    useTitle: "How to fill it in",
    use: [
      "Wait for the hotel's written confirmation, then copy the confirmation number and room category from it.",
      "Change the sample text shown in blue. Delete rows you don't need, such as extra bed.",
      "Keep your package price off the voucher. The hotel and the guest don't need to see each other's rates.",
      "Save as PDF before sending, so that the layout holds on a phone.",
      "Send it to the guest and keep a copy with the booking. A day before arrival, call the hotel to reconfirm.",
    ],
    upgradeTitle: "Skip the typing",
    upgrade:
      "In EzzySync the voucher is made from the booking, with the dates and confirmation number already on it, and goes to the guest on WhatsApp. See [hotel and cab vouchers](/features/travel-vouchers).",
    faqs: [
      { q: "What is a hotel voucher?", a: "It is a document a travel agent gives the guest to show that a room is booked and what is included. It repeats the hotel's confirmation number, dates, room type and meal plan." },
      { q: "Is a voucher the same as a hotel confirmation?", a: "No. The confirmation comes from the hotel to the agency. The voucher goes from the agency to the guest and quotes that confirmation." },
      { q: "Should the voucher show the price?", a: "Usually not. Show what is paid for and what the guest pays at the hotel, but leave out your rate." },
      { q: "Can I add my logo?", a: "Yes. The file is an ordinary Word document. Put your logo in the header and save the file as your own master copy." },
    ],
    related: ["/features/travel-vouchers", "/features/hotel-inventory", "/templates/travel-invoice-format", "/features/booking-management"],
  },
  {
    slug: "travel-invoice-format",
    label: "Travel invoice format",
    kind: "Excel",
    file: "travel-invoice-format.xlsx",
    card: "A tour package invoice that works out CGST and SGST or IGST, the advance and the balance.",
    metaTitle: "Travel Agency Invoice Format in Excel (GST) | EzzySync",
    metaDescription:
      "Free travel agency invoice format in Excel. Enter the package and GST rate; it splits CGST and SGST or IGST, deducts the advance and shows the balance due.",
    h1: "Travel agency invoice format in Excel, with GST",
    intro:
      "Enter the package price, your state and the customer's state. The sheet works out CGST and SGST, or IGST, takes off the advance and prints on one page. Use it as a proforma or a final invoice.",
    contentsTitle: "What the invoice contains",
    contents: [
      ["Your details", "Agency name, address, phone, email and GSTIN."],
      ["Invoice number and date", "One running series without gaps. Your accountant will ask about any missing number."],
      ["Customer details", "Name, address, state and, for a business, their GSTIN."],
      ["Trip lines", "Description, SAC code, travellers, rate and amount. Four lines are ready."],
      ["Tax split", "CGST and SGST when place of supply is your state, IGST when it isn't. You choose which."],
      ["Advance and balance", "Total, amount received and what is still due, with the due date."],
      ["Payment details", "UPI ID, bank account and IFSC."],
    ],
    useTitle: "How to use the sheet",
    use: [
      "Fill in your agency details once and save the file as your master copy.",
      "For each invoice, change the yellow cells only: customer, trip lines, GST rate, type of tax and advance.",
      "Choose \"Proforma invoice\" while the price may still change and \"Tax invoice\" when you bill. They are different documents for GST.",
      "Check the total, print to PDF and send it with your payment QR code.",
      "Read [GST and billing for travel agencies](/blog/streamline-travel-agency-billing) for what a tax invoice and an advance receipt need.",
    ],
    note: "This is a format, not tax advice. The rate, the place of supply and whether you bill as a principal or a pure agent depend on your business. Confirm them with your accountant.",
    upgradeTitle: "An invoice from every booking",
    upgrade:
      "EzzySync makes a branded invoice with paid and balance amounts from each booking. It doesn't split GST, so many agencies use it for clients and keep tax invoices with their accountant. See [travel agency invoicing](/features/travel-agency-invoicing).",
    faqs: [
      { q: "What is the SAC code for a tour operator?", a: "Tour operator services come under SAC 998555. Travel agents booking tickets or hotels for a commission use other codes in the 99855 group, so check the one that matches what you sold." },
      { q: "When do I charge IGST instead of CGST and SGST?", a: "It depends on the place of supply. If it is in your own state, tax is split into CGST and SGST; if it is in another state, IGST applies. The place-of-supply rules for tours have details your accountant should confirm." },
      { q: "What is the difference between a proforma and a tax invoice?", a: "A proforma is an estimate sent before the sale is final and has no tax effect. A tax invoice is the legal bill for GST and has to carry a serial number and the required details." },
      { q: "Does it work in Google Sheets?", a: "Yes. Upload the file to Google Drive and open it with Google Sheets. The formulas are simple and work in both." },
    ],
    related: ["/features/travel-agency-invoicing", "/blog/streamline-travel-agency-billing", "/features/payment-tracking", "/templates/tour-package-cost-calculator"],
  },
  {
    slug: "hotel-rate-sheet",
    label: "Hotel rate sheet",
    kind: "Excel",
    file: "hotel-rate-sheet.xlsx",
    card: "A supplier tariff sheet with seasons, meal plans, your markup and the selling rate.",
    metaTitle: "Hotel Rate Sheet Template for Tour Operators | EzzySync",
    metaDescription:
      "Free hotel rate sheet in Excel for tour operators and DMCs. Record contracted rates by season, room and meal plan, add markup and get selling rates.",
    h1: "Hotel rate sheet template for tour operators and DMCs",
    intro:
      "Send the same sheet to every hotel and get tariffs you can compare. Seasons, room categories, meal plans, extra bed and child rates sit in fixed columns, and your markup gives the selling rate.",
    contentsTitle: "Columns, and why each one is there",
    contents: [
      ["Hotel, city and category", "To filter by destination when you quote."],
      ["Season name and dates", "\"Peak\" means different dates to different hotels. Always write the dates."],
      ["Room category and occupancy", "The rate for two people, with extra adult and child rates in their own columns."],
      ["Meal plan", "The same room can have four rates: EP, CP, MAP and AP."],
      ["Net rate and tax", "Ask whether GST is included. This one answer changes your margin."],
      ["Markup and selling rate", "The sheet works these out. Hide the columns before sharing it with staff who quote."],
      ["Valid until and contact", "So that you know which rates need a call before the season starts."],
    ],
    useTitle: "Collecting rates from hotels",
    use: [
      "Send the empty sheet about two months before the season and ask for net, contracted rates.",
      "Ask about the things hotels leave out: gala dinner charges on 24 and 31 December, blackout dates, the child age limit and the cancellation policy.",
      "Enter one row for each season, room and meal plan. More rows are better than notes in a cell.",
      "Set your markup by destination or by hotel, and check that the selling rate still looks right next to online prices.",
      "Review the \"valid until\" column every month.",
    ],
    upgradeTitle: "From a sheet to a room calendar",
    upgrade:
      "EzzySync stores cost and selling rates by room category, applies seasonal prices night by night and shows which rooms are free. See [hotel inventory and rates](/features/hotel-inventory).",
    faqs: [
      { q: "What is a net rate?", a: "The price the hotel charges the agency, without commission. You add your markup to get the price you quote. A rack rate is the hotel's published price for the public." },
      { q: "Should I add a percentage or a fixed amount?", a: "A percentage is simple for costly rooms. For budget hotels a fixed amount per night is safer, because 10% of a ₹1,200 room barely covers your time. The sheet uses a percentage you can change on each row." },
      { q: "Can I import this sheet into EzzySync?", a: "Not directly. Hotels, room categories and seasons are entered in the app. The sheet has the same fields, so copying them is quick." },
      { q: "Can I use it for cars and activities?", a: "It is made for rooms. For vehicles, note the rate per day, the kilometres included and the extra-kilometre charge in a separate sheet." },
    ],
    related: ["/features/hotel-inventory", "/templates/tour-package-cost-calculator", "/solutions/tour-operators", "/features/trip-costing"],
  },
];

/** Free resources that already have their own page; the hub links to them. */
export const otherResources = [
  { href: "/free-itinerary-builder", title: "Free itinerary builder", kind: "Online tool", body: "Write a day-wise plan with AI and download it with your agency name. No login." },
  { href: "/blog/how-to-manage-travel-agency-leads", title: "Travel lead tracker", kind: "Excel", body: "Track inquiries, follow-up dates and conversions, with a guide on how to use it." },
  { href: "/blog/whatsapp-message-templates-travel-agents", title: "WhatsApp message templates", kind: "Copy and paste", body: "Messages for the first reply, quotes, follow-ups, payments and trip day." },
  { href: "/blog/how-to-make-a-travel-quotation", title: "Travel quotation layout", kind: "Guide", body: "What to put in a quote, in which order, with a filled example." },
];

export const getTemplate = (slug) => templates.find((t) => t.slug === slug);
