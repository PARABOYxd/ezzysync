import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

// The same as whatsappInboundReplies, over the official Cloud API, whose
// replies wait 5 seconds for a burst. In its own file so both run in parallel.
const axios = appRequire('axios');
const env = appRequire('../config/env');
const { query } = db;
const { createTenant, resetTenantData, unique } = helpers;
const aiService = appRequire('../services/aiService');
const aiUsageService = appRequire('../services/aiUsageService');
const webRepo = appRequire('../repositories/whatsappWebRepository');
const sendService = appRequire('../services/whatsappSendService');
const whatsappService = appRequire('../services/whatsappService');
const { processIncomingWebhook } = appRequire('../services/whatsappWebhookService');

const phone = '919812345670';
const jid = `${phone}@s.whatsapp.net`;
const answer = (text) => ({ data: { candidates: [{ content: { parts: [{ text }] } }] } });
const failure = (status, retryDelay) => Object.assign(new Error(`HTTP ${status}`), {
  response: { status, data: { error: { details: retryDelay ? [{ '@type': 'google.rpc.RetryInfo', retryDelay }] : [] } } },
});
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

const chatRow = async () => (await query('SELECT * FROM whatsapp_chats WHERE tenant_id = $1', [t.tenantId])).rows[0];
const credits = async () => (await aiUsageService.getUsage(t.tenantId)).used;
const openChat = () => webRepo.createChat(t.tenantId, { phone, jid, customerName: '', leadId: null, lastMessage: '', aiEnabled: true });
const isReplyPrompt = (call) => !call[1].generationConfig?.responseSchema;

describe('Cloud API', () => {
  let send;
  const say = (body) => processIncomingWebhook({ entry: [{ changes: [{ value: {
    metadata: { phone_number_id: 'pn-in' },
    contacts: [{ profile: { name: 'Asha' } }],
    messages: [{ from: phone, id: unique('wamid'), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body } }],
  } }] }] });
  beforeEach(async () => {
    await query("UPDATE settings SET whatsapp_phone_number_id = 'pn-in' WHERE tenant_id = $1", [t.tenantId]);
    send = vi.spyOn(whatsappService, 'sendWhatsAppMessage').mockImplementation(async () => ({ messages: [{ id: unique('out') }] }));
    await openChat();
  });

  it('messages sent during the wait and during the writing are all in one reply', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
      if (body.generationConfig?.responseSchema) return answer('{}');
      await new Promise((r) => setTimeout(r, 900));
      return answer('Noted, thank you.');
    });
    const first = say('Harshil trip');
    await new Promise((r) => setTimeout(r, 1000));
    const second = say('4 people');
    await new Promise((r) => setTimeout(r, 4500));
    await Promise.all([first, second, say('from Delhi')]);
    expect(send).toHaveBeenCalledTimes(1);
    const last = post.mock.calls.filter(isReplyPrompt).map(promptOf).pop();
    expect(last).toContain('[Customer]: 4 people');
    expect(last).toContain('from Delhi');
    expect(await credits()).toBe(1);
  }, 20000);

  it('the handover tag alone: the customer is sent nothing, a person is called, no credit is used', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (url, body) => answer(body.generationConfig?.responseSchema ? '{}' : '[FALLBACK_HUMAN_NEEDED]'));
    await say('ok group');
    expect(send.mock.calls).toHaveLength(0);
    expect(await chatRow()).toMatchObject({ ai_enabled: false, needs_human: true });
  }, 20000);

  it('no model answers: calls a person', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(failure(429, '3600s'));
    await say('Harshil price?');
    expect(await chatRow()).toMatchObject({ needs_human: true });
    expect(await credits()).toBe(0);
  }, 20000);
});
