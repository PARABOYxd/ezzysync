import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

const { cleanTripName } = appRequire('../utils/tripName');
const whatsappWebService = appRequire('../services/whatsappWebService');
const websocketService = appRequire('../services/websocketService');
const aiContextRepository = appRequire('../repositories/aiContextRepository');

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

describe('cleanTripName', () => {
  it.each([
    ['Harshil 2N3D acmetours.pdf compressed', 'Harshil 2N3D'], ['Harshil 2N3D.pdf', 'Harshil 2N3D'],
    ['Harshil.pdf (1)', 'Harshil'], ['3D/2N Chopta Trek', '3D/2N Chopta Trek'], ['a.pdf', 'a'], [null, ''],
  ])('%s -> %s', (name, clean) => expect(cleanTripName(name, 'Acme Tours')).toBe(clean));
});

describe('switching a chat back to AI', () => {
  afterEach(() => vi.restoreAllMocks());

  it('answers at once when the reply is slow, then refreshes the open chat', async () => {
    const push = vi.spyOn(websocketService, 'broadcastToTenant').mockImplementation(() => {});
    let finish;
    const send = () => new Promise((resolve) => { finish = resolve; });
    expect(await whatsappWebService.startAiCatchUp('t-1', 'c-1', { waitMs: 10, send })).toEqual({ sent: false, reason: 'in_progress' });
    expect(push).not.toHaveBeenCalled();
    finish({ sent: true });
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith('t-1', { type: 'WHATSAPP_MESSAGE_RECEIVED', chatId: 'c-1' }));
  });

  it('never fails the switch when the reply does', async () => {
    expect(await whatsappWebService.startAiCatchUp('t-1', 'c-1', { send: async () => { throw new Error('x'); } })).toEqual({ sent: false, reason: 'error' });
  });
});

describe('sendAiItinerary', () => {
  const { sendAiItinerary } = appRequire('../services/whatsappSendService');
  const job = { chat: { id: 'c-1' }, quotationId: 'q-1' };

  it('sends only the PDF when that works', async () => {
    const send = vi.fn();
    expect(await sendAiItinerary('t-1', job, { sendPdf: async () => ({ ok: true }), send })).toEqual({ ok: true });
    expect(send).not.toHaveBeenCalled();
  });

  it('sends the link when the PDF could not be sent, but never for a trip that does not exist', async () => {
    const { tenantId } = await helpers.createTenant();
    const { rows } = await db.query(
      `INSERT INTO quotations (tenant_id, quotation_id, customer_name, email, phone, trip_name) VALUES ($1, 'Q-LINK', 'TBD', '', '', 'Goa') RETURNING id`,
      [tenantId]
    );
    const send = vi.fn().mockResolvedValue({});
    const sendPdf = async () => { throw new Error('x'); };
    await sendAiItinerary(tenantId, { ...job, quotationId: rows[0].id }, { sendPdf, send });
    expect(send.mock.calls[0][1].messageText).toMatch(new RegExp(`/quote-preview/${rows[0].id}$`));
    expect(await sendAiItinerary(tenantId, job, { sendPdf, send })).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
