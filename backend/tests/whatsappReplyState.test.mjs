import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

const { buildReplyState, finalizeReply, readDate, readMembers } = appRequire('../services/whatsappReplyState');
const aiContextRepository = appRequire('../repositories/aiContextRepository');

const TODAY = '2026-12-25'; // a Friday
const HARSHIL = '2N/3D Harshil Valley Tour';
const TAG = '[SEND_ITINERARY_PDF:h-1]';
const trips = [
  { id: 'h-1', trip_name: HARSHIL, departure_days: ['Fri'], pickup_options: [{ location: 'Delhi', price: 6500 }], trip_types: ['group'] },
  { id: 'c-1', trip_name: '3D/2N Chopta Trek', departure_days: ['Fri', 'Sat'], pickup_options: [{ location: 'Delhi', price: 6500 }, { location: 'Rishikesh', price: 5500 }], trip_types: ['group', 'customized'] },
  { id: 'm-1', trip_name: 'Delhi to Manali', departure_days: [], pickup_options: [], trip_types: [] },
];
const cust = (message_text) => ({ direction: 'inbound', message_text });
const ours = (message_text) => ({ direction: 'outbound', sender: 'ai_bot', message_text });
const OFFER = ours(`Sorry, *${HARSHIL}* does not leave on Sat 26 Dec 2026.\n• *Pickup:* Delhi (₹6,500)\nWould this work for you?`);
const stateOf = (history, message, extra = {}) =>
  buildReplyState({ itineraries: trips, chatHistory: history, message, currentDate: TODAY, ...extra });

describe('readDate', () => {
  it.each([
    ['1 January', '2027-01-01'], ['Jan 5', '2027-01-05'], ['28th dec', '2026-12-28'], ['28-30 dec', '2026-12-28'],
    ['2/1/2027', '2027-01-02'], ['tomorrow', '2026-12-26'], ['parso', '2026-12-27'], ['Sunday', '2026-12-27'],
    ['friday', '2027-01-01'], ['28 ko', '2026-12-28'], ['5 ko', '2027-01-05'],
  ])('%s -> %s', (text, iso) => expect(readDate(text, TODAY).iso).toBe(iso));

  it.each(['next week', 'next Sunday', 'in January', '15 or 22 Jan'])('%s is not one clear date', (text) => {
    expect(readDate(text, TODAY)).toMatchObject({ iso: null });
    expect(readDate(text, TODAY).vague).toBeTruthy();
  });

  it.each(['I will confirm tomorrow', 'kal batata hu', 'sun na bhai', '31 Feb', '3 days trip'])('%s is not a travel date', (text) => {
    expect(readDate(text, TODAY)).toMatchObject({ iso: null, vague: null });
  });
});

describe('readMembers', () => {
  const members = (t) => readMembers(readDate(t, TODAY).rest);
  it.each([['Manali 4 Sunday Delhi', 4], ['2 adults 1 child', 3], ['we are 5', 5], ['2 people, 1 January, Delhi', 2], ['couple', 2], ['2', 2], ['hum 6 log hai', 6]])(
    '%s -> %s', (t, n) => expect(members(t)).toBe(n));
  it.each(['1 January', '3 days', '2 questions', 'pickup 7 am', '2N/3D Harshil', 'I had asked about this trip 2 times already'])(
    '%s -> none', (t) => expect(members(t)).toBeNull());
});

describe('buildReplyState', () => {
  it('reads every detail from one short message and flags what does not match', () => {
    expect(stateOf([], 'Harshil 2 Tomorrow Rishikesh')).toMatchObject({
      activeTrip: HARSHIL, members: 2, date: '2026-12-26', pickup: 'Rishikesh',
      dateMismatch: true, pickupMismatch: true, missing: [], alreadyOffered: false,
    });
  });

  it('keeps details given earlier, survives a typo and prefers the chat over the lead', () => {
    const s = stateOf([cust('harsil 4 people'), ours('Please share date and pickup')], '1 jan delhi', {
      lead: { interest: 'Chopta Trek', travelers: 9 },
    });
    expect(s).toMatchObject({ activeTrip: HARSHIL, members: 4, date: '2027-01-01', pickup: 'Delhi', dateMismatch: false, pickupMismatch: false, missing: [] });
  });

  it('switches trip when another one is named, and re-checks against it', () => {
    const s = stateOf([cust('Harshil 2 Rishikesh'), ours(`*${HARSHIL}*\n₹6,500`)], 'Chopta ka batao');
    expect(s).toMatchObject({ activeTrip: '3D/2N Chopta Trek', tripShared: false, pickupMismatch: false });
  });

  it('does not guess between two trips, and does not take a pickup city for a trip', () => {
    expect(stateOf([], 'Harshil and Chopta both')).toMatchObject({ activeTrip: null, unclearTrips: [HARSHIL, '3D/2N Chopta Trek'] });
    expect(stateOf([], 'pickup from Delhi')).toMatchObject({ activeTrip: null, pickup: 'Delhi' });
  });

  it('tracks an offer: refused, accepted, or answered with a new date', () => {
    const start = [cust('Harshil 2 Tomorrow Rishikesh'), OFFER];
    expect(stateOf(start, 'No')).toMatchObject({ alreadyOffered: true, dateMismatch: true });
    // Several dates were offered, so "ok" picks the only pickup but no date.
    expect(stateOf(start, 'ok')).toMatchObject({ alreadyOffered: false, pickup: 'Delhi', date: null, missing: ['travel date'] });
    expect(stateOf(start, 'ok 1 January from Delhi')).toMatchObject({ date: '2027-01-01', dateMismatch: false, pickupMismatch: false, missing: [] });
    expect(stateOf(start, '3 January')).toMatchObject({ alreadyOffered: false, dateMismatch: true });
  });

  it('never calls a date or city wrong for a trip that has no schedule or pickups saved', () => {
    const s = stateOf([], 'Manali 2 tomorrow from Pune');
    expect(s).toMatchObject({ activeTrip: 'Delhi to Manali', dateMismatch: false, pickupMismatch: false, missing: [] });
    // Nor does it call them right: only the agency can confirm.
    expect(s.departures).toBeNull();
    expect(s.text).toContain('Travel date: Sat 26 Dec 2026 (noted, the team checks it)');
    expect(s.text).toContain('Pickup: Pune (noted, the team checks it)');
    expect(s.text).toContain('Only the team knows: price, departure days, pickup cities, day plan');
  });

  it('counts a fixed batch as a departure only while it has seats', () => {
    const batch = (confirmed_seats) => ({ trip_name: 'Delhi to Manali', departure_date: '2027-01-10', total_capacity: 10, confirmed_seats });
    const run = (seats) => stateOf([], 'Manali 2 on 10 Jan', { itineraries: [batch(seats), { trip_name: 'Delhi to Manali', departure_date: '2027-01-20' }] });
    expect(run(4).dateMismatch).toBe(false);
    expect(run(10).dateMismatch).toBe(true);
  });

  it('does not read a booked customer\'s old lead as a new request', () => {
    const s = stateOf([], 'hi', { booking: { trip: HARSHIL }, lead: { interest: 'Chopta', travelers: 7, departure_date: '2027-01-01' } });
    expect(s.text).toContain('Booked: YES');
    expect(s).toMatchObject({ members: null, date: null });
  });
});

describe('finalizeReply', () => {
  const opts = { itineraryFor: (t) => (t === HARSHIL ? TAG : null), validTags: new Set([TAG.toLowerCase()]) };
  const shared = [cust('Harshil'), ours(`Here is the itinerary for *${HARSHIL}*.`)];

  it('drops a PDF nobody asked for again, and keeps one that was asked for', () => {
    expect(finalizeReply(`Checking seats. ${TAG}`, stateOf(shared, '2 people'), opts)).toBe('Checking seats.');
    expect(finalizeReply(`Here is the itinerary. ${TAG}`, stateOf(shared, 'send itinery again'), opts)).toContain(TAG);
  });

  it('removes an invented PDF id and attaches the real one when it was promised', () => {
    const out = finalizeReply('Here is the itinerary. [SEND_ITINERARY_PDF:made-up]', stateOf([], 'Harshil itinerary'), opts);
    expect(out).toContain(TAG);
    expect(out).not.toContain('made-up');
  });

  it('puts run-together bullets on their own lines', () => {
    expect(finalizeReply('*Trip* • Price: ₹1 • Date: Fri', stateOf([], 'hi'), opts)).toBe('*Trip*\n• Price: ₹1\n• Date: Fri');
  });

  it('removes notes meant for the AI and labels with no value', () => {
    expect(finalizeReply('• *Date:* Sun 10 Jan 2027 (noted, the team checks it)\n• *Itinerary:* \n• *Pickup:* Pune', stateOf([], 'hi'), opts))
      .toBe('• *Date:* Sun 10 Jan 2027\n• *Pickup:* Pune');
  });

  it('hands over instead of promising an itinerary that does not exist', () => {
    expect(finalizeReply('Here is the itinerary.', stateOf([], 'Chopta pdf'), opts)).toContain('[FALLBACK_HUMAN_NEEDED]');
  });

  it('lets a person answer what a PDF-only trip has no details for', () => {
    const handover = 'Let me check this and get back to you shortly. [FALLBACK_HUMAN_NEEDED]';
    expect(finalizeReply('Price is on request. How many people?', stateOf([], 'Manali ka price kya hai?'), opts)).toBe(handover);
    expect(finalizeReply('Sorry, *Delhi to Manali* does not leave on 10 Jan.', stateOf([], 'Manali 2 on 10 Jan from Pune'), opts)).toBe(handover);
    expect(finalizeReply('Yes, tomorrow works.', stateOf([cust('Manali')], 'Kal ja sakte hain kya?'), opts)).toBe(handover);
    expect(finalizeReply('Day 2 is sightseeing.', stateOf([cust('Manali')], 'Day 2 mein kya hai?'), opts)).toBe(handover);
    // Giving a date is not asking about one: details are still collected.
    expect(finalizeReply('How many people?', stateOf([], 'Manali 10 January'), opts)).toBe('How many people?');
    // A trip with a saved price is answered normally.
    expect(finalizeReply('It is ₹6,500.', stateOf([], 'Harshil price?'), opts)).toBe('It is ₹6,500.');
  });

  it('adds the date and pickup problem when the itinerary reply left it out', () => {
    const out = finalizeReply(`Here is the itinerary. ${TAG}`, stateOf([cust('Harshil 2 Tomorrow Rishikesh'), OFFER], 'Plz share itinery'), opts);
    expect(out).toContain('does not leave on Sat 26 Dec 2026');
    expect(out).toContain('Pickup from Rishikesh is not available.');
    expect(out).toContain('Delhi (₹6,500 per person)');
    expect(out.endsWith(TAG)).toBe(true);
  });
});

describe('findCustomerContext', () => {
  let tenant;
  beforeEach(async () => {
    await helpers.resetTenantData();
    tenant = await helpers.createTenant();
  });

  it('does not hand an Instagram customer somebody else\'s lead', async () => {
    const leadService = appRequire('../services/leadService');
    await leadService.createLead(tenant.tenantId, { customerName: 'Asha', phone: '919876500111', interest: 'Chopta', source: 'WhatsApp' }, 'Test');
    expect((await aiContextRepository.findCustomerContext(tenant.tenantId, 'IG_someone')).lead).toBeNull();
    expect((await aiContextRepository.findCustomerContext(tenant.tenantId, '+91 98765 00111')).lead?.customer_name).toBe('Asha');
  });
});

describe('generateWhatsappReply', () => {
  const axios = appRequire('axios');
  const env = appRequire('../config/env');
  const aiService = appRequire('../services/aiService');
  const aiPolicy = appRequire('../services/whatsappAiPolicy');
  const { query } = db;
  let tenant;
  let quoteId;
  let key;

  beforeEach(async () => {
    await helpers.resetTenantData();
    tenant = await helpers.createTenant();
    key = env.geminiApiKey;
    env.geminiApiKey = 'test-key';
    const { rows } = await query(
      `INSERT INTO quotations (tenant_id, quotation_id, customer_name, email, phone, trip_name, price_quote, share_preference, departure_days, pickup_options)
       VALUES ($1, 'Q-AI-1', 'Catalog', '', '', 'Harshil Valley Tour', 6500, 'crm_pdf', $2, $3) RETURNING id`,
      [tenant.tenantId, JSON.stringify(['Fri']), JSON.stringify([{ location: 'Delhi', price: 6500 }])]
    );
    quoteId = rows[0].id;
  });
  afterEach(() => {
    env.geminiApiKey = key;
    vi.restoreAllMocks();
  });

  const answer = (text) => vi.spyOn(axios, 'post').mockResolvedValue({ data: { candidates: [{ content: { parts: [{ text }] } }] } });

  it('sends the itinerary together with the handover, using this agency\'s trips', async () => {
    const post = answer(`Checking seat availability. [FALLBACK_HUMAN_NEEDED] [SEND_ITINERARY_PDF:${quoteId}]`);
    const { reply } = await aiService.generateWhatsappReply(tenant.tenantId, { phone: '919876500222', message: 'Harshil 2 people from Delhi next week' });
    expect(aiPolicy.parseAiDirectives(reply)).toEqual({ reply: 'Checking seat availability.', needsHuman: true, sendPdfQuotationId: quoteId });
    const prompt = post.mock.calls[0][1].contents[0].parts[0].text;
    expect(prompt).toContain('Active trip: Harshil Valley Tour');
    expect(prompt).toContain('not clear, they said "next week"');
  });

  it('uses a link where a PDF cannot be sent (Instagram)', async () => {
    const post = answer(`Here is the itinerary. [SEND_ITINERARY_PDF:${quoteId}]`);
    const { reply } = await aiService.generateWhatsappReply(tenant.tenantId, { phone: 'IG_asha', message: 'Harshil itinerary' }, { canSendPdf: false });
    expect(reply).toContain(`/quote-preview/${quoteId}`);
    expect(reply).not.toContain('SEND_ITINERARY_PDF');
    expect(post.mock.calls[0][1].contents[0].parts[0].text).not.toContain(`[SEND_ITINERARY_PDF:${quoteId}]`);
  });
});
