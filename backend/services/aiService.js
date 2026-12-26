const axios = require('axios');
const env = require('../config/env');
const bookingService = require('./bookingService');
const settingsService = require('./settingsService');
const logger = require('../utils/logger');

const PRIMARY_GEMINI_MODEL = env.gemini.model;
// Google retires models: 2.0 and 2.5 flash now answer 404. Best first.
const FALLBACK_GEMINI_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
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
// A per-minute limit clears in seconds, so one short wait is worth it. A used-up
// daily quota or a retired model does not clear while a customer is waiting.
const GEMINI_MAX_WAIT_MS = 8000;
const MODEL_REST_MS = { unavailable: 20000, rateLimited: 5000, longest: 60 * 60 * 1000 };
// A person is waiting on WhatsApp: a model that is slow today is passed over.
const CHAT_REPLY_TIMEOUT_MS = 12000;

/** Models not worth asking right now, and those that refuse thinkingConfig. */
const modelRestsUntil = new Map();
const modelsWithoutThinking = new Set();

function resetModelMemory() {
  modelRestsUntil.clear();
  modelsWithoutThinking.clear();
}

/** How long to leave a model alone after this error; 0 means the error is not about the model. */
function restAfter(err) {
  const status = err.response?.status;
  if (status === 404) return MODEL_REST_MS.longest;
  if (status === 429) {
    // Google sends the wait it wants in RetryInfo.
    const info = err.response.data?.error?.details?.find((d) => String(d['@type'] || '').includes('RetryInfo'));
    const asked = Math.round(Number.parseFloat(info?.retryDelay) * 1000);
    return Math.min(asked > 0 ? asked : MODEL_REST_MS.rateLimited, MODEL_REST_MS.longest);
  }
  if (status >= 500 || err.code === 'ECONNABORTED') return MODEL_REST_MS.unavailable;
  return 0;
}

const WHATSAPP_REPLY_CONFIG = {
  maxOutputTokens: 380,
  temperature: 0.2,
  thinkingConfig: { thinkingBudget: 0 },
};

function isConfigured() {
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim());
}

/**
 * Single entry point for Gemini generateContent with automatic model fallback.
 * Returns the first candidate's text, or undefined when no model answered.
 *
 * A model that is out of quota, retired or down is passed over at once and left
 * alone for a while, so the next message does not wait for it again. Only when
 * every model is busy, and one of them is free again within seconds, does this
 * wait and go round a second time.
 */
async function generateContent(parts, generationConfig, { timeoutMs = GEMINI_TIMEOUT_MS } = {}) {
  const apiKey = (env.geminiApiKey || '').trim();
  if (!apiKey) {
    logger.warn('[aiService] GEMINI_API_KEY is not configured in env.');
    return undefined;
  }

  const models = Array.from(new Set([PRIMARY_GEMINI_MODEL, ...FALLBACK_GEMINI_MODELS]));
  const call = (model, config) => axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    { contents: [{ parts }], ...(config ? { generationConfig: config } : {}) },
    { headers: { 'Content-Type': 'application/json' }, timeout: timeoutMs }
  );
  const ask = async (model) => {
    const { thinkingConfig, ...plain } = generationConfig || {};
    if (!thinkingConfig || modelsWithoutThinking.has(model)) return call(model, generationConfig && plain);
    try {
      return await call(model, generationConfig);
    } catch (err) {
      // Lighter models reject thinkingConfig with a bare 400 "Request contains
      // an invalid argument" that names no field, so only the status tells.
      if (err.response?.status !== 400) throw err;
      const response = await call(model, plain);
      modelsWithoutThinking.add(model);
      return response;
    }
  };

  let lastError = null;
  for (let round = 0; round < 2; round += 1) {
    for (const model of models) {
      if ((modelRestsUntil.get(model) || 0) > Date.now()) continue;
      try {
        const response = await ask(model);
        const candidate = response.data?.candidates?.[0];
        if (candidate?.finishReason === 'MAX_TOKENS') {
          logger.warn({ model }, '[aiService] Reply hit the output cap and may be truncated');
        }
        const text = candidate?.content?.parts?.[0]?.text;
        if (text) return text;
      } catch (err) {
        lastError = err;
        const restMs = restAfter(err);
        if (restMs) modelRestsUntil.set(model, Date.now() + restMs);
        logger.warn({ model, restMs, err: err.response?.data || err.message }, `[aiService] Model ${model} generateContent failed, trying next...`);
      }
    }
    const waitMs = Math.min(...models.map((m) => modelRestsUntil.get(m) || 0)) - Date.now();
    if (round > 0 || waitMs <= 0 || waitMs > GEMINI_MAX_WAIT_MS) break;
    await new Promise((resolve) => setTimeout(resolve, waitMs + 50));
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
const { tripWords, pickTripsForChat, stripNotes, reviewReply } = require('./whatsappReplyGuard');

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
      // Whole words or their start: matched anywhere, "hai" found Thailand.
      const hay = `${pkg.trip_name || pkg.name || ''} ${(pkg.highlights || []).join(' ')}`.toLowerCase().split(/[^a-z0-9]+/);
      const score = tokens.reduce((sum, tok) => sum + (hay.some((w) => w === tok || (tok.length >= 4 && w.startsWith(tok))) ? 1 : 0), 0);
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

function formatPackagesForPrompt(itineraries, { maxPackages = 4, maxDays = 8, focusQuery = '', matchedOnly = false, firstTrips = [] } = {}) {
  if (!itineraries || itineraries.length === 0) return '';

  // What the customer named comes before what merely shares words with the chat.
  const matched = [...new Set([...firstTrips, ...scorePackageMatches(itineraries, focusQuery)])];
  const usingStageOne = matchedOnly && matched.length === 0;

  if (usingStageOne) {
    const titles = Array.from(new Set(itineraries.map((i) => i.trip_name || i.name).filter(Boolean)));
    return `TRIPS WE OFFER (ask which trip they want naturally without saying "listed" or "system"; hand off if they ask for another destination):\n${titles.slice(0, 20).join(', ')}\n\n`;
  }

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
      const dateStr = new Date(it.departure_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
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

    const hasUploadedPdf = Boolean(String(it.brochure_pdf_url || '').trim());
    const sharePref = it.share_preference || (hasUploadedPdf ? 'uploaded_pdf' : 'crm_link');
    const wantsPdfAutoSend =
      it.id &&
      ((sharePref === 'uploaded_pdf' && hasUploadedPdf) || sharePref === 'crm_pdf');

    if (hasUploadedPdf && days.length === 0) {
      parts.push(`Brochure PDF: ${it.brochure_pdf_name || `${it.trip_name || it.name}.pdf`} (ready to send as PDF)`);
    }

    if (wantsPdfAutoSend) {
      parts.push(`PdfShareTag: [SEND_ITINERARY_PDF:${it.id}] (Share as PDF brochure — append [SEND_ITINERARY_PDF:${it.id}] at the END of your reply the first time you share this package)`);
    } else if (it.previewUrl) {
      parts.push(`Itinerary Link: ${it.previewUrl}`);
    }
    return parts.join(' | ');
  });

  const shown = new Set(list.slice(0, maxPackages).map((i) => i.trip_name || i.name));
  const others = Array.from(new Set(itineraries.map((i) => i.trip_name || i.name))).filter((t) => t && !shown.has(t));
  const othersLine = matchedOnly && others.length > 0
    ? `OTHER TRIPS WE OFFER (names only, if they ask what else you have): ${others.slice(0, 20).join(', ')}\n`
    : '';
  return `MATCHING PACKAGES & BATCHES (ONLY source of trip facts):\n${lines.join('\n')}\n${othersLine}\n`;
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

const GENERIC_LEAD_VALUES = new Set(['whatsapp contact', 'guest', 'new inquiry', 'ezzysync', 'inquiry via whatsapp', 'inquiry']);
const leadValue = (value) => (value && !GENERIC_LEAD_VALUES.has(String(value).trim().toLowerCase()) ? value : 'not set');

/** Dates with their weekday, so "1 January" is matched to a departure day, not guessed. */
function upcomingDays(currentDate, count = 21) {
  const start = new Date(`${currentDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return '';
  return Array.from({ length: count }, (_, i) => new Date(start.getTime() + i * 86400000)
    .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '')).join(', ');
}

/** The facts a reply may use, and the conversation so far. */
function buildReplyContext({
  booking,
  lead,
  itineraries,
  followUpHistory,
  chatHistory,
  phone,
  message,
  currentDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
}) {
  let context = `Today: ${currentDate}\nCalendar: ${upcomingDays(currentDate)}\n`;

  if (booking) {
    context += `BOOKING: Name=${booking.customerName}, Trip=${booking.trip}, Date=${booking.departure}, Pax=${booking.members}, Total=₹${booking.totalAmount}, Paid=₹${booking.paid}, Pending=₹${booking.remaining}, Pickup=${booking.pickup || 'none'}, Status=${booking.travelStatus}/${booking.paymentStatus}, Notes=${booking.notes || 'none'}, FollowUps=${followUpHistory}\n`;
  } else if (lead) {
    const depDateStr = lead.departure_date
      ? new Date(lead.departure_date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : 'not set';
    context += `LEAD: Name=${leadValue(lead.customer_name)}, Interested Trip=${leadValue(lead.interest)}, Travellers=${lead.travelers || 'not set'}, Departure Date=${depDateStr}, Budget=${lead.budget || 'not set'}, Stage=${lead.stage || 'New'}, Notes=${lead.notes || 'none'}\n`;
  } else {
    context += `LEAD: none yet (${phone})\n`;
  }

  const recentText = (chatHistory || []).slice(-4).map((m) => m.message_text || '').join(' ');
  const focusQuery = `${lead?.interest || ''} ${lead?.notes || ''} ${booking?.trip || ''} ${recentText} ${message || ''}`;
  if (itineraries && itineraries.length > 0) {
    context += `\n${formatPackagesForPrompt(itineraries, {
      focusQuery,
      matchedOnly: true,
      firstTrips: pickTripsForChat(itineraries, { message, chatHistory, lead, booking }),
    })}`;
  } else {
    context += `\nNo active packages listed.\n\n`;
  }

  const hasPriorHistory = Boolean(
    chatHistory && (chatHistory.some((m) => m.direction === 'outbound') || chatHistory.filter((m) => m.direction === 'inbound').length > 1)
  );
  const historyContext = chatHistory && chatHistory.length > 0
    ? `CHAT HISTORY (oldest -> newest):\n` +
      chatHistory
        .map((m) => {
          const who = m.direction === 'inbound' ? 'Customer' : m.sender === 'ai_bot' ? 'AI' : 'Agent';
          return `[${who}]: ${String(m.message_text || '').replace(/\s+/g, ' ').slice(0, 260)}`;
        })
        .join('\n') + '\n'
    : 'CHAT HISTORY: empty (first message)\n';

  return { context, historyContext, hasPriorHistory };
}

function buildWhatsappReplyPrompt(args) {
  const { message, companyName = 'our agency' } = args;
  const { context, historyContext, hasPriorHistory } = buildReplyContext(args);

  return `You are a helpful human travel advisor at ${companyName} on WhatsApp.
GOAL: Reply briefly, answer only what the customer asked, share the trip once, collect the missing basic details in one go, then hand over to the team.

DATA:
${context}${historyContext}Latest Customer Message: "${message}"
Is First Message Ever: ${hasPriorHistory ? 'NO — continue naturally from history; NEVER repeat "Welcome" or repeat your last reply' : 'YES — start with "Welcome to ' + companyName + '! Thanks for reaching out 🙂"'}

FIRST LINE OF YOUR OUTPUT is a private note, removed before sending. Fill it from LEAD, every Customer line in CHAT HISTORY and the latest message; write ? for what the customer has not told:
[KNOWN trip=? | members=? | date=? | pickup=? | name=? | format=? | shared=no | asks=? | next=?]
- A short answer is an answer to your last question: "3" = members, "Delhi" = pickup, "Mon" or "Sunday" = date, "Rahul" = name. One city is enough for pickup & drop. Keep everything told earlier in the chat.
- format: group or customized. If the trip has only one format, write that one.
- shared=yes ONLY if an earlier AI or Agent line in CHAT HISTORY already gave this trip's price or itinerary.
- asks = what the latest message asks for, in 1-4 words (trip details, trip list, price, inclusions, hotel name, discount, call...). Write asks=nothing when it just gives details such as a number, city, day, date, name or format.
- next = the FIRST of these that fits:
  offer = the day, date or pickup city they gave is one this trip does not have (check Calendar), also when the trip is group only
  share = the trip is in DATA and shared=no
  team = asks is something DATA does not answer: a destination that is in no list above (write that place in trip), discount, custom changes, how to pay, refund, complaint, a call or a person, or any fact whose exact answer is not written in DATA, such as a hotel name (never explain around it); or they refused your options
  done = nothing is ? and asks=nothing
  answer = everything else, also when something is still ?
- If BOOKING is in DATA and they do not ask for another trip: shared=yes, and next is answer or team.
Below it write the WhatsApp reply. For team and done write nothing below it.

STRICT RULES FOR THE REPLY:
1. TONE & FORMAT: Talk naturally like a real travel advisor — NEVER sound like a bot/system and NEVER say "system", "listed", "database", "records", "data provided" or "finalize". NEVER mention a team or colleagues, or that someone will contact them. Short lines, \`•\` for lists, 8 lines at most, no paragraphs. Use WhatsApp single *bold* ONLY (never double **bold**). Reply in clear English even if customer writes Hindi/Hinglish.
2. NO HALLUCINATION: Use ONLY facts in DATA above. Never guess prices, totals, pickup/drop cities, hotels, routes, dates, seats, discounts, or custom details.
3. BASIC DETAILS: ask ONLY those that are ? in KNOWN, all together in one short bullet list (trip, no. of members, travel date, pickup & drop city, name, and, once a trip is chosen, Group or Customized Private ONLY if Trip Formats shows BOTH). NEVER re-ask or repeat back one that is filled.
   If they ask which trips you have: name up to 8 in bullets (names only), say there are more if there are, and ask which one they like.
4. share: *trip name*, price for each pickup, departures — one line each. Add its itinerary: the exact \`Itinerary Link\` if DATA has one, OR the exact \`[SEND_ITINERARY_PDF:...]\` tag at the very end if DATA has \`PdfShareTag\`. Then ask for what is ?; if nothing is ?, ask nothing.
   Once shared=yes, NEVER repeat the price, departures, link or tag, unless the customer asks for that same thing again.
   Hotels, meals, inclusions, exclusions, highlights, day plan: only when asked.
5. offer: say what there IS, never what there is not. NEVER write "not available", "don't have", "only", "however", "unfortunately".
   - Date: "Our group leaves every *Fri*, and a *Customized Private* trip can start on your date. Which one would you like?" (Customized Private ONLY if Trip Formats shows it; else just the group days and which one suits them.)
   - Pickup: "Pickup is from *Delhi* or *Rishikesh*. Which one suits you?" (the cities in DATA)
   - When they choose or ask about customized and Trip Formats shows it: "Yes, Customized Private is available for your date." and ask what is still ?.
6. BOOKING in DATA means the customer has already booked: answer from BOOKING and do not collect details, unless they want another trip.

Output ONLY the KNOWN line and the WhatsApp reply text.`;
}

/**
 * Composes an AI reply to an inbound WhatsApp message, grounded in the
 * matching booking/lead and its follow-up history when one can be found.
 * `onHistoryError` lets the caller log a non-fatal history lookup failure
 * without this service depending on the request logger.
 */
/** Loads booking/lead, itineraries, fixed batches, chat history, and agency name in one pass. */
async function loadChatGrounding(tenantId, phone, { onHistoryError, message = '' } = {}) {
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
    // Long enough that a detail given early in the chat is not asked again.
    chatHistory = await aiContextRepository.getChatHistoryByPhone(tenantId, phone, 16);
  } catch (err) {
    if (onHistoryError) onHistoryError(err);
  }

  // An older trip is not among the newest ones loaded above; if the customer named it, fetch it.
  const said = chatHistory.filter((m) => m.direction === 'inbound').map((m) => m.message_text);
  const words = tripWords([message, ...said.reverse(), lead?.interest].filter(Boolean).join(' ')).filter((w) => w.length >= 4).slice(0, 25);
  if (words.length > 0) {
    const have = new Set(itineraries.map((i) => String(i.trip_name || '').trim().toLowerCase()));
    const older = await aiContextRepository.findQuotationsByTripWords(tenantId, words);
    itineraries.push(...older
      .filter((q) => !have.has(q.trip_name.trim().toLowerCase()))
      .map((q) => ({ ...q, previewUrl: `${env.frontendUrl}/quote-preview/${q.id}` })));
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
async function generateWhatsappReply(tenantId, { phone, message }, { onHistoryError } = {}) {
  const { booking, lead, itineraries, chatHistory, companyName, currentDate } =
    await loadChatGrounding(tenantId, phone, { onHistoryError, message });

  let followUpHistory = 'none';
  if (booking) {
    try {
      const logs = await bookingService.getFollowUps(tenantId, booking.bookingId);
      followUpHistory = formatFollowUpHistory(logs) || followUpHistory;
    } catch (err) {
      if (onHistoryError) onHistoryError(err);
    }
  }

  const promptArgs = {
    booking,
    lead,
    itineraries,
    followUpHistory,
    chatHistory,
    phone,
    message,
    companyName,
    currentDate,
  };
  const written = await generateContent(
    [{ text: buildWhatsappReplyPrompt(promptArgs) }], WHATSAPP_REPLY_CONFIG, { timeoutMs: CHAT_REPLY_TIMEOUT_MS }
  );

  // Our own earlier messages count as facts; what the customer typed does not.
  const sent = chatHistory.filter((m) => m.direction === 'outbound').map((m) => m.message_text || '').join('\n');
  const { reply, problem } = reviewReply(written, `${buildReplyContext(promptArgs).context}\n${sent}`, { booked: Boolean(booking) });
  if (problem) logger.warn({ tenantId, problem }, '[aiService] AI reply had a fact that is not in the data - handed over instead');

  return { reply: reply || null, booking: booking || null, lead: lead || null };
}

const REWRITE_MODES = new Set(['improve', 'shorten', 'friendly', 'professional', 'hinglish']);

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
      message: lastCustomerMessage || draft,
      onHistoryError: (err) => logger.warn({ err, tenantId }, '[aiService] Could not load history for draft suggestion'),
    });

  const promptArgs = {
    booking,
    lead,
    itineraries,
    followUpHistory: 'none',
    chatHistory,
    phone,
    message: lastCustomerMessage || draft,
    companyName,
    currentDate,
  };
  // A rewrite gets the agent's text alone. Shown the chat or the reply rules, the
  // model answered the customer instead of polishing the draft.
  const base = REWRITE_MODES.has(mode)
    ? `You polish WhatsApp messages written by a travel agent at ${companyName}.`
    : buildWhatsappReplyPrompt(promptArgs);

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
Write the KNOWN line as usual, but always write a message below it, also for team and done. If nothing is ?, confirm the details in one short line and ask nothing.
Below the KNOWN line output ONLY the message text - no preamble, no options, no quotes around it.`,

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

${task}` }], WHATSAPP_REPLY_CONFIG, { timeoutMs: CHAT_REPLY_TIMEOUT_MS });
  const formatted = require('./whatsappAiPolicy').stripInternalTags(stripNotes(text));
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
  resetModelMemory,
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
