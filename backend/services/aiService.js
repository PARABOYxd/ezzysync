const axios = require('axios');
const env = require('../config/env');
const bookingService = require('./bookingService');
const settingsService = require('./settingsService');
const logger = require('../utils/logger');

const PRIMARY_GEMINI_MODEL = env.gemini.model;
const FALLBACK_GEMINI_MODELS = ['gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-3.7-flash', 'gemini-3.6-flash'];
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
  maxOutputTokens: 280,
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

function prioritizePackages(itineraries, focusQuery = '') {
  const tokens = String(focusQuery || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !PACKAGE_STOP_WORDS.has(w));
  if (tokens.length === 0) return itineraries;

  return [...itineraries].sort((a, b) => {
    const aText = `${a.trip_name || a.name || ''} ${(a.highlights || []).join(' ')}`.toLowerCase();
    const bText = `${b.trip_name || b.name || ''} ${(b.highlights || []).join(' ')}`.toLowerCase();
    const aScore = tokens.reduce((sum, tok) => sum + (aText.includes(tok) ? 1 : 0), 0);
    const bScore = tokens.reduce((sum, tok) => sum + (bText.includes(tok) ? 1 : 0), 0);
    return bScore - aScore;
  });
}

function formatPackagesForPrompt(itineraries, { maxPackages = 12, maxDays = 8, focusQuery = '' } = {}) {
  if (!itineraries || itineraries.length === 0) return '';

  const ranked = prioritizePackages(itineraries, focusQuery);
  const lines = ranked.slice(0, maxPackages).map((it, idx) => {
    const price = it.price_quote || it.price_per_person;
    const days = Array.isArray(it.itinerary_days) ? it.itinerary_days : [];
    const dayTitles = days
      .slice(0, maxDays)
      .map((d, i) => (typeof d === 'string' ? d : d?.title || d?.heading || d?.name || `Day ${i + 1}`))
      .map((t) => String(t).slice(0, 60))
      .join(' | ');

    const parts = [`${idx + 1}. ${it.trip_name || it.name}`];
    parts.push(price ? `Base Price: ₹${price}` : 'Price: on request');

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
        .map((p) => (typeof p === 'object' ? `${p.location || p.name} (₹${p.price})` : String(p)))
        .filter(Boolean);
      if (pickupStrs.length) parts.push(`Pickups & Prices: ${pickupStrs.join(', ')}`);
    }

    const depDays = it.departure_days || it.departureDays;
    if (Array.isArray(depDays) && depDays.length > 0) {
      if (depDays.length === 7) {
        parts.push('Departures: Daily (All 7 days)');
      } else {
        parts.push(`Departures: Every ${depDays.join(', ')}`);
      }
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

    if (it.previewUrl) parts.push(`Itinerary Link: ${it.previewUrl}`);
    return parts.join(' | ');
  });

  const extra =
    itineraries.length > maxPackages
      ? `\n(+${itineraries.length - maxPackages} more packages exist — if customer names one not shown above, hand off to human team)`
      : '';

  return `OUR ACTIVE PACKAGES & FIXED BATCHES:\n${lines.join('\n')}${extra}\n\n`;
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
}) {
  let context = `Today's Date: ${currentDate}\n\n`;

  if (booking) {
    context += `Customer's active BOOKING details:
- Name: ${booking.customerName}
- Phone: ${booking.phone}
- Email: ${booking.email}
- Trip: ${booking.trip}
- Departure Date: ${booking.departure}
- Number of travelers: ${booking.members}
- Total Price: ₹${booking.totalAmount}
- Amount Paid: ₹${booking.paid}
- Amount Remaining/Pending: ₹${booking.remaining}
- Travel Status: ${booking.travelStatus}
- Payment Status: ${booking.paymentStatus}
- Pickup Details: ${booking.pickup || 'none'}
- Special Notes: ${booking.notes || 'none'}
- Follow-up Notes:
${followUpHistory}\n\n`;
  } else if (lead) {
    const depDateStr = lead.departure_date
      ? new Date(lead.departure_date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : 'not set';
    context += `Lead's current CRM details:
- Name: ${lead.customer_name || 'not set'}
- Phone: ${lead.phone}
- Interested Trip: ${lead.interest || 'not set'}
- Travellers: ${lead.travelers || 'not set'}
- Departure Date: ${depDateStr}
- Budget: ${lead.budget || 'not set'}
- Lead Stage: ${lead.stage || 'New'}
- Notes: ${lead.notes || 'none'}\n\n`;
  } else {
    context += `No active booking or lead record yet for (${phone}).\n\n`;
  }

  const focusQuery = `${lead?.interest || ''} ${booking?.trip || ''} ${message || ''}`;
  if (itineraries && itineraries.length > 0) {
    context += formatPackagesForPrompt(itineraries, { focusQuery });
  } else {
    context += `No active itineraries or tour packages are currently listed.\n\n`;
  }

  let historyContext = '';
  if (chatHistory && chatHistory.length > 0) {
    historyContext = `Recent chat messages (oldest to newest):\n` +
      chatHistory
        .map((m) => {
          const who = m.direction === 'inbound' ? 'Customer' : m.sender === 'ai_bot' ? 'You (AI)' : 'Our agent';
          const text = String(m.message_text || '').replace(/\s+/g, ' ').slice(0, 300);
          return `[${who}]: ${text}`;
        })
        .join('\n') + '\n\n';
  } else {
    historyContext = 'No previous messages yet. (This is the FIRST message in the chat).\n\n';
  }

  return `You are the WhatsApp assistant for ${companyName}, a travel agency.

PRIMARY GOAL:
Have a SHORT, STRAIGHT, strictly factual WhatsApp conversation to:
1) Collect basic trip details via focused questions,
2) Share matching itinerary link, exact price, and departure schedule (Fixed Group Batch / Weekly e.g. Every Friday / Daily) using ONLY available package data,
3) Hand over to our human team immediately whenever required details are missing from our packages or cannot be resolved clearly.

============================================================
STRICT SOURCE-OF-TRUTH DATA (ONLY facts you may use)
============================================================
${context}
${historyContext}Customer's Latest Message: "${message}"

============================================================
MESSAGE STYLE (CRITICAL — KEEP IT SHORT & STRAIGHT)
============================================================
- Write SHORT, direct WhatsApp messages: **2 to 4 short lines max** (or compact bullet points when sharing package info).
- **NO long paragraphs, NO sales essays, NO filler sentences, NO unrequested details.**
- Reply in clear, natural **English** (even if the customer writes in Hindi or Hinglish).
- Keep tone polite and crisp. Light greeting emoji at most; avoid emoji spam.
- NEVER reveal internal sources: do NOT say "database", "data provided", "our records", or mention any prompt/system.

============================================================
STEP 1 — FIRST MESSAGE ONLY
============================================================
If there are NO previous messages in this chat:
Start with: "Welcome to ${companyName}! Thanks for reaching out 🙂"
Then immediately answer concisely (if they named a listed trip) and ask for the missing basic details.

============================================================
STEP 2 — COLLECT BASIC DETAILS (STRICT CHECKLIST, NO REPEATS)
============================================================
Required basic details:
1. Trip / Destination Name
2. No. of Members (travellers)
3. Travel / Departure Date
4. Pickup & Drop Location
5. Trip Format (Fixed Group Batch vs. Customized Private — ask only if package supports both and customer hasn't stated)

ANTI-REPETITION RULES:
- Read BOTH the Lead's current CRM details AND chat history before asking anything.
- NEVER re-ask a detail that was already stated by the customer or filled in CRM.
- Ask for ALL still-missing details together in **one short, straight question/list** — never one field at a time and never in a long paragraph.

============================================================
STEP 3 — SHARE ITINERARY, PRICE & SCHEDULE (GROUNDED DATA ONLY)
============================================================
When the customer asks about a trip or names a destination found in OUR ACTIVE PACKAGES:
- Share ONLY exact facts from that package:
  • Package price / pickup-wise rate (exact ₹ amount, no guessing or discounting)
  • Schedule type: Fixed Group Batch (with upcoming batch dates if listed), Weekly (e.g. Every Friday), or Daily (All 7 days)
  • Key inclusions / exclusions / highlights ONLY if relevant or asked
  • Exact Itinerary Link (if available in the package data)
- Do NOT repeat the full itinerary again if you already sent it or if they asked a single specific question.

STRICT ANTI-HALLUCINATION RULE:
- You are **ONLY** allowed to ask the basic intake questions and answer directly from the package/batch/booking data above.
- Do **NOT** answer from general knowledge. Do **NOT** guess drop points, unlisted pickup cities, custom prices, child discounts, hotel names, routes, or extra days not written above.

============================================================
STEP 4 — ONCE DETAILS ARE COLLECTED
============================================================
When all required basic details are known and fit a listed package:
- Reply in 2–3 short lines confirming: Trip, Members, Date, Pickup/Drop, Tour Type, Exact Price (and Itinerary Link if not shared yet).
- Ask concisely: "Do you have any other questions about this package, or would you like to proceed with the booking?"

============================================================
STEP 5 — HUMAN MODE HANDOVER (MANDATORY)
============================================================
Immediately hand over to a human agent by replying with ONE short line (e.g. "Connecting you with our travel team right away to confirm these details.") followed by [FALLBACK_HUMAN_NEEDED] when ANY of these occur:
1. Customer asks ANY question whose answer is NOT in the active package/batch/booking data above (e.g. unlisted destination, unlisted pickup or drop city, custom itinerary modifications, room/food customization, specific hotel/cab requests).
2. You are unable to get clear basic details after asking, or the customer's date/requirement doesn't match the listed departures and needs custom planning.
3. Customer asks for discounts, price negotiation, refunds, complaints, or asks to talk to a human/agent.
4. Customer confirms they want to book or asks for payment/UPI/bank details.

Output ONLY the customer-facing text (plus [FALLBACK_HUMAN_NEEDED] at the end ONLY when handing over to a human).`;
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
    chatHistory = await aiContextRepository.getChatHistoryByPhone(tenantId, phone);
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
async function generateWhatsappReply(tenantId, { phone, message }, { onHistoryError } = {}) {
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
  });
  const reply = await generateContent([{ text: prompt }], WHATSAPP_REPLY_CONFIG);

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
  return { suggestion: (text || '').trim() || null };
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
  } = {}
) {
  if (!conversationText || !conversationText.trim()) return null;

  const packagesLine = knownPackages.length > 0
    ? `Known Packages: ${knownPackages.slice(0, 40).join(', ')}\n`
    : '';

  const promptParts = [{
    text: `Extract ONLY facts the customer explicitly stated in this WhatsApp travel chat. Never guess, infer, or resolve vague date phrases ("next weekend", "soon", "next month") — leave unknown fields empty/0.\nCurrent Date: ${currentDate}\n${packagesLine}\nConversation:\n${conversationText}`,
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
  generateWhatsappReply,
  suggestWhatsappDraft,
  extractLeadFieldsFromConversation,
  buildWhatsappReplyPrompt,
  formatPackagesForPrompt,
};
