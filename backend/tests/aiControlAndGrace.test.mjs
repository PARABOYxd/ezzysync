import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { appRequire, helpers, db } from './app.mjs';

const express = appRequire('express');
const request = appRequire('supertest');
const planService = appRequire('../services/planService');
const paymentService = appRequire('../services/paymentService');
const razorpayClient = appRequire('../services/razorpayClient');
const aiControlService = appRequire('../services/aiControlService');
const aiUsageService = appRequire('../services/aiUsageService');
const aiWalletRepository = appRequire('../repositories/aiWalletRepository');
const aiPolicy = appRequire('../services/whatsappAiPolicy');
const aiService = appRequire('../services/aiService');
const leadService = appRequire('../services/leadService');
const leadRepository = appRequire('../repositories/leadRepository');
const whatsappWebService = appRequire('../services/whatsappWebService');
const whatsappWebRepository = appRequire('../repositories/whatsappWebRepository');
const websocketService = appRequire('../services/websocketService');
const { requireAuth } = appRequire('../middleware/authMiddleware');
const { isAllowedWhenReadOnly } = appRequire('../middleware/readOnlyAccess');
const { createTenant, createUser, authHeaderFor, unique } = helpers;
const { query } = db;

const endedDaysAgo = (tenantId, days) =>
  query(`UPDATE tenants SET plan_expires_at = now() - $2 * interval '1 day' WHERE id = $1`, [tenantId, days]);

const setUsed = (tenantId, used) =>
  query(
    `INSERT INTO ai_usage_monthly (tenant_id, period, used) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, period) DO UPDATE SET used = EXCLUDED.used`,
    [tenantId, aiUsageService.currentPeriod(), used]
  );
const usedBy = async (tenantId) => (await aiUsageService.getUsage(tenantId)).used;

/** The real routers behind the real requireAuth, as server.js mounts them. */
function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/plans', appRequire('../routes/planRoutes'));
  a.use('/api/ai-control', appRequire('../routes/aiControlRoutes'));
  a.use('/api/leads', appRequire('../routes/leadRoutes'));
  a.use('/api/hotels', appRequire('../routes/hotelRoutes'));
  a.use('/api/bookings', appRequire('../routes/bookingRoutes'));
  a.use('/api/customers', appRequire('../routes/customerRoutes'));
  a.use('/api/settings', appRequire('../routes/settingsRoutes'));
  a.use('/api/profile', appRequire('../routes/profileRoutes'));
  a.use('/api/ai-wallet', appRequire('../routes/aiWalletRoutes'));
  a.use('/api/whatsapp-web', appRequire('../routes/whatsappWebRoutes'));
  a.use('/api/ai', appRequire('../middleware/planMiddleware').requireActiveSubscription, appRequire('../routes/aiRoutes'));
  a.use((err, req, res, next) => res.status(err.status || 500).json({ message: err.message })); // eslint-disable-line no-unused-vars
  return a;
}
const lead = (over = {}) => ({ customerName: 'Asha', phone: `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, source: 'Manual', interest: 'Goa', ...over });

describe('after a plan ends', () => {
  let t;
  let auth;
  beforeEach(async () => {
    t = await createTenant({ planId: 'STARTER' });
    auth = authHeaderFor(t);
  });
  const call = (method, path, body) => request(app())[method](path).set('Authorization', auth).send(body);

  it('grace: 3 days in which everything works except AI', async () => {
    await endedDaysAgo(t.tenantId, 2.9);
    const limits = await planService.getTenantPlanLimits(t.tenantId);
    expect(limits).toMatchObject({
      id: 'STARTER', inGrace: true, graceDaysLeft: 1, isExpired: false, lapsedPlanId: 'STARTER',
      canUseAi: false, aiActionsPerMonth: 0, maxBookings: -1, maxTeamMembers: 3,
    });
    expect((await call('post', '/api/leads', lead())).status).toBe(201);
    const ai = await call('post', '/api/ai/generate-itinerary', { destination: 'Goa' });
    expect(ai.status).toBe(403);
    expect(ai.body).toMatchObject({ code: 'SUBSCRIPTION_EXPIRED' });
    expect(ai.body.message).toMatch(/AI is paused/);
  });

  it('a trial gets the same grace', async () => {
    const trial = await createTenant({ planId: 'FREE' });
    await query(`UPDATE tenants SET created_at = now() - interval '15 days' WHERE id = $1`, [trial.tenantId]);
    expect(await planService.getTenantPlanLimits(trial.tenantId)).toMatchObject({
      isTrial: true, inGrace: true, canUseAi: false, isExpired: false, name: 'Trial Ended',
    });
    await query(`UPDATE tenants SET created_at = now() - interval '17 days 1 hour' WHERE id = $1`, [trial.tenantId]);
    expect(await planService.getTenantPlanLimits(trial.tenantId)).toMatchObject({ isExpired: true });
  });

  it('team members keep working in grace and are locked after it', async () => {
    const member = await createUser(t.tenantId, { permissions: null });
    const get = () => request(app()).get('/api/plans/me')
      .set('Authorization', authHeaderFor({ tenantId: t.tenantId, userId: member.id, role: 'TEAM_MEMBER' }));
    await endedDaysAgo(t.tenantId, 1);
    expect((await get()).status).toBe(200);
    await endedDaysAgo(t.tenantId, 4);
    expect((await get()).status).toBe(403);
  });

  it('then view-only: reading and export work, adding, editing, converting and sending do not', async () => {
    const created = await call('post', '/api/leads', lead());
    const leadId = created.body.lead?.leadId || created.body.lead?.id;
    expect(leadId).toBeTruthy();
    await endedDaysAgo(t.tenantId, 3.01);

    for (const path of ['/api/leads', `/api/leads/${leadId}`, '/api/leads/export/csv', '/api/bookings', '/api/bookings/export/csv', '/api/customers', '/api/settings', '/api/plans/me', '/api/ai-wallet', '/api/profile']) {
      expect([path, (await call('get', path)).status]).toEqual([path, 200]);
    }
    const blocked = [
      ['post', '/api/leads', lead()],
      ['put', `/api/leads/${leadId}`, { customerName: 'X' }],
      ['delete', `/api/leads/${leadId}`],
      ['post', `/api/leads/${leadId}/convert`, {}],
      ['post', '/api/leads/broadcast', {}],
      ['post', '/api/hotels', { name: 'H' }],
      ['post', '/api/bookings', {}],
      ['put', '/api/settings', { companyName: 'X' }],
      ['post', '/api/whatsapp-web/start-chat', { phone: '9876543210', message: 'hi' }],
      ['post', '/api/whatsapp-web/chats/00000000-0000-0000-0000-000000000000/send', {}],
    ];
    for (const [method, path, body] of blocked) {
      const res = await call(method, path, body);
      expect([path, res.status, res.body.readOnly, res.body.code]).toEqual([path, 403, true, 'SUBSCRIPTION_EXPIRED']);
    }
    expect((await call('get', `/api/leads/${leadId}`)).body.lead.customerName).toBe('Asha');
    // The person's own profile stays editable.
    expect((await call('put', '/api/profile', { name: 'New Name' })).status).toBe(200);
  });

  it('renewing opens everything again, with data and wallet untouched', async () => {
    await call('post', '/api/leads', lead());
    await query('INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, 77)', [t.tenantId]);
    await endedDaysAgo(t.tenantId, 30);
    expect((await call('post', '/api/leads', lead())).status).toBe(403);
    await appRequire('../repositories/planRepository').setTenantPlan(t.tenantId, 'STARTER');
    expect((await call('post', '/api/leads', lead())).status).toBe(201);
    expect(await aiWalletRepository.getBalance(t.tenantId)).toBe(77);
    expect((await query('SELECT count(*)::int AS n FROM leads WHERE tenant_id = $1', [t.tenantId])).rows[0].n).toBe(2);
  });

  it('lets someone in grace choose a smaller plan, which a running plan refuses', async () => {
    const spy = vi.spyOn(razorpayClient, 'createOrder').mockImplementation(async (o) => ({ id: unique('order'), ...o }));
    const g = await createTenant({ planId: 'GROWTH' });
    await expect(paymentService.createSubscriptionOrder(g.tenantId, g.userId, 'STARTER')).rejects.toMatchObject({ status: 409 });
    await endedDaysAgo(g.tenantId, 1);
    await expect(paymentService.createSubscriptionOrder(g.tenantId, g.userId, 'STARTER')).resolves.toMatchObject({ planId: 'STARTER' });
    spy.mockRestore();
  });

  it('still saves what customers send, and sends nothing back', async () => {
    await query(`UPDATE settings SET whatsapp_welcome_enabled = TRUE, whatsapp_welcome_message = 'Welcome!' WHERE tenant_id = $1`, [t.tenantId]);
    await endedDaysAgo(t.tenantId, 10);
    const sock = { sendMessage: vi.fn(), sendPresenceUpdate: vi.fn(async () => {}) };
    await whatsappWebService.processInboundMessage(t.tenantId, {
      senderJid: '919812345670@s.whatsapp.net', senderPhone: '919812345670', messageText: 'Goa for 4 on 12 Jan', messageId: unique('wamid'), sock,
    });
    const { rows } = await query('SELECT message_text FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id WHERE c.tenant_id = $1', [t.tenantId]);
    expect(rows.map((r) => r.message_text)).toEqual(['Goa for 4 on 12 Jan']);
    expect(sock.sendMessage).not.toHaveBeenCalled();
  });

  it('allows only the listed writes, and is not fooled by odd paths', () => {
    for (const p of ['/api/auth/logout', '/api/payments/create-subscription-order', '/api/profile/password', '/api/whatsapp-web/connect', '/api/leads/broadcasts/abc/cancel']) {
      expect([p, isAllowedWhenReadOnly('POST', p)]).toEqual([p, true]);
    }
    for (const p of ['/api/leads', '/api/profilex', '/api/leads?x=/api/profile', '/api/leads/api/profile', '/api/whatsapp-web/chats/1/send', '/api/some-new-route']) {
      expect([p, isAllowedWhenReadOnly('POST', p)]).toEqual([p, false]);
    }
  });
});

describe('migration 047', () => {
  const sql = readFileSync(new URL('../migrations/047_ai_control_and_grace.sql', import.meta.url), 'utf8');

  it('keeps the 30 days existing trials were promised, and leaves paid plans alone', async () => {
    const trial = await createTenant({ planId: 'FREE' });
    const extended = await createTenant({ planId: 'FREE' });
    const paid = await createTenant({ planId: 'STARTER' });
    await query(`UPDATE tenants SET created_at = now() - interval '20 days' WHERE id = ANY($1)`, [[trial.tenantId, extended.tenantId]]);
    await query('UPDATE tenants SET trial_extended_days = 5 WHERE id = $1', [extended.tenantId]);
    const paidBefore = (await planService.getTenantPlanLimits(paid.tenantId)).expiresAt;
    expect((await planService.getTenantPlanLimits(trial.tenantId)).isExpired).toBe(true);

    await query(sql);

    expect(await planService.getTenantPlanLimits(trial.tenantId)).toMatchObject({ isTrial: true, trialDaysLeft: 10, canUseAi: true });
    expect(await planService.getTenantPlanLimits(extended.tenantId)).toMatchObject({ isTrial: true, trialDaysLeft: 15 });
    expect((await planService.getTenantPlanLimits(paid.tenantId)).expiresAt).toEqual(paidBefore);
  });

  it('existing paying agencies keep AI on, unasked, and see the notice; a Cloud-API-only one that never had Autopilot stays off', async () => {
    const paid = await createTenant({ planId: 'STARTER', aiChoiceMade: false });
    const cloud = await createTenant({ planId: 'STARTER' });
    await query(`UPDATE settings SET whatsapp_phone_number_id = '12345' WHERE tenant_id = $1`, [cloud.tenantId]);
    await query(sql);
    expect(await aiControlService.getControl(paid.tenantId)).toEqual({
      autopilot: true, autofill: true, autopilotActive: true, autofillActive: true, needsChoice: false, showNotice: true,
    });
    expect(await aiControlService.getControl(cloud.tenantId)).toMatchObject({ autopilot: false, autofill: true });
  });
});

describe('AI switches', () => {
  it('trial: AI is on without being asked', async () => {
    const t = await createTenant({ planId: 'FREE' });
    expect(await aiControlService.getControl(t.tenantId)).toMatchObject({ autopilotActive: true, autofillActive: true, needsChoice: false });
  });

  it('after buying a plan: asked once, and off until answered', async () => {
    const t = await createTenant({ planId: 'FREE' });
    await aiControlService.updateControl(t.tenantId, { autofill: true }); // touched during trial: still asked
    await appRequire('../repositories/planRepository').setTenantPlan(t.tenantId, 'STARTER');
    expect(await aiControlService.getControl(t.tenantId)).toMatchObject({ needsChoice: true, autopilotActive: false, autofillActive: false });

    const res = await request(app()).put('/api/ai-control').set('Authorization', authHeaderFor(t)).send({ autopilot: false, autofill: true });
    expect(res.body.aiControl).toMatchObject({ needsChoice: false, autopilotActive: false, autofillActive: true });
    await appRequire('../repositories/planRepository').setTenantPlan(t.tenantId, 'STARTER'); // renewal
    expect((await aiControlService.getControl(t.tenantId)).needsChoice).toBe(false);
  });

  it('answering for one switch does not turn the other on', async () => {
    const t = await createTenant({ planId: 'STARTER', aiChoiceMade: false });
    expect(await aiControlService.updateControl(t.tenantId, { autofill: true })).toMatchObject({ autofillActive: true, autopilotActive: false });
  });

  it('is for the admin, refuses anything but on/off, and stays inside the agency', async () => {
    const a = await createTenant({ planId: 'STARTER' });
    const b = await createTenant({ planId: 'STARTER' });
    const member = await createUser(a.tenantId);
    const put = (who, body) => request(app()).put('/api/ai-control').set('Authorization', who).send(body);
    expect((await put(authHeaderFor({ tenantId: a.tenantId, userId: member.id, role: 'TEAM_MEMBER' }), { autofill: false })).status).toBe(403);
    expect((await put(authHeaderFor(a), { autofill: 'no' })).status).toBe(400);
    expect((await put(authHeaderFor(a), {})).status).toBe(400);
    expect((await put(authHeaderFor(a), { autofill: false })).status).toBe(200);
    expect((await aiControlService.getControl(b.tenantId)).autofillActive).toBe(true);
  });

  it('turning replies on includes new customers, never the chats that already exist', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const { rows: [chat] } = await query(
      `INSERT INTO whatsapp_chats (tenant_id, phone, customer_name) VALUES ($1, '919812345670', 'Old chat') RETURNING id`, [t.tenantId]);
    const newCustomers = () => whatsappWebRepository.getAutopilotDefault(t.tenantId);

    await aiControlService.updateControl(t.tenantId, { autopilot: false, autofill: true });
    expect(await newCustomers()).toBe(false);
    await aiControlService.updateControl(t.tenantId, { autopilot: true });
    expect(await newCustomers()).toBe(true);
    expect((await query('SELECT ai_enabled FROM whatsapp_chats WHERE id = $1', [chat.id])).rows[0].ai_enabled).toBe(false);

    // Already on: changing the other switch must not undo the owner's choice.
    await whatsappWebRepository.setAutopilotDefault(t.tenantId, false);
    await aiControlService.updateControl(t.tenantId, { autopilot: true, autofill: false });
    expect(await newCustomers()).toBe(false);
  });

  it('the new-customers switch is saved even when WhatsApp was never linked', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const other = await createTenant({ planId: 'STARTER' });
    const set = (enabled) => request(app()).post('/api/whatsapp-web/toggle-autopilot').set('Authorization', authHeaderFor(t)).send({ enabled });
    const read = async (who) => (await request(app()).get('/api/whatsapp-web/overview').set('Authorization', authHeaderFor(who))).body;

    expect((await set(true)).status).toBe(200);
    expect(await read(t)).toMatchObject({ ai: { autopilotForNewChats: true }, qr: { status: 'disconnected' } });
    expect((await read(other)).ai.autopilotForNewChats).toBe(false);
    expect((await set(false)).status).toBe(200);
    expect((await read(t)).ai.autopilotForNewChats).toBe(false);
  });

  it('the notice shows once', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    await query('UPDATE settings SET ai_notice_pending = TRUE WHERE tenant_id = $1', [t.tenantId]);
    const me = () => request(app()).get('/api/plans/me').set('Authorization', authHeaderFor(t));
    expect((await me()).body.aiControl.showNotice).toBe(true);
    await request(app()).post('/api/ai-control/dismiss-notice').set('Authorization', authHeaderFor(t));
    expect((await me()).body.aiControl.showNotice).toBe(false);
  });

  it('Autopilot off stops replies in every chat', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const chat = { id: 'c', ai_enabled: true };
    expect((await aiPolicy.canAiReply(t.tenantId, chat)).allowed).toBe(true);
    await aiControlService.updateControl(t.tenantId, { autopilot: false });
    expect(await aiPolicy.canAiReply(t.tenantId, chat)).toEqual({ allowed: false, reason: 'Autopilot is switched off' });
  });
});

describe('what auto-fill costs', () => {
  let t;
  let extract;
  const phone = '919800011122';
  const say = (text, opts) => leadService.autoFillFromConversation(t.tenantId, phone, `Customer: ${text}`, { latestMessage: text, ...opts });

  beforeEach(async () => {
    t = await createTenant({ planId: 'STARTER' });
    await leadService.createLead(t.tenantId, { customerName: 'WhatsApp Contact', phone, interest: 'Inquiry via WhatsApp', source: 'WhatsApp' }, 'Bot');
    extract = vi.spyOn(aiService, 'extractLeadFieldsFromConversation');
  });
  afterEach(() => vi.restoreAllMocks());

  it('alone: 1 credit. Off: no AI and no credit', async () => {
    extract.mockResolvedValue({ tripName: 'Goa' });
    await aiControlService.updateControl(t.tenantId, { autofill: false });
    await say('Goa trip for 4');
    expect(extract).not.toHaveBeenCalled();
    expect(await usedBy(t.tenantId)).toBe(0);
    await aiControlService.updateControl(t.tenantId, { autofill: true });
    await say('Goa trip for 4');
    expect(await usedBy(t.tenantId)).toBe(1);
    expect((await leadRepository.findByPhone(t.tenantId, phone)).interest).toBe('Goa');
  });

  it('nothing extra when the same message was already answered by Autopilot', async () => {
    extract.mockResolvedValue({ tripName: 'Goa' });
    await say('Goa trip', { coveredByReply: true });
    expect((await leadRepository.findByPhone(t.tenantId, phone)).interest).toBe('Goa');
    expect(await usedBy(t.tenantId)).toBe(0);
  });

  it('at most 3 per customer, even when messages arrive together', async () => {
    extract.mockResolvedValue({ pickupDrop: '' , tripName: '' });
    await Promise.all(Array.from({ length: 6 }, (_, i) => say(`trip option ${i}`)));
    expect(extract).toHaveBeenCalledTimes(3);
    await say('4 people');
    expect(extract).toHaveBeenCalledTimes(3);
  });

  it('gives the credit back when nothing was filled, and the run too when the model failed', async () => {
    extract.mockResolvedValueOnce({ tripName: '' });
    await say('trip?');
    expect(await usedBy(t.tenantId)).toBe(0);
    extract.mockRejectedValueOnce(new Error('model down'));
    await expect(say('trip?')).rejects.toThrow('model down');
    expect(await usedBy(t.tenantId)).toBe(0);
    expect((await leadRepository.findByPhone(t.tenantId, phone)).ai_autofill_count).toBe(1);
  });

  it('out of credits: nothing runs and no run is used up', async () => {
    await setUsed(t.tenantId, 2000);
    await say('Goa trip for 4');
    expect(extract).not.toHaveBeenCalled();
    expect((await leadRepository.findByPhone(t.tenantId, phone)).ai_autofill_count).toBe(0);
  });

  describe('one inbound message, end to end', () => {
    const waitForFill = async (n) => { for (let i = 0; i < 60 && extract.mock.calls.length < n; i += 1) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 200)); };
    async function receive(text) {
      const sock = { sendMessage: vi.fn(async () => ({ key: { id: unique('out') } })), sendPresenceUpdate: vi.fn(async () => {}) };
      await whatsappWebService.processInboundMessage(t.tenantId, {
        senderJid: `${phone}@s.whatsapp.net`, senderPhone: phone, messageText: text, messageId: unique('wamid'), sock,
      });
      return sock;
    }
    beforeEach(async () => {
      vi.spyOn(aiService, 'isConfigured').mockReturnValue(true);
      vi.spyOn(aiService, 'tryFastGreetingReply').mockResolvedValue(null);
      extract.mockResolvedValue({ tripName: 'Goa' });
      const { id } = await leadRepository.findByPhone(t.tenantId, phone);
      await whatsappWebRepository.createChat(t.tenantId, { phone, jid: `${phone}@s.whatsapp.net`, customerName: '', leadId: id, lastMessage: '', aiEnabled: true });
    });

    it('Autopilot reply + auto-fill = 1 credit', async () => {
      vi.spyOn(aiService, 'generateWhatsappReply').mockResolvedValue({ reply: 'Sure! How many people?' });
      const sock = await receive('Goa trip price?');
      await waitForFill(1);
      expect(sock.sendMessage).toHaveBeenCalledTimes(1);
      expect(extract).toHaveBeenCalledTimes(1);
      expect(await usedBy(t.tenantId)).toBe(1);
    });

    it('Autopilot switched off: no reply, auto-fill alone = 1 credit', async () => {
      await aiControlService.updateControl(t.tenantId, { autopilot: false });
      const reply = vi.spyOn(aiService, 'generateWhatsappReply');
      const sock = await receive('Goa trip price?');
      await waitForFill(1);
      expect(reply).not.toHaveBeenCalled();
      expect(sock.sendMessage).not.toHaveBeenCalled();
      expect(await usedBy(t.tenantId)).toBe(1);
    });

    // The same rule on the official Cloud API, whose replies wait 5 seconds for a burst.
    async function receiveCloud(text) {
      const phoneNumberId = unique('pn');
      await query('UPDATE settings SET whatsapp_phone_number_id = $2 WHERE tenant_id = $1', [t.tenantId, phoneNumberId]);
      const send = vi.spyOn(appRequire('../services/whatsappService'), 'sendWhatsAppMessage').mockResolvedValue({ messages: [{ id: unique('out') }] });
      await appRequire('../services/whatsappWebhookService').processIncomingWebhook({
        entry: [{ changes: [{ value: {
          metadata: { phone_number_id: phoneNumberId },
          contacts: [{ profile: { name: 'Asha' } }],
          messages: [{ from: phone, id: unique('wamid'), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
        } }] }],
      });
      return send;
    }

    it('Cloud API: Autopilot reply + auto-fill = 1 credit', async () => {
      vi.spyOn(aiService, 'generateWhatsappReply').mockResolvedValue({ reply: 'Sure! How many people?' });
      const send = await receiveCloud('Goa trip price?');
      expect(send).toHaveBeenCalledTimes(1);
      expect(extract).toHaveBeenCalledTimes(1);
      expect(await usedBy(t.tenantId)).toBe(1);
    }, 15000);

    it('Cloud API: both off = no reply and 0 credits', async () => {
      await aiControlService.updateControl(t.tenantId, { autopilot: false, autofill: false });
      const send = await receiveCloud('Goa trip price?');
      expect(send).not.toHaveBeenCalled();
      expect(extract).not.toHaveBeenCalled();
      expect(await usedBy(t.tenantId)).toBe(0);
    }, 15000);

    it('both off: 0 credits', async () => {
      await aiControlService.updateControl(t.tenantId, { autopilot: false, autofill: false });
      await receive('Goa trip price?');
      await waitForFill(1).catch(() => {});
      expect(extract).not.toHaveBeenCalled();
      expect(await usedBy(t.tenantId)).toBe(0);
    });
  });
});

describe('credit alerts', () => {
  it('low at 80%, wallet or empty at 100%', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const alert = async () => (await aiUsageService.getUsage(t.tenantId)).alert;
    await setUsed(t.tenantId, 1599);
    expect(await alert()).toBe(null);
    await setUsed(t.tenantId, 1600);
    expect(await alert()).toBe('low');
    await setUsed(t.tenantId, 2000);
    expect(await alert()).toBe('empty');
    await query('INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, 5)', [t.tenantId]);
    expect(await alert()).toBe('wallet');
  });

  it('tells open screens exactly when a mark is crossed', async () => {
    const t = await createTenant({ planId: 'STARTER' });
    const spy = vi.spyOn(websocketService, 'broadcastToTenant').mockImplementation(() => {});
    const alerts = () => spy.mock.calls.filter(([, m]) => m.type === 'AI_CREDITS_ALERT').length;
    await setUsed(t.tenantId, 1598);
    await aiUsageService.tryConsume(t.tenantId); // 1599
    expect(alerts()).toBe(0);
    await aiUsageService.tryConsume(t.tenantId); // 1600
    await aiUsageService.tryConsume(t.tenantId); // 1601
    expect(alerts()).toBe(1);
    await setUsed(t.tenantId, 1999);
    await aiUsageService.tryConsume(t.tenantId); // 2000
    expect(alerts()).toBe(2);
    spy.mockRestore();
  });
});

it('requireAuth is what enforces view-only, so any signed-in route is covered', async () => {
  const t = await createTenant({ planId: 'STARTER' });
  await endedDaysAgo(t.tenantId, 5);
  const a = express();
  a.use('/api/brand-new', requireAuth, (req, res) => res.json({ ok: true }));
  expect((await request(a).post('/api/brand-new').set('Authorization', authHeaderFor(t))).status).toBe(403);
  expect((await request(a).get('/api/brand-new').set('Authorization', authHeaderFor(t))).status).toBe(200);
});
