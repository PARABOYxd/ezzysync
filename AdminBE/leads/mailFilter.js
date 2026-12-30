const { simpleParser } = require('mailparser');
const { convert } = require('html-to-text');

/** Turns a raw email into the few things the leads inbox needs, and tells people's emails from machines'. */

const MAX_TEXT = 8000;
const AUTOMATIC_SENDER = /(^|[._+-])(no|not|donot|do-not|do_not)[._-]?reply|noreply|donotreply|^(mailer-daemon|postmaster|bounces?|notifications?|alerts?|newsletter|mailer)([._+-]|$|@)/i;
const OWN_DOMAIN = /@(?:[a-z0-9-]+\.)*ezzysync\.com$/i;

const first = (list) => (Array.isArray(list) ? list[0] : list);
const addresses = (field) => [field].flat().filter(Boolean).flatMap((f) => f.value || []).map((a) => ({ email: String(a.address || '').toLowerCase(), name: String(a.name || '').trim() })).filter((a) => a.email);

/** The words of an email. Beside an attachment, mailparser does not turn an HTML part into text by itself. */
const wordsOf = (mail) => mail.text || (mail.html ? convert(mail.html, { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }, { selector: 'a', options: { ignoreHref: true } }] }) : '');

/** Only what the person wrote now, without the older emails quoted below it. */
function withoutQuotes(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const starts = (i) => {
    const line = lines[i].trim();
    return /^-{2,}\s*(original message|forwarded message)/i.test(line)
      || /^_{10,}$/.test(line)
      // "On Mon, Asha wrote:", which mail apps often break over two or three lines.
      || /^on\b[^\n]{5,}(\n[^\n]*){0,2}\bwrote:/i.test(lines.slice(i, i + 3).map((l) => l.trim()).join('\n'))
      || (/^from:\s.+/i.test(line) && lines.slice(i + 1, i + 5).some((l) => /^\s*(sent|date|to|subject):\s/i.test(l)));
  };
  let end = lines.findIndex((_, i) => starts(i));
  if (end < 0) end = lines.length;
  const own = lines.slice(0, end).filter((l) => !/^\s*>/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  // A forwarded email has nothing above the quote; then the quote is the message.
  return (own || String(text || '').trim()).slice(0, MAX_TEXT);
}

async function readMail(source, ownAddress, receivedAt) {
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true });
  const header = (name) => {
    const value = first(mail.headers.get(name));
    return value === undefined ? '' : typeof value === 'string' ? value : String(value.value ?? value.text ?? JSON.stringify(value));
  };
  // mailparser folds all List-* headers into one "list" entry.
  const list = mail.headers.get('list');
  const from = addresses(mail.from)[0] || { email: '', name: '' };
  const messageId = mail.messageId || '';
  const autoSubmitted = header('auto-submitted').toLowerCase();
  const bounced = /^(mailer-daemon|postmaster)@/.test(from.email);

  let automatic = '';
  if (!from.email) automatic = 'No sender';
  else if (OWN_DOMAIN.test(from.email)) automatic = 'Our own system';
  else if (AUTOMATIC_SENDER.test(from.email.split('@')[0]) || AUTOMATIC_SENDER.test(from.email)) automatic = 'Automatic sender';
  else if (list || /^(bulk|list|junk)/i.test(header('precedence')) || header('feedback-id')) automatic = 'Newsletter or mailing list';

  const files = (mail.attachments || []).filter((a) => a.contentDisposition !== 'inline' && a.filename).map((a) => `📎 ${a.filename}`);
  return {
    messageId,
    answersTo: [mail.inReplyTo, ...[mail.references].flat()].filter(Boolean),
    // Gmail may give a sent email a new id and keep ours here.
    originalId: header('x-google-original-message-id'),
    from,
    to: [...addresses(mail.to), ...addresses(mail.cc)].map((a) => a.email),
    subject: String(mail.subject || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    text: [withoutQuotes(wordsOf(mail)), ...files].filter(Boolean).join('\n').trim(),
    // Gmail's own time: the sender's clock can be wrong.
    at: receivedAt || new Date(),
    automatic,
    autoReply: !bounced && ((autoSubmitted && autoSubmitted !== 'no') || Boolean(header('x-autoreply') || header('x-autorespond'))),
    bounced,
    own: from.email === ownAddress,
    // Typed in Gmail or a mail app, as opposed to sent by our servers (which also send passwords and login codes).
    typed: /@mail\.gmail\.com>$/i.test(messageId) || Boolean(header('x-mailer')),
  };
}

module.exports = { readMail, withoutQuotes };
