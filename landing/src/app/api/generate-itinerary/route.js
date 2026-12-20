import { NextResponse } from "next/server";
import {
  buildSmartItinerary,
  formatItineraryForWhatsapp,
  parseMarkdownToStructuredItinerary,
} from "@/lib/smartItineraryEngine";
import {
  fetchRouteData,
  fetchWeatherData,
  fetchTrekDetails,
} from "@/lib/realtimeTravel";

import { clientIp, rateLimit } from "@/lib/rateLimit";

import fs from "fs";
import path from "path";

function resolveApiKey(keyName) {
  let val = (process.env[keyName] || "").trim();
  if (val) return val;

  // Dynamically check landing/.env.local and backend/.env without requiring dev-server restart
  const candidates = [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../backend/.env"),
  ];

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, "utf-8");
        const regex = new RegExp(`^\\s*${keyName}\\s*=\\s*(.+)`, "m");
        const m = raw.match(regex);
        if (m && m[1]) {
          val = m[1].trim().replace(/^["']|["']$/g, "");
          if (val) return val;
        }
      }
    } catch (e) {}
  }
  return "";
}

const clip = (v, max) => String(v ?? "").slice(0, max);

export async function POST(req) {
  try {
    // Public + paid LLM behind it: cap how often one caller can hit it.
    const limited = rateLimit(`itinerary:${clientIp(req)}`, { limit: 10, windowMs: 10 * 60 * 1000 });
    if (!limited.ok) {
      return NextResponse.json(
        { success: false, message: "Too many requests. Please try again in a few minutes." },
        { status: 429, headers: { "Retry-After": String(limited.retryAfter) } }
      );
    }

    let raw;
    try {
      raw = await req.json();
    } catch {
      return NextResponse.json({ success: false, message: "Invalid request." }, { status: 400 });
    }

    // Bound every field: they go straight into an LLM prompt (cost + prompt stuffing).
    const destination = clip(raw?.destination, 120);
    const requestedDays = Math.round(Number(raw?.days));
    const days = Number.isFinite(requestedDays) ? Math.min(30, Math.max(1, requestedDays)) : 4;
    const tripType = clip(raw?.tripType || "Family Vacation", 60);
    const agencyName = clip(raw?.agencyName, 120);
    const email = clip(raw?.email, 120);
    const phone = clip(raw?.phone, 30);
    const description = clip(raw?.description, 1500);
    const roughNotes = clip(raw?.roughNotes, 1500);

    if (!destination.trim() && !description.trim() && !roughNotes.trim()) {
      return NextResponse.json(
        { success: false, message: "Enter a destination or describe the trip." },
        { status: 400 }
      );
    }

    const commandText = description || roughNotes || "";

    // 1. Extract origin & vehicle from user command with typo tolerance
    const lowerCmd = commandText.toLowerCase();
    const lowerDest = (destination || "").toLowerCase();

    let origin = "Delhi";
    if (lowerCmd.includes("mumb") || lowerCmd.includes("bombay")) origin = "Mumbai";
    else if (lowerCmd.includes("pune") || lowerCmd.includes("poona")) origin = "Pune";
    else if (lowerCmd.includes("bangal") || lowerCmd.includes("bengal")) origin = "Bangalore";
    else if (lowerCmd.includes("hyder")) origin = "Hyderabad";
    else if (lowerCmd.includes("chandi")) origin = "Chandigarh";
    else if (lowerCmd.includes("dehra")) origin = "Dehradun";
    else if (lowerCmd.includes("jaipur")) origin = "Jaipur";
    else if (lowerCmd.includes("kolkat") || lowerCmd.includes("calcut")) origin = "Kolkata";
    else if (lowerCmd.includes("delh") || lowerCmd.includes("dilli")) origin = "Delhi";
    else if (
      lowerDest.includes("harishchandragad") ||
      lowerDest.includes("aadrai") ||
      lowerDest.includes("kalsubai") ||
      lowerDest.includes("devkund") ||
      lowerDest.includes("sandhan") ||
      lowerDest.includes("malshej") ||
      lowerDest.includes("rajmachi")
    ) {
      // Default origin for Western Ghats / Sahyadri treks
      origin = "Mumbai";
    }

    let vehicle = "AC Tourist Vehicle";
    if (lowerCmd.includes("tempo traveller") || lowerCmd.includes("traveller")) vehicle = "AC Tempo Traveller";
    else if (lowerCmd.includes("innova") || lowerCmd.includes("suv")) vehicle = "AC Innova Crysta / SUV";
    else if (lowerCmd.includes("volvo") || lowerCmd.includes("bus")) vehicle = "AC Volvo Bus";

    // 2. Fetch live telemetry (Routing, Weather, Trek Trailhead) in parallel
    const [routeData, weatherData, trekData] = await Promise.all([
      fetchRouteData(origin, destination, vehicle),
      fetchWeatherData(destination),
      Promise.resolve(fetchTrekDetails(destination)),
    ]);

    let realContext = `\n--- LIVE TRAVEL TELEMETRY ---
• Routing (Maps/OSRM): ${routeData.origin} to ${routeData.destination} | Distance: ${routeData.distanceKm} km | Drive Time: ~${routeData.durationHours} hrs | Vehicle: ${routeData.vehicle} | Route: ${routeData.routeSummary}
• Live Weather: Current ${weatherData.temperature} | Rain Chance: ${weatherData.rainChance} | Advisory: ${weatherData.advisory}`;

    if (trekData) {
      realContext += `\n• Trek Intelligence: ${trekData.name} | Base Village: ${trekData.baseVillage} | Trail: ${trekData.trailLengthKm} km one-way | Difficulty: ${trekData.difficulty} | Permits: ${trekData.permits} | Highlights: ${trekData.highlights.join(", ")}`;
    }

    const prompt = `AI ITINERARY GENERATOR — SYSTEM PROMPT
You are an expert travel logistics specialist for India and worldwide.
Convert this travel request into a realistic, geographically sequential day-by-day itinerary using the live travel telemetry provided.

USER REQUEST:
- Main Destination: ${destination}
- Duration: ${days} Days / ${Math.max(1, Number(days) - 1)} Nights
- Trip Style: ${tripType}
- Agency Branding: ${agencyName || "EzzySync Partner Agency"}
- User Specifics / Command: ${commandText}
${realContext}

CRITICAL RULES:
1. Incorporate the exact road distance (${routeData.distanceKm} km), driving time (~${routeData.durationHours} hrs), and assigned vehicle (${routeData.vehicle}).
2. If overnight travel was requested, Day 1 must explicitly state overnight journey from ${routeData.origin} and early morning arrival.
3. If this is a trek, start from the actual base village (${trekData?.baseVillage || "trailhead"}), distinguish road transit from the mountain trek, and specify trail safety.
4. On the final day (${days}), feature check-out, souvenir shopping, and return journey back to ${routeData.origin}.
5. Extract realistic package inclusions and exclusions.
6. If the request or trip style mentions family, kids, children, toddler, baby, parents, or seniors, keep the entire itinerary strictly family-friendly: do NOT include nightlife, pubs, clubs, bars, casinos, Tito's Lane, cocktails, or alcohol.

Format strictly in clean markdown:
# ${destination} ${days}D/${Math.max(1, Number(days) - 1)}N Tour Itinerary ✈️
**Duration:** ${days} Days | **Prepared By:** ${agencyName || "EzzySync Partner Agency"}

---

## Day 1: [Day Title with Route]
- **Morning:** [Details]
- **Afternoon:** [Details]
- **Evening:** [Details]
- **Stay:** [Stay details]

(Continue for all ${days} days with realistic timings)

---

## 🎒 Package Inclusions
- [Item 1]
- [Item 2]

## ❌ Package Exclusions
- [Item 1]
- [Item 2]

## 💡 Travel Specialist Tips for ${destination}
- [Live weather note, route tip, trek gear advisory]`;

    let generatedMarkdown = "";

    // 3. Check OpenAI API Key first if present
    const openaiApiKey = resolveApiKey("OPENAI_API_KEY");
    if (openaiApiKey) {
      try {
        const oRes = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${openaiApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: process.env.OPENAI_MODEL || "gpt-4o-mini",
            messages: [
              { role: "system", content: "You are an elite, realistic travel planning assistant." },
              { role: "user", content: prompt },
            ],
            temperature: 0.7,
            max_tokens: 2800,
          }),
          signal: AbortSignal.timeout(25_000),
        });
        if (oRes.ok) {
          const oData = await oRes.json();
          const text = oData?.choices?.[0]?.message?.content;
          if (text && text.trim().length > 50) {
            generatedMarkdown = text;
          }
        }
      } catch (oErr) {
        console.warn("[api/generate-itinerary] OpenAI call warning:", oErr.message);
      }
    }

    // 4. Check Gemini API Key if OpenAI was not used or failed
    const geminiApiKey = resolveApiKey("GEMINI_API_KEY");
    if (!generatedMarkdown && geminiApiKey) {
      const models = [
        "gemini-3.6-flash",
        "gemini-3.5-flash",
        "gemini-flash-lite-latest",
        "gemini-3.7-flash",
        "gemini-flash-latest"
      ];
      for (const model of models) {
        try {
          const apiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { maxOutputTokens: 2800, temperature: 0.7 },
              }),
              signal: AbortSignal.timeout(20_000),
            }
          );
          if (apiRes.ok) {
            const resData = await apiRes.json();
            const text = resData?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text && text.trim().length > 50) {
              generatedMarkdown = text;
              console.log(`[api/generate-itinerary] Successfully generated itinerary using Gemini model: ${model}`);
              break;
            }
          } else {
            const errBody = await apiRes.text();
            console.warn(`[api/generate-itinerary] Gemini model ${model} failed with HTTP ${apiRes.status}:`, errBody.substring(0, 200));
          }
        } catch (mErr) {
          console.warn(`[api/generate-itinerary] Error calling model ${model}:`, mErr.message);
        }
      }
    }

    // 5. If AI returned valid markdown, parse it to structured format
    let structured = null;
    if (generatedMarkdown && generatedMarkdown.trim().length > 50) {
      structured = parseMarkdownToStructuredItinerary(generatedMarkdown, {
        destination,
        days,
        tripType,
        agencyName,
        phone,
        email,
      });
    }

    // 6. If AI is not configured or offline, execute smart realistic engine
    if (!structured) {
      structured = buildSmartItinerary({
        destination,
        days,
        tripType,
        agencyName,
        phone,
        email,
        roughNotes: commandText,
      });
    }

    return NextResponse.json({
      success: true,
      itinerary: generatedMarkdown || "",
      structured,
    });
  } catch (err) {
    console.error("[api/generate-itinerary] Internal error:", err);
    return NextResponse.json(
      { success: false, message: err.message || "Failed to generate itinerary." },
      { status: 500 }
    );
  }
}
