/**
 * What is already known about a WhatsApp conversation, worked out in code.
 *
 * The reply prompt used to leave this to the model, which re-asked details the
 * customer had already given, accepted departure days the trip does not run on
 * and sent the same PDF twice. Everything here is pure and costs no AI credit:
 * the chat, the lead and the trips go in, plain facts come out.
 *
 * Dates are handled as YYYY-MM-DD strings (India time) so the server's own
 * timezone can never move a departure by a day.
 */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY_MS = 86400000;
const OFFER_QUESTION = 'Would this work for you?';
const PDF_TAG_RE = /\[SEND_ITINERARY_PDF:([^\]]+)\]/i;

// Words that sit in many trip titles and so identify none of them.
const GENERIC_TITLE_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'via', 'trip', 'trips', 'tour', 'tours', 'trek', 'package', 'packages',
  'day', 'days', 'night', 'nights', 'valley', 'weekend', 'special', 'group', 'private', 'batch', 'expedition',
  'adventure', 'holiday', 'getaway', 'escape', 'plan', 'details', 'price', 'booking', 'new', 'year', 'best',
]);

const COMMON_CITIES = [
  'new delhi', 'delhi', 'noida', 'ghaziabad', 'gurgaon', 'gurugram', 'faridabad', 'chandigarh', 'dehradun', 'haridwar',
  'rishikesh', 'mumbai', 'pune', 'bangalore', 'bengaluru', 'hyderabad', 'chennai', 'kolkata', 'ahmedabad', 'surat',
  'vadodara', 'indore', 'bhopal', 'jaipur', 'udaipur', 'jodhpur', 'lucknow', 'kanpur', 'agra', 'meerut', 'varanasi',
  'patna', 'ranchi', 'guwahati', 'nagpur', 'amritsar', 'ludhiana', 'kochi', 'pathankot', 'kathgodam', 'siliguri',
];

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isoToMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const msToIso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (iso, n) => msToIso(isoToMs(iso) + n * DAY_MS);
const weekdayOf = (iso) => new Date(isoToMs(iso)).getUTCDay();

/** Today (or any moment) as a calendar date in India. */
function toIndiaIso(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** A stored departure date (free text, ISO string or Date) as YYYY-MM-DD, or null. */
function storedDateToIso(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return makeIso(...value.split('-').map(Number));
  return toIndiaIso(value);
}

function makeIso(y, m, d) {
  const ms = Date.UTC(y, m - 1, d);
  const date = new Date(ms);
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? msToIso(ms) : null;
}

/** "Fri 1 Jan 2027" */
function formatDate(iso) {
  const d = new Date(isoToMs(iso));
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * The travel date a customer message mentions.
 *
 * @returns {{iso: string|null, vague: string|null, rest: string}}
 *   `vague` is their wording when it cannot be tied to one day ("next week").
 *   `rest` is the text without the date, so "2 people 1 January" leaves one
 *   number behind, not two.
 */
function readDate(text, today) {
  let rest = ` ${String(text || '').toLowerCase()} `
    .replace(/\b\d+\s*[dn]\s*[/-]?\s*\d+\s*[dn]\b/g, ' ')
    .replace(/\b\d+\s*-?\s*(?:days?|nights?|din|raat)\b/g, ' ')
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)\b/g, ' ');
  let iso = null;
  let vague = null;

  const take = (re, resolve) => {
    if (iso || vague) return;
    const m = rest.match(re);
    if (!m) return;
    const found = resolve(m);
    if (!found) return;
    if (found.vague) vague = m[0].trim();
    else iso = found;
    rest = rest.replace(m[0], ' ');
  };
  const withYear = (d, m, y) => {
    if (y) return makeIso(y < 100 ? 2000 + y : y, m, d);
    const thisYear = Number(today.slice(0, 4));
    const candidate = makeIso(thisYear, m, d);
    return candidate && candidate >= today ? candidate : makeIso(thisYear + 1, m, d);
  };
  const monthNo = (name) => MONTHS.findIndex((x) => x.toLowerCase() === name.slice(0, 3)) + 1;

  take(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/, (m) => makeIso(+m[1], +m[2], +m[3]));
  take(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/, (m) => withYear(+m[1], +m[2], +m[3]));
  take(/\b(\d{1,2})\/(\d{1,2})\b/, (m) => withYear(+m[1], +m[2]));
  // Two alternatives ("15 or 22 Dec") are not a choice yet.
  take(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s*(?:or|ya|/)\\s*\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`), () => ({ vague: true }));
  take(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|to|se)\\s*\\d{1,2}(?:st|nd|rd|th)?)?\\s*(?:of\\s+)?${MONTH_RE}\\b(?:[\\s,]+(20\\d{2}))?`),
    (m) => withYear(+m[1], monthNo(m[2]), m[3] ? +m[3] : 0)
  );
  take(
    new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:[\\s,]+(20\\d{2}))?(?!\\s*(?:pax|people|persons?|members?|log))`),
    (m) => withYear(+m[2], monthNo(m[1]), m[3] ? +m[3] : 0)
  );
  take(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:ko|tarikh|tareekh)\b/, (m) => {
    const [y, mo] = today.split('-').map(Number);
    const thisMonth = makeIso(y, mo, +m[1]);
    if (thisMonth && thisMonth >= today) return thisMonth;
    return mo === 12 ? makeIso(y + 1, 1, +m[1]) : makeIso(y, mo + 1, +m[1]);
  });

  // "I will tell you tomorrow" is about the chat, not the trip.
  const aboutTheChat = /\b(confirm|call|tell|let you know|bata\w*|baat|msg|message|reply|update|discuss)\b/.test(rest);
  if (!aboutTheChat) {
    take(/\b(?:day after tomorrow|parso|parson)\b/, () => addDays(today, 2));
    take(/\b(?:tomorrow|tomorow|tommorow|tmrw|kal)\b/, () => addDays(today, 1));
    take(/\b(?:today|aaj)\b/, () => today);
    take(/\b(?:next|this|coming)\s+(?:week(?:end)?|month)\b|\bweekend\b|\bagle\s+(?:hafte|mahine)\b/, () => ({ vague: true }));
    take(/\bnext\s+(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/, () => ({ vague: true }));
    // "sun" alone is also Hindi for "listen", so it has to be spelled out.
    take(/\b(sunday|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)\b/, (m) => {
      const target = WEEKDAYS.findIndex((w) => w.toLowerCase() === m[1].slice(0, 3));
      return addDays(today, (target - weekdayOf(today) + 7) % 7 || 7);
    });
    take(new RegExp(`\\b(?:in|mid|end of|early|around)\\s+${MONTH_RE}\\b`), () => ({ vague: true }));
  }
  return { iso, vague, rest };
}

/** Number of travellers in a message whose date has already been removed. */
function readMembers(rest) {
  const text = String(rest || '');
  let total = 0;
  for (const m of text.matchAll(/\b(\d{1,3})\s*(?:\+\s*)?(?:pax|people|peoples|persons?|members?|log|logo|adults?|kids?|child(?:ren)?|travell?ers?|friends|seats?)\b/g)) {
    total += Number(m[1]);
  }
  if (total > 0) return total;
  const group = text.match(/\b(?:we are|we're|hum|ham|family of|group of|total)\s+(\d{1,3})\b/);
  if (group) return Number(group[1]) || null;
  if (/\bcouple\b/.test(text)) return 2;
  if (/\b(?:solo|only me|just me|akela|akeli)\b/.test(text)) return 1;

  // A number on its own: only in a short message, and only when it is the one
  // number there and not counting something else.
  const words = text.split(/\s+/).filter(Boolean);
  const numbers = words.filter((w) => /^\d{1,2}[.,]?$/.test(w));
  if (words.length > 6 || numbers.length !== 1) return null;
  if (/\d[.,]?\s+(?:questions?|options?|calls?|rooms?|trips?|minutes?|min|hours?|hrs?|k|lakh)\b/.test(text)) return null;
  if (/\b(?:option|number|no|day|part|rs|inr)\.?\s*\d/.test(text) || /₹\s*\d/.test(text)) return null;
  return Number.parseInt(numbers[0], 10) || null;
}

const titleOf = (pkg) => String(pkg?.trip_name || pkg?.name || '').trim();
const pickupsOf = (pkg) => {
  const list = pkg?.pickup_options || pkg?.pickupOptions;
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => (p && typeof p === 'object' ? { city: String(p.location || p.name || '').trim(), price: p.price } : { city: String(p || '').trim() }))
    .filter((p) => p.city);
};
const wordsOf = (text) => String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function withinOneEdit(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y;
}

/** The words that identify a trip: "2N/3D Harshil Valley Tour" -> ["harshil"]. */
function titleKeywords(title) {
  return wordsOf(title).filter((w) => w.length >= 3 && !/\d/.test(w) && !GENERIC_TITLE_WORDS.has(w));
}

/** Titles the text names, best match first; ties are returned together. */
function findTitles(text, titles, cities) {
  const words = wordsOf(text).filter((w) => w.length >= 3);
  const scored = titles.map((title) => {
    let keys = titleKeywords(title);
    // "Delhi" in "Delhi to Manali" is where it starts, not what it is.
    const withoutCities = keys.filter((k) => !cities.has(k));
    if (withoutCities.length) keys = withoutCities;
    const hits = keys.filter((k) => words.some((w) => w === k || (k.length >= 6 && w.length >= 5 && w[0] === k[0] && withinOneEdit(w, k))));
    return { title, hits };
  }).filter((s) => s.hits.length > 0);

  // Keep a title unless another one explains the same words and more.
  return scored
    .filter((s) => !scored.some((o) => o !== s && o.hits.length > s.hits.length && s.hits.every((h) => o.hits.includes(h))))
    .sort((a, b) => b.hits.length - a.hits.length);
}

const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** The pickup city a message mentions, or null. */
function readPickup(text, { knownCities, titleWords }) {
  const low = String(text || '').toLowerCase();
  const all = [...new Set([...knownCities.map((c) => c.toLowerCase()), ...COMMON_CITIES])].sort((a, b) => b.length - a.length);
  const found = all
    .map((city) => ({ city, at: low.search(new RegExp(`\\b${escapeRe(city)}\\b`)) }))
    .filter((f) => f.at >= 0)
    .filter(({ city }) => {
      const c = escapeRe(city);
      if (new RegExp(`(?:\\bfrom|\\bpick\\s*-?up(?:\\s+(?:from|city|is|at|:))?:?)\\s+${c}\\b|\\b${c}\\s+(?:se\\b|pick)`).test(low)) return true;
      if (new RegExp(`\\b${c}\\s+(?:trip|tour|package|trek|jana|ghumna|ka|ki)\\b|\\b(?:to|visit|explore)\\s+${c}\\b`).test(low)) return false;
      // A destination named on its own is a trip, unless we also pick up there.
      return knownCities.some((k) => k.toLowerCase() === city) || !titleWords.has(city);
    })
    .sort((a, b) => a.at - b.at || b.city.length - a.city.length);
  if (!found.length) return null;
  const known = knownCities.find((c) => c.toLowerCase() === found[0].city);
  return known || titleCase(found[0].city);
}

/** Weekly days and fixed batch dates of every row that sells this trip. */
function scheduleOf(packages) {
  const days = new Set();
  const dates = new Set();
  for (const pkg of packages) {
    if (pkg.departure_date) {
      const iso = storedDateToIso(pkg.departure_date);
      const total = Number(pkg.total_capacity || 0);
      const full = total > 0 && total - Number(pkg.confirmed_seats || 0) <= 0;
      if (iso && !full) dates.add(iso);
      continue;
    }
    for (const d of pkg.departure_days || pkg.departureDays || []) {
      const idx = WEEKDAYS.findIndex((w) => w.toLowerCase() === String(d).slice(0, 3).toLowerCase());
      if (idx >= 0) days.add(idx);
    }
  }
  return { days, dates, known: days.size > 0 || dates.size > 0 };
}

const runsOn = (schedule, iso, today) =>
  iso > today && (schedule.dates.has(iso) || schedule.days.has(weekdayOf(iso)));

/** Up to three departures: the next ones, or the ones around `near`. */
function nextDepartures(schedule, today, near = null) {
  if (!schedule.known) return [];
  const upcoming = [...schedule.dates].filter((d) => d > today);
  const start = near && near > addDays(today, 7) ? addDays(near, -7) : addDays(today, 1);
  for (let i = 0; schedule.days.size && i < 28; i += 1) {
    const d = addDays(start, i);
    if (schedule.days.has(weekdayOf(d))) upcoming.push(d);
  }
  const sorted = [...new Set(upcoming)].sort();
  if (!near) return sorted.slice(0, 3);
  const before = sorted.filter((d) => d < near).slice(-1);
  return [...before, ...sorted.filter((d) => d > near)].slice(0, 3);
}

/** "Next departures" as it is written for the model; null when nobody saved any. */
function departuresText(packages, today, near = null) {
  const schedule = scheduleOf(packages);
  if (!schedule.known) return null;
  if (schedule.days.size === 7) return 'daily';
  return nextDepartures(schedule, today, near).map(formatDate).join(', ') || 'none open right now';
}

const ITINERARY_REQUEST_RE = /\bit\w{0,3}n\w{0,4}r\w{0,3}y\b|\bbrochures?\b|\bpdf\b|\bday\s*-?\s*wise\b/i;
const PRICE_QUESTION_RE = /\b(?:price|prices|pricing|cost|costs|rate|rates|charges?|kitna|kitne|kitni|how much)\b/i;
const DAY_PLAN_QUESTION_RE = /\bday\s*-?\s*\d+\b|\bschedule\b|\bsight\s*seeing\b|\bplaces\b|\bkya\s+kya\b/i;
const DEPARTURE_QUESTION_RE = /\b(?:when|kab|which\s+(?:days?|dates?)|what\s+(?:days?|dates?)|departures?|batch(?:es)?|dates?)\b/i;
const YES_NO_QUESTION_RE = /\?|\bkya\b|\bsakt[eai]\b|\bpossible\b|\bavailable\b|\bho\s*(?:ga|jayega)\b|\bmilega\b/i;
// STATE notes the model sometimes copies into its reply.
const STATE_NOTE_RE = /[ \t]*\((?:matches|does NOT match|noted, the team checks it)\)/gi;
const ACCEPT_RE = /^\W*(?:yes|yep|yeah|ya|ok|okay|okk|sure|fine|works|done|haa?n?|ji|theek|thik|perfect|great|chalega|that works|no problem)\b/i;
const REFUSE_RE = /\b(?:no|not|nahi|nhi|nahin|but|lekin|instead)\b/i;
const isMediaOnly = (text) => /^\s*\[[^\]]*\]\s*$/.test(text);

/** Customer messages still waiting for an answer, joined; falls back to `message`. */
function latestCustomerText(chatHistory, message) {
  const history = chatHistory || [];
  const waiting = [];
  for (let i = history.length - 1; i >= 0 && history[i].direction === 'inbound'; i -= 1) {
    waiting.unshift(String(history[i].message_text || ''));
  }
  const last = waiting[waiting.length - 1];
  // `message` may be an agent's draft, or newer than the loaded history.
  return last && String(message || '').includes(last) ? waiting.join('\n') : String(message || '');
}

/**
 * @returns {object} the known facts. `text` is the block for the prompt.
 */
function buildReplyState({ booking, lead, itineraries, chatHistory, message, currentDate }) {
  const today = currentDate;
  const packages = itineraries || [];
  const titles = [...new Set(packages.map(titleOf).filter(Boolean))];
  const allCities = [...new Set(packages.flatMap(pickupsOf).map((p) => p.city))];
  const cityWords = new Set([...allCities.flatMap(wordsOf), ...COMMON_CITIES]);
  const titleWords = new Set(titles.flatMap(titleKeywords));
  const packagesFor = (title) => packages.filter((p) => titleOf(p) === title);
  const citiesFor = (title) => [...new Set(packagesFor(title).flatMap(pickupsOf).map((p) => p.city))];

  // A booked customer's old lead describes the trip they already bought.
  const source = booking ? null : lead;
  const leadDate = storedDateToIso(source?.departure_date);
  const known = {
    trip: findTitles(booking?.trip || source?.interest || '', titles, cityWords)[0]?.title || null,
    unclearTrips: [],
    members: Number(source?.travelers) || null,
    date: leadDate && leadDate >= today ? leadDate : null,
    vagueDate: null,
    pickup: readPickup((String(source?.notes || '').match(/Pickup(?:\/Drop)?:\s*([^\n]+)/i) || [])[1] || '', { knownCities: allCities, titleWords: new Set() }),
    format: null,
  };

  const check = () => {
    const rows = known.trip ? packagesFor(known.trip) : [];
    const schedule = scheduleOf(rows);
    const cities = known.trip ? citiesFor(known.trip) : [];
    return {
      rows,
      schedule,
      cities,
      dateMismatch: Boolean(known.trip && known.date && schedule.known && !runsOn(schedule, known.date, today)),
      pickupMismatch: Boolean(known.pickup && cities.length && !cities.some((c) => c.toLowerCase() === known.pickup.toLowerCase())),
    };
  };

  let offeredTrip = null;
  let justOffered = false;
  const sharedTrips = new Set();

  const readCustomer = (raw, sentOn) => {
    const text = String(raw || '');
    if (!text.trim() || isMediaOnly(text)) return;

    const matches = findTitles(text, titles, cityWords);
    if (matches.length === 1) {
      known.trip = matches[0].title;
      known.unclearTrips = [];
    } else if (matches.length > 1 && !matches.some((m) => m.title === known.trip && m.hits.length === matches[0].hits.length)) {
      known.trip = null;
      known.unclearTrips = matches.slice(0, 3).map((m) => m.title);
    }

    const { iso, vague, rest } = readDate(text, sentOn);
    const pickup = readPickup(text, { knownCities: allCities, titleWords });
    const members = readMembers(rest);

    // A new choice after an offer deserves its own answer, not "already offered".
    if ((iso && iso !== known.date) || (pickup && pickup !== known.pickup)) offeredTrip = null;

    if (justOffered && ACCEPT_RE.test(text) && !REFUSE_RE.test(text)) {
      const now = check();
      if (!iso && !vague && now.dateMismatch) {
        const options = nextDepartures(now.schedule, today, known.date);
        known.date = options.length === 1 ? options[0] : null;
      }
      if (!pickup && now.pickupMismatch) known.pickup = now.cities.length === 1 ? now.cities[0] : null;
      offeredTrip = null;
    }

    if (iso) { known.date = iso; known.vagueDate = null; }
    else if (vague) { known.date = null; known.vagueDate = vague; }
    if (pickup) known.pickup = pickup;
    if (members) known.members = members;
    if (/\bprivate\b|\bcustomi[sz]ed\b/i.test(text)) known.format = 'private';
    else if (/\bgroup\s+(?:tour|trip|batch|departure)\b|^\W*group\W*$/i.test(text)) known.format = 'group';
    justOffered = false;
  };

  const readOurs = (raw) => {
    const text = String(raw || '');
    if (!text.trim()) return;
    justOffered = text.includes(OFFER_QUESTION);
    const named = findTitles(text, titles, cityWords);
    if (justOffered) offeredTrip = named[0]?.title || known.trip;
    for (const { title } of named) {
      const sentIt = /quote-preview\/|\.pdf\b|here is the itinerary/i.test(text);
      const sentCard = !justOffered && /₹|\brs\.?\s*\d/i.test(text);
      if (sentIt || sentCard) sharedTrips.add(title);
    }
  };

  const history = chatHistory || [];
  for (const m of history) {
    if (m.direction === 'inbound') readCustomer(m.message_text, toIndiaIso(m.message_timestamp || undefined) || today);
    else readOurs(m.message_text);
  }
  const latest = latestCustomerText(history, message);
  const lastStored = history[history.length - 1];
  if (!(lastStored?.direction === 'inbound' && latest.includes(String(lastStored.message_text || '')))) {
    readCustomer(latest, today);
  }

  const { rows, schedule, cities, dateMismatch, pickupMismatch } = check();
  const types = new Set(rows.flatMap((p) => p.trip_types || p.tripTypes || []));
  const needsFormat = types.has('group') && types.has('customized');
  const tripShared = Boolean(known.trip && sharedTrips.has(known.trip));
  const alreadyOffered = Boolean(known.trip && offeredTrip === known.trip);

  const missing = [];
  if (!known.trip) missing.push('trip');
  if (!known.members) missing.push('number of members');
  if (!known.date) missing.push('travel date');
  if (!known.pickup) missing.push('pickup city');
  if (needsFormat && !known.format) missing.push('group or private tour');

  const dateText = known.date
    ? `${formatDate(known.date)} ${dateMismatch ? '(does NOT match)' : !known.trip || schedule.known ? '(matches)' : '(noted, the team checks it)'}`
    : known.vagueDate ? `not clear, they said "${known.vagueDate}"` : 'missing';
  const lines = [
    `Active trip: ${known.trip || (known.unclearTrips.length ? `not clear, could be: ${known.unclearTrips.join(' / ')}` : 'none')}`,
    `Members: ${known.members || 'missing'}`,
    `Travel date: ${dateText}`,
    `Pickup: ${known.pickup ? `${known.pickup} ${pickupMismatch ? '(does NOT match)' : !known.trip || cities.length ? '(matches)' : '(noted, the team checks it)'}` : 'missing'}`,
  ];
  if (needsFormat) lines.push(`Tour format: ${known.format || 'missing'}`);
  lines.push(
    `Still missing: ${missing.join(', ') || 'nothing'}`,
    `Trip shared: ${tripShared ? 'YES' : 'NO'}`,
    `Already offered: ${alreadyOffered ? 'YES' : 'NO'}`,
    `Booked: ${booking ? 'YES' : 'NO'}`
  );

  const hasPrice = rows.some((p) => Number(p.price_quote || p.price_per_person) > 0 || pickupsOf(p).some((o) => Number(o.price) > 0));
  const hasDayPlan = rows.some((p) => Array.isArray(p.itinerary_days) && p.itinerary_days.length > 0);
  const unknown = known.trip
    ? [!hasPrice && 'price', !schedule.known && 'departure days', !cities.length && 'pickup cities', !hasDayPlan && 'day plan'].filter(Boolean)
    : [];
  // Asked about something nobody saved for this trip (often a PDF-only one).
  // The model answers such questions from imagination, so a person must.
  const latestDate = readDate(latest, today);
  const asksUnknown = Boolean(known.trip && !booking && (
    (!hasPrice && PRICE_QUESTION_RE.test(latest))
    || (!hasDayPlan && DAY_PLAN_QUESTION_RE.test(latest))
    || (!schedule.known && (DEPARTURE_QUESTION_RE.test(latest)
      || ((latestDate.iso || latestDate.vague) && YES_NO_QUESTION_RE.test(latest))))
  ));
  if (unknown.length) lines.push(`Only the team knows: ${unknown.join(', ')} (if they ask about these, use CASE A)`);

  return {
    text: lines.join('\n'),

    activeTrip: known.trip,
    unclearTrips: known.unclearTrips,
    members: known.members,
    date: known.date,
    pickup: known.pickup,
    missing,
    dateMismatch,
    pickupMismatch,
    departures: departuresText(rows, today, dateMismatch ? known.date : null),
    cities: cities.map((city) => {
      const price = rows.flatMap(pickupsOf).find((p) => p.city === city && Number(p.price) > 0)?.price;
      return price ? `${city} (₹${Number(price).toLocaleString('en-IN', { maximumFractionDigits: 0 })} per person)` : city;
    }),
    hasSchedule: schedule.known,
    tripShared,
    alreadyOffered,
    latest,
    asksItinerary: ITINERARY_REQUEST_RE.test(latest),
    asksUnknown,
  };
}

/**
 * Last check on what the model wrote about itineraries. It cannot invent a
 * PDF, repeat one nobody asked for, promise one that is not attached, or leave
 * out that the requested date does not run.
 *
 * @param {(title: string) => string|null} itineraryFor tag or link for a trip
 */
function finalizeReply(reply, state, { itineraryFor, validTags }) {
  // The model sometimes runs its bullets together on one line.
  let text = String(reply || '').replace(/[ \t]+•[ \t]+/g, '\n• ')
    .replace(STATE_NOTE_RE, '')
    .replace(/^•[^\n:]*:\*?[ \t]*$\n?/gm, '') // a label with nothing after it
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return text;

  const tag = text.match(PDF_TAG_RE)?.[0] || null;
  const dropTag = () => { text = text.replace(new RegExp(PDF_TAG_RE.source, 'gi'), '').replace(/\n{3,}/g, '\n\n').trim(); };
  if (tag && !validTags.has(tag.toLowerCase())) dropTag();
  else if (tag && state.tripShared && !state.asksItinerary && itineraryFor(state.activeTrip) === tag) dropTag();

  const promises = /here is the itinerary/i.test(text);
  const attached = PDF_TAG_RE.test(text) || /https?:\/\/\S+/.test(text);
  if (promises && !attached && state.activeTrip) {
    const itinerary = itineraryFor(state.activeTrip);
    if (!itinerary) return 'Let me arrange the itinerary and share it with you shortly. [FALLBACK_HUMAN_NEEDED]';
    text = `${text}\n${itinerary}`;
  }

  const mismatch = state.dateMismatch || state.pickupMismatch;
  // Details nobody saved: the AI may neither refuse a date for them nor answer
  // questions about them. A person does.
  const refusesWrongly = state.activeTrip && !mismatch && !state.alreadyOffered
    && (!state.hasSchedule || !state.cities.length) && /does not leave on|pickup from .+ is not available/i.test(text);
  if (refusesWrongly || state.asksUnknown) {
    const itinerary = state.asksItinerary ? itineraryFor(state.activeTrip) : null;
    return `Let me check this and get back to you shortly. [FALLBACK_HUMAN_NEEDED]${itinerary ? `\n${itinerary}` : ''}`;
  }

  const saysMismatch = /does not leave|not available/i.test(text);
  if (state.asksItinerary && mismatch && promises && !saysMismatch) {
    const itinerary = itineraryFor(state.activeTrip);
    const lines = [`Here is the itinerary for *${state.activeTrip}*.`, ''];
    if (state.dateMismatch) lines.push(`Sorry, *${state.activeTrip}* does not leave on ${formatDate(state.date)}.`);
    if (state.pickupMismatch) lines.push(`Pickup from ${state.pickup} is not available.`);
    if (state.hasSchedule) lines.push(`• *Next departures:* ${state.departures}`);
    if (state.cities.length) lines.push(`• *Pickup:* ${state.cities.join(', ')}`);
    lines.push('', OFFER_QUESTION);
    if (itinerary) lines.push(itinerary);
    text = lines.join('\n');
  }
  return text;
}

module.exports = {
  buildReplyState,
  finalizeReply,
  departuresText,
  latestCustomerText,
  readDate,
  readMembers,
  storedDateToIso,
  formatDate,
  addDays,
};
