const { query } = require('../config/db');

/**
 * The reads that ground an AI reply in the tenant's own data.
 *
 * These deliberately live apart from the feature repositories: aiService is
 * not "the bookings feature" or "the WhatsApp feature", it assembles a
 * read-only snapshot across several of them. Everything here is capped,
 * because the output is pasted into a prompt and paid for per token.
 */

/**
 * The booking and lead matching an inbound number.
 *
 * Matched on the last 10 digits in SQL rather than by loading every booking
 * and lead the tenant owns and filtering in Node - the stored number and the
 * WhatsApp sender often disagree about the country code, but not about the
 * subscriber number.
 */
async function findCustomerContext(tenantId, phone) {
  const digits = (phone || '').replace(/[^\d]/g, '');
  // An Instagram handle ("IG_name") has no number to compare; matching on its
  // empty digits returned some other customer's booking.
  const byNumber = digits.length >= 7 && !String(phone).startsWith('IG_');
  const match = byNumber ? "regexp_replace(phone, '[^0-9]', '', 'g') LIKE $2" : 'phone = $2';
  const target = byNumber ? `%${digits.slice(-10)}` : String(phone || '');

  const [bookingRes, leadRes] = await Promise.all([
    query(
      `SELECT * FROM bookings
       WHERE tenant_id = $1 AND deleted = FALSE AND ${match}
       ORDER BY updated_at DESC LIMIT 1`,
      [tenantId, target]
    ),
    query(
      `SELECT * FROM leads
       WHERE tenant_id = $1 AND deleted = FALSE AND ${match}
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId, target]
    ),
  ]);

  return { bookingRow: bookingRes.rows[0] || null, lead: leadRes.rows[0] || null };
}

/** Quotations the AI may quote from. Capped to keep prompts bounded, while still covering typical agency catalogs. */
async function listQuotationsForPrompt(tenantId, limit = 25) {
  const { rows } = await query(
    `SELECT id, quotation_id, trip_name, price_quote, itinerary_days, departure_days, trip_types, pickup_options, highlights, inclusions, exclusions,
            brochure_pdf_url, brochure_pdf_name, share_preference, custom_sections
     FROM quotations WHERE tenant_id = $1
     ORDER BY created_at DESC LIMIT $2`,
    [tenantId, limit]
  );
  return rows;
}

/** The newest quotation of each trip whose name has one of these words (plain letters only). */
async function findQuotationsByTripWords(tenantId, words, limit = 6) {
  const { rows } = await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (LOWER(TRIM(trip_name)))
              id, quotation_id, trip_name, price_quote, itinerary_days, departure_days, trip_types, pickup_options, highlights, inclusions, exclusions,
              brochure_pdf_url, brochure_pdf_name, share_preference, custom_sections, created_at
       FROM quotations WHERE tenant_id = $1 AND trip_name ILIKE ANY($2::text[])
       ORDER BY LOWER(TRIM(trip_name)), created_at DESC
     ) t ORDER BY created_at DESC LIMIT $3`,
    [tenantId, words.map((w) => `%${w}%`), limit]
  );
  return rows;
}

/** Upcoming active group departures, soonest first, with booked seat counts. */
async function listTourBatchesForPrompt(tenantId, limit = 10) {
  const { rows } = await query(
    `SELECT tb.name, tb.trip_name, tb.departure_date, tb.total_capacity, tb.price_per_person,
            tb.itinerary_days, tb.status, tb.notes,
            (SELECT COALESCE(SUM(b.members), 0)::int
             FROM bookings b
             WHERE b.batch_id = tb.id AND b.deleted = FALSE AND b.travel_status NOT IN ('Cancelled', 'Refunded')) AS confirmed_seats
     FROM tour_batches tb
     WHERE tb.tenant_id = $1
       AND tb.deleted = FALSE
       AND COALESCE(tb.status, 'Planning') NOT IN ('Cancelled', 'Completed')
       AND (
         tb.departure_date IS NULL
         OR tb.departure_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         OR tb.departure_date >= TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD')
       )
     ORDER BY tb.departure_date ASC NULLS LAST
     LIMIT $2`,
    [tenantId, limit]
  );
  return rows;
}

/** Distinct trip/package titles for lightweight signal matching and canonical lead auto-fill. */
async function listKnownTripTitles(tenantId, limit = 50) {
  const { rows } = await query(
    `SELECT DISTINCT title FROM (
       SELECT NULLIF(TRIM(trip_name), '') AS title FROM quotations WHERE tenant_id = $1
       UNION
       SELECT NULLIF(TRIM(COALESCE(NULLIF(trip_name, ''), name)), '') AS title
       FROM tour_batches WHERE tenant_id = $1 AND deleted = FALSE
     ) t
     WHERE title IS NOT NULL
     LIMIT $2`,
    [tenantId, limit]
  );
  return rows.map((r) => r.title);
}

/**
 * Recent turns of one conversation, oldest first.
 *
 * sender is selected alongside direction so the prompt can distinguish the
 * agent's own messages from the AI's - which is what lets AI pick up a chat a
 * human was handling without repeating what they already said.
 */
async function getChatHistoryByPhone(tenantId, phone, limit = 10) {
  const rawDigits = (phone || '').replace(/[^\d]/g, '');
  const last10 = rawDigits.slice(-10);

  const { rows } = await query(
    `SELECT direction, sender, message_text, message_timestamp
     FROM whatsapp_messages
     WHERE tenant_id = $1 AND chat_id IN (
       SELECT id FROM whatsapp_chats
       WHERE tenant_id = $1
         AND (
           phone = $2
           OR ($3 <> '' AND regexp_replace(phone, '[^0-9]', '', 'g') = $3)
           OR ($4 <> '' AND LENGTH(regexp_replace(phone, '[^0-9]', '', 'g')) >= 7 AND RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $4)
         )
     )
     ORDER BY message_timestamp DESC, seq DESC
     LIMIT $5`,
    [tenantId, phone, rawDigits, last10, limit]
  );
  return rows.reverse();
}

module.exports = {
  findCustomerContext,
  listQuotationsForPrompt,
  findQuotationsByTripWords,
  listTourBatchesForPrompt,
  listKnownTripTitles,
  getChatHistoryByPhone,
};
