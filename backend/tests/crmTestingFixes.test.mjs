import { describe, it, expect, beforeEach } from 'vitest';
import { appRequire, helpers, db } from './app.mjs';

const request = appRequire('supertest');
const express = appRequire('express');
const leadService = appRequire('../services/leadService');
const paymentService = appRequire('../services/paymentService');
const { createTenant, createUser, authHeaderFor, resetTenantData } = helpers;

// server.js starts listening as soon as it is loaded, so mount the routes alone.
const app = express();
app.use(express.json());
app.use('/api/leads', appRequire('../routes/leadRoutes'));
app.use('/api/bookings', appRequire('../routes/bookingRoutes'));
app.use('/api/batches', appRequire('../routes/batchRoutes'));
app.use('/api/follow-ups', appRequire('../routes/followUpRoutes'));
app.use((err, _req, res, _next) => res.status(err.status || 500).json({ message: err.message }));

const authFor = (tenantId, user) => ({
  Authorization: authHeaderFor({ tenantId, userId: user.id, role: user.role }),
});

// Fixes for the bugs found in the December 2026 CRM test round.
describe('CRM testing fixes', () => {
  let tenant;
  let admin;
  let auth;

  const addLeads = (count, { stage = 'New', assignedTo = '', prefix = 'L', tenantId = tenant.tenantId, next = null } = {}) =>
    db.query(
      `INSERT INTO leads (tenant_id, lead_id, customer_name, phone, stage, assigned_to, next_follow_up_date, created_at, updated_at)
       SELECT $1, $2 || g, $2 || ' customer ' || g, '98' || lpad(g::text, 8, '0'), $3, $4, $5::timestamptz,
              now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval
       FROM generate_series(1, $6::int) g`,
      [tenantId, prefix, stage, assignedTo, next, count]
    );

  const get = (path, headers = auth) => request(app).get(path).set(headers);

  beforeEach(async () => {
    await resetTenantData();
    tenant = await createTenant();
    admin = await createUser(tenant.tenantId, { role: 'ADMIN', name: 'Owner' });
    auth = authFor(tenant.tenantId, admin);
  });

  describe('Follow-ups queue', () => {
    it('returns every open lead, oldest first, not just the newest 100', async () => {
      await addLeads(250);
      await addLeads(3, { stage: 'Won', prefix: 'W' });
      await addLeads(3, { stage: 'Lost', prefix: 'X' });
      await addLeads(2, { prefix: 'F', next: new Date(Date.now() + 5 * 86400000).toISOString() });

      const res = await get('/api/follow-ups/unscheduled');
      expect(res.status).toBe(200);
      expect(res.body.leads).toHaveLength(250);
      expect(res.body.leads[0].leadId).toBe('L250');
      expect(res.body.truncated).toBe(false);
      expect(res.body.leads[0]).toMatchObject({ customerName: 'L customer 250', stage: 'New' });
    });

    it('applies filters and keeps agencies apart', async () => {
      await addLeads(3, { assignedTo: 'Payal' });
      await addLeads(2, { prefix: 'M', assignedTo: 'Mohit' });
      const other = await createTenant();
      await addLeads(4, { prefix: 'Z', tenantId: other.tenantId });

      const all = await get('/api/follow-ups/unscheduled');
      expect(all.body.leads).toHaveLength(5);
      const payal = await get('/api/follow-ups/unscheduled?assignedTo=Payal');
      expect(payal.body.leads).toHaveLength(3);
    });

    it('gives a member only their own leads, and nothing from a module they cannot read', async () => {
      await addLeads(3, { assignedTo: 'Payal' });
      await addLeads(2, { prefix: 'M', assignedTo: 'Mohit' });
      const member = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name: 'Payal' });
      const setPermissions = (p) => db.query('UPDATE users SET permissions = $1 WHERE id = $2', [JSON.stringify(p), member.id]);

      await setPermissions({ followUps: { read: true }, leads: { read: true } });
      const own = await get('/api/follow-ups/unscheduled?assignedTo=Mohit', authFor(tenant.tenantId, member));
      expect(own.status).toBe(200);
      expect(own.body.leads.map((l) => l.assignedTo)).toEqual(['Payal', 'Payal', 'Payal']);

      await setPermissions({ followUps: { read: true }, leads: { read: false }, bookings: { read: false } });
      const none = await get('/api/follow-ups/unscheduled', authFor(tenant.tenantId, member));
      expect(none.body.leads).toEqual([]);
      expect(none.body.bookings).toEqual([]);
    });
  });

  describe('Pipeline', () => {
    it('sends the newest cards of each stage with the true counts', async () => {
      await addLeads(70);
      await addLeads(5, { stage: 'Qualified', prefix: 'Q' });

      const first = await get('/api/leads/pipeline');
      expect(first.body.counts).toEqual({ New: 70, Qualified: 5 });
      expect(first.body.leads.filter((l) => l.stage === 'New')).toHaveLength(50);
      expect(first.body.leads.filter((l) => l.stage === 'Qualified')).toHaveLength(5);

      const more = await get('/api/leads/pipeline?stage=New&limit=100');
      expect(more.body.leads).toHaveLength(70);
      expect(more.body.counts).toEqual({ New: 70 });

      const found = await get('/api/leads/pipeline?search=L69');
      expect(found.body.leads.map((l) => l.leadId)).toEqual(['L69']);
    });

    it('never shows a member someone else\'s leads', async () => {
      await addLeads(2, { assignedTo: 'Payal' });
      await addLeads(2, { prefix: 'M', assignedTo: 'Mohit' });
      const member = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name: 'Payal' });
      await db.query('UPDATE users SET permissions = $1 WHERE id = $2', [JSON.stringify({ leads: { read: true } }), member.id]);

      const res = await get('/api/leads/pipeline?assignedTo=Mohit', authFor(tenant.tenantId, member));
      expect(res.status).toBe(200);
      expect(new Set(res.body.leads.map((l) => l.assignedTo))).toEqual(new Set(['Payal']));
      expect(res.body.counts).toEqual({ New: 2 });
    });
  });

  it('Lead Pool: the count is exact while the list stops at the newest 200', async () => {
    await addLeads(230);
    await addLeads(4, { prefix: 'A', assignedTo: 'Payal' });

    const count = await get('/api/leads/pool/count');
    expect(count.body).toEqual({ totalCount: 230, unassignedCount: 230, transferCount: 0 });

    const pool = await get('/api/leads/pool');
    expect(pool.body.leads).toHaveLength(200);
    expect(pool.body.leads[0].leadId).toBe('L1');
    expect(pool.body.totalCount).toBe(230);
  });

  describe('Lead Pool pages', () => {
    const memberAuth = async (name) => {
      const member = await createUser(tenant.tenantId, { role: 'TEAM_MEMBER', name });
      return authFor(tenant.tenantId, member);
    };
    const walk = async (headers, onPage = async () => {}) => {
      const ids = [];
      let res = await get('/api/leads/pool', headers);
      for (;;) {
        ids.push(...res.body.leads.map((l) => l.leadId));
        if (!res.body.hasMore) return ids;
        await onPage(res.body.leads);
        res = await get(`/api/leads/pool?before=${ids.at(-1)}`, headers);
      }
    };

    it('lets a team member reach every unassigned lead', async () => {
      await addLeads(450);
      await addLeads(5, { prefix: 'A', assignedTo: 'Mohit' });
      const ids = await walk(await memberAuth('Payal'));
      expect(ids).toEqual(Array.from({ length: 450 }, (_, i) => `L${i + 1}`));
    });

    it('skips nothing when leads are claimed between pages, even the last one shown', async () => {
      await addLeads(450);
      const headers = await memberAuth('Payal');
      let claimed = false;
      const ids = await walk(headers, async (leads) => {
        if (claimed) return;
        claimed = true;
        for (const id of [leads[0].leadId, leads.at(-1).leadId]) {
          expect((await request(app).post(`/api/leads/${id}/claim`).set(headers)).status).toBe(200);
        }
      });
      expect(ids).toHaveLength(450);
      expect(new Set(ids).size).toBe(450);
    });

    it('handles imported leads that all share one creation time', async () => {
      await addLeads(450);
      await db.query(`UPDATE leads SET created_at = '2026-12-01T10:00:00Z' WHERE tenant_id = $1`, [tenant.tenantId]);
      expect(new Set(await walk(auth)).size).toBe(450);
    });

    it('refreshes a scrolled list in one request, within a limit, and stays inside the agency', async () => {
      await addLeads(1100);
      const res = await get('/api/leads/pool?limit=400');
      expect(res.body.leads).toHaveLength(400);
      expect(res.body.hasMore).toBe(true);
      expect((await get('/api/leads/pool?limit=99999')).body.leads).toHaveLength(1000);

      const other = await createTenant();
      await addLeads(3, { prefix: 'Z', tenantId: other.tenantId });
      expect((await get('/api/leads/pool?before=Z1')).body).toEqual({ leads: [], hasMore: false });
    });
  });

  describe('Validation', () => {
    it('refuses a phone with no real digits on leads and bookings', async () => {
      for (const phone of ['-------', '       ', '+()- 123']) {
        const lead = await request(app).post('/api/leads').set(auth).send({ customerName: 'A', phone });
        expect(lead.status).toBe(400);
        const booking = await request(app).post('/api/bookings').set(auth)
          .send({ customerName: 'A', phone, trip: 'Goa', departure: '2027-01-10', members: 1, pricePerPerson: 100 });
        expect(booking.status).toBe(400);
      }
      const ok = await request(app).post('/api/leads').set(auth).send({ customerName: 'A', phone: '+91 98765-43210' });
      expect(ok.status).toBeLessThan(300);
    });

    it('checks a lead edit, but only the fields that change', async () => {
      await addLeads(1);
      const put = (body) => request(app).put('/api/leads/L1').set(auth).send(body);

      expect((await put({ phone: '-------' })).status).toBe(400);
      expect((await put({ stage: 'Banana' })).status).toBe(400);
      expect((await put({ travelers: -5 })).status).toBe(400);
      expect((await put({ travelers: 2.5 })).status).toBe(400);
      expect((await request(app).patch('/api/leads/L1/stage').set(auth).send({ stage: 'Banana' })).status).toBe(400);
      expect((await put({ stage: 'Qualified', travelers: 4 })).status).toBe(200);

      // An old lead with an odd stored phone can still be edited elsewhere.
      await db.query(`UPDATE leads SET phone = 'ig-user' WHERE lead_id = 'L1'`);
      const res = await put({ phone: 'ig-user', interest: 'Goa' });
      expect(res.status).toBe(200);
      expect(res.body.lead.interest).toBe('Goa');
    });

    it('does not apply those checks to the app\'s own updates', async () => {
      await addLeads(1);
      const lead = await leadService.updateLead(tenant.tenantId, 'L1', { phone: '12345' }, 'System');
      expect(lead.leadId).toBe('L1');
    });

    it('refuses a booking for nobody, whatever its status', async () => {
      const post = (extra) => request(app).post('/api/bookings').set(auth)
        .send({ customerName: 'A', phone: '9876501234', travelStatus: 'Confirming', ...extra });
      for (const members of [0, '0', -2, 1.5, 'abc']) {
        const res = await post({ members });
        expect(res.status, String(members)).toBe(400);
      }
      const omitted = await post({});
      expect(omitted.status).toBeLessThan(300);
      expect(Number(omitted.body.booking.members)).toBe(1);

      const put = (body) => request(app).put(`/api/bookings/${omitted.body.booking.bookingId}`).set(auth).send(body);
      expect((await put({ members: 0 })).status).toBe(400);
      expect((await put({ notes: 'call back' })).status).toBe(200);
      expect((await put({ members: 3 })).status).toBe(200);
    });

    it('refuses a Group Tour price that is negative or not a number', async () => {
      const post = (pricePerPerson) => request(app).post('/api/batches').set(auth)
        .send({ name: 'Goa', tripName: 'Goa Beach Tour', departureDate: '2027-01-10', totalCapacity: 10, pricePerPerson });
      for (const bad of [-500, 'abc']) {
        const res = await post(bad);
        expect(res.status).toBe(400);
        expect(JSON.stringify(res.body)).toContain('Price per person');
      }
      expect((await post(1500)).status).toBeLessThan(300);
    });
  });

  it('shows a customer-friendly message when the payment keys are refused', () => {
    const shaped = paymentService.describeOrderCreationError({ statusCode: 401, error: { description: 'Authentication failed' } });
    expect(shaped).toMatchObject({ status: 502, code: 'RAZORPAY_AUTH_FAILED' });
    expect(shaped.message).not.toMatch(/key|secret|dashboard|razorpay/i);
  });
});
