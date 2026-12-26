/**
 * What the reply prompt cannot promise on its own: that the trip the customer
 * just named is among the few the model is shown, and that no price or link
 * reaches a customer unless it is in the agency's own data.
 */

const HOLD_LINE = 'Let me check and get back to you shortly.';

// Words found in many trip names, which say nothing about which trip is meant.
const COMMON_TRIP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'via', 'trip', 'trips', 'tour', 'tours', 'trek', 'treks', 'package', 'packages',
  'day', 'days', 'night', 'nights', 'group', 'family', 'couple', 'weekend', 'holiday', 'holidays', 'valley', 'island',
  'beach', 'road', 'camp', 'volvo', 'royal', 'special', 'explorer', 'adventure', 'paradise', 'escape', 'getaway',
  'discovery', 'delight', 'peak', 'lake', 'temple', 'yatra', 'expedition', 'customized', 'private', 'batch',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

function tripWords(text) {
  const words = String(text || '').toLowerCase().split(/[^a-z0-9]+/);
  return [...new Set(words.filter((w) => w.length >= 3 && !/\d/.test(w) && !COMMON_TRIP_WORDS.has(w)))];
}

/** One letter added, dropped, changed or swapped: "harsil", "kedarnth", "manlai". */
function isOneTypoAway(a, b) {
  if (Math.min(a.length, b.length) < 5 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return restA.slice(1) === restB.slice(1)
    || restA === restB.slice(1)
    || restA.slice(1) === restB
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}

function tripsNamedIn(itineraries, text) {
  const said = tripWords(text);
  if (said.length === 0) return [];
  const named = (matches) => itineraries
    .map((trip) => {
      const words = tripWords(trip.trip_name || trip.name);
      return { trip, hits: said.filter((w) => words.some((t) => matches(w, t))).length };
    })
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((item) => item.trip);
  const exact = named((w, t) => w === t);
  return exact.length > 0 ? exact : named(isOneTypoAway);
}

/**
 * The trips this chat is about, the customer's newest choice first. Scoring all
 * recent text alike let the AI's own list of trips bury the one they picked.
 */
function pickTripsForChat(itineraries, { message, chatHistory, lead, booking } = {}) {
  const said = (chatHistory || []).filter((m) => m.direction === 'inbound').map((m) => m.message_text).reverse();
  const picked = [message, ...said, lead?.interest, booking?.trip].flatMap((text) => tripsNamedIn(itineraries || [], text));
  return [...new Set(picked)];
}

const toNumber = (text) => Number(String(text).replace(/,/g, ''));
const AMOUNT_RE = /(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]{2,})\s*(?:\/-|rupees\b|rs\b|inr\b|per (?:person|head)\b)/gi;
const LINK_RE = /(?:https?:\/\/|www\.)[^\s)\]*]+/gi;
const PDF_TAG_RE = /\[\s*SEND_ITINERARY_PDF:([^\]]+)\]/gi;
const NOTES_RE = /[`*]*\[\s*KNOWN\b[^\]\n]*(?:\][`*]*|$)|^[ \t`*]*KNOWN\s+trip\s*=.*$/gm;

const amountsIn = (text) => [...String(text || '').matchAll(AMOUNT_RE)].map((m) => toNumber(m[1] || m[2]));
const linksIn = (text) => (String(text || '').match(LINK_RE) || []).map((l) => l.replace(/[.,;:!?]+$/, ''));

/** The model's own note of what the customer has said; never for the customer. */
function stripNotes(text) {
  return String(text || '').replace(NOTES_RE, '').trim();
}

/** The note as fields, e.g. { trip: 'Manali', members: '3', next: 'share' }; null when there is none. */
function readNotes(text) {
  const line = String(text || '').match(/\[\s*KNOWN\b([^\]\n]*)/)?.[1];
  if (!line) return null;
  return Object.fromEntries(line.split('|')
    .map((part) => part.split('='))
    .filter((pair) => pair.length === 2)
    .map(([key, value]) => [key.trim().toLowerCase(), value.trim()]));
}

// A flat no to the customer. The team may well arrange it, so they answer instead.
const REFUSAL_RE = /\b(?:do not|don['’]t) (?:currently |presently )?(?:have|offer|operate|provide|cover)\b|\b(?:not|isn['’]t|aren['’]t) (?:currently |presently )?available\b|\bunavailable\b|\bunfortunately\b/i;
// Promising that someone will call back is true only if the team is really called.
const PROMISE_RE = /\b(?:connect(?:ing)? you (?:with|to)|get back to you|(?:team|experts?|colleagues?|advisors?) (?:will|is going to|are going to))\b/i;

const DETAILS = {
  trip: 'Trip / Destination',
  members: 'No. of members',
  date: 'Travel date',
  pickup: 'Pickup & drop city',
  name: 'Your name',
  format: 'Group or Customized Private',
};
const HUMAN = '[FALLBACK_HUMAN_NEEDED]';

/**
 * Decides the handover from the note, so a chat is never given away while the
 * reply is still asking something, nor kept once every detail is in.
 */
function applyNextStep(rawReply, { booked = false } = {}) {
  const notes = readNotes(rawReply);
  let text = stripNotes(rawReply);
  if (!notes?.next) return text;

  const next = notes.next.toLowerCase();
  // A bare "Friday" or "5 people" asks for nothing, so it is never a reason to call the team.
  const asksNothing = /^(?:nothing|none|no)$/i.test(notes.asks || '');
  if (next === 'team' && asksNothing) text = '';
  if ((next === 'team' && !asksNothing) || REFUSAL_RE.test(text) || PROMISE_RE.test(text)) return `${HOLD_LINE} ${HUMAN}`;
  const isKnown = (key) => notes[key] && !notes[key].includes('?') && !(key === 'format' && /\bor\b|&|\//i.test(notes[key]));
  const missing = Object.keys(DETAILS).filter((key) => !isKnown(key));
  // A booked customer has nothing left to collect, so their chat stays with the AI.
  const complete = missing.length === 0 && !booked;
  if ((next === 'done' || next === 'team') && complete) return HUMAN;
  if (!text) {
    // Nothing written although a detail is missing. The format alone is not worth a question: the trip may have just one.
    const ask = booked ? [] : missing.filter((key) => key !== 'format' || missing.length > 1);
    return ask.length > 0 ? `Please share:\n${ask.map((key) => `• ${DETAILS[key]}`).join('\n')}` : HUMAN;
  }

  const reply = text.replace(/\[\s*FALLBACK[^\]\n]*\]?/gi, '').trim();
  // Everything is known and this reply answers the last question: a person can book it.
  const stillAsking = next === 'offer' && reply.includes('?');
  return complete && reply && !stillAsking ? `${reply} ${HUMAN}` : reply;
}

/**
 * Checks a reply against the facts it was written from. A price or link that is
 * not in them is not sent: the customer gets the holding line and a person takes
 * over. A price times the group size (up to 20) is arithmetic, not a guess.
 */
function reviewReply(rawReply, facts, { booked = false } = {}) {
  const source = String(facts || '');
  let reply = applyNextStep(rawReply, { booked });
  if (!reply) return { reply: null, problem: null };

  const known = new Set(amountsIn(source));
  const isKnownAmount = (n) => known.has(n)
    || [...known].some((base) => base >= 100 && n % base === 0 && n / base <= 20);
  const badAmount = amountsIn(reply).find((n) => !isKnownAmount(n));
  const badLink = linksIn(reply).find((l) => !source.includes(l));
  const badDiscount = (reply.match(/\d+(?:\.\d+)?\s*%\s*(?:off|discount)/gi) || []).find((d) => !source.toLowerCase().includes(d.toLowerCase()));

  if (badAmount !== undefined || badLink || badDiscount) {
    const problem = badLink ? 'link' : badDiscount ? 'discount' : 'price';
    return { reply: `${HOLD_LINE} ${HUMAN}`, problem };
  }

  reply = reply.replace(PDF_TAG_RE, (tag, id) => (source.includes(`[SEND_ITINERARY_PDF:${id.trim()}]`) ? tag : '')).trim();
  return { reply: reply || null, problem: null };
}

module.exports = { HOLD_LINE, tripWords, pickTripsForChat, stripNotes, reviewReply };
