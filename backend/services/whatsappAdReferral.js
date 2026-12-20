/**
 * Telling a "Click to WhatsApp" ad enquiry from an ordinary message.
 *
 * When someone taps the WhatsApp button on a Meta (Facebook or Instagram) ad,
 * their first message carries the ad it came from. The two WhatsApp transports
 * report it differently, so both are reduced here to one shape:
 *
 *   { headline, body, url, sourceId, clickId, kind }
 *
 * `headline` is the ad's title - the trip being advertised - and is what ends
 * up on the lead as its interest.
 */

const AD_SOURCE = 'Meta Ads';

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function shape({ headline, body, url, sourceId, clickId, kind }) {
  return {
    headline: text(headline, 200),
    body: text(body, 500),
    url: text(url, 500),
    sourceId: text(sourceId, 100),
    clickId: text(clickId, 200),
    kind: text(kind, 20) || 'ad',
  };
}

/**
 * From an unwrapped Baileys message. Every message type carries its own
 * `contextInfo`, so each is checked rather than only text.
 *
 * Link-preview cards use the same field, so a card alone is not enough: it has
 * to say it is an ad or a post, or carry a click id.
 */
function fromBaileys(rawMessage) {
  if (!rawMessage || typeof rawMessage !== 'object') return null;

  for (const content of Object.values(rawMessage)) {
    const ad = content && typeof content === 'object' ? content.contextInfo?.externalAdReply : null;
    if (!ad) continue;

    const kind = String(ad.sourceType || '').toLowerCase();
    const isAd = kind === 'ad' || kind === 'post' || Boolean(ad.ctwaClid);
    if (!isAd) continue;

    return shape({
      headline: ad.title,
      body: ad.body,
      url: ad.sourceUrl,
      sourceId: ad.sourceId,
      clickId: ad.ctwaClid,
      kind: kind || 'ad',
    });
  }
  return null;
}

/** From the `referral` object WhatsApp Cloud API adds to a message that came from an ad. */
function fromCloud(referral) {
  if (!referral || typeof referral !== 'object') return null;
  return shape({
    headline: referral.headline,
    body: referral.body,
    url: referral.source_url,
    sourceId: referral.source_id,
    clickId: referral.ctwa_clid,
    kind: referral.source_type,
  });
}

/** One line for the lead's timeline. */
function describe(ad) {
  const what = ad.kind === 'post' ? 'a Meta post' : 'a Meta ad';
  const title = ad.headline ? `: "${ad.headline}"` : '';
  return `Started this chat from ${what}${title}`;
}

/** Lines for the lead's notes, with whatever the ad told us. */
function notesFor(ad, firstMessage) {
  const lines = [`Auto-captured from a WhatsApp message that came from ${ad.kind === 'post' ? 'a Meta post' : 'a Meta ad'}.`];
  if (ad.headline) lines.push(`Ad: ${ad.headline}`);
  if (ad.body) lines.push(`Ad text: ${ad.body}`);
  if (ad.url) lines.push(`Ad link: ${ad.url}`);
  if (firstMessage) lines.push(`First message: "${String(firstMessage).slice(0, 300)}"`);
  return lines.join('\n');
}

const GENERIC_AD_HEADLINES = new Set([
  'book now', 'learn more', 'send message', 'chat with us', 'contact us',
  'get quote', 'sign up', 'enquire now', 'whatsapp us', 'apply now', 'dm us',
]);

const AD_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'trip', 'tour', 'trek', 'package',
  'days', 'nights', 'day', 'night', 'book', 'now', 'your', 'our', 'best', 'special', 'offer',
]);

/**
 * Resolves the trip name for a Meta Click-to-WhatsApp ad by scanning `ad.headline`,
 * Meta's primary text (`ad.body`), and the first message against the tenant's
 * active itinerary/batch titles before falling back to a non-generic headline.
 */
function resolveAdTripInterest(ad, firstMessage = '', knownTitles = []) {
  const haystack = `${ad?.headline || ''} ${ad?.body || ''} ${firstMessage || ''}`.toLowerCase();
  if (haystack.trim() && Array.isArray(knownTitles) && knownTitles.length > 0) {
    let bestTitle = '';
    let bestScore = 0;

    for (const rawTitle of knownTitles) {
      const title = String(rawTitle || '').trim();
      if (!title) continue;
      const lowerTitle = title.toLowerCase();
      if (haystack.includes(lowerTitle)) {
        return title;
      }
      const tokens = lowerTitle
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !AD_STOP_WORDS.has(w));
      if (tokens.length === 0) continue;

      const matched = tokens.filter((tok) => haystack.includes(tok)).length;
      if (matched > bestScore) {
        bestScore = matched;
        bestTitle = title;
      }
    }

    if (bestTitle && bestScore > 0) return bestTitle;
  }

  const headline = String(ad?.headline || '').trim();
  if (headline && !GENERIC_AD_HEADLINES.has(headline.toLowerCase())) {
    return headline;
  }
  return '';
}

module.exports = { AD_SOURCE, fromBaileys, fromCloud, describe, notesFor, resolveAdTripInterest };
