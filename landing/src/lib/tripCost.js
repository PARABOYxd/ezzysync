/**
 * The maths behind the tour package cost calculator, on the page and in
 * public/downloads/tour-package-cost-calculator.xlsx. Change both together.
 *
 * Per-person costs grow with the group; shared costs (vehicle, guide) don't,
 * which is why the price per person falls as more people join.
 */
export function tripCost({ travellers, nights, roomRate, sharing, mealsPerDay, activities, vehicle, guide, margin, gst }) {
  const pax = Math.max(1, Math.floor(travellers || 0));
  const stayNights = Math.max(0, Math.floor(nights || 0));
  const rooms = Math.ceil(pax / Math.max(1, Math.floor(sharing || 0)));
  const hotel = rooms * stayNights * Math.max(0, roomRate || 0);
  const meals = pax * (stayNights + 1) * Math.max(0, mealsPerDay || 0);
  const entries = pax * Math.max(0, activities || 0);
  const shared = Math.max(0, vehicle || 0) + Math.max(0, guide || 0);
  const cost = hotel + meals + entries + shared;
  const profit = (cost * Math.max(0, margin || 0)) / 100;
  const beforeTax = cost + profit;
  const tax = (beforeTax * Math.max(0, gst || 0)) / 100;
  const total = beforeTax + tax;
  return { pax, rooms, hotel, meals, entries, shared, cost, profit, beforeTax, tax, total, costPerPerson: cost / pax, pricePerPerson: total / pax };
}

export const TRIP_COST_EXAMPLE = {
  travellers: 12,
  nights: 3,
  roomRate: 2400,
  sharing: 3,
  mealsPerDay: 500,
  activities: 800,
  vehicle: 26000,
  guide: 6000,
  margin: 20,
  gst: 5,
};
