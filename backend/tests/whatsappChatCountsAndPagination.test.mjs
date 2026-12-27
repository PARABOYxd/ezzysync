import { describe, it, expect, beforeEach } from 'vitest';
import { db, appRequire, helpers } from './app.mjs';

const { query } = db;
const repo = appRequire('../repositories/whatsappWebRepository');
const controller = appRequire('../controllers/whatsappWebController');
const countsCache = appRequire('../services/whatsappChatCountsCache');
const { createTenant, resetTenantData } = helpers;

function istDateOffsetIso(days) {
  const ist = new Date(Date.now() + 330 * 60 * 1000 + days * 86400 * 1000);
  return ist.toISOString().slice(0, 10);
}

async function callListChatsController({ user, queryParams = {} }) {
  const req = { user, query: queryParams };
  let payload = null;
  const res = {
    json(data) {
      payload = data;
      return data;
    },
  };
  await controller.listChats(req, res, (err) => {
    if (err) throw err;
  });
  return payload;
}

describe('WhatsApp inbox total counts & >200 pagination', () => {
  let tenant;
  let adminUser;

  beforeEach(async () => {
    await resetTenantData();
    countsCache.invalidateTenantChatCounts();
    tenant = await createTenant();
    adminUser = {
      tenantId: tenant.tenantId,
      role: 'ADMIN',
      name: 'Rishab',
      email: 'rishab@example.com',
      permissions: {},
    };
  });

  it('returns full-DB total counts on page 1, paginates cleanly past 200, filters deep items, and updates counts on new chat/read', async () => {
    const TOTAL = 215;
    const todayIst = istDateOffsetIso(0);
    const soonIst = istDateOffsetIso(3);
    const pastIst = istDateOffsetIso(-2);

    // Seed 215 chats ordered newest-first (i=0 newest ... i=214 oldest).
    // Place special flagged chats deep (>205) to prove server filtering & counts reach past 200.
    const phones = [];
    const leadIds = [];
    for (let i = 0; i < TOTAL; i++) {
      phones.push(`9199000${String(1000 + i).padStart(4, '0')}`);
    }

    // Create leads for specific slots so stage/priority/trip/date/owner/follow-up are exercised.
    for (let i = 0; i < TOTAL; i++) {
      const phone = phones[i];
      const leadCode = `LEAD-TEST-${i}`;
      let stage = 'New';
      let interest = 'Spiti Valley';
      let dep = istDateOffsetIso(20); // far future open stage
      let assigned = i % 2 === 0 ? 'Rishab' : '';
      let priority = 'Warm';

      if (i === 205) {
        priority = 'Hot';
        interest = '';
        dep = '';
      } else if (i === 206) {
        dep = soonIst;
      } else if (i === 207) {
        dep = pastIst;
      } else if (i === 208) {
        stage = 'Won';
        interest = '';
        dep = '';
      }

      const { rows } = await query(
        `INSERT INTO leads (tenant_id, lead_id, customer_name, phone, assigned_to, source, interest, departure_date, stage, priority)
         VALUES ($1, $2, $3, $4, $5, 'WhatsApp Inbound', $6, $7, $8, $9)
         RETURNING id`,
        [tenant.tenantId, leadCode, `Guest ${i}`, phone, assigned, interest, dep, stage, priority]
      );
      leadIds.push(rows[0].id);
    }

    // Bulk insert 215 chats + 215 latest messages
    for (let i = 0; i < TOTAL; i++) {
      const unread = i < 10 || i === 210 ? 2 : 0;
      const needsHuman = i === 211;
      const ts = new Date(Date.now() - i * 60000).toISOString();
      const { rows: cRows } = await query(
        `INSERT INTO whatsapp_chats (tenant_id, phone, jid, customer_name, lead_id, last_message, last_message_timestamp, unread_count, needs_human)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [tenant.tenantId, phones[i], `${phones[i]}@s.whatsapp.net`, `Guest ${i}`, leadIds[i], `Msg ${i}`, ts, unread, needsHuman]
      );
      const chatId = cRows[0].id;
      const direction = i === 212 || i < 5 ? 'inbound' : 'outbound';
      await query(
        `INSERT INTO whatsapp_messages (tenant_id, chat_id, message_id, direction, sender, message_text, status, message_timestamp)
         VALUES ($1, $2, $3, $4, $5, $6, 'delivered', $7)`,
        [tenant.tenantId, chatId, `m_${i}`, direction, direction === 'inbound' ? 'customer' : 'agent', `Msg ${i}`, ts]
      );

      if (i === 209) {
        await query(
          `INSERT INTO follow_up_logs (tenant_id, lead_id, chat_id, note, activity_type, next_follow_up_date, status)
           VALUES ($1, $2, $3, 'Call back today', 'call', $4, 'pending')`,
          [tenant.tenantId, leadIds[i], chatId, `${todayIst}T09:00:00+05:30`]
        );
      }
    }

    // 1. Page 1 (limit=100, offset=0) still sees full DB counts across all 215 chats
    const page1 = await callListChatsController({
      user: adminUser,
      queryParams: { limit: '100', offset: '0' },
    });
    expect(page1.chats).toHaveLength(100);
    expect(page1.hasMore).toBe(true);
    expect(page1.counts).toEqual({
      all: 215,
      waiting: 6, // i=0..4 + 212
      unread: 12, // 10 (0..9) + i=210 (unread=2) + i=211 (needs_human)
      needs_human: 1, // i=211
      due: 1, // i=209
      hot: 1, // i=205
      mine: 108, // even indices 0,2,...,214 => 108
      unassigned: 107, // odd indices 1,3,...,213 => 107
      noTrip: 1, // i=205 (i=208 is Won so excluded!)
      noDate: 1, // i=205 (i=208 is Won so excluded!)
      soon: 1, // i=206
      past: 1, // i=207
    });

    // 2. Paginate past 200 (offset=100, offset=200) cleanly without cap and without counts overhead when omitted
    const page2 = await callListChatsController({
      user: adminUser,
      queryParams: { limit: '100', offset: '100', includeCounts: 'false' },
    });
    expect(page2.chats).toHaveLength(100);
    expect(page2.hasMore).toBe(true);
    expect(page2.counts).toBeUndefined();

    const page3 = await callListChatsController({
      user: adminUser,
      queryParams: { limit: '100', offset: '200', includeCounts: 'false' },
    });
    expect(page3.chats).toHaveLength(15);
    expect(page3.hasMore).toBe(false);

    const allIds = new Set([...page1.chats, ...page2.chats, ...page3.chats].map((c) => c.id));
    expect(allIds.size).toBe(215);

    // 3. Server-side filter reaches chats positioned past #200
    const unreadRes = await callListChatsController({
      user: adminUser,
      queryParams: { filter: 'unread', limit: '100', offset: '0' },
    });
    expect(unreadRes.chats).toHaveLength(12);
    expect(unreadRes.chats.some((c) => c.customer_name === 'Guest 210')).toBe(true);
    expect(unreadRes.chats.some((c) => c.customer_name === 'Guest 211')).toBe(true);

    const soonRes = await callListChatsController({
      user: adminUser,
      queryParams: { focusSoon: 'true', limit: '100', offset: '0' },
    });
    expect(soonRes.chats.map((c) => c.customer_name)).toEqual(['Guest 206']);

    const noDateRes = await callListChatsController({
      user: adminUser,
      queryParams: { focusNoDate: 'true', limit: '100', offset: '0' },
    });
    expect(noDateRes.chats.map((c) => c.customer_name)).toEqual(['Guest 205']);

    // 4. Cache invalidates immediately when a brand-new chat arrives or a chat is marked read
    const newChat = await repo.createChat(tenant.tenantId, {
      phone: '919999900000',
      jid: '919999900000@s.whatsapp.net',
      customerName: 'Brand New Arrival',
      leadId: null,
      lastMessage: 'Need package details',
      aiEnabled: false,
      openedByUs: false,
    });
    const afterNew = await callListChatsController({
      user: adminUser,
      queryParams: { limit: '100', offset: '0' },
    });
    expect(afterNew.counts.all).toBe(216);
    expect(afterNew.counts.unread).toBe(13);

    await repo.clearUnread(tenant.tenantId, newChat.id);
    const afterRead = await callListChatsController({
      user: adminUser,
      queryParams: { limit: '100', offset: '0' },
    });
    expect(afterRead.counts.all).toBe(216);
    expect(afterRead.counts.unread).toBe(12);
  });
});
