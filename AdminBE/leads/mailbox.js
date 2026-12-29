const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');
const repository = require('./repository');
const { readMail } = require('./mailFilter');

/**
 * The Gmail account that customers write to. Reading is IMAP opened read-only:
 * nothing in the mailbox is ever marked, moved or deleted. Sending is Gmail's
 * SMTP, or Resend where the hosting company blocks mail ports.
 *
 * "All Mail" is read, not the inbox: it also holds what a person sent from
 * Gmail, so an email that was already answered there is known here.
 */
const FIRST_RUN_DAYS = 7;
const BATCH = 50;
const MAX_BYTES = 3 * 1024 * 1024;
const BLOCKED_FOR_MS = 60 * 60 * 1000;

let makeClient = (auth) => new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth, logger: false, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 120000 });
let makeTransport = (auth) => nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 20000 });
let onMail = async () => {};

let client = null;
let running = null;
let stopped = false;
let smtpBlockedUntil = 0;
let state = { error: '', lastCheckedAt: null };

class MailError extends Error {
  /** `unsure`: the email may have gone out, so it must not simply be sent again. */
  constructor(message, unsure = false) {
    super(message);
    this.unsure = unsure;
  }
}

function account() {
  const user = (process.env.GMAIL_USER || '').trim().toLowerCase();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s/g, '');
  return user && pass ? { user, pass } : null;
}

function getState() {
  const auth = account();
  if (!auth) return { status: 'not_set', user: '', error: '', lastCheckedAt: null };
  return { status: state.error ? 'error' : state.lastCheckedAt ? 'connected' : 'connecting', user: auth.user, ...state };
}

// ------------------------------------------------------------------- reading

function drop() {
  const old = client;
  client = null;
  old?.close();
}

async function open(auth) {
  if (client?.usable) return client;
  drop();
  const next = makeClient(auth);
  // Without a listener a lost connection would stop the whole server.
  next.on('error', (err) => console.warn('[Leads] Gmail connection lost:', err.code || err.message));
  await next.connect();
  const all = (await next.list()).find((box) => box.specialUse === '\\All');
  await next.mailboxOpen(all ? all.path : 'INBOX', { readOnly: true });
  client = next;
  return client;
}

const fullMail = (c, uid) => c.fetchOne(String(uid), { source: { maxLength: MAX_BYTES }, internalDate: true }, { uid: true });

async function readNew(auth) {
  const c = await open(auth);
  await c.noop(); // lets Gmail tell us about new emails
  const validity = String(c.mailbox.uidValidity);
  const saved = await repository.getMailState();
  const known = saved.uid_validity === validity && saved.account === auth.user;
  const found = await c.search(known ? { uid: `${Number(saved.last_uid) + 1}:*` } : { since: new Date(Date.now() - FIRST_RUN_DAYS * 86400000) }, { uid: true });
  // "n:*" always includes the newest email, even an old one.
  const uids = (found || []).filter((uid) => !known || uid > Number(saved.last_uid)).sort((a, b) => a - b);

  for (let i = 0; i < uids.length && !stopped; i += BATCH) {
    const batch = uids.slice(i, i + BATCH);
    const heads = [];
    for await (const m of c.fetch(batch, { uid: true, headers: true, labels: true, internalDate: true }, { uid: true })) heads.push(m);
    heads.sort((a, b) => a.uid - b.uid);
    for (const head of heads) {
      if (stopped) return;
      // Unfinished drafts are in All Mail too.
      if (!head.labels?.has('\\Draft')) {
        await onMail({
          uid: head.uid,
          key: `${validity}:${head.uid}`,
          head: await readMail(head.headers, auth.user, head.internalDate),
          // Machines' emails are decided by their headers alone and never downloaded.
          load: async () => readMail((await fullMail(c, head.uid))?.source || head.headers, auth.user, head.internalDate),
        });
      }
      await repository.setMailState({ account: auth.user, uidValidity: validity, lastUid: head.uid });
    }
  }
  if (!known && !uids.length) await repository.setMailState({ account: auth.user, uidValidity: validity, lastUid: Math.max(0, Number(c.mailbox.uidNext || 1) - 1) });
}

function explain(err) {
  if (err.authenticationFailed || err.code === 'EAUTH') return 'Gmail refused the password. Make a new app password and put it in GMAIL_APP_PASSWORD.';
  return 'Could not reach Gmail. Trying again every minute.';
}

/** Reads what is new. Calls that overlap share one run. */
function check() {
  const auth = account();
  if (!auth || stopped) return Promise.resolve();
  running ??= readNew(auth)
    .then(() => { state = { error: '', lastCheckedAt: new Date().toISOString() }; })
    .catch((err) => {
      console.warn('[Leads] Could not read Gmail:', err.code || '', err.responseText || err.message);
      state = { ...state, error: explain(err) };
      drop();
    })
    .finally(() => { running = null; });
  return running;
}

/** One email again, for "this is a lead after all". */
async function readOne(uid, uidValidity) {
  const auth = account();
  if (!auth) throw new MailError('Gmail is not set up.');
  await running;
  const c = await open(auth);
  if (String(c.mailbox.uidValidity) !== uidValidity) return null;
  const found = await fullMail(c, uid);
  return found?.source ? readMail(found.source, auth.user, found.internalDate) : null;
}

/** True when somebody already answered this email, from Gmail or another server. */
async function isAnswered(messageId) {
  const auth = account();
  if (!auth || !messageId) return false;
  await running;
  const c = await open(auth);
  const found = await c.search({ from: auth.user, header: { 'In-Reply-To': messageId } }, { uid: true });
  return Boolean(found?.length);
}

// ------------------------------------------------------------------- sending

const canUseResend = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
const FROM_NAME = 'EzzySync';

async function sendWithResend({ to, subject, text, headers, user }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    // Answers still come to the Gmail account.
    body: JSON.stringify({ from: `"${FROM_NAME}" <${process.env.EMAIL_FROM}>`, to, subject, text, reply_to: user, headers }),
    signal: AbortSignal.timeout(20000),
  }).catch((err) => { throw new MailError(err.message, err.name === 'TimeoutError'); });
  if (!res.ok) throw new MailError(`Resend answered ${res.status}`);
}

async function send({ to, subject, text, messageId, answersTo }) {
  const auth = account();
  if (!auth) throw new MailError('Email is not set up. Add GMAIL_USER and GMAIL_APP_PASSWORD on the admin server.');
  const headers = { 'Message-ID': messageId, ...(answersTo && { 'In-Reply-To': answersTo, References: answersTo }) };
  const oneLine = subject.replace(/\s+/g, ' ').trim();
  if (Date.now() >= smtpBlockedUntil || !canUseResend()) {
    try {
      await makeTransport(auth).sendMail({
        from: { name: FROM_NAME, address: auth.user }, to, subject: oneLine, text, messageId, ...(answersTo && { inReplyTo: answersTo, references: answersTo }),
      });
      return;
    } catch (err) {
      console.warn('[Leads] Gmail send problem:', err.code, err.command);
      if (err.code === 'EAUTH') throw new MailError(explain(err));
      if (err.code === 'EENVELOPE') throw new MailError('Gmail refused this email address. Check it.');
      const neverConnected = err.command === 'CONN' || err.code === 'EDNS';
      if (!neverConnected) throw new MailError('Gmail did not confirm the email. Check the Sent folder before sending again.', true);
      if (!canUseResend()) throw new MailError('This server cannot reach Gmail to send. Its host may block email: add RESEND_API_KEY and EMAIL_FROM.');
      smtpBlockedUntil = Date.now() + BLOCKED_FOR_MS;
    }
  }
  await sendWithResend({ to, subject: oneLine, text, headers, user: auth.user });
}

async function shutdown() {
  stopped = true;
  drop();
}

module.exports = {
  check, readOne, isAnswered, send, shutdown, getState, MailError,
  setMailHandler: (fn) => { onMail = fn; },
  /** Tests replace Gmail, so they can never read or send a real email. */
  setGmail: (fakes) => { ({ makeClient, makeTransport } = fakes); stopped = false; state = { error: '', lastCheckedAt: null }; smtpBlockedUntil = 0; drop(); },
};
