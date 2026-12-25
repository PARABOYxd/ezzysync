import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db, appRequire, helpers } from './app.mjs';

const guard = appRequire('../services/whatsappReplyGuard');
const aiService = appRequire('../services/aiService');
const axios = appRequire('axios');
const env = appRequire('../config/env');
const { createTenant, resetTenantData } = helpers;

const trips = ['Harshil Valley Tour', 'Manali Volvo Tour', 'Char Dham Yatra', 'Thailand Getaway', 'Dubai Family Package']
  .map((trip_name) => ({ trip_name }));
const names = (list) => list.map((t) => t.trip_name);
const says = (message_text) => ({ direction: 'inbound', message_text });

describe('pickTripsForChat', () => {
  it('puts the trip named last first, even after the AI listed every trip', () => {
    const chatHistory = [says('manali'), { direction: 'outbound', sender: 'ai_bot', message_text: names(trips).join(', ') }];
    expect(names(guard.pickTripsForChat(trips, { message: 'Harshil', chatHistory }))).toEqual(['Harshil Valley Tour', 'Manali Volvo Tour']);
    expect(names(guard.pickTripsForChat(trips, { message: '3 log', chatHistory: [says('manali'), says('harshil')] }))[0]).toBe('Harshil Valley Tour');
  });

  it('forgives one typo and ignores words that name no trip', () => {
    expect(names(guard.pickTripsForChat(trips, { message: 'harsil ka price' }))).toEqual(['Harshil Valley Tour']);
    expect(names(guard.pickTripsForChat(trips, { message: 'manlai' }))).toEqual(['Manali Volvo Tour']);
    expect(guard.pickTripsForChat(trips, { message: 'family trip hai, 4 log' })).toEqual([]);
  });

  it('does not take "hai" for Thailand in the package list either', () => {
    const text = aiService.formatPackagesForPrompt(trips, { focusQuery: 'Switzerland ka package hai', matchedOnly: true });
    expect(text).toContain('TRIPS WE OFFER');
  });
});

describe('reviewReply', () => {
  const facts = 'Harshil | Pickups & Prices: Delhi (₹6,500), Rishikesh (₹6,000) | https://app.example/quote-preview/q1 | [SEND_ITINERARY_PDF:q-1]';
  const held = `${guard.HOLD_LINE} [FALLBACK_HUMAN_NEEDED]`;

  it('lets real prices, links and group totals through', () => {
    for (const reply of ['Delhi: ₹6,500', 'Total for 3: Rs. 19,500', '6500/- per person', 'See https://app.example/quote-preview/q1.', 'Sharing it! [SEND_ITINERARY_PDF:q-1]']) {
      expect(guard.reviewReply(reply, facts)).toEqual({ reply, problem: null });
    }
  });

  it('holds back an invented price, discount or link', () => {
    expect(guard.reviewReply('Special price ₹5,999!', facts)).toEqual({ reply: held, problem: 'price' });
    expect(guard.reviewReply('You get 10% off', facts)).toEqual({ reply: held, problem: 'discount' });
    expect(guard.reviewReply('https://app.example/quote-preview/other', facts)).toEqual({ reply: held, problem: 'link' });
  });

  it('drops a PDF tag for a trip that was not shown, and the private note', () => {
    expect(guard.reviewReply('[KNOWN trip=Harshil | shared=no]\nHere it is [SEND_ITINERARY_PDF:zz]', facts).reply).toBe('Here it is');
    expect(guard.stripNotes('[KNOWN trip=Harshil | members=3')).toBe('');
    expect(guard.stripNotes('Known for its views.')).toBe('Known for its views.');
  });
});

describe('the handover follows the note, not the wording', () => {
  const all = 'trip=Harshil | members=3 | date=Fri | pickup=Delhi | name=Rahul | format=group';
  const after = (note, text = '') => guard.reviewReply(`[KNOWN ${note}]\n${text}`, '₹6,500').reply;

  it('hands over silently when every detail is in, even if the model writes a summary', () => {
    expect(after(`${all} | shared=yes | next=done`)).toBe('[FALLBACK_HUMAN_NEEDED]');
    expect(after(`${all} | shared=yes | next=done`, 'Please confirm your details')).toBe('[FALLBACK_HUMAN_NEEDED]');
  });

  it('answers the last question first, then hands over', () => {
    expect(after(`${all} | shared=yes | next=answer`, 'Breakfast is included.')).toBe('Breakfast is included. [FALLBACK_HUMAN_NEEDED]');
    expect(after(`${all} | shared=no | next=share`, 'Harshil ₹6,500')).toBe('Harshil ₹6,500 [FALLBACK_HUMAN_NEEDED]');
  });

  it('keeps the chat while a detail is missing or an option is offered', () => {
    expect(after(`${all.replace('Rahul', '?')} | shared=yes | next=answer`, 'Your name please? [FALLBACK_HUMAN_NEEDED]')).toBe('Your name please?');
    expect(after(`${all} | shared=yes | next=offer`, 'Our group leaves every Fri. Does that suit you?')).toBe('Our group leaves every Fri. Does that suit you?');
    expect(after(`${all.replace('format=group', 'format=group or customized')} | shared=yes | next=done`, 'Which format?')).toBe('Which format?');
  });

  it('asks for the missing detail when the model wrote nothing', () => {
    expect(after(`${all.replace('Rahul', '?')} | shared=yes | next=done`)).toBe('Please share:\n• Your name');
  });

  it('does not call the team over a message that only gives a detail', () => {
    expect(after('trip=Harshil | members=3 | date=Sunday | pickup=Delhi | name=? | format=customized | shared=yes | asks=nothing | next=team', 'Connecting you with our experts.'))
      .toBe('Please share:\n• Your name');
    expect(after('trip=Harshil | name=? | shared=yes | asks=price | next=answer', 'Our team will call you.')).toBe(`${guard.HOLD_LINE} [FALLBACK_HUMAN_NEEDED]`);
    expect(after(`${all} | shared=yes | asks=nothing | next=team`)).toBe('[FALLBACK_HUMAN_NEEDED]');
    expect(after('trip=Harshil | name=? | shared=yes | asks=discount | next=team')).toBe(`${guard.HOLD_LINE} [FALLBACK_HUMAN_NEEDED]`);
  });

  it('does not give away the chat of a customer who already booked', () => {
    const raw = `[KNOWN ${all} | shared=yes | next=answer]\nYour balance is ₹6,500.`;
    expect(guard.reviewReply(raw, '₹6,500', { booked: true }).reply).toBe('Your balance is ₹6,500.');
  });

  it('sends the holding line, never a refusal, when the team is needed', () => {
    expect(after('trip=Switzerland | next=team', 'We do not have it.')).toBe(`${guard.HOLD_LINE} [FALLBACK_HUMAN_NEEDED]`);
    expect(after('trip=? | next=answer', 'Unfortunately we don’t have Switzerland packages.')).toBe(`${guard.HOLD_LINE} [FALLBACK_HUMAN_NEEDED]`);
  });
});

describe('generateWhatsappReply', () => {
  let tenant;
  const realKey = env.geminiApiKey;
  beforeEach(async () => { await resetTenantData(); tenant = await createTenant(); env.geminiApiKey = 'test-key'; });
  afterEach(() => { env.geminiApiKey = realKey; vi.restoreAllMocks(); });

  const addTrip = (name, price, age) => db.query(
    `INSERT INTO quotations (tenant_id, quotation_id, customer_name, phone, email, trip_name, price_quote, created_at)
     VALUES ($1, $2, 'TBD', '', '', $3, $4, NOW() - $5 * INTERVAL '1 day')`,
    [tenant.tenantId, `QT-${name.replace(/\W/g, '')}`, name, price, age]
  );
  const modelSays = (text) => vi.spyOn(axios, 'post').mockResolvedValue({ data: { candidates: [{ content: { parts: [{ text }] } }] } });

  it('finds a trip older than the newest 25 and never quotes the customer\'s own price', async () => {
    await addTrip('Zanskar Trek', 21000, 90);
    for (let i = 0; i < 26; i += 1) await addTrip(`Filler ${String.fromCharCode(65 + i)}`, 1000 + i, 1);

    const post = modelSays('[KNOWN trip=Zanskar | shared=no]\nZanskar is ₹21,000');
    const first = await aiService.generateWhatsappReply(tenant.tenantId, { phone: '919000000001', message: 'zanskar ka price' });
    expect(post.mock.calls[0][1].contents[0].parts[0].text).toContain('1. Zanskar Trek | Base Price: ₹21,000');
    expect(first.reply).toBe('Zanskar is ₹21,000');

    modelSays('Sure, ₹15,000 works.');
    const second = await aiService.generateWhatsappReply(tenant.tenantId, { phone: '919000000001', message: 'zanskar ₹15,000 mein karo' });
    expect(second.reply).toBe(`${guard.HOLD_LINE} [FALLBACK_HUMAN_NEEDED]`);
  });

  it('rewrites the agent\'s draft without the customer reply rules', async () => {
    const post = modelSays('I will send you the hotel list tomorrow.');
    const args = { phone: '919000000001', draft: 'i will send hotel list tomorow', lastCustomerMessage: 'Harshil' };
    const { suggestion } = await aiService.suggestWhatsappDraft(tenant.tenantId, { ...args, mode: 'improve' });
    expect(suggestion).toBe('I will send you the hotel list tomorrow.');
    const sent = (call) => post.mock.calls[call][1].contents[0].parts[0].text;
    expect(sent(0)).toContain('i will send hotel list tomorow');
    expect(sent(0)).not.toContain('KNOWN');

    await aiService.suggestWhatsappDraft(tenant.tenantId, { ...args, mode: 'suggest' });
    expect(sent(1)).toContain('STRICT RULES FOR THE REPLY');
  });
});
