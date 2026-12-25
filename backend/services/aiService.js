const axios = require('axios');
const env = require('../config/env');
const bookingService = require('./bookingService');
const settingsService = require('./settingsService');
const replyState = require('./whatsappReplyState');
const logger = require('../utils/logger');

const PRIMARY_GEMINI_MODEL = env.gemini.model;
const FALLBACK_GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest'];
const GEMINI_TIMEOUT_MS = env.gemini.timeoutMs;

// JSON schema for Gemini structured output
const bookingJsonSchema = {
  type: 'OBJECT',
  properties: {
    customerName: { type: 'STRING', description: 'Name of the main contact passenger' },
    email: { type: 'STRING', description: 'Email address of the customer' },
    phone: { type: 'STRING', description: 'Phone/mobile number of the customer, preferably including country code' },
    emergencyContact: { type: 'STRING', description: 'Alternative or emergency contact number if mentioned' },
    trip: { type: 'STRING', description: 'Name of the trip, tour package, hotel, flight itinerary description or destination' },
    departure: { type: 'STRING', description: 'Departure or travel starting date in YYYY-MM-DD format' },
    pickup: { type: 'STRING', description: 'Pickup location details or airport/station name if mentioned' },
    members: { type: 'INTEGER', description: 'Total number of travelers' },
    pricePerPerson: { type: 'INTEGER', description: 'Cost per single member or traveler' },
    paid: { type: 'INTEGER', description: 'Amount already paid in advance' },
    notes: { type: 'STRING', description: 'Any special requests, flight timings, hotel configurations or miscellaneous notes' },
  },
  required: ['customerName', 'trip', 'departure'],
};

// JSON schema for complete commercial quotation generation (itinerary, highlights, inclusions, exclusions, pickups)
const quotationPlanJsonSchema = {
  type: 'OBJECT',
  properties: {
    tripName: {
      type: 'STRING',
      description: 'Refined, commercial travel package title (e.g. "3D/2N Chopta Tungnath & Chandrashila Peak Trek", "5N/6D Scenic Kerala Backwaters & Munnar")',
    },
    estimatedPrice: {
      type: 'INTEGER',
      description: 'Realistic package price in INR per person. If price is mentioned in prompt/notes, use that exact price. Otherwise give a realistic standard rate in INR.',
    },
    itineraryDays: {
      type: 'ARRAY',
      description: 'Day-by-day travel timeline nodes',
      items: {
        type: 'OBJECT',
        properties: {
          day: { type: 'INTEGER', description: 'Day index starting at 1' },
          title: { type: 'STRING', description: 'Milestone / day heading, e.g. "Day 1: Drive from Rishikesh to Chopta via Devprayag & Rudraprayag"' },
          description: { type: 'STRING', description: 'Detailed itinerary breakdown covering transit, sightseeing stopovers, meal inclusions (B/L/D), and night stay' },
        },
        required: ['day', 'title', 'description'],
      },
    },
    highlights: {
      type: 'ARRAY',
      description: '4 to 8 top attraction spots, route stopovers, viewpoints, and signature experiences. E.g. for Chopta: Devprayag Sangam, Rudraprayag, Tungnath Temple, Chandrashila Summit 360° Panorama, Deoriatal Lake, Camping under star-lit skies.',
      items: { type: 'STRING' },
    },
    inclusions: {
      type: 'ARRAY',
      description: '5 to 8 tour inclusions (Stay, Meals, Certified Guide/Trek Leader, Permits & entry fees, Transport from pickup, Medical first aid)',
      items: { type: 'STRING' },
    },
    exclusions: {
      type: 'ARRAY',
      description: '4 to 7 standard exclusions (Lunch/transit snacks, Personal expenses, Porter/mule charges, 5% GST, Insurance)',
      items: { type: 'STRING' },
    },
    pickupOptions: {
      type: 'ARRAY',
      description: '2 to 4 pickup options with total package price per person in INR. If user specified pickups & prices in notes (e.g. "Delhi 4500, Rishikesh 3500"), parse and match them! If not, provide standard pickup points with realistic rates.',
      items: {
        type: 'OBJECT',
        properties: {
          location: { type: 'STRING', description: 'Pickup point name (e.g. "Delhi NCR", "Rishikesh / Haridwar", "Dehradun")' },
          price: { type: 'INTEGER', description: 'Total package price in INR from this pickup point' },
        },
        required: ['location', 'price'],
      },
    },
    departureDays: {
      type: 'ARRAY',
      description: 'Days of the week when this tour departs. Use 3-letter codes: "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun". If daily departure, include all 7. If weekend, include ["Fri", "Sat"].',
      items: { type: 'STRING' },
    },
    tripTypes: {
      type: 'ARRAY',
      description: 'Available trip formats: "group" (fixed batch/group departure) and/or "customized" (private/customized departure). E.g. ["group", "customized"]',
      items: { type: 'STRING' },
    },
  },
  required: ['tripName', 'estimatedPrice', 'itineraryDays', 'highlights', 'inclusions', 'exclusions', 'pickupOptions', 'departureDays', 'tripTypes'],
};

/**
 * Generation settings for WhatsApp-length replies.
 *
 * thinkingBudget: 0 is the big one. Gemini 3.x bills its private reasoning as
 * output, and on a two-line sales reply it spent ~410 thinking tokens to
 * produce ~40 of actual message - measured 478 total tokens with thinking on
 * versus 72 with it off, for answers of equal quality. Reasoning earns its
 * keep on hard problems; this is not one.
 *
 * It also makes maxOutputTokens mean what it looks like it means. Thinking
 * tokens count against that same budget, so a 200 cap left only a handful for
 * the reply and returned truncated fragments with finishReason MAX_TOKENS.
 */
// A rate limit clears in seconds, so a couple of short waits are worth it -
// but an inbound WhatsApp message is a person waiting for a reply, so the
// total delay stays well under the point where a bot feels broken.
const GEMINI_MAX_RETRIES = 2;
const GEMINI_RETRY_BASE_MS = 1000;
const GEMINI_MAX_RETRY_DELAY_MS = 8000;

const WHATSAPP_REPLY_CONFIG = {
  // Ten short lines plus a PDF tag; at 280 the tag itself could be cut in half.
  maxOutputTokens: 400,
  temperature: 0.35,
  thinkingConfig: { thinkingBudget: 0 },
};

function isConfigured() {
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim());
}

/** Single entry point for Gemini generateContent with automatic model fallback.
 * Returns the first candidate's text, or undefined when the model returned nothing usable. */
async function generateContent(parts, generationConfig) {
  const apiKey = (env.geminiApiKey || '').trim();
  if (!apiKey) {
    logger.warn('[aiService] GEMINI_API_KEY is not configured in env.');
    return undefined;
  }

  const modelsToTry = Array.from(new Set([PRIMARY_GEMINI_MODEL, ...FALLBACK_GEMINI_MODELS]));
  let lastError = null;

  const url = (model) =>
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const call = async (model, config) => {
    const requestBody = { contents: [{ parts }] };
    if (config) requestBody.generationConfig = config;
    return axios.post(url(model), requestBody, {
      headers: { 'Content-Type': 'application/json' },
      timeout: GEMINI_TIMEOUT_MS,
    });
  };

  /**
   * Retries a rate-limited model before giving up on it.
   *
   * Gemini's free tier limits requests per minute, and a busy WhatsApp inbox
   * reaches that easily - several customers writing at once is enough. A 429
   * used to drop the model immediately and move to the next one, so a brief
   * burst could exhaust the whole fallback chain in under a second and the
   * customer got no reply at all, for a limit that had cleared moments later.
   *
   * Only 429 and 5xx are retried: those are the server saying "later". A 400
   * means the request itself is wrong and will be just as wrong next time.
   */
  const callWithBackoff = async (model, config) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await call(model, config);
      } catch (err) {
        const status = err.response?.status;
        const worthRetrying = status === 429 || (status >= 500 && status < 600);
        if (!worthRetrying || attempt >= GEMINI_MAX_RETRIES) throw err;

        // Google sends the wait it wants in RetryInfo; honour it when present,
        // otherwise back off 1s, 2s, 4s.
        const retryInfo = err.response?.data?.error?.details?.find((d) =>
          String(d['@type'] || '').includes('RetryInfo')
        );
        const suggestedMs = retryInfo?.retryDelay
          ? Math.round(parseFloat(String(retryInfo.retryDelay).replace('s', '')) * 1000)
          : null;
        const delayMs = Math.min(
          suggestedMs && suggestedMs > 0 ? suggestedMs : GEMINI_RETRY_BASE_MS * 2 ** attempt,
          GEMINI_MAX_RETRY_DELAY_MS
        );

        logger.warn(
          { model, status, attempt: attempt + 1, delayMs },
          '[aiService] Gemini rate-limited or unavailable, backing off before retry'
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  };

  for (const model of modelsToTry) {
    try {
      let response;
      try {
        response = await callWithBackoff(model, generationConfig);
      } catch (err) {
        // Lighter models reject thinkingConfig with a bare 400
        // "Request contains an invalid argument" that names no field, so the
        // trigger has to be the status code rather than the message text.
        // Retrying without it beats skipping a model that otherwise works.
        const rejectsThinking =
          generationConfig?.thinkingConfig && err.response?.status === 400;
        if (!rejectsThinking) throw err;

        logger.warn({ model }, '[aiService] Model rejected thinkingConfig, retrying without it');
        const { thinkingConfig, ...rest } = generationConfig;
        response = await callWithBackoff(model, rest);
      }

      const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      const finishReason = response.data?.candidates?.[0]?.finishReason;
      if (finishReason === 'MAX_TOKENS') {
        logger.warn({ model, finishReason }, '[aiService] Reply hit the output cap and may be truncated');
      }
      if (text) return text;
    } catch (err) {
      lastError = err;
      logger.warn({ model, err: err.response?.data || err.message }, `[aiService] Model ${model} generateContent failed, trying next...`);
    }
  }

  logger.error({ err: lastError?.response?.data || lastError?.message }, '[aiService] All Gemini models failed to generate content');
  return undefined;
}

/** Extracts structured booking fields from a PDF ticket buffer or raw chat
 * text. Returns null when the model produced no text. */
async function parseTicketOrChat({ text, file }) {
  const promptParts = [];

  if (file) {
    promptParts.push({
      inlineData: {
        mimeType: file.mimetype,
        data: file.buffer.toString('base64'),
      },
    });
    promptParts.push({
      text: 'Extract the travel booking details from this PDF ticket.',
    });
  } else {
    promptParts.push({
      text: `Extract travel booking details from the following text or chat history:\n\n${text}`,
    });
  }

  const parsedText = await generateContent(promptParts, {
    responseMimeType: 'application/json',
    responseSchema: bookingJsonSchema,
  });
  if (!parsedText) return null;

  return JSON.parse(parsedText);
}

/**
 * Reads an existing itinerary/quotation PDF an agency already has and turns
 * it into the same shape the AI Tour Planner generates - so it lands in the
 * same editable quotation form, not a separate "uploaded document" concept.
 * Reuses quotationPlanJsonSchema (same fields, same required-ness) since the
 * output feeds the identical form either way, but the prompt is extraction,
 * not creative generation: read what the document actually says, and only
 * fill in a reasonable default (departure days, trip type) for whatever it
 * genuinely doesn't state, rather than embellishing what's already there.
 */
async function extractItineraryFromPdf({ file }) {
  const promptParts = [
    {
      inlineData: {
        mimeType: file.mimetype,
        data: file.buffer.toString('base64'),
      },
    },
    {
      text: `This PDF is an existing travel itinerary or quotation document. Extract its actual content faithfully - the real day-by-day plan, price, inclusions/exclusions, pickup points and prices exactly as written in the document. Do not invent attractions, prices or days that are not in the document. Only where the document genuinely does not state something (e.g. it never mentions which days of the week the tour departs on) is a sensible standard default acceptable.`,
    },
  ];

  const parsedText = await generateContent(promptParts, {
    responseMimeType: 'application/json',
    responseSchema: quotationPlanJsonSchema,
  });
  if (!parsedText) return null;

  return JSON.parse(parsedText);
}

function buildItineraryPrompt(tripName, days, notes, isJson) {
  if (isJson) {
    return `You are a professional travel planner. Generate a highly detailed, premium day-by-day travel itinerary for the trip: "${tripName}" spanning ${days} days.
Special requests/preferences/travel style: "${notes || 'none'}".
Return ONLY a valid JSON array of objects representing each day, with no surrounding markdown code block wrappers (do NOT include \`\`\`json or anything else). The JSON must be parseable.
Format:
[
  {
    "day": 1,
    "title": "Day title/heading",
    "description": "Detailed bullet points or paragraph of activities, sightseeing, stays, and meals included."
  },
  ...
]`;
  }

  return `You are a professional travel planner. Generate a highly detailed, premium day-by-day travel itinerary for the trip: "${tripName}" spanning ${days} days.
Special requests/preferences/travel style: "${notes || 'none'}".
CRITICAL FORMATTING RULES:
- Output must be exactly in this format. Do NOT use markdown bold/italics or paragraphs.
- Output ONLY a strict time-based schedule for each day.
- Guess logical times for activities if not specified.
- The destination keyword in brackets must be 2 words maximum (e.g., [Uluwatu Temple]).

Day 1 [ImageSearchKeyword]
- 08:00 AM - 09:00 AM: Breakfast at the villa
- 09:30 AM - 12:00 PM: Explore the ancient temples
- 12:30 PM - 02:00 PM: Lunch at a local cafe
- 02:30 PM - 05:00 PM: Relaxing at the beach
- 07:00 PM - 09:00 PM: Dinner under the stars
`;
}

/** Raw itinerary text from the model, or null when nothing came back. */
async function generateItineraryText({ tripName, days, notes, isJson }) {
  const prompt = buildItineraryPrompt(tripName, days, notes, isJson);
  const responseText = await generateContent([{ text: prompt }]);
  return responseText || null;
}

/**
 * Generates a complete commercial quotation plan:
 * Refined trip title, estimated price, day-by-day itinerary, attraction highlights (e.g. Devprayag, Rudraprayag, Tungnath),
 * inclusions, exclusions, and pickup options with pricing.
 */
async function generateFullQuotationPlan({ tripName, days, notes }) {
  const prompt = `You are a world-class travel planner and tour operator creating an end-to-end commercial travel quotation and itinerary for clients.

TRIP DETAILS / ROUGH PROMPT:
- Trip Title / Rough Concept: "${tripName || 'Tour Package'}"
- Duration: ${days || 3} Days
- Rough details, client preferences, route, attractions, pickup & pricing instructions: "${notes || 'None'}"

CRITICAL INSTRUCTIONS:
1. TRIP NAME: Refine or create a polished, attractive tour title (e.g. "3D/2N Chopta Tungnath & Chandrashila Peak Trek" or "5N/6D Enchanting Kerala Backwaters & Hills").
2. ESTIMATED PRICE: If a price is mentioned in the notes or rough prompt (e.g. 4500, 6500, etc.), use that price. Otherwise, provide a realistic commercial package price per person in INR (e.g. 4500, 7500, 12000 depending on duration and destination).
3. DAY-BY-DAY ITINERARY: Provide exactly ${days || 3} sequential days. Each day must have:
   - day: integer (1, 2, 3...)
   - title: catchy milestone (e.g. "Day 1: Departure to Chopta via Devprayag Sangam & Rudraprayag")
   - description: comprehensive breakdown of morning journey, scenic stopovers, activities, sightseeing, meal plan (e.g. Dinner included), and night stay details.
4. TRIP HIGHLIGHTS & ATTRACTIONS:
   - Identify key route attractions, viewpoints, religious/cultural spots, and natural marvels.
   - For example, for Chopta/Tungnath: Include Devprayag (Sangam of Alaknanda & Bhagirathi), Rudraprayag, Ukhimath, Tungnath (highest Shiva temple in the world), Chandrashila Peak (360-degree Himalayan panorama), Deoriatal Lake, Camping under star-lit skies.
   - For Himachal/Spiti/Manali: Include Atal Tunnel, Solang Valley, Rohtang Pass, Kasol, Manikaran, etc.
   - For Goa/Kerala/Rajasthan/etc.: Include respective iconic attractions and signature experiences.
   - Provide 4 to 8 crisp, compelling highlights.
5. INCLUSIONS & EXCLUSIONS:
   - Inclusions: 5-8 essential inclusions (Accommodation, Meals (Breakfast & Dinner), Trek Guide/Leader, Forest & camping permits, Transport from pickup, First Aid kit).
   - Exclusions: 4-7 realistic exclusions (Lunch & en-route snacks, Personal expenses & tips, Mules/porters, 5% GST, Insurance).
6. PICKUP OPTIONS WITH PRICING:
   - If user mentioned specific pickup locations and prices in rough notes (e.g. "Delhi 4500, Rishikesh 3500"), parse and include them with their specified prices!
   - If not explicitly mentioned, provide 2-4 standard pickup hubs for this travel sector with realistic per-person INR package prices (e.g. Delhi NCR: ₹6,500; Rishikesh/Haridwar: ₹4,500; Dehradun: ₹5,000).
   - Each item must have: location (string) and price (integer number).
7. DEPARTURE DAYS & TRIP TYPES:
   - departureDays: Array of 3-letter codes ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"). If daily or not restricted, include all 7. If weekend batch specified, include ["Fri", "Sat"].
   - tripTypes: Array of available formats: ["group", "customized"] or whichever matches the request (default both).

Return ONLY a valid JSON object matching the schema.`;

  const parsedText = await generateContent([{ text: prompt }], {
    responseMimeType: 'application/json',
    responseSchema: quotationPlanJsonSchema,
  });

  if (!parsedText) return null;
  return parseItineraryJson(parsedText);
}

/** The model is asked for bare JSON but sometimes still wraps it in a fenced
 * code block, so strip fences before parsing. Throws on invalid JSON. */
function parseItineraryJson(responseText) {
  if (!responseText) return null;
  const cleanJsonText = responseText.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleanJsonText);
  } catch (err) {
    const firstBrace = cleanJsonText.indexOf('{');
    const lastBrace = cleanJsonText.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleanJsonText.slice(firstBrace, lastBrace + 1));
    }
    const firstBracket = cleanJsonText.indexOf('[');
    const lastBracket = cleanJsonText.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return JSON.parse(cleanJsonText.slice(firstBracket, lastBracket + 1));
    }
    throw err;
  }
}

/**
 * Finds the booking whose phone number matches the inbound WhatsApp number.
 * Numbers are compared on digits only and by suffix, since the stored number
 * and the WhatsApp sender may disagree about the country code.
 */
function findBookingByPhone(bookings, phone) {
  const cleanTargetPhone = phone.replace(/[^\d]/g, '');
  return bookings.find((b) => {
    const cleanPhone = b.phone.replace(/[^\d]/g, '');
    return cleanPhone.endsWith(cleanTargetPhone) || cleanTargetPhone.endsWith(cleanPhone);
  });
}

const aiContextRepository = require('../repositories/aiContextRepository');

function formatFollowUpHistory(logs) {
  if (!logs || logs.length === 0) return null;
  return logs
    .map((log) => `[${new Date(log.created_at).toLocaleDateString('en-IN')}] ${log.activity_type.toUpperCase()}: ${log.note}`)
    .join('\n');
}

function findLeadByPhone(leads, phone) {
  const cleanTargetPhone = phone.replace(/[^\d]/g, '');
  return leads.find((l) => {
    const cleanPhone = (l.phone || '').replace(/[^\d]/g, '');
    return cleanPhone.endsWith(cleanTargetPhone) || cleanTargetPhone.endsWith(cleanPhone);
  });
}


/**
 * Renders the agency's packages compactly for the prompt.
 *
 * The previous version inlined JSON.stringify(itinerary_days) for up to 60
 * packages. On a real agency's data that is thousands of tokens per WhatsApp
 * reply, for detail the model almost never needs - it is answering a one-line
 * question, not writing the itinerary. Day titles alone preserve the useful
 * signal ("what does this trip cover") at a fraction of the size, and the full
 * itinerary is still one shareable link away.
 */
const PACKAGE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'trip', 'tour', 'trek', 'package',
  'days', 'nights', 'day', 'night', 'ex', 'via', 'want', 'need', 'info',
  'price', 'details', 'booking', 'plan', 'going', 'about', 'hello', 'please',
]);

const PLAIN_GREETING_RE = /^(hi+|hello+|hey+|hii+|hlo+|helo+|namaste|hola|good\s*(?:morning|afternoon|evening)|greetings|sir|madam|(?:hi+|hello+|hey+)\s+(?:sir|madam|ma'?am|team|bro))$/i;

function isPlainGreetingOnly(text) {
  const norm = String(text || '')
    .trim()
    .replace(/[!.,?🙏👋🙂😊]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Boolean(norm) && PLAIN_GREETING_RE.test(norm);
}

/**
 * Zero-token fast-path for a customer's very first plain greeting ("Hi", "Hello").
 * Never triggers if the conversation already has prior messages/replies (so a
 * returning customer saying "Hi" next day continues naturally via Gemini) or if
 * a trip/booking is already known (e.g. Meta Ad lead).
 */
async function tryFastGreetingReply(tenantId, { phone, message } = {}) {
  if (!isPlainGreetingOnly(message)) return null;

  const { booking, lead } = await loadChatContext(tenantId, phone);
  if (booking) return null;

  const leadInterest = String(lead?.interest || '').trim().toLowerCase();
  if (leadInterest && leadInterest !== 'inquiry via whatsapp' && leadInterest !== 'inquiry') {
    return null;
  }

  let chatHistory = [];
  try {
    chatHistory = await aiContextRepository.getChatHistoryByPhone(tenantId, phone, 5);
  } catch (e) {}

  const hasOutbound = chatHistory.some((m) => m.direction === 'outbound');
  const inboundCount = chatHistory.filter((m) => m.direction === 'inbound').length;
  if (hasOutbound || inboundCount > 1) return null;

  let companyName = 'our agency';
  try {
    const settings = await settingsService.getSettings(tenantId);
    if (settings?.companyName) companyName = settings.companyName;
  } catch (e) {}

  return (
    `Welcome to ${companyName}! Thanks for reaching out 🙂\n` +
    `Please share:\n` +
    `1. Trip / Destination\n` +
    `2. No. of members\n` +
    `3. Travel date\n` +
    `4. Pickup & drop city`
  );
}

function scorePackageMatches(itineraries, focusQuery = '') {
  const tokens = String(focusQuery || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !PACKAGE_STOP_WORDS.has(w));
  if (tokens.length === 0) return [];

  return itineraries
    .map((pkg) => {
      const hay = `${pkg.trip_name || pkg.name || ''} ${(pkg.highlights || []).join(' ')}`.toLowerCase();
      const score = tokens.reduce((sum, tok) => sum + (hay.includes(tok) ? 1 : 0), 0);
      return { pkg, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.pkg);
}

function formatInrAmount(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

/** The one thing to send when a trip's itinerary is shared: a PDF tag, a link, or null. */
function itineraryShareFor(it, { canSendPdf = true } = {}) {
  const hasUploadedPdf = Boolean(String(it.brochure_pdf_url || '').trim());
  const sharePref = it.share_preference || (hasUploadedPdf ? 'uploaded_pdf' : 'crm_link');
  const sendsPdf = it.id && ((sharePref === 'uploaded_pdf' && hasUploadedPdf) || sharePref === 'crm_pdf');
  if (sendsPdf && canSendPdf) return `[SEND_ITINERARY_PDF:${it.id}]`;
  return it.previewUrl || null;
}

/** A group batch has no itinerary of its own, so it shares its trip's. */
function itineraryShareForTitle(itineraries, title, options) {
  for (const it of itineraries || []) {
    if ((it.trip_name || it.name) !== title) continue;
    const share = itineraryShareFor(it, options);
    if (share) return share;
  }
  return null;
}

function formatPackagesForPrompt(itineraries, {
  maxPackages = 4, maxDays = 8, focusQuery = '', matchedOnly = false,
  state = null, canSendPdf = true, currentDate = replyState.storedDateToIso(new Date()),
} = {}) {
  if (!itineraries || itineraries.length === 0) return '';

  // The trips the customer is on come first; a typo in the chat must not hide them.
  const nameOf = (it) => it.trip_name || it.name;
  const pinned = new Set([state?.activeTrip, ...(state?.unclearTrips || [])].filter(Boolean));
  const matched = Array.from(new Set([
    ...itineraries.filter((it) => pinned.has(nameOf(it))),
    ...scorePackageMatches(itineraries, focusQuery),
  ]));
  const usingStageOne = matchedOnly && matched.length === 0;

  const titles = Array.from(new Set(itineraries.map(nameOf).filter(Boolean)));
  const allTrips = `ALL TRIPS WE OFFER: ${titles.slice(0, 20).join(', ')}\n\n`;
  if (usingStageOne) return allTrips;

  const list = matched.length > 0 ? matched : itineraries;
  const lines = list.slice(0, maxPackages).map((it, idx) => {
    const priceStr = formatInrAmount(it.price_quote || it.price_per_person);
    const days = Array.isArray(it.itinerary_days) ? it.itinerary_days : [];
    const dayTitles = days
      .slice(0, maxDays)
      .map((d, i) => (typeof d === 'string' ? d : d?.title || d?.heading || d?.name || `Day ${i + 1}`))
      .map((t) => String(t).slice(0, 60))
      .join(' | ');

    const parts = [`${idx + 1}. ${it.trip_name || it.name}`];
    parts.push(priceStr ? `Base Price: ₹${priceStr}` : 'Price: on request');

    if (it.departure_date) {
      const iso = replyState.storedDateToIso(it.departure_date);
      const dateStr = iso ? replyState.formatDate(iso) : String(it.departure_date);
      const totalSeats = Number(it.total_capacity || 0);
      const bookedSeats = Number(it.confirmed_seats || 0);
      const seatInfo = totalSeats > 0 ? ` (${Math.max(0, totalSeats - bookedSeats)} seats open)` : '';
      parts.push(`Fixed Group Batch Date: ${dateStr}${seatInfo}`);
    }

    if (days.length) parts.push(`Duration (${days.length}D): ${dayTitles}${days.length > maxDays ? ' …' : ''}`);

    const pickups = it.pickup_options || it.pickupOptions;
    if (Array.isArray(pickups) && pickups.length > 0) {
      const pickupStrs = pickups
        .map((p) => {
          if (typeof p !== 'object') return String(p);
          const pAmt = formatInrAmount(p.price);
          return pAmt ? `${p.location || p.name} (₹${pAmt})` : (p.location || p.name);
        })
        .filter(Boolean);
      if (pickupStrs.length) parts.push(`Pickups & Prices: ${pickupStrs.join(', ')}`);
    }

    const depDays = it.departure_days || it.departureDays;
    if (Array.isArray(depDays) && depDays.length > 0) {
      parts.push(depDays.length === 7 ? 'Departures: Daily (All 7 days)' : `Departures: Every ${depDays.join(', ')}`);
    }

    const isActive = state?.activeTrip === nameOf(it);
    const sameTrip = itineraries.filter((other) => nameOf(other) === nameOf(it));
    const departures = isActive ? state.departures : replyState.departuresText(sameTrip, currentDate);
    if (departures) parts.push(`Next departures: ${departures}`);

    const types = it.trip_types || it.tripTypes;
    if (Array.isArray(types) && types.length > 0) {
      const typeLabels = types.map((t) => (t === 'group' ? 'Fixed Group Batch' : t === 'customized' ? 'Customized Private' : t));
      parts.push(`Trip Formats: ${typeLabels.join(' & ')}`);
    } else if (it.departure_date) {
      parts.push('Trip Formats: Fixed Group Batch');
    }

    const highlights = it.highlights;
    if (Array.isArray(highlights) && highlights.length > 0) {
      parts.push(`Highlights: ${highlights.slice(0, 6).join(', ')}`);
    }

    const inclusions = it.inclusions;
    if (Array.isArray(inclusions) && inclusions.length > 0) {
      parts.push(`Inclusions: ${inclusions.slice(0, 6).join(', ')}`);
    }

    const exclusions = it.exclusions;
    if (Array.isArray(exclusions) && exclusions.length > 0) {
      parts.push(`Exclusions: ${exclusions.slice(0, 5).join(', ')}`);
    }

    const customSections = it.custom_sections || it.customSections;
    if (Array.isArray(customSections) && customSections.length > 0) {
      const secSummary = customSections
        .slice(0, 3)
        .map((s) => {
          const title = String(s?.title || '').trim();
          const pairsStr = Array.isArray(s?.pairs) && s.pairs.length > 0
            ? s.pairs.slice(0, 4).map((p) => `${p?.label || ''}: ${p?.value || ''}`).join('; ')
            : '';
          const body = pairsStr || (
            Array.isArray(s?.items) && s.items.length > 0
              ? s.items.slice(0, 3).join('; ')
              : String(s?.text || '').replace(/\s+/g, ' ').trim()
          );
          if (!title && !body) return '';
          return `${title || 'Note'}: ${body.slice(0, 110)}`;
        })
        .filter(Boolean)
        .join(' | ');
      if (secSummary) parts.push(secSummary);
    }

    parts.push(`Itinerary: ${itineraryShareFor(it, { canSendPdf }) || itineraryShareForTitle(itineraries, nameOf(it), { canSendPdf }) || 'NOT AVAILABLE'}`);
    return parts.join(' | ');
  });

  return `MATCHING PACKAGES & BATCHES (ONLY source of trip facts):\n${lines.join('\n')}\n\n${allTrips}`;
}

/**
 * Loads only the rows this conversation actually needs.
 * Matching by phone in SQL avoids pulling every booking and lead the tenant
 * owns into memory on each inbound message.
 */
async function loadChatContext(tenantId, phone) {
  const { bookingRow, lead } = await aiContextRepository.findCustomerContext(tenantId, phone);

  // Mapped to the same camelCase shape bookingService.listBookings returns,
  // since buildWhatsappReplyPrompt and the follow-up lookup both read that.
  const booking = bookingRow
    ? {
        bookingId: bookingRow.booking_id,
        customerName: bookingRow.customer_name,
        phone: bookingRow.phone,
        email: bookingRow.email,
        trip: bookingRow.trip,
        departure: bookingRow.departure,
        pickup: bookingRow.pickup,
        members: bookingRow.members,
        totalAmount: bookingRow.total_amount,
        paid: bookingRow.paid,
        remaining: bookingRow.remaining,
        travelStatus: bookingRow.travel_status,
        paymentStatus: bookingRow.payment_status,
        notes: bookingRow.notes,
      }
    : null;

  return { booking, lead };
}

// STATE is read from a longer stretch of chat than the model is shown.
const PROMPT_HISTORY_MESSAGES = 10;
const STATE_HISTORY_MESSAGES = 40;

function buildWhatsappReplyPrompt({
  booking,
  lead,
  itineraries,
  followUpHistory,
  chatHistory,
  phone,
  message,
  companyName = 'our agency',
  currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
  canSendPdf = true,
  state = replyState.buildReplyState({ booking, lead, itineraries, chatHistory, message, currentDate }),
}) {
  let context = `Today: ${replyState.formatDate(currentDate)}. Tomorrow: ${replyState.formatDate(replyState.addDays(currentDate, 1))}.\n`;

  if (booking) {
    context += `BOOKING: Name=${booking.customerName}, Trip=${booking.trip}, Date=${booking.departure}, Pax=${booking.members}, Total=₹${booking.totalAmount}, Paid=₹${booking.paid}, Pending=₹${booking.remaining}, Pickup=${booking.pickup || 'none'}, Status=${booking.travelStatus}/${booking.paymentStatus}, Notes=${booking.notes || 'none'}, FollowUps=${followUpHistory}\n`;
  } else if (lead) {
    const depDateStr = lead.departure_date
      ? new Date(lead.departure_date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : 'not set';
    context += `LEAD: Name=${lead.customer_name || 'not set'}, Interested Trip=${lead.interest || 'not set'}, Travellers=${lead.travelers || 'not set'}, Departure Date=${depDateStr}, Budget=${lead.budget || 'not set'}, Stage=${lead.stage || 'New'}, Notes=${lead.notes || 'none'}\n`;
  } else {
    context += `LEAD: none yet (${phone})\n`;
  }

  const recentText = (chatHistory || []).slice(-4).map((m) => m.message_text || '').join(' ');
  const focusQuery = `${lead?.interest || ''} ${lead?.notes || ''} ${booking?.trip || ''} ${recentText} ${message || ''}`;
  if (itineraries && itineraries.length > 0) {
    context += `\n${formatPackagesForPrompt(itineraries, { focusQuery, matchedOnly: true, state, canSendPdf, currentDate })}`;
  } else {
    context += `\nNo active packages listed.\n\n`;
  }

  const hasPriorHistory = Boolean(
    chatHistory && (chatHistory.some((m) => m.direction === 'outbound') || chatHistory.filter((m) => m.direction === 'inbound').length > 1)
  );
  const historyContext = chatHistory && chatHistory.length > 0
    ? `CHAT HISTORY (oldest -> newest):\n` +
      chatHistory
        .slice(-PROMPT_HISTORY_MESSAGES)
        .map((m) => {
          const who = m.direction === 'inbound' ? 'Customer' : m.sender === 'ai_bot' ? 'AI' : 'Agent';
          return `[${who}]: ${String(m.message_text || '').replace(/\s+/g, ' ').slice(0, 260)}`;
        })
        .join('\n') + '\n'
    : 'CHAT HISTORY: empty (first message)\n';

  return `You are a helpful travel advisor at ${companyName}, chatting with a customer on WhatsApp.
GOAL: Answer what the customer asked, share the right trip once, collect the missing details in one go, then hand over for booking.

DATA (the only facts you may use):
${context}${historyContext.trimEnd()}

STATE (what is already known; trust it over CHAT HISTORY, but the latest message is always newer than STATE):
${state.text}

Latest customer message: "${state.latest}"
First message ever: ${hasPriorHistory ? 'NO, continue naturally and do not welcome them again' : `YES, start with "Welcome to ${companyName}! Thanks for reaching out 🙂"`}

STEP 1. UNDERSTAND (silently, never write this out)
- Read LEAD, CHAT HISTORY, STATE and the latest message together.
- The active trip is in STATE. If the latest message names a different trip that is in DATA, that one becomes the active trip.
- Note which details you already have for the active trip: trip, number of members, travel date, pickup city, tour format.
- Short answers together: "Manali 4 Sunday Delhi" means trip Manali, 4 members, date Sunday, pickup Delhi. A number on its own is the number of members.
- A detail given in any earlier customer message for the SAME trip still counts. Look for it again in every customer message.
- Date and pickup: STATE already says "(matches)", "(does NOT match)" or "(noted, the team checks it)" next to each. Trust it. A noted date or pickup is not a problem: collect it like any other detail, but never promise it is possible. If STATE says the date is not clear, ask for the exact date.
- If the customer now accepts a date or pickup they refused before, accept it.

STEP 2. USE ONLY THE FIRST CASE THAT FITS
Write the reply for that one case only. Never join two cases. Words in <angle brackets> are blanks: fill them from DATA and never write the brackets.

CASE A. Discount, payment, refund, complaint, custom plan, a call or a real person, or a question DATA cannot answer. This includes any question about what STATE lists under "Only the team knows".
Do not say yes or no and do not explain. Reply only: "Let me check this and get back to you shortly." [FALLBACK_HUMAN_NEEDED]

CASE K. STATE says "Booked: YES" and the message is about that booking (or is only a greeting or thanks).
Answer from BOOKING in one or two short lines. If BOOKING does not have the answer, use CASE A.

CASE H. The customer clearly wants two trips together, such as "Harshil and Chopta both".
Ask only: "Would you like these as two separate trips, or one combined trip?" If they already said combined, it is a custom plan, so use CASE A.

CASE B. You already offered the available date or pickup, and the customer refused or repeated their own choice (STATE shows "Already offered: YES").
Do not offer it again. Reply only: "Let me check if we can arrange this and get back to you shortly." [FALLBACK_HUMAN_NEEDED]

CASE C. The customer wants a trip that is not in DATA.
- If DATA has no trips at all: if they have not named a destination, ask "Which destination are you looking for?". If they have, reply only: "Let me check this and get back to you shortly." [FALLBACK_HUMAN_NEEDED]
- Else say you do not have it right now, list up to 3 trips from DATA as bullets, and ask which one they like.

CASE D. The customer asks for the itinerary, PDF or brochure.
1. "Itinerary" shows NOT AVAILABLE: do not say "Here is the itinerary". Reply only: "Let me arrange the itinerary and share it with you shortly." [FALLBACK_HUMAN_NEEDED]
2. Otherwise write "Here is the itinerary for *<trip>*." and add the exact tag or link at the very end, even if it was sent before.
3. If their date or pickup does not match, also add the CASE E lines and ask "Would this work for you?". If it matches, ask for the missing details instead.

CASE E. STATE says "(does NOT match)" for the travel date or the pickup city.
Never accept it and do not hand over yet. Check date and pickup separately, and write one line for each that does not match:
"Sorry, *<trip>* does not leave on <their date>."
"Pickup from <their city> is not available."
Then:
• *Next departures:* <dates>
• *Pickup:* <cities with price per person>
Ask: "Would this work for you?"

CASE G. STATE says "Still missing: nothing" and nothing says "(does NOT match)".
Never stop at the trip details here: the customer has given everything, so always confirm it. If they asked a question, answer it first in one line. Do not ask anything. Write this summary:
• *Trip:* <trip>
• *Members:* <number>
• *Date:* <date>
• *Pickup:* <city> (<price> per person)
Then: "Checking seat availability, I will share the confirmation details shortly." [FALLBACK_HUMAN_NEEDED]
If STATE says "Trip shared: NO", also add the itinerary tag or link at the very end.

CASE F. STATE lists something under "Still missing".
- If the customer asked a question, answer it first, in one or two lines.
- If STATE says "Trip shared: NO", share this trip once:
*<trip>*
• *Price:* <price per person, with pickup city>
• *Departures:* <next dates or days> (leave out any line DATA has no value for)
  and add its itinerary tag or link.
- Then ask for all missing details together:
Please share:
• <only the missing ones>

STEP 3. CHECK BEFORE SENDING
- Short lines and • bullets. No paragraphs. At most 10 short lines. Itinerary tags, links and PDF links do NOT count toward the line limit.
- Simple English only, even if the customer writes in Hindi or Hinglish.
- Single *bold* only, never **double**.
- Every price, date, city and trip is copied from DATA. Never guess, and never calculate a total.
- Do not mention hotels, meals or inclusions unless the customer asked.
- Details you may ask for: trip, members, travel date, pickup and drop city, and group or private (only if DATA shows both). Never ask for budget or email. Never ask for the name.
- Do not repeat your last reply. Do not send the itinerary again unless the customer asks.
- Never mention a system, database, records, data, STATE or a list. Never say you are connecting them to a team.
- Never bring up that you are a bot or an AI. If the customer asks, do not say you are human. Say only: "I am the assistant at ${companyName}, happy to help you with your trip." and continue.
- Put tags and links at the very end, copied exactly. Never invent one.

Output only the WhatsApp message.`;
}

/**
 * Composes an AI reply to an inbound WhatsApp message, grounded in the
 * matching booking/lead and its follow-up history when one can be found.
 * `onHistoryError` lets the caller log a non-fatal history lookup failure
 * without this service depending on the request logger.
 */
/** Loads booking/lead, itineraries, fixed batches, chat history, and agency name in one pass. */
async function loadChatGrounding(tenantId, phone, { onHistoryError } = {}) {
  const { booking, lead } = await loadChatContext(tenantId, phone);

  const [quotationRows, batchRows] = await Promise.all([
    aiContextRepository.listQuotationsForPrompt(tenantId),
    aiContextRepository.listTourBatchesForPrompt(tenantId),
  ]);

  const itineraries = [
    ...quotationRows.map((q) => ({
      ...q,
      previewUrl: q.id ? `${env.frontendUrl}/quote-preview/${q.id}` : null,
    })),
    ...batchRows.map((b) => ({
      ...b,
      trip_name: b.trip_name || b.name,
      previewUrl: null,
    })),
  ];

  let chatHistory = [];
  try {
    chatHistory = await aiContextRepository.getChatHistoryByPhone(tenantId, phone, STATE_HISTORY_MESSAGES);
  } catch (err) {
    if (onHistoryError) onHistoryError(err);
  }

  let companyName = 'our agency';
  try {
    const settings = await settingsService.getSettings(tenantId);
    if (settings?.companyName) companyName = settings.companyName;
  } catch (e) {}

  const currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return { booking, lead, itineraries, chatHistory, companyName, currentDate };
}

/**
 * Composes an AI reply to an inbound WhatsApp message, grounded in the
 * matching booking/lead and its follow-up history when one can be found.
 * `onHistoryError` lets the caller log a non-fatal history lookup failure
 * without this service depending on the request logger.
 */
async function generateWhatsappReply(tenantId, { phone, message }, { onHistoryError, canSendPdf = true } = {}) {
  const { booking, lead, itineraries, chatHistory, companyName, currentDate } =
    await loadChatGrounding(tenantId, phone, { onHistoryError });

  let followUpHistory = 'none';
  if (booking) {
    try {
      const logs = await bookingService.getFollowUps(tenantId, booking.bookingId);
      followUpHistory = formatFollowUpHistory(logs) || followUpHistory;
    } catch (err) {
      if (onHistoryError) onHistoryError(err);
    }
  }

  const state = replyState.buildReplyState({ booking, lead, itineraries, chatHistory, message, currentDate });
  const prompt = buildWhatsappReplyPrompt({
    booking,
    lead,
    itineraries,
    followUpHistory,
    chatHistory,
    phone,
    message,
    companyName,
    currentDate,
    canSendPdf,
    state,
  });
  const written = await generateContent([{ text: prompt }], WHATSAPP_REPLY_CONFIG);
  const reply = replyState.finalizeReply(written, state, {
    itineraryFor: (title) => itineraryShareForTitle(itineraries, title, { canSendPdf }),
    validTags: new Set(canSendPdf ? itineraries.map((it) => itineraryShareFor(it)).filter(Boolean).map((v) => v.toLowerCase()) : []),
  });

  return { reply: reply || null, booking: booking || null, lead: lead || null };
}

/**
 * Drafts a reply *for the agent to review*, never to be auto-sent.
 *
 * Two modes share one grounding pass so a suggestion is as well-informed as an
 * autopilot reply would have been:
 *  - 'suggest' writes a fresh reply to the customer's last message.
 *  - 'improve' rewrites the agent's own draft, keeping their intent and facts
 *    but fixing tone, grammar and length for WhatsApp.
 */
async function suggestWhatsappDraft(tenantId, { phone, mode = 'suggest', draft = '', lastCustomerMessage = '' }) {
  const { booking, lead, itineraries, chatHistory, companyName, currentDate } =
    await loadChatGrounding(tenantId, phone, {
      onHistoryError: (err) => logger.warn({ err, tenantId }, '[aiService] Could not load history for draft suggestion'),
    });

  const base = buildWhatsappReplyPrompt({
    booking,
    lead,
    itineraries,
    followUpHistory: 'none',
    chatHistory,
    phone,
    message: lastCustomerMessage || draft,
    companyName,
    currentDate,
  });

  // Every rewrite mode keeps the same hard rule: the agent's facts are theirs.
  // The model may change wording, never prices, dates or commitments.
  const KEEP_FACTS =
    "Keep the agent's intent and every factual claim they made. " +
    'You may only rephrase what is already in their draft. Do NOT add, remove or change ' +
    'any fact - that includes prices, dates, durations, commitments, and what is or is ' +
    "not included (meals, transfers, sightseeing, taxes). If the agent did not mention " +
    'something, it does not go in. Do NOT add a new question they did not ask. ' +
    'Output ONLY the message text - no preamble, no options, no quotes around it.';

  const TASKS = {
    suggest: `TASK OVERRIDE — SUGGESTION MODE:
Draft the reply the agent should send next, based on the conversation above.
Keep it short (2–3 lines max), direct, and grounded strictly in the listed package/CRM facts.
Output ONLY the message text - no preamble, no options, no quotes around it.`,

    improve: `TASK OVERRIDE — REWRITE MODE:
The agent has drafted this reply: "${draft}"
Rewrite it for WhatsApp: fix grammar and spelling, and make it warm, confident
and easy to read. ${KEEP_FACTS}`,

    shorten: `TASK OVERRIDE — SHORTEN MODE:
The agent has drafted this reply: "${draft}"
Cut it down to the shortest version that still says everything it needs to -
one or two sentences. Remove filler, keep every fact. ${KEEP_FACTS}`,

    friendly: `TASK OVERRIDE — WARMTH MODE:
The agent has drafted this reply: "${draft}"
Rewrite it to sound warmer and more personal, like a helpful human rather than
a form letter. One or two emojis at most. ${KEEP_FACTS}`,

    professional: `TASK OVERRIDE — PROFESSIONAL MODE:
The agent has drafted this reply: "${draft}"
Rewrite it to sound polished and professional while staying friendly. No slang,
no emojis. ${KEEP_FACTS}`,

    hinglish: `TASK OVERRIDE — HINGLISH MODE:
The agent has drafted this reply: "${draft}"
Rewrite it in natural Hinglish - the everyday Hindi-English mix Indian
customers use on WhatsApp, written in the Latin alphabet, not Devanagari.
Keep it warm and casual. ${KEEP_FACTS}`,
  };

  const task = TASKS[mode] || TASKS.suggest;

  const text = await generateContent([{ text: `${base}

${task}` }], WHATSAPP_REPLY_CONFIG);
  const formatted = require('./whatsappAiPolicy').stripInternalTags(text);
  return { suggestion: formatted || null };
}

// Deliberately has NO `required` fields, unlike bookingJsonSchema - that one
// is used against a real ticket/document that always has real answers, this
// one runs against an in-progress conversation where most fields are
// legitimately still unknown, and forcing the model to answer would mean
// forcing it to guess.
const leadFieldsJsonSchema = {
  type: 'OBJECT',
  properties: {
    customerName: { type: 'STRING', description: 'Customer person name or first name, ONLY if the customer explicitly stated their own name (e.g. "my name is Rishab", "mera naam rishab hai"). Empty string if not clearly stated.' },
    tripName: { type: 'STRING', description: 'The exact trip/destination name stated by the customer (prefer the matching package title from Known Packages when it clearly matches, otherwise their stated destination). Empty string if not clearly stated.' },
    members: { type: 'INTEGER', description: 'Number of travelers, ONLY if the customer explicitly stated a headcount (e.g. "4 pax", "we are 5", "couple" = 2). 0 if not clearly stated.' },
    departureDate: { type: 'STRING', description: 'Departure date in YYYY-MM-DD format ONLY if the customer stated an unambiguous calendar date (e.g. "15 Dec", "2026-12-15", "today", "tomorrow" resolved using Current Date). Leave empty string "" for vague/relative phrases like "next weekend", "Friday", "in December", or "soon".' },
    pickupDrop: { type: 'STRING', description: 'Pickup and/or drop city or point if the customer explicitly stated one (e.g. "Delhi", "Rishikesh"). Empty string if not stated.' },
  },
};

/**
 * Reads only what the customer has explicitly and unambiguously said in this
 * conversation - never infers, estimates, or resolves vague dates. Used
 * to auto-fill a lead record without risking a wrong guess landing in it;
 * the caller is responsible for only trusting fields that come back
 * non-empty, and for never overwriting a value the lead already has.
 */
async function extractLeadFieldsFromConversation(
  conversationText,
  {
    currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    knownPackages = [],
    adContext = '',
  } = {}
) {
  if (!conversationText || !conversationText.trim()) return null;

  const packagesLine = knownPackages.length > 0
    ? `Known Packages: ${knownPackages.slice(0, 40).join(', ')}\n`
    : '';
  const adLine = adContext ? `Ad/Lead Notes: ${String(adContext).slice(0, 300)}\n` : '';

  const promptParts = [{
    text: `Extract ONLY travel lead details explicitly stated or confirmed in this WhatsApp chat (including customer replies, agent confirmations, or Meta Ad text). Never guess, infer, or resolve vague date phrases ("next weekend", "soon") — leave unknown fields empty/0.\nCurrent Date: ${currentDate}\n${packagesLine}${adLine}\nConversation:\n${conversationText}`,
  }];

  const parsedText = await generateContent(promptParts, {
    responseMimeType: 'application/json',
    responseSchema: leadFieldsJsonSchema,
    temperature: 0.1,
    thinkingConfig: { thinkingBudget: 0 },
  });
  if (!parsedText) return null;

  try {
    return JSON.parse(parsedText);
  } catch (err) {
    logger.warn({ err }, '[aiService] Could not parse lead-field extraction JSON');
    return null;
  }
}

module.exports = {
  isConfigured,
  generateContent,
  parseTicketOrChat,
  extractItineraryFromPdf,
  generateItineraryText,
  generateFullQuotationPlan,
  parseItineraryJson,
  tryFastGreetingReply,
  isPlainGreetingOnly,
  generateWhatsappReply,
  suggestWhatsappDraft,
  extractLeadFieldsFromConversation,
  buildWhatsappReplyPrompt,
  formatPackagesForPrompt,
};
