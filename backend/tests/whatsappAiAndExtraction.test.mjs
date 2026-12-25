import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db, appRequire, helpers } from './app.mjs';

const { query } = db;
const aiPolicy = appRequire('../services/whatsappAiPolicy');
const aiService = appRequire('../services/aiService');
const adReferral = appRequire('../services/whatsappAdReferral');
const leadService = appRequire('../services/leadService');
const leadRepository = appRequire('../repositories/leadRepository');
const { createTenant, resetTenantData } = helpers;

describe('WhatsApp AI handoff parser', () => {
  it('strips [FALLBACK_HUMAN_NEEDED] and marks needsHuman true', () => {
    expect(aiPolicy.parseAiHandoff('Connecting you with our team. [FALLBACK_HUMAN_NEEDED]')).toEqual({
      reply: 'Connecting you with our team.',
      needsHuman: true,
    });
    expect(aiPolicy.parseAiHandoff('[FALLBACK_HUMAN_NEEDED]')).toEqual({
      reply: aiPolicy.DEFAULT_HANDOFF_MESSAGE,
      needsHuman: true,
    });
  });

  it('passes normal replies untouched', () => {
    expect(aiPolicy.parseAiHandoff('Chopta package starts at ₹4,500.')).toEqual({
      reply: 'Chopta package starts at ₹4,500.',
      needsHuman: false,
    });
    expect(aiPolicy.parseAiHandoff('')).toEqual({ reply: null, needsHuman: false });
  });

  it('extracts and strips [SEND_ITINERARY_PDF:<id>] in parseAiDirectives', () => {
    expect(aiPolicy.parseAiDirectives('Sharing Chopta quote! [SEND_ITINERARY_PDF:uuid-123]')).toEqual({
      reply: 'Sharing Chopta quote!',
      needsHuman: false,
      sendPdfQuotationId: 'uuid-123',
    });
    expect(aiPolicy.parseAiDirectives('Transferring [SEND_ITINERARY_PDF:uuid-1] [FALLBACK_HUMAN_NEEDED]')).toEqual({
      reply: 'Transferring',
      needsHuman: true,
      sendPdfQuotationId: 'uuid-1',
    });
  });

  it('never lets a misspelt or cut-off tag reach the customer', () => {
    expect(aiPolicy.parseAiDirectives('One moment. [FALLBACK_HUMAN')).toMatchObject({ reply: 'One moment.', needsHuman: true });
    expect(aiPolicy.parseAiDirectives('Here it is. [SEND_ITINERARY_PDF:abc-1')).toMatchObject({ reply: 'Here it is.', needsHuman: false });
    expect(aiPolicy.parseAiDirectives('***Harshil*** is open')).toMatchObject({ needsHuman: false });
  });
});

describe('Lead auto-extraction signal filter', () => {
  const known = ['Chopta Tungnath Trek', 'Spiti Valley Expedition'];

  it('ignores plain greetings and media placeholders', () => {
    expect(leadService.hasLeadExtractionSignal('Hi', known)).toBe(false);
    expect(leadService.hasLeadExtractionSignal('Hello', known)).toBe(false);
    expect(leadService.hasLeadExtractionSignal('Ok thanks', known)).toBe(false);
    expect(leadService.hasLeadExtractionSignal('[Image]', known)).toBe(false);
  });

  it('detects pax, dates, pickup, and catalog destination mentions', () => {
    expect(leadService.hasLeadExtractionSignal('We are 4 pax', known)).toBe(true);
    expect(leadService.hasLeadExtractionSignal('15 Dec departure', known)).toBe(true);
    expect(leadService.hasLeadExtractionSignal('Chopta plan?', known)).toBe(true);
    expect(leadService.hasLeadExtractionSignal('Pickup from Delhi', known)).toBe(true);
  });
});

describe('AI prompt & package grounding', () => {
  it('includes real lead fields, schedules (Fixed/Weekly/Daily), exclusions, and short reply rules', () => {
    const prompt = aiService.buildWhatsappReplyPrompt({
      booking: null,
      lead: {
        customer_name: 'Rishab',
        phone: '919876543210',
        interest: 'Chopta Trek',
        travelers: 4,
        departure_date: '2026-12-18',
        budget: '20000',
        stage: 'New',
        notes: 'Pickup: Delhi',
      },
      itineraries: [
        {
          id: 'q-1',
          trip_name: 'Chopta Tungnath Trek',
          price_quote: 5500,
          itinerary_days: [{ title: 'Delhi to Chopta' }, { title: 'Tungnath Trek' }],
          pickup_options: [{ location: 'Delhi', price: 5500 }, { location: 'Rishikesh', price: 4200 }],
          departure_days: ['Fri'],
          trip_types: ['group', 'customized'],
          inclusions: ['Stay', 'Meals'],
          exclusions: ['Personal expenses'],
          previewUrl: 'https://app.example/quote-preview/q-1',
        },
        {
          trip_name: 'Daily Rishikesh Rafting',
          price_per_person: 1500,
          departure_date: '2026-12-12',
          total_capacity: 20,
          confirmed_seats: 5,
          departure_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          trip_types: ['group'],
        },
      ],
      followUpHistory: 'none',
      chatHistory: [],
      phone: '919876543210',
      message: 'Share Chopta package price and schedule',
      companyName: 'Himalayan Trails',
      currentDate: '2026-12-04',
    });

    expect(prompt).toContain('Interested Trip=Chopta Trek');
    expect(prompt).toContain('Travellers=4');
    expect(prompt).toContain('Departure Date=2026-12-18');
    expect(prompt).toContain('Departures: Every Fri');
    // The other trip is offered by name only; its details stay out.
    expect(prompt).toContain('ALL TRIPS WE OFFER: Chopta Tungnath Trek, Daily Rishikesh Rafting');
    expect(prompt).not.toContain('Fixed Group Batch Date');
    expect(prompt).toContain('Next departures: Fri 11 Dec 2026, Fri 18 Dec 2026, Fri 25 Dec 2026');
    expect(prompt).toContain('Travel date: Fri 18 Dec 2026 (matches)');
    expect(prompt).toContain('Pickup: Delhi (matches)');
    expect(prompt).toContain('Still missing: group or private tour');
    expect(prompt).toContain('Fixed Group Batch & Customized Private');
    expect(prompt).toContain('Exclusions: Personal expenses');
    expect(prompt).toContain('At most 10 short lines');
    expect(prompt).toContain('[FALLBACK_HUMAN_NEEDED]');
  });

  it('uses Stage 1 names-only when no trip matches and marks returning Hi as NOT first message', () => {
    const prompt = aiService.buildWhatsappReplyPrompt({
      booking: null,
      lead: null,
      itineraries: [
        { trip_name: 'Chopta Tungnath Trek', price_quote: 5500, inclusions: ['Secret Tent'] },
        { trip_name: 'Spiti Valley', price_quote: 18000, inclusions: ['Homestay'] },
      ],
      followUpHistory: 'none',
      chatHistory: [
        { direction: 'inbound', message_text: 'Hi' },
        { direction: 'outbound', sender: 'ai_bot', message_text: 'Welcome!' },
        { direction: 'inbound', message_text: 'Hi' },
      ],
      phone: '919876543210',
      message: 'Hi',
      companyName: 'Himalayan Trails',
      currentDate: '2026-12-05',
    });

    expect(prompt).toContain('ALL TRIPS WE OFFER');
    expect(prompt).toContain('Chopta Tungnath Trek, Spiti Valley');
    expect(prompt).not.toContain('Secret Tent');
    expect(prompt).toContain('First message ever: NO');
  });
});

describe('Meta Ad primary text & plain greeting checks', () => {
  it('resolves trip name from ad primary text when headline is generic CTA', () => {
    const trip = adReferral.resolveAdTripInterest(
      { headline: 'Book Now', body: 'Join our 3D/2N Chopta Tungnath trek every Friday!' },
      'Hi, details?',
      ['Manali Weekend', 'Chopta Tungnath Trek']
    );
    expect(trip).toBe('Chopta Tungnath Trek');
  });

  it('recognizes plain greetings only for 0-token welcome', () => {
    expect(aiService.isPlainGreetingOnly('Hi!')).toBe(true);
    expect(aiService.isPlainGreetingOnly('Hello sir')).toBe(true);
    expect(aiService.isPlainGreetingOnly('Hi Chopta')).toBe(false);
    expect(aiService.isPlainGreetingOnly('Which trip available?')).toBe(false);
  });
});

describe('autoFillFromConversation in Human Mode', () => {
  let tenant;

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips AI call on plain greetings and fills missing fields on informative Human Mode messages', async () => {
    const spy = vi.spyOn(aiService, 'extractLeadFieldsFromConversation').mockResolvedValue({
      customerName: 'Aarav',
      tripName: 'Chopta Tungnath',
      members: 5,
      departureDate: '2026-12-18',
      pickupDrop: 'Delhi',
    });

    await leadService.createLead(
      tenant.tenantId,
      {
        customerName: 'WhatsApp Contact',
        phone: '919876500111',
        interest: 'Inquiry via WhatsApp',
        source: 'WhatsApp',
      },
      'WhatsApp Bot'
    );

    await leadService.autoFillFromConversation(
      tenant.tenantId,
      '919876500111',
      'Customer: Hi',
      { latestMessage: 'Hi' }
    );
    expect(spy).not.toHaveBeenCalled();

    await leadService.autoFillFromConversation(
      tenant.tenantId,
      '919876500111',
      'Customer: Hi\nCustomer: I am Aarav, 5 people for Chopta Tungnath on 18 Dec from Delhi',
      { latestMessage: 'I am Aarav, 5 people for Chopta Tungnath on 18 Dec from Delhi' }
    );
    expect(spy).toHaveBeenCalledTimes(1);

    const updated = await leadRepository.findByPhone(tenant.tenantId, '919876500111');
    expect(updated.customer_name).toBe('Aarav');
    expect(updated.interest).toBe('Chopta Tungnath');
    expect(updated.travelers).toBe(5);
    expect(new Date(updated.departure_date).toISOString().slice(0, 10)).toBe('2026-12-18');
    expect(updated.notes).toContain('Pickup/Drop: Delhi');

    const { rows: logs } = await query(
      'SELECT note FROM follow_up_logs WHERE tenant_id = $1 AND lead_id = $2 ORDER BY created_at DESC LIMIT 1',
      [tenant.tenantId, updated.id]
    );
    expect(logs[0]?.note).toContain('AI auto-filled from the conversation');
  });
});
