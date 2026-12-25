/**
 * What the WhatsApp AI would not be able to answer about an itinerary.
 *
 * The AI answers from the details saved in the CRM; it never opens the PDF. So
 * a PDF on its own can be sent to a customer, but not talked about.
 */
export const PLACEHOLDER_DAY_TITLE = 'Day 1: Arrival & Exploration';

const isRealDay = (day) =>
  Boolean(String(day?.description || '').trim())
  || (Boolean(String(day?.title || '').trim()) && day.title !== PLACEHOLDER_DAY_TITLE);

export function missingAiDetails(itinerary) {
  if (!itinerary) return [];
  const pickups = Array.isArray(itinerary.pickupOptions) ? itinerary.pickupOptions : [];
  const missing = [];
  if (!(Number(itinerary.priceQuote) > 0) && !pickups.some((p) => Number(p?.price) > 0)) missing.push('price');
  if (!itinerary.departureDays?.length) missing.push('departure days');
  if (!pickups.length) missing.push('pickup cities');
  if (!(itinerary.itineraryDays || []).some(isRealDay)) missing.push('day plan');
  return missing;
}

/** ["price", "day plan"] -> "price and day plan" */
export const joinDetails = (list) =>
  list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
