const env = require('../config/env');
const planService = require('./planService');
const logger = require('../utils/logger').child({ module: 'whatsapp_ai_policy' });

/**
 * Whether the AI may answer this message - one decision, both transports.
 *
 * The QR path and the Meta webhook each grew their own copy of this, and they
 * drifted badly. The QR path gained a duplicate-reply lock, a plan check, an
 * opt-out check and an age limit; the webhook kept none of them. On Cloud API
 * that meant "STOP" was ignored, a downgraded tenant still got AI replies it
 * was no longer paying for, and a redelivered webhook could answer the same
 * customer twice.
 *
 * Anything that decides whether to send an automated reply belongs here, so
 * the two paths cannot disagree again.
 */

// How stale a queued message may be and still get an automatic reply. Older
// than this deserves a person: answering a two-hour-old question as though it
// just arrived reads as a malfunction.
const AI_REPLY_MAX_AGE_SECONDS = env.whatsapp.aiReplyMaxAgeSeconds;

/**
 * Chats with a reply already being generated.
 *
 * Generation takes seconds, and every "should I reply?" check happens before
 * that wait while the resulting insert happens after it - so a second trigger
 * arriving mid-generation re-read a conversation that still looked unanswered
 * and fired its own duplicate reply. Per-process, which is what a single-node
 * deployment needs.
 */
const inFlight = new Set();

/**
 * Messages that came in while a reply to the same chat was being written. The
 * writer picks them up: dropped, the customer's second line got no answer.
 */
const missed = new Map();

/**
 * Whether the customer is asking us to stop.
 *
 * Matched against the whole trimmed message, so "stop" ends it but "stop
 * sending the Goa one, send Kerala" does not. A false positive silently kills
 * a live conversation, which is worse than missing an unusual phrasing - an
 * agent can always switch the chat off by hand.
 */
const OPT_OUT_WORDS = new Set([
  'stop', 'unsubscribe', 'opt out', 'optout', 'remove me',
  'band karo', 'band karo message', 'mat bhejo', 'message mat bhejo',
]);

function isOptOutRequest(text) {
  if (!text) return false;
  const normalised = String(text).toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(?:please|pls|plz|kindly|sir|madam|bhai)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return OPT_OUT_WORDS.has(normalised)
    || /^(?:stop|do not|dont|don t) (?:send|sending|message|messaging|msg)(?: (?:me|us))?(?: (?:any )?(?:more )?(?:messages?|msgs?))?$/.test(normalised);
}

/**
 * @returns {Promise<{allowed: boolean, reason: string}>}
 *   `reason` names the gate that stopped it, for the log line.
 */
async function canAiReply(tenantId, chat, { messageAgeSeconds = 0, isBacklog = false } = {}) {
  if (chat?.opted_out === true) return { allowed: false, reason: 'customer opted out' };

  // The chat's own switch decides. The tenant-level setting is a default
  // applied when a chat is created, not a veto held over every chat after.
  if (chat?.ai_enabled !== true) return { allowed: false, reason: 'AI off for this chat' };

  // An escalation must survive however the flags were set - replying on a chat
  // the AI already backed away from is the worst outcome.
  if (chat?.needs_human === true) return { allowed: false, reason: 'escalated to a human' };

  if (isBacklog && messageAgeSeconds >= AI_REPLY_MAX_AGE_SECONDS) {
    return { allowed: false, reason: 'queued message is too old to answer automatically' };
  }

  // Autopilot fires from a socket or a webhook, not an HTTP route, so the plan
  // check has to happen here too - route middleware alone would leave a
  // downgraded tenant still served by AI on chats enabled before the downgrade.
  const planAllows = await planService.checkFeatureAccess(tenantId, 'canUseAi');
  if (!planAllows) return { allowed: false, reason: 'plan does not include AI' };

  // The agency's own Autopilot switch (Settings > AI Control).
  const aiControlService = require('./aiControlService');
  if (!(await aiControlService.getControl(tenantId)).autopilotActive) {
    return { allowed: false, reason: 'Autopilot is switched off' };
  }

  // Checked, not spent: a caller can still decide not to reply after this
  // (a closed window, a burst it waits out). The action is spent where the
  // model is actually called. Once the allowance is gone the chat waits for
  // a person, exactly as it would with the AI switched off.
  const aiUsageService = require('./aiUsageService');
  if (!(await aiUsageService.hasAllowance(tenantId, 'autopilot_reply'))) {
    return { allowed: false, reason: 'AI credits used up' };
  }

  return { allowed: true, reason: 'ok' };
}

/** Claims the reply slot for a chat. False means one is already being written. */
function claim(chatId) {
  if (inFlight.has(chatId)) return false;
  inFlight.add(chatId);
  missed.delete(chatId);
  return true;
}

function release(chatId) {
  inFlight.delete(chatId);
}

function noteMissed(chatId, text) {
  missed.set(chatId, [...(missed.get(chatId) || []), String(text || '')]);
}

const hasMissed = (chatId) => missed.has(chatId);

/** The missed messages as one text, now taken care of by the caller; null when there are none. */
function takeMissed(chatId) {
  const texts = missed.get(chatId);
  missed.delete(chatId);
  return texts ? texts.filter(Boolean).join('\n') : null;
}

/** Convenience wrapper: runs `work` only if no reply is already in flight. */
async function withReplyLock(chatId, work) {
  if (!claim(chatId)) {
    logger.debug({ chatId }, 'A reply is already being generated for this chat');
    return null;
  }
  try {
    return await work();
  } finally {
    release(chatId);
  }
}

const HUMAN_HANDOFF_MARKER = '[FALLBACK_HUMAN_NEEDED]';
const DEFAULT_HANDOFF_MESSAGE = require('./whatsappReplyGuard').HOLD_LINE;
const PDF_MARKER_RE = /\[SEND_ITINERARY_PDF:([^\]]+)\]/i;
// Tolerant on purpose: a tag the model misspelt or that was cut off by the
// output cap must still never reach the customer.
const PDF_MARKER_GLOBAL_RE = /\[\s*SEND[_ ]ITINERARY[^\]\n]*(?:\]|$)/gim;
const HANDOFF_MARKER_RE = /\[\s*FALLBACK[^\]\n]*(?:\]|$)/gim;

/**
 * Normalises an AI reply that may contain the escalation marker or an itinerary
 * PDF trigger so internal tags never leak to the customer.
 */
function formatForWhatsapp(text) {
  return String(text || '')
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/\n[ \t]*(?:\n[ \t]*){2,}/g, '\n\n')
    .trim();
}

function stripItineraryPdfMarkers(text) {
  return formatForWhatsapp(String(text || '').replace(PDF_MARKER_GLOBAL_RE, ''));
}

/** Text safe to show anyone: every internal tag removed. */
function stripInternalTags(text) {
  return formatForWhatsapp(stripItineraryPdfMarkers(text).replace(HANDOFF_MARKER_RE, ''));
}

function parseAiDirectives(rawText) {
  const raw = String(rawText || '');
  const pdfMatch = raw.match(PDF_MARKER_RE);
  const sendPdfQuotationId = pdfMatch ? pdfMatch[1].trim() : null;

  const text = stripItineraryPdfMarkers(raw);
  if (!text) return { reply: null, needsHuman: false, sendPdfQuotationId };
  const cleaned = stripInternalTags(text);
  if (text.search(HANDOFF_MARKER_RE) !== -1) {
    // The itinerary still goes out: the handover reply may be the one sharing it.
    // The tag alone is a silent handover: the customer is sent nothing.
    return { reply: cleaned || null, needsHuman: true, sendPdfQuotationId };
  }
  return { reply: text, needsHuman: false, sendPdfQuotationId };
}

function parseAiHandoff(rawText) {
  const { reply, needsHuman } = parseAiDirectives(rawText);
  return { reply, needsHuman };
}

module.exports = {
  canAiReply,
  isOptOutRequest,
  withReplyLock,
  claim,
  release,
  noteMissed,
  hasMissed,
  takeMissed,
  formatForWhatsapp,
  stripItineraryPdfMarkers,
  stripInternalTags,
  parseAiDirectives,
  parseAiHandoff,
  HUMAN_HANDOFF_MARKER,
  DEFAULT_HANDOFF_MESSAGE,
  AI_REPLY_MAX_AGE_SECONDS,
};
