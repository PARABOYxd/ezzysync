import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

// One customer message in, what reaches the customer out: through the real
// inbound code of both transports, with only WhatsApp and the model faked.
const axios = appRequire('axios');
const env = appRequire('../config/env');
const { query } = db;
const { createTenant, resetTenantData, unique } = helpers;
const aiService = appRequire('../services/aiService');
const aiUsageService = appRequire('../services/aiUsageService');
const web = appRequire('../services/whatsappWebService');
const webRepo = appRequire('../repositories/whatsappWebRepository');
const sendService = appRequire('../services/whatsappSendService');

const phone = '919812345670';
const jid = `${phone}@s.whatsapp.net`;
const answer = (text) => ({ data: { candidates: [{ content: { parts: [{ text }] } }] } });
const failure = (status, retryDelay) => Object.assign(new Error(`HTTP ${status}`), {
  response: { status, data: { error: { details: retryDelay ? [{ '@type': 'google.rpc.RetryInfo', retryDelay }] : [] } } },
});
const modelOf = (call) => call[0].match(/models\/([^:]+):/)[1];
const promptOf = (call) => call[1].contents[0].parts[0].text;

let key;
let t;
beforeEach(async () => {
  await resetTenantData();
  key = env.geminiApiKey;
  env.geminiApiKey = 'test-key';
  aiService.resetModelMemory();
  t = await createTenant({ planId: 'GROWTH' });
  await query(
    `INSERT INTO quotations (tenant_id, quotation_id, customer_name, email, phone, trip_name, price_quote, departure_days, pickup_options)
     VALUES ($1, 'Q-IN-1', 'Catalog', '', '', 'Harshil Valley Tour', 6500, $2, $3)`,
    [t.tenantId, JSON.stringify(['Fri']), JSON.stringify([{ location: 'Delhi', price: 6500 }])]
  );
  vi.spyOn(sendService, 'sendAiItinerary').mockResolvedValue(null);
});
afterEach(() => {
  env.geminiApiKey = key;
  aiService.resetModelMemory();
  vi.restoreAllMocks();
});

describe('choosing a model', () => {
  it('passes over a used-up or retired model at once, and does not ask it again for the next message', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url) => {
      if (url.includes(`${env.gemini.model}:`)) throw failure(429, '69150s');
      if (url.includes('gemini-3-flash-preview')) throw failure(404);
      return answer('ok');
    });
    const started = Date.now();
    expect(await aiService.generateContent([{ text: 'a' }])).toBe('ok');
    expect(await aiService.generateContent([{ text: 'b' }])).toBe('ok');
    expect(Date.now() - started).toBeLessThan(1000);
    expect(post.mock.calls.map(modelOf)).toEqual([env.gemini.model, 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  });

  it('remembers which model refuses thinkingConfig', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (body.generationConfig?.thinkingConfig) throw failure(400);
      return answer('ok');
    });
    const config = { maxOutputTokens: 10, thinkingConfig: { thinkingBudget: 0 } };
    await aiService.generateContent([{ text: 'a' }], config);
    await aiService.generateContent([{ text: 'b' }], config);
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls[2][1].generationConfig).toEqual({ maxOutputTokens: 10 });
  });

  it('waits once when every model is free again within seconds', async () => {
    let busy = true;
    setTimeout(() => { busy = false; }, 150);
    vi.spyOn(axios, 'post').mockImplementation(async () => {
      if (busy) throw failure(429, '0.2s');
      return answer('ok');
    });
    expect(await aiService.generateContent([{ text: 'a' }])).toBe('ok');
  });

  it('gives up without a wait when no model will be back soon', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(failure(429, '3600s'));
    const started = Date.now();
    expect(await aiService.generateContent([{ text: 'a' }])).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

const sockFor = () => ({ user: { id: 'us' }, sendMessage: vi.fn(async () => ({ key: { id: unique('out') } })), sendPresenceUpdate: vi.fn(async () => {}) });
const texts = (sock) => sock.sendMessage.mock.calls.map((c) => c[1].text);
const chatRow = async () => (await query('SELECT * FROM whatsapp_chats WHERE tenant_id = $1', [t.tenantId])).rows[0];
const credits = async () => (await aiUsageService.getUsage(t.tenantId)).used;
const openChat = () => webRepo.createChat(t.tenantId, { phone, jid, customerName: '', leadId: null, lastMessage: '', aiEnabled: true });
const isReplyPrompt = (call) => !call[1].generationConfig?.responseSchema;

describe('linked phone', () => {
  let sock;
  const say = (messageText) => web.processInboundMessage(t.tenantId, { senderJid: jid, senderPhone: phone, messageText, messageId: unique('wamid'), sock });
  beforeEach(async () => {
    sock = sockFor();
    await openChat();
  });

  it('no model answers: the customer is told, and the team is called', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(failure(429, '3600s'));
    await say('Harshil ka price kya hai?');
    expect(texts(sock)).toEqual(['Let me check and get back to you shortly.']);
    expect(await chatRow()).toMatchObject({ ai_enabled: false, needs_human: true });
    expect(await credits()).toBe(0);
  });

  it('the handover tag alone: the customer is sent nothing, a person is called, no credit is used', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (url, body) => answer(body.generationConfig?.responseSchema ? '{}' : '[FALLBACK_HUMAN_NEEDED]'));
    await say('ok group');
    expect(texts(sock)).toHaveLength(0);
    expect(await chatRow()).toMatchObject({ ai_enabled: false, needs_human: true });
  });

  it('a message sent while the reply is being written is answered in the same reply', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (body.generationConfig?.responseSchema) return answer('{}');
      await new Promise((r) => setTimeout(r, 600));
      return answer('Noted, thank you. Anything else you would like to know?');
    });
    const first = say('Harshil trip');
    await new Promise((r) => setTimeout(r, 1900));
    await Promise.all([first, say('4 people from Delhi')]);
    expect(texts(sock)).toHaveLength(1);
    const prompts = post.mock.calls.filter(isReplyPrompt).map(promptOf);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('4 people from Delhi');
    expect(await credits()).toBe(1);
  });

  it('a message sent after the reply went out gets its own answer', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (url, body) => answer(body.generationConfig?.responseSchema ? '{}' : 'Sure, happy to help you.'));
    let second;
    sock.sendMessage.mockImplementationOnce(async () => {
      second = say('Is food included?');
      await new Promise((r) => setTimeout(r, 300));
      return { key: { id: unique('out') } };
    });
    await say('Harshil trip please');
    await second;
    expect(texts(sock)).toHaveLength(2);
  });

  it('says nothing when an agent stepped in, or the customer said STOP, while it was writing', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (!body.generationConfig?.responseSchema) await say('stop');
      return answer('Sure, happy to help you.');
    });
    await say('Harshil trip');
    expect(sock.sendMessage).not.toHaveBeenCalled();
    expect(await credits()).toBe(0);
  });

  it('a reply that cannot be sent is not lost silently: the team is called', async () => {
    vi.spyOn(axios, 'post').mockResolvedValue(answer('Sure, happy to help you.'));
    sock.sendMessage.mockRejectedValue(new Error('Connection Closed'));
    await say('Harshil trip');
    expect(await chatRow()).toMatchObject({ needs_human: true, handoff_reason: 'AI reply could not be sent' });
  });
});

describe('a quotation made for one customer', () => {
  const add = (name, over = {}) => {
    const v = { phone: '', price: 1000, types: [], days: [], pickups: [], plan: [{ title: 'Day one' }], status: 'Draft', age: 0, ...over };
    return query(
      `INSERT INTO quotations (tenant_id, quotation_id, customer_name, email, phone, trip_name, price_quote, trip_types, departure_days, pickup_options, itinerary_days, status, created_at)
       VALUES ($1, $2, 'TBD', '', $3, $4, $5, $6, $7, $8, $9, $10, now() - $11 * interval '1 day') RETURNING id`,
      [t.tenantId, unique('Q'), v.phone, name, v.price, JSON.stringify(v.types), JSON.stringify(v.days), JSON.stringify(v.pickups), JSON.stringify(v.plan), v.status, v.age]
    ).then((r) => r.rows[0].id);
  };

  it('sends a personal quotation as a day plan, without its price', async () => {
    sendService.sendAiItinerary.mockRestore();
    const id = await add('Goa Beach', { phone: '919811111111', price: 90000 });
    const sendPdf = vi.fn(async () => ({}));
    await sendService.sendAiItinerary(t.tenantId, { chat: { id: 'c' }, quotationId: id }, { sendPdf });
    expect(sendPdf.mock.calls[0][1]).toMatchObject({ tripName: 'Goa Beach', itineraryText: expect.stringContaining('Day one') });
    expect(sendPdf.mock.calls[0][1].quotationId).toBeUndefined();
  });
});
