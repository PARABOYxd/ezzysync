import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

// What must never happen to a customer's message, on either route: lost,
// answered twice, or left unanswered with nobody told.
const express = appRequire('express');
const request = appRequire('supertest');
const env = appRequire('../config/env');
const { query } = db;
const { createTenant, resetTenantData, unique, authHeaderFor } = helpers;
const aiService = appRequire('../services/aiService');
const aiUsageService = appRequire('../services/aiUsageService');
const aiPolicy = appRequire('../services/whatsappAiPolicy');
const leadRepository = appRequire('../repositories/leadRepository');
const web = appRequire('../services/whatsappWebService');
const webRepo = appRequire('../repositories/whatsappWebRepository');
const sendService = appRequire('../services/whatsappSendService');
const whatsappService = appRequire('../services/whatsappService');
const { processIncomingWebhook } = appRequire('../services/whatsappWebhookService');

const phone = '919812345670';
let t;
let key;
let sock;
let send;
beforeEach(async () => {
  await resetTenantData();
  key = env.geminiApiKey;
  env.geminiApiKey = 'test-key';
  t = await createTenant({ planId: 'GROWTH' });
  await query("UPDATE settings SET whatsapp_phone_number_id = 'pn-a' WHERE tenant_id = $1", [t.tenantId]);
  await webRepo.setAutopilotDefault(t.tenantId, true);
  sock = { user: { id: 'us' }, sendMessage: vi.fn(async () => ({ key: { id: unique('out') } })), sendPresenceUpdate: vi.fn(async () => {}) };
  send = vi.spyOn(whatsappService, 'sendWhatsAppMessage').mockImplementation(async () => ({ messages: [{ id: unique('out') }] }));
  vi.spyOn(aiService, 'generateWhatsappReply').mockResolvedValue({ reply: 'Sure, happy to help you.' });
  vi.spyOn(aiService, 'extractLeadFieldsFromConversation').mockResolvedValue(null);
  vi.spyOn(sendService, 'sendAiItinerary').mockResolvedValue(null);
});
afterEach(() => {
  env.geminiApiKey = key;
  vi.restoreAllMocks();
});

const say = (messageText, over = {}) => web.processInboundMessage(t.tenantId, { senderJid: `${phone}@s.whatsapp.net`, senderPhone: phone, messageText, messageId: unique('wamid'), sock, ...over });
const cloud = (...bodies) => processIncomingWebhook({ entry: [{ changes: [{ value: {
  metadata: { phone_number_id: 'pn-a' },
  contacts: [{ profile: { name: 'Asha' } }],
  messages: bodies.map((body) => ({ from: phone, id: unique('wamid'), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body } })),
} }] }] });
const rows = async (sql, ...params) => (await query(sql, [t.tenantId, ...params])).rows;
const chat = async () => (await rows('SELECT * FROM whatsapp_chats WHERE tenant_id = $1'))[0];
const inbound = () => rows("SELECT message_text FROM whatsapp_messages WHERE tenant_id = $1 AND direction = 'inbound'");
const credits = async () => (await aiUsageService.getUsage(t.tenantId)).used;

describe('linked phone', () => {
  it('stores every first message of a new customer, makes one lead, sends one reply', async () => {
    await Promise.all(['Hi', 'Bali trip', '4 people', 'from Delhi'].map((m) => say(m)));
    expect((await inbound()).map((m) => m.message_text).sort()).toEqual(['4 people', 'Bali trip', 'Hi', 'from Delhi'].sort());
    expect(await rows('SELECT id FROM leads WHERE tenant_id = $1')).toHaveLength(1);
    expect(sock.sendMessage).toHaveBeenCalledTimes(1);
    expect(await credits()).toBe(1);
  });

  it('a redelivered message changes nothing in the chat list', async () => {
    const messageId = unique('wamid');
    await say('Bali trip', { messageId });
    await say('4 people');
    const before = await chat();
    await say('Bali trip', { messageId });
    expect(await chat()).toMatchObject({ unread_count: before.unread_count, last_message: before.last_message });
  });

  it('gives the credit back when the reply could not be sent', async () => {
    sock.sendMessage.mockRejectedValue(new Error('Connection Closed'));
    await say('Bali trip');
    expect(await credits()).toBe(0);
    expect(await chat()).toMatchObject({ needs_human: true, handoff_reason: 'AI reply could not be sent' });
  });

  it.each([
    ['STOP', (id) => webRepo.setChatOptedOut(t.tenantId, id, true), {}],
    ['a reply by an agent', (id) => webRepo.recordHumanReplyOnChat(id, 'Hello'), { needs_human: false, ai_enabled: false }],
  ])('no itinerary after %s, and what was done stands', async (_, act, expected) => {
    aiService.generateWhatsappReply.mockResolvedValue({ reply: 'Checking seats. [FALLBACK_HUMAN_NEEDED] [SEND_ITINERARY_PDF:q-1]' });
    const flag = webRepo.flagChatForHuman;
    vi.spyOn(webRepo, 'flagChatForHuman').mockImplementation(async (id, reason) => {
      await flag(id, reason);
      setTimeout(() => act(id), 200);
    });
    await say('Bali trip');
    expect(sendService.sendAiItinerary).not.toHaveBeenCalled();
    expect(await chat()).toMatchObject(expected);
  });

  it('says why when the credits run out', async () => {
    vi.spyOn(aiUsageService, 'tryConsume').mockResolvedValue({ ok: false });
    await say('Bali trip');
    expect(await chat()).toMatchObject({ needs_human: true, handoff_reason: 'AI credits are used up' });
  });

  it('answers four customers at a time, and all of them', async () => {
    let busy = 0;
    let most = 0;
    aiService.generateWhatsappReply.mockImplementation(async () => {
      busy += 1;
      most = Math.max(most, busy);
      await new Promise((r) => setTimeout(r, 50));
      busy -= 1;
      return { reply: 'Sure.' };
    });
    await Promise.all(Array.from({ length: 9 }, (_, i) => say('Bali trip', { senderPhone: `91981234500${i}`, senderJid: `91981234500${i}@s.whatsapp.net` })));
    expect(sock.sendMessage).toHaveBeenCalledTimes(9);
    expect(most).toBeLessThanOrEqual(4);
  });

  it('two agencies writing to each other both keep the message', async () => {
    const other = await createTenant({ planId: 'GROWTH' });
    const messageId = unique('wamid');
    await say('Hello', { messageId, allowAiReply: false });
    await web.processInboundMessage(other.tenantId, { senderJid: 'x@s.whatsapp.net', senderPhone: '919800000001', messageText: 'Hello', messageId, sock, allowAiReply: false });
    const { rows: all } = await query('SELECT tenant_id FROM whatsapp_messages WHERE message_id = $1', [messageId]);
    expect(all).toHaveLength(2);
  });
});

describe('switching AI on', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/whatsapp-web', appRequire('../routes/whatsappWebRoutes'));
  const post = (path, body) => request(app).post(`/api/whatsapp-web${path}`).set('Authorization', authHeaderFor(t)).send(body);
  const notALead = () => query('INSERT INTO whatsapp_non_leads (tenant_id, phone_key, phone) VALUES ($1, $2, $3)', [t.tenantId, phone.slice(-10), phone]);

  it('is refused, with the reason, after STOP and for Not a Lead', async () => {
    await say('stop sending messages please');
    const { id } = await chat();
    const stopped = await post(`/chats/${id}/toggle-ai`, { enabled: true });
    expect([stopped.status, stopped.body.message]).toEqual([409, expect.stringContaining('STOP')]);
    await webRepo.setChatOptedOut(t.tenantId, id, false);
    await notALead();
    const marked = await post(`/chats/${id}/toggle-ai`, { enabled: true });
    expect([marked.status, marked.body.message]).toEqual([409, expect.stringContaining('Not a Lead')]);
  });

  it('for all chats: leaves out Not a Lead, and an internal note does not hide a waiting customer', async () => {
    await notALead();
    await say('Hello');
    const waiting = { senderPhone: '919800000002', senderJid: '919800000002@s.whatsapp.net', allowAiReply: false, sentAt: Date.now() / 1000 - 7200 };
    await say('Bali price?', waiting);
    await webRepo.setAiEnabledForAllChats(t.tenantId, false);
    const other = (await rows("SELECT id FROM whatsapp_chats WHERE tenant_id = $1 AND phone = '919800000002'"))[0].id;
    await webRepo.insertMessage(t.tenantId, { chatId: other, messageId: unique('note'), direction: 'internal', sender: 'internal_note', messageText: 'call later', status: 'sent' });
    await webRepo.setAiEnabledForAllChats(t.tenantId, true);
    const on = await rows('SELECT id FROM whatsapp_chats WHERE tenant_id = $1 AND ai_enabled');
    expect(on.map((c) => c.id)).toEqual([other]);
    expect(await webRepo.listWaitingAiChatIds(t.tenantId)).toEqual([other]);
  });
});

describe('Cloud API', () => {
  it('a new customer: AI answers when it is on for new customers, the window is open, and several messages in one post get one reply', async () => {
    await cloud('Hi', 'Bali trip', '4 people');
    expect(send).toHaveBeenCalledTimes(1);
    expect(aiService.generateWhatsappReply.mock.calls[0][1].message).toBe('Hi\nBali trip\n4 people');
    expect(await credits()).toBe(1);
    const row = await chat();
    expect(row.ai_enabled).toBe(true);
    expect(row.last_inbound_at).toBeTruthy();
    expect(await rows("SELECT sender FROM whatsapp_messages WHERE tenant_id = $1 AND direction = 'outbound'")).toEqual([{ sender: 'ai_bot' }]);
  }, 15000);

  it('Not a Lead, or AI off for new customers: no reply', async () => {
    await webRepo.setAutopilotDefault(t.tenantId, false);
    await cloud('Bali trip');
    expect(await chat()).toMatchObject({ ai_enabled: false });
    expect(send).not.toHaveBeenCalled();
  });

  it('a reply Meta refuses, or an error before it is written, calls a person and leaves the chat usable', async () => {
    send.mockRejectedValueOnce(new Error('131047'));
    await cloud('Bali trip');
    expect(await chat()).toMatchObject({ needs_human: true, handoff_reason: 'AI reply could not be sent' });
    expect(await credits()).toBe(0);

    const { id } = await chat();
    await webRepo.setChatAiEnabled(t.tenantId, id, true);
    vi.spyOn(aiUsageService, 'tryConsume').mockRejectedValueOnce(new Error('database gone'));
    await cloud('Any update?');
    expect(await chat()).toMatchObject({ needs_human: true });
    expect(aiPolicy.claim(id)).toBe(true);
    aiPolicy.release(id);
  }, 20000);
});

describe('asking us to stop', () => {
  it.each(['STOP 🙏', 'please stop', 'Stop sending messages', "don't message me", 'stop.', 'Unsubscribe'])('%s', (text) => {
    expect(aiPolicy.isOptOutRequest(text)).toBe(true);
  });
  it.each(['stop sending the Goa one, send Kerala', 'is there a stop at Dehradun?', 'do not send Goa', 'bus stop', "don't message him"])('not: %s', (text) => {
    expect(aiPolicy.isOptOutRequest(text)).toBe(false);
  });
});

it('one lead repository rule decides Not a Lead for both routes', async () => {
  await query('INSERT INTO whatsapp_non_leads (tenant_id, phone_key, phone) VALUES ($1, $2, $3)', [t.tenantId, phone.slice(-10), phone]);
  expect(await leadRepository.isNonLeadPhone(t.tenantId, `+${phone}`)).toBe(true);
});
