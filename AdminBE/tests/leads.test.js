/**
 * The leads inbox, end to end: real Postgres (a throwaway local database), a
 * fake WhatsApp and a fake Gemini. Nothing here can send a real message.
 * Run: npm test   (needs Postgres on this computer; TEST_PG_URL to change it)
 */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Client } = require('pg');

const ADMIN_URL = process.env.TEST_PG_URL || 'postgresql://postgres:root@localhost:5432/postgres';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(ADMIN_URL).hostname), 'Tests only run on a local database');
const DB_NAME = `ezzysync_admin_leads_test_${process.pid}`;
Object.assign(process.env, {
  DATABASE_URL: Object.assign(new URL(ADMIN_URL), { pathname: `/${DB_NAME}` }).toString(), PGSSL: 'false',
  JWT_SECRET: 'test-jwt-secret-value', GEMINI_API_KEY: 'gemini-secret-key-123', GEMINI_MODEL: '', GMAIL_USER: '', GMAIL_APP_PASSWORD: '', RESEND_API_KEY: '', EMAIL_FROM: '', LEADS_DRAFT_DELAY_MS: '30', LEADS_SEND_GAP_MS: '1',
});

const express = require('express');
const jwt = require('jsonwebtoken');
const { pool, query, initDb } = require('../db');
const { initLeadsSchema } = require('../leads/schema');
const whatsapp = require('../leads/whatsapp');
const repository = require('../leads/repository');
const service = require('../leads/service');
const mailbox = require('../leads/mailbox');
const { readMail, withoutQuotes } = require('../leads/mailFilter');
const { findProblem } = require('../leads/ai');
const knowledge = require('../leads/knowledge');
const { normalizePhone, phoneKey } = require('../leads/phone');

const ADMIN = '33333333-3333-4333-8333-333333333333';
const NORMAL = '44444444-4444-4444-8444-444444444444';
const realFetch = globalThis.fetch;
let server;
let base;
let sock;
let sockets = 0;
let sent = [];
let sendResult = async () => {};
let notOnWhatsapp = new Set();
let gemini; // (body, url) => reply object, or { status }
let geminiCalls = [];

// ---- a fake Gmail
const ME = 'sales@test.local';
let inbox = []; // { uid, raw, labels }
let mailsSent = [];
let resendCalls = [];
let mailResult = async () => {};
let sorter = () => ({ is_lead: true, reason: 'Asks for the price' });
let downloads = 0;
class FakeGmail extends EventEmitter {
  constructor() { super(); this.usable = true; this.mailbox = { uidValidity: 7n, uidNext: 1 }; }
  async connect() { if (process.env.GMAIL_APP_PASSWORD === 'wrong') throw Object.assign(new Error('no'), { authenticationFailed: true }); }
  async list() { return [{ path: 'INBOX' }, { path: '[Gmail]/All Mail', specialUse: '\\All' }]; }
  async mailboxOpen(path, options) { assert.equal(path, '[Gmail]/All Mail'); assert.equal(options.readOnly, true); }
  async noop() {}
  close() { this.usable = false; }
  async search(q) {
    if (q.header) return inbox.filter((m) => m.raw.includes(`In-Reply-To: ${q.header['In-Reply-To']}`) && m.raw.startsWith(`From: ${q.from}`)).map((m) => m.uid);
    if (q.uid) { const from = Number(q.uid.split(':')[0]); const hit = inbox.filter((m) => m.uid >= from).map((m) => m.uid); return hit.length ? hit : inbox.slice(-1).map((m) => m.uid); }
    return inbox.map((m) => m.uid);
  }
  async* fetch(uids) { for (const m of [...inbox].reverse()) if (uids.includes(m.uid)) yield { uid: m.uid, internalDate: m.at, labels: new Set(m.labels), headers: Buffer.from(`${m.raw.split('\r\n\r\n')[0]}\r\n\r\n`) }; }
  async fetchOne(uid) { downloads += 1; const m = inbox.find((x) => String(x.uid) === uid); return m && { source: Buffer.from(m.raw), internalDate: m.at }; }
}
let uid = 0;
function mail(from, subject, text, { headers = {}, to = ME, labels = ['\\Inbox'], id } = {}) {
  uid += 1;
  const all = { From: from, To: to, Subject: subject, Date: new Date().toUTCString(), 'Message-ID': id || `<m${uid}@mail.gmail.com>`, ...headers };
  inbox.push({ uid, labels, at: new Date(), raw: `${Object.entries(all).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${text}` });
  return all['Message-ID'];
}
const useGmail = () => {
  Object.assign(process.env, { GMAIL_USER: ME, GMAIL_APP_PASSWORD: 'app pass word' });
  mailbox.setGmail({ makeClient: () => new FakeGmail(), makeTransport: (auth) => ({ sendMail: async (m) => { assert.equal(auth.pass, 'apppassword'); await mailResult(m); mailsSent.push(m); } }) });
};
const leadOf = (email) => repository.findLeadByEmail(email);
const waitMail = (email, check = () => true) => until(async () => { const l = await leadOf(email); return l && check(l) ? l : null; }, `email lead ${email}`);

const answer = (reply, more = {}) => ({ reply, needs_human: false, reason: '', wants_demo: false, ...more });
const tokenFor = (userId) => jwt.sign({ userId, isSuperAdmin: true }, process.env.JWT_SECRET);
async function call(method, path, body, token = tokenFor(ADMIN)) {
  const res = await realFetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  assert.ok(!text.includes(process.env.GEMINI_API_KEY), `key leaked by ${path}`);
  return { status: res.status, body: JSON.parse(text) };
}
const get = (path) => call('GET', path);
async function until(check, what) {
  for (let i = 0; i < 200; i += 1) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => { setTimeout(r, 10); });
  }
  throw new Error(`Never happened: ${what}`);
}
const settle = () => new Promise((r) => { setTimeout(r, 120); });

async function fakeBaileys() {
  const real = await import('@whiskeysockets/baileys');
  return {
    ...real,
    fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1], isLatest: true }),
    makeWASocket: (options) => {
      sockets += 1;
      const ev = new EventEmitter();
      sock = {
        options, ev, user: undefined, ended: false, loggedOut: false,
        end() { this.ended = true; },
        async logout() { this.loggedOut = true; },
        onWhatsApp: async (number) => [{ jid: `${number}@s.whatsapp.net`, exists: !notOnWhatsapp.has(number) }],
        sendMessage: async (jid, content, { messageId }) => { sent.push({ jid, text: content.text, messageId }); await sendResult(); },
        signalRepository: { lidMapping: { getPNForLID: async (lid) => (lid === '777@lid' ? '919800000777@s.whatsapp.net' : null) } },
      };
      return sock;
    },
  };
}
const open = async (phone = '918888888888') => {
  sock.user = { id: `${phone}:4@s.whatsapp.net` };
  sock.options.auth.creds.me = { id: sock.user.id };
  sock.ev.emit('creds.update', {});
  sock.ev.emit('connection.update', { connection: 'open' });
  await until(() => whatsapp.getState().status === 'connected', 'connected');
};
const closeWith = (statusCode) => sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode } } } });
let messageNo = 0;
function incoming(phone, text, { fromMe = false, id, jid, key = {}, message, at = Date.now(), pushName = 'Asha' } = {}) {
  messageNo += 1;
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [{
    key: { remoteJid: jid || `${phone}@s.whatsapp.net`, id: id || `IN${messageNo}`, fromMe, ...key },
    message: message || { conversation: text }, messageTimestamp: Math.floor(at / 1000), pushName,
  }] });
}
const leadBy = async (phone) => (await query('SELECT * FROM admin_leads WHERE phone_key = $1', [phoneKey(phone)])).rows[0];
const waitLead = (phone, check = () => true) => until(async () => { const l = await leadBy(phone); return l && check(l) ? l : null; }, `lead ${phone}`);
const addRequest = async (fields) => {
  const r = { name: 'Ravi', agency_name: 'Ravi Tours', email: 'ravi@test.local', phone: '9811111111', status: 'pending', ...fields };
  return (await query(`INSERT INTO walkthrough_requests (name, agency_name, email, phone, status, city) VALUES ($1,$2,$3,$4,$5,'Pune') RETURNING id`,
    [r.name, r.agency_name, r.email, r.phone, r.status])).rows[0].id;
};
const connect = async () => {
  await call('POST', '/whatsapp/connect');
  await until(() => sock && !sock.ended, 'socket');
  await open();
};

before(async () => {
  const admin = new Client(ADMIN_URL);
  await admin.connect();
  await admin.query(`CREATE DATABASE ${DB_NAME}`);
  await admin.end();
  await query(`
    CREATE TABLE tenants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, phone text, name text, company_name text, plan_id text, created_at timestamptz DEFAULT now());
    CREATE TABLE users (id uuid PRIMARY KEY, email text, name text);
    CREATE TABLE whatsapp_sessions (tenant_id uuid, status text, phone_number text);
  `);
  await initDb();
  await initLeadsSchema();
  await initLeadsSchema(); // every server start runs it again
  await query(`INSERT INTO users (id, email, name, is_super_admin) VALUES ('${ADMIN}', 'boss@test.local', 'Boss', true), ('${NORMAL}', 'agent@test.local', 'Agent', false)`);
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://api.resend.com/')) {
      resendCalls.push(JSON.parse(options.body));
      return new Response('{}');
    }
    assert.ok(String(url).startsWith('https://generativelanguage.googleapis.com/'), `unexpected request to ${url}`);
    assert.ok(!String(url).includes(process.env.GEMINI_API_KEY));
    const body = JSON.parse(options.body);
    geminiCalls.push({ url: String(url), body, prompt: body.contents[0].parts[0].text });
    const sorting = body.systemInstruction.parts[0].text.startsWith('You sort the inbox');
    const out = await (sorting ? sorter(body.contents[0].parts[0].text) : gemini(body, String(url)));
    if (out.status) return new Response('{}', { status: out.status });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
  };
  whatsapp.setLoader(fakeBaileys);
  const app = express();
  app.use(express.json());
  app.use('/api/leads', require('../leads/routes'));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api/leads`;
});

after(async () => {
  globalThis.fetch = realFetch;
  await whatsapp.shutdown();
  server?.closeAllConnections();
  server?.close();
  await pool.end();
  const admin = new Client(ADMIN_URL);
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  await admin.end();
});

beforeEach(async () => {
  await settle(); // work of the test before
  await whatsapp.disconnect();
  await query('TRUNCATE admin_leads, admin_lead_requests, admin_lead_messages, walkthrough_requests, tenants, whatsapp_sessions CASCADE');
  await query('TRUNCATE admin_email_skipped');
  await query(`UPDATE admin_email_state SET account = '', last_uid = 0`);
  await repository.setSettings({ autoDraft: true, skipSavedContacts: true, autoWhatsapp: false, autoEmail: false, autoForm: false });
  Object.assign(process.env, { GMAIL_USER: '', GMAIL_APP_PASSWORD: '', RESEND_API_KEY: '', EMAIL_FROM: '' });
  inbox = [];
  mailsSent = [];
  mailResult = async () => {};
  resendCalls = [];
  sent = [];
  geminiCalls = [];
  sendResult = async () => {};
  notOnWhatsapp = new Set();
  gemini = () => answer('Hello! How can we help?');
});

test('only a super admin gets in', async () => {
  for (const [method, path] of [['GET', '/'], ['GET', '/whatsapp'], ['POST', '/whatsapp/connect'], ['POST', `/${ADMIN}/send`]]) {
    assert.equal((await call(method, path, undefined, null)).status, 401);
    assert.ok([401, 403].includes((await call(method, path, undefined, tokenFor(NORMAL))).status));
  }
});

test('phone numbers', () => {
  assert.equal(normalizePhone('98765 43210'), '919876543210');
  assert.equal(normalizePhone('+91-98765-43210'), '919876543210');
  assert.equal(normalizePhone('09876543210'), '919876543210');
  assert.equal(normalizePhone('0044 7911 123456'), '447911123456');
  assert.equal(normalizePhone('12345'), '');
  assert.equal(phoneKey('+91 98765 43210'), '9876543210');
});

test('the AI facts match the prices the CRM charges', () => {
  const catalog = require('../../backend/config/planCatalog');
  for (const plan of knowledge.PLANS) {
    const id = plan.name.toUpperCase();
    assert.equal(catalog.getPlanPricePaise(id, 'month'), plan.month * 100);
    assert.equal(catalog.getPlanPricePaise(id, 'year'), plan.year * 100);
  }
  assert.deepEqual(catalog.AI_WALLET_PACKS.map((p) => [p.credits, p.priceInPaise / 100]), knowledge.CREDIT_PACKS);
  assert.equal(catalog.withGst(199900).total, 235882);
  assert.ok(knowledge.isOurPrice(2358.82, ''));
  assert.equal(catalog.GRACE_DAYS, knowledge.GRACE_DAYS);
});

test('a reply with a wrong price, discount or link is caught', () => {
  for (const ok of ['Starter is ₹1,999 a month plus 18% GST.', 'With GST it is Rs. 5,308.82', 'See https://ezzysync.com.', 'See www.ezzysync.com/pricing', '14 days free, 300 credits', 'Extra logins are ₹499 per user', '2,200 AI Credits cost ₹999']) assert.equal(findProblem(ok), '', ok);
  for (const bad of ['Only ₹999 for you', 'Rs 1500 a month', 'just 1500/- a month', '1,500 rupees', 'I can give 20% off', 'ten: 10 percent', 'https://ezzysync.com.evil.in/x', 'http://bit.ly/abc']) assert.notEqual(findProblem(bad), '', bad);
});

test('walkthrough forms become leads once, and follow their approval', async () => {
  const id = await addRequest({});
  await addRequest({ name: 'Ravi K', phone: '+91 98111 11111' }); // same person again
  await addRequest({ name: 'Old', phone: '9822222222', email: 'old@test.local', status: 'approved' });
  await addRequest({ name: 'No', phone: '9833333333', email: 'no@test.local', status: 'rejected' });
  await Promise.all([repository.syncRequests(), repository.syncRequests()]);
  const { rows } = await query('SELECT name, status, source FROM admin_leads ORDER BY phone');
  assert.deepEqual(rows.map((r) => [r.name, r.status, r.source]), [['Ravi K', 'new', 'walkthrough'], ['Old', 'customer', 'walkthrough'], ['No', 'closed', 'walkthrough']]);

  await query(`UPDATE walkthrough_requests SET status = 'approved' WHERE id = $1`, [id]);
  await repository.syncRequests();
  assert.equal((await leadBy('9811111111')).status, 'customer');

  await addRequest({ name: 'No', phone: '9833333333', email: 'no@test.local' }); // asks again
  await repository.syncRequests();
  assert.equal((await leadBy('9833333333')).status, 'new');
});

test('list: filters, search and pages', async () => {
  await addRequest({ name: '100% Travel', phone: '9811111111' });
  await addRequest({ name: 'Meera', phone: '9822222222', email: 'm@test.local' });
  await repository.syncRequests();
  assert.equal((await get('/?filter=open')).body.leads.length, 2);
  assert.equal((await get('/?search=meera')).body.leads.length, 1);
  assert.equal((await get('/?search=%25')).body.leads.length, 1);
  assert.equal((await get('/?filter=constructor&page=abc')).status, 200);
  const { counts } = (await get('/summary')).body;
  assert.equal(counts.new, 2);
  assert.equal((await get('/not-an-id')).status, 404);
  assert.equal((await get(`/${ADMIN}`)).status, 404);
});

test('linking: QR, connected, keys kept, back online after a restart', async () => {
  await call('POST', '/whatsapp/connect');
  sock.ev.emit('connection.update', { qr: 'some-qr' });
  await until(() => whatsapp.getState().status === 'qr', 'qr');
  assert.match((await get('/whatsapp')).body.qr, /^data:image\/png;base64,/);
  sock.options.auth.keys.set({ session: { a: { x: Buffer.from('hi') } } });
  await open();
  const { body } = await get('/whatsapp');
  assert.equal(body.status, 'connected');
  assert.equal(body.phone, '918888888888');
  assert.equal(body.qr, null);

  await whatsapp.shutdown();
  assert.equal(sock.loggedOut, false);
  const old = sock;
  await whatsapp.resume();
  assert.notEqual(sock, old);
  assert.equal(sock.options.auth.creds.me.id, '918888888888:4@s.whatsapp.net');
  const keys = await sock.options.auth.keys.get('session', ['a', 'b']);
  assert.deepEqual(Object.keys(keys), ['a']);
  assert.ok(Buffer.from('hi').equals(keys.a.x));
});

test('connection problems: replaced stays off, unlinked forgets, new pairing restarts', async () => {
  await connect();
  let before = sockets;
  closeWith(440);
  await until(() => whatsapp.getState().status === 'off', 'off');
  await settle();
  assert.equal(sockets, before, 'must not fight the other server');
  assert.equal((await repository.getSession()).linked, true);

  await connect();
  await repository.saveContacts([{ phone: '919800000001', name: 'Mum' }]);
  closeWith(401);
  await until(async () => !(await repository.getSession()).linked, 'unlinked');
  assert.equal((await repository.loadAuth()).length, 0);
  assert.equal(await repository.isSavedContact('919800000001'), false);
  assert.match((await get('/whatsapp')).body.error, /unlinked/);

  await call('POST', '/whatsapp/connect');
  before = sockets;
  sock.ev.emit('connection.update', { qr: 'x' });
  await until(() => whatsapp.getState().status === 'qr', 'qr');
  closeWith(408);
  await until(() => /expired/.test(whatsapp.getState().error), 'expired');
  assert.equal(sockets, before);
});

test('a new person writes: lead, one AI draft for several messages, nothing is sent', async () => {
  await connect();
  gemini = () => answer('Starter is ₹1,999 a month plus GST.');
  incoming('919812345678', 'Hi');
  incoming('919812345678', 'What is the price?');
  const lead = await waitLead('9812345678', (l) => l.ai_draft);
  assert.equal(lead.name, 'Asha');
  assert.equal(lead.unread, 2);
  assert.equal(lead.status, 'new');
  assert.equal(geminiCalls.length, 1);
  assert.match(geminiCalls[0].prompt, /LEAD: Hi\nLEAD: What is the price\?/);
  assert.equal(sent.length, 0);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM admin_leads')).rows[0].n, 1);

  await call('POST', `/${lead.id}/read`);
  assert.equal((await leadBy('9812345678')).unread, 0);

  const res = await call('POST', `/${lead.id}/send`, { text: 'Starter is ₹1,999 a month plus GST.' });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, '919812345678@s.whatsapp.net');
  assert.equal(res.body.lead.status, 'talking');
  assert.equal(res.body.lead.aiDraft, '');
  const last = res.body.messages.at(-1);
  assert.deepEqual([last.aiWritten, last.sentFrom, last.status], [true, 'admin', 'sent']);

  // WhatsApp repeats our own message back, then reports it read, then a late "delivered".
  incoming('919812345678', sent[0].text, { fromMe: true, id: sent[0].messageId });
  sock.ev.emit('messages.update', [{ key: { id: sent[0].messageId }, update: { status: 4 } }]);
  await settle();
  sock.ev.emit('messages.update', [{ key: { id: sent[0].messageId }, update: { status: 3 } }]);
  await settle();
  const after = (await get(`/${lead.id}`)).body.messages;
  assert.equal(after.length, 3);
  assert.equal(after.at(-1).status, 'read');
  assert.deepEqual(await sock.options.getMessage({ id: sent[0].messageId }), { conversation: sent[0].text });
});

test('AI gives up safely: wrong price, person needed, limit, no key', async () => {
  await connect();
  gemini = () => answer('Special for you: ₹999 only', { needs_human: false });
  incoming('919812345678', 'Any discount?');
  let lead = await waitLead('9812345678', (l) => l.needs_human);
  assert.equal(lead.ai_draft, '');
  assert.match(lead.ai_note, /price/);

  gemini = () => answer('I will check and get back shortly.', { needs_human: true, reason: 'Asked for a discount' });
  let res = await call('POST', `/${lead.id}/draft`, { instruction: 'be short' });
  assert.equal(res.body.lead.aiDraft, 'I will check and get back shortly.');
  assert.equal(res.body.lead.needsHuman, true);
  assert.match(geminiCalls.at(-1).prompt, /be short/);

  geminiCalls = [];
  gemini = () => ({ status: 429 });
  res = await call('POST', `/${lead.id}/draft`);
  assert.equal(res.status, 503);
  assert.match(res.body.error, /limit/);
  assert.equal(geminiCalls.length, 4);

  gemini = (_, url) => (url.includes('gemini-flash-latest') ? { status: 404 } : answer('Sure!', { wants_demo: true }));
  res = await call('POST', `/${lead.id}/draft`);
  assert.equal(res.body.lead.aiDraft, 'Sure!');
  assert.equal(res.body.lead.status, 'demo');
  // The missing model is not asked again.
  geminiCalls = [];
  await call('POST', `/${lead.id}/draft`);
  assert.equal(geminiCalls.length, 1);
  assert.ok(!geminiCalls[0].url.includes('gemini-flash-latest'));

  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = '';
  try {
    const realCall = await realFetch(`${base}/${lead.id}/draft`, { method: 'POST', headers: { Authorization: `Bearer ${tokenFor(ADMIN)}` } });
    assert.equal(realCall.status, 503);
  } finally {
    process.env.GEMINI_API_KEY = key;
  }
  assert.equal(sent.length, 0);
});

test('a draft written for an older message is thrown away', async () => {
  await connect();
  let release;
  gemini = () => new Promise((r) => { release = () => r(answer('Old answer')); });
  incoming('919812345678', 'First');
  await until(() => release, 'first draft started');
  gemini = () => answer('New answer');
  incoming('919812345678', 'Second');
  await waitLead('9812345678', (l) => l.ai_draft === 'New answer');
  release();
  await settle();
  assert.equal((await leadBy('9812345678')).ai_draft, 'New answer');
});

test('private chats stay out: saved contacts, groups, reactions, own chat, own messages to strangers', async () => {
  await connect();
  sock.ev.emit('contacts.upsert', [{ id: '919800000001@s.whatsapp.net', name: 'Mum' }, { id: '919800000002@s.whatsapp.net', notify: 'Stranger' }]);
  await until(() => repository.isSavedContact('919800000001'), 'contact saved');
  incoming('919800000001', 'Dinner?');
  incoming('', 'Group talk', { jid: '123@g.us' });
  incoming('', 'Story', { jid: 'status@broadcast' });
  incoming('919800000003', '', { message: { reactionMessage: { text: '👍' } } });
  incoming('918888888888', 'Note to self', { fromMe: true });
  incoming('919800000004', 'I write to a friend', { fromMe: true });
  await settle();
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM admin_leads')).rows[0].n, 0);
  assert.equal(geminiCalls.length, 0);

  incoming('919800000002', 'Hello'); // not in the address book
  await waitLead('9800000002');

  // A saved contact who filled the form is a lead all the same.
  await addRequest({ phone: '9800000001' });
  await repository.syncRequests();
  incoming('919800000001', 'About my form');
  await waitLead('9800000001', (l) => l.last_message === 'About my form');

  await settle(); // drafts of the messages above
  await call('PATCH', '/whatsapp/settings', { skipSavedContacts: false, autoDraft: false });
  sock.ev.emit('contacts.upsert', [{ id: '919800000005@s.whatsapp.net', name: 'Uncle' }]);
  await until(() => repository.isSavedContact('919800000005'), 'contact saved');
  geminiCalls = [];
  incoming('919800000005', 'Hi');
  await waitLead('9800000005');
  await settle();
  assert.equal(geminiCalls.length, 0);
  assert.equal((await call('PATCH', '/whatsapp/settings', { autoDraft: 'yes' })).status, 400);
});

test('hidden WhatsApp ids: number looked up, or the chat kept by its id', async () => {
  await connect();
  incoming('', 'via lookup', { jid: '777@lid' });
  await waitLead('9800000777');
  incoming('', 'via key', { jid: '888@lid', key: { remoteJidAlt: '919800000888@s.whatsapp.net' } });
  await waitLead('9800000888');
  incoming('', 'one', { jid: '999@lid' });
  incoming('', 'two', { jid: '999@lid' });
  const lead = await until(async () => (await query(`SELECT * FROM admin_leads WHERE wa_jid = '999@lid' AND unread = 2`)).rows[0], 'lid lead');
  assert.equal(lead.phone, '');
  assert.equal((await call('POST', `/${lead.id}/send`, { text: 'Hello' })).status, 200);
  assert.equal(sent[0].jid, '999@lid');
});

test('files are named, late old messages do not ask for a reply, ignored chats are not stored', async () => {
  await connect();
  incoming('919812345678', '', { message: { imageMessage: { caption: 'our logo' } } });
  let lead = await waitLead('9812345678', (l) => l.ai_draft);
  assert.equal(lead.last_message, '📷 Photo · our logo');
  await call('POST', `/${lead.id}/send`, { text: 'Thanks' });
  geminiCalls = [];
  incoming('919812345678', 'written earlier', { at: Date.now() - 3600000 });
  await until(async () => (await get(`/${lead.id}`)).body.messages.length === 3, 'late message');
  await settle();
  assert.equal(geminiCalls.length, 0);
  assert.equal((await leadBy('9812345678')).last_message, 'Thanks');

  assert.equal((await call('PATCH', `/${lead.id}`, { status: 'ignored' })).status, 200);
  incoming('919812345678', 'private');
  await settle();
  lead = (await get(`/${lead.id}`)).body;
  assert.equal(lead.messages.length, 3);
  assert.equal((await call('POST', `/${lead.lead.id}/send`, { text: 'x' })).status, 400);
});

test('sending: checks, double click, failures', async () => {
  await addRequest({});
  await repository.syncRequests();
  const { id } = await leadBy('9811111111');
  assert.equal((await call('POST', `/${id}/send`, { text: 'Hi' })).status, 409, 'not connected');
  await connect();
  assert.equal((await call('POST', `/${id}/send`, { text: '  ' })).status, 400);
  assert.equal((await call('POST', `/${id}/send`, { text: { a: 1 } })).status, 400);
  assert.equal((await call('POST', `/${id}/send`, { text: 'x'.repeat(4001) })).status, 400);

  notOnWhatsapp.add('919811111111');
  assert.match((await call('POST', `/${id}/send`, { text: 'Hi' })).body.error, /not on WhatsApp/);
  notOnWhatsapp.clear();

  sendResult = async () => { throw new Error('socket closed'); };
  const failed = await call('POST', `/${id}/send`, { text: 'Hi' });
  assert.equal(failed.status, 502);
  assert.ok(!failed.body.error.includes('socket'));
  assert.equal((await get(`/${id}`)).body.messages[0].status, 'failed');

  sendResult = async () => {};
  sent = [];
  const both = await Promise.all([1, 2].map(() => call('POST', `/${id}/send`, { text: 'Hi' })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await call('POST', `/${id}/send`, { text: 'Hi' })).status, 409, 'same text again');
  assert.equal(sent.length, 1);
  // Only we have written: still new until they answer.
  assert.equal((await leadBy('9811111111')).status, 'new');
  incoming('919811111111', 'Yes, tell me');
  await waitLead('9811111111', (l) => l.status === 'talking');
});

test('no more than 20 first messages to strangers a day', async () => {
  await connect();
  for (let i = 0; i < 21; i += 1) await addRequest({ phone: `98111000${String(i).padStart(2, '0')}`, email: `p${i}@test.local` });
  await repository.syncRequests();
  const { rows } = await query('SELECT id FROM admin_leads ORDER BY phone');
  for (const { id } of rows.slice(0, 20)) assert.equal((await call('POST', `/${id}/send`, { text: 'Hello' })).status, 200);
  assert.equal((await call('POST', `/${rows[20].id}/send`, { text: 'Hello' })).status, 429);
  assert.equal((await call('POST', `/${rows[0].id}/send`, { text: 'Following up' })).status, 200);
  assert.equal(sent.length, 21);
});

test('editing a lead, and what the CRM knows about them', async () => {
  await addRequest({});
  await addRequest({ name: 'Zoya', phone: '9822222222', email: 'z@test.local' });
  await repository.syncRequests();
  const { id } = await leadBy('9811111111');
  const res = await call('PATCH', `/${id}`, { notes: ' call Monday ', status: 'demo', city: 'Goa' });
  assert.deepEqual([res.body.lead.notes, res.body.lead.status, res.body.lead.city], ['call Monday', 'demo', 'Goa']);
  assert.equal((await call('PATCH', `/${id}`, { status: 'boss' })).status, 400);
  assert.equal((await call('PATCH', `/${id}`, { notes: 5 })).status, 400);
  assert.match((await call('PATCH', `/${id}`, { phone: '98222 22222' })).body.error, /Zoya/);
  assert.equal((await call('PATCH', `/${id}`, { phone: '12' })).status, 400);
  assert.equal((await call('PATCH', `/${id}`, { phone: '9844444444', id: ADMIN, unread: 9 })).body.lead.phone, '919844444444');

  await query(`INSERT INTO tenants (name, company_name, phone, plan_id) VALUES ('x', 'Ravi Tours CRM', '+91 98444 44444', 'STARTER')`);
  assert.equal((await get(`/${id}`)).body.account.name, 'Ravi Tours CRM');

  await connect();
  assert.equal((await get('/whatsapp')).body.alsoInCrm, null);
  await query(`INSERT INTO whatsapp_sessions SELECT id, 'connected', '918888888888' FROM tenants`);
  assert.equal((await get('/whatsapp')).body.alsoInCrm, 'Ravi Tours CRM');
});

// -------------------------------------------------------------------- email

test('reading an email: quotes, files, machines and people', async () => {
  assert.equal(withoutQuotes('Yes please\r\n\r\nOn Mon, 1 Dec 2026 at 10:00, EzzySync <sales@test.local>\r\nwrote:\r\n> Hello'), 'Yes please');
  assert.equal(withoutQuotes('Thanks\n\nFrom: Sales\nSent: Monday\nTo: me\nSubject: Hi\n\nold'), 'Thanks');
  assert.equal(withoutQuotes('On monday I need a demo'), 'On monday I need a demo');
  assert.equal(withoutQuotes('> all quoted'), '> all quoted');
  const read = (headers, body = 'Hi') => readMail(Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body}`), ME);
  const person = ['From: Asha <Asha@Trips.in>', 'Message-ID: <a@b>'];
  assert.equal((await read(person)).automatic, '');
  assert.equal((await read(person)).from.email, 'asha@trips.in');
  assert.match((await read(['From: no-reply@x.com'])).automatic, /Automatic/);
  assert.match((await read(['From: updates-noreply@linkedin.com'])).automatic, /Automatic/);
  assert.match((await read([...person, 'List-Unsubscribe: <https://x.com/u>'])).automatic, /Newsletter/);
  assert.equal((await read([...person, 'Auto-Submitted: auto-replied'])).autoReply, true);
  assert.equal((await read([...person, 'Auto-Submitted: no'])).autoReply, false);
  assert.equal((await read(['From: mailer-daemon@googlemail.com', 'Auto-Submitted: auto-replied'])).bounced, true);
  const file = await read([...person, 'Content-Type: multipart/mixed; boundary=x'], '--x\r\nContent-Type: text/html\r\n\r\n<p>See <b>file</b></p>\r\n--x\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="tour.pdf"\r\n\r\nabc\r\n--x--');
  assert.equal(file.text, 'See file\n📎 tour.pdf');
});

test('Gmail: people become leads, the rest is listed as skipped, nothing is sent', async () => {
  useGmail();
  sorter = (text) => (/SEO/.test(text) ? { is_lead: false, reason: 'Sells SEO services' } : { is_lead: true, reason: '' });
  downloads = 0;
  mail('Asha <asha@trips.in>', 'Price?', 'What does it cost for 3 people?');
  mail('News <hello@news.com>', 'Weekly', 'x', { headers: { 'List-Unsubscribe': '<https://x.com>' } });
  mail('no-reply@bank.com', 'OTP', 'Your code is 1234');
  mail('Max <max@seo.com>', 'Rank #1', 'We do SEO');
  mail('noreply@ezzysync.com', 'Alert', 'server');
  mail(`EzzySync <${ME}>`, 'Your login', 'Password: secret', { to: 'asha@trips.in', id: '<0a1b@gmail.com>', labels: ['\\Sent'] });
  mail('Draft <d@d.com>', 'unfinished', 'x', { labels: ['\\Draft'] });
  await service.tick();
  const lead = await waitMail('asha@trips.in', (l) => l.ai_draft);
  assert.deepEqual([lead.name, lead.source, lead.last_channel, lead.draft_channel, lead.unread], ['Asha', 'email', 'email', 'email', 1]);
  assert.match(geminiCalls.at(-1).body.systemInstruction.parts[0].text, /email replies/);
  assert.match(geminiCalls.at(-1).prompt, /subject "Price\?"\): What does it cost/);
  assert.ok(!geminiCalls.some((c) => /1234|secret/.test(c.prompt)), 'codes and passwords stay out of the AI');
  assert.equal(downloads, 2, 'only the two emails from people are downloaded');
  const { emails } = (await get('/skipped')).body;
  assert.deepEqual(emails.map((e) => e.reason).sort(), ['Automatic sender', 'Newsletter or mailing list', 'Sells SEO services']);
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM admin_leads')).rows[0].n, 1);
  assert.equal((await get('/whatsapp')).body.email.status, 'connected');

  // Reading again finds nothing new; a wrongly skipped one can be kept.
  downloads = 0;
  await service.tick();
  assert.equal(downloads, 0);
  const kept = await call('POST', `/skipped/${emails.find((e) => /SEO/.test(e.reason)).id}/keep`);
  assert.equal((await get(`/${kept.body.leadId}`)).body.lead.email, 'max@seo.com');
  assert.equal((await get('/skipped')).body.emails.length, 2);
  assert.equal((await call('POST', `/skipped/${ADMIN}/keep`)).status, 404);
  await settle();
  assert.equal(mailsSent.length, 0);
});

test('email answers stay in the same conversation, both ways', async () => {
  useGmail();
  const id = mail('Asha <asha@trips.in>', 'Price?', 'Cost?');
  await service.tick();
  const lead = await waitMail('asha@trips.in', (l) => l.ai_draft);
  const res = await call('POST', `/${lead.id}/send`, { text: 'It is ₹1,999.' });
  assert.equal(res.status, 200);
  assert.deepEqual([mailsSent[0].to, mailsSent[0].subject, mailsSent[0].inReplyTo], ['asha@trips.in', 'Re: Price?', id]);
  assert.equal(res.body.lead.status, 'talking');
  assert.equal(sent.length, 0);
  // Gmail shows our own email back; then they answer from another address, then a person answers in Gmail.
  mail(`EzzySync <${ME}>`, 'Re: Price?', 'It is', { to: 'asha@trips.in', id: mailsSent[0].messageId, labels: ['\\Sent'] });
  mail('Asha <asha@home.in>', 'Re: Price?', 'Good, thanks', { headers: { 'In-Reply-To': mailsSent[0].messageId } });
  await service.tick();
  await waitMail('asha@home.in', (l) => l.id === lead.id && l.last_message === 'Good, thanks');
  mail(`Me <${ME}>`, 'Re: Price?', 'Call you today', { to: 'asha@home.in', labels: ['\\Sent'] });
  await service.tick();
  const { messages } = (await get(`/${lead.id}`)).body;
  assert.deepEqual(messages.map((m) => [m.sentFrom, m.text]), [['lead', 'Cost?'], ['admin', 'It is ₹1,999.'], ['lead', 'Good, thanks'], ['phone', 'Call you today']]);
  // An unknown address, and an "I am away" answer.
  mail('Asha <asha@home.in>', 'Away', 'On holiday', { headers: { 'Auto-Submitted': 'auto-replied' } });
  await service.tick();
  assert.equal((await get(`/${lead.id}`)).body.messages.length, 4);
});

test('email problems: wrong password, refused, unsure, blocked port, bounce', async () => {
  useGmail();
  process.env.GMAIL_APP_PASSWORD = 'wrong';
  await service.tick();
  assert.match((await get('/whatsapp')).body.email.error, /refused the password/);
  useGmail();
  const id = mail('Asha <asha@trips.in>', 'Hi', 'Hello');
  await service.tick();
  const lead = await waitMail('asha@trips.in', (l) => l.ai_draft);
  const trySend = (text) => call('POST', `/${lead.id}/send`, { text });
  const last = async () => (await get(`/${lead.id}`)).body.messages.at(-1).status;
  mailResult = async () => { throw Object.assign(new Error('x'), { code: 'EENVELOPE' }); };
  assert.equal((await trySend('one')).status, 502);
  assert.equal(await last(), 'failed');
  mailResult = async () => { throw Object.assign(new Error('x'), { code: 'ETIMEDOUT', command: 'DATA' }); };
  assert.match((await trySend('two')).body.error, /did not confirm/);
  assert.equal(await last(), 'unknown');
  mailResult = async () => { throw Object.assign(new Error('x'), { code: 'ETIMEDOUT', command: 'CONN' }); };
  assert.match((await trySend('three')).body.error, /RESEND_API_KEY/);
  Object.assign(process.env, { RESEND_API_KEY: 'k', EMAIL_FROM: 'hi@ezzysync.com' });
  assert.equal((await trySend('four')).status, 200);
  assert.deepEqual([resendCalls[0].to, resendCalls[0].reply_to, resendCalls[0].headers['In-Reply-To']], ['asha@trips.in', ME, id]);
  mail('Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'Delivery failed', 'x', { headers: { 'In-Reply-To': resendCalls[0].headers['Message-ID'], 'Auto-Submitted': 'auto-replied' } });
  await service.tick();
  assert.equal(await last(), 'failed');
  assert.match((await leadOf('asha@trips.in')).ai_note, /could not be delivered/);
});

test('the AI cannot sort an email: it is kept for a person', async () => {
  useGmail();
  sorter = () => ({ status: 500 });
  gemini = () => ({ status: 500 });
  mail('Ravi <ravi@x.in>', 'Hello', 'About your software');
  await service.tick();
  const lead = await waitMail('ravi@x.in', (l) => l.needs_human);
  assert.match(lead.ai_note, /could not check/);
  sorter = () => ({ is_lead: true, reason: '' });
});

// --------------------------------------------------------- automatic replies

test('automatic replies: off by default, only for new messages, on each channel', async () => {
  useGmail();
  await connect();
  gemini = () => answer('Happy to help!');
  incoming('919812345678', 'Before it was on');
  await waitLead('9812345678', (l) => l.ai_draft);
  await settle();
  assert.equal(sent.length, 0);

  const on = (await call('PATCH', '/whatsapp/settings', { autoWhatsapp: true, autoEmail: true, autoForm: true })).body;
  assert.deepEqual([on.autoWhatsapp, on.autoEmail, on.autoForm], [true, true, true]);
  await service.tick();
  await settle();
  assert.equal(sent.length, 0, 'the old message gets no surprise reply');

  incoming('919812345679', 'New question');
  await until(() => sent.length === 1, 'WhatsApp reply');
  mail('Asha <asha@trips.in>', 'Hi', 'Hello');
  await addRequest({ name: 'Form', phone: '9855555555', email: 'form@test.local' });
  await service.tick();
  await until(() => mailsSent.length === 2, 'two emails');
  assert.deepEqual(mailsSent.map((m) => [m.to, m.subject]).sort(), [['asha@trips.in', 'Re: Hi'], ['form@test.local', 'Your EzzySync request']]);
  await settle();
  const lead = await leadOf('form@test.local');
  const first = (await get(`/${lead.id}`)).body.messages;
  assert.deepEqual(first.map((m) => [m.sentFrom, m.channel, m.status, m.aiWritten]), [['auto', 'email', 'sent', true]]);
  await service.tick();
  await settle();
  assert.equal(sent.length + mailsSent.length, 3, 'nobody is written to twice');

  // Switching drafts off switches everything off.
  const off = (await call('PATCH', '/whatsapp/settings', { autoDraft: false })).body;
  assert.deepEqual([off.autoWhatsapp, off.autoEmail, off.autoForm], [false, false, false]);
});

test('automatic replies: a person is asked, answered emails are left, and loops stop', async () => {
  useGmail();
  await connect();
  await call('PATCH', '/whatsapp/settings', { autoWhatsapp: true, autoEmail: true });
  gemini = () => answer('Let me check with the team.', { needs_human: true, reason: 'Asked for a discount' });
  incoming('919812345678', 'Discount?');
  await until(() => mailsSent.length === 1, 'alert email');
  assert.equal(mailsSent[0].to, ME);
  assert.match(mailsSent[0].text, /Asked for a discount/);
  assert.equal(sent.length, 0);

  gemini = () => answer('Special price ₹500!');
  incoming('919812345677', 'Price?');
  await waitLead('9812345677', (l) => l.needs_human);
  assert.equal(sent.length, 0);

  gemini = () => answer('Hello!');
  const id = mail('Asha <asha@trips.in>', 'Hi', 'Hello');
  await repository.setMailState({ account: ME, uidValidity: '7', lastUid: uid - 1 });
  mail(ME, 'Re: Hi', 'done', { headers: { 'In-Reply-To': id }, to: 'someone@else.in', labels: ['\\Sent'] }); // answered by another server
  mailsSent = [];
  await service.tick();
  await waitMail('asha@trips.in', (l) => l.ai_draft);
  await settle();
  assert.equal(mailsSent.length, 0);

  let turn = 0;
  gemini = () => answer(`Hello ${turn += 1}!`);
  for (let i = 0; i < 12; i += 1) {
    incoming('919812345676', `robot ${i}`);
    await until(async () => sent.length > i || (await leadBy('9812345676'))?.needs_human, `answer ${i}`);
  }
  assert.equal(sent.length, 10);
});

test('the AI keeps failing: tried again, then given to a person', async () => {
  await connect();
  gemini = () => ({ status: 500 });
  incoming('919812345678', 'Anyone?');
  await waitLead('9812345678');
  for (let i = 0; i < 4; i += 1) { await settle(); await service.tick(); }
  const lead = await waitLead('9812345678', (l) => l.needs_human);
  assert.match(lead.ai_note, /could not write/);
});

test('one person on email, form and WhatsApp is one lead; the reply way can be chosen', async () => {
  useGmail();
  await connect();
  mail('Asha <asha@trips.in>', 'Hi', 'Hello');
  await service.tick();
  const { id } = await waitMail('asha@trips.in', (l) => l.ai_draft);
  await addRequest({ name: 'Asha V', phone: '9812345678', email: 'asha@trips.in' });
  await service.tick();
  incoming('919812345678', 'Also here');
  const lead = await waitLead('9812345678', (l) => l.last_channel === 'whatsapp' && l.ai_draft);
  assert.equal(lead.id, id);
  assert.deepEqual((await get(`/${id}`)).body.lead.channels, ['whatsapp', 'email']);
  assert.equal((await call('POST', `/${id}/draft`, { channel: 'email' })).body.lead.draftChannel, 'email');
  assert.equal((await call('POST', `/${id}/send`, { text: 'By email', channel: 'email' })).status, 200);
  assert.equal(mailsSent.at(-1).to, 'asha@trips.in');
  assert.equal((await call('POST', `/${id}/send`, { text: 'x', channel: 'sms' })).status, 400);
  await query(`UPDATE admin_leads SET last_message_at = now() - interval '3 days'`);
  assert.equal((await get('/?filter=followup')).body.leads.length, 1);
});
