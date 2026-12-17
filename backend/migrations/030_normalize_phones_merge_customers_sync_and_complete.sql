-- Migration 030:
-- 1. Canonicalize all CRM phone numbers (customers, leads, bookings, quotations)
--    to +91XXXXXXXXXX format (preserving explicit non-Indian international codes).
-- 2. Merge duplicate customer rows whose phone numbers collapse to the same
--    canonical phone, re-linking bookings, leads, and quotations cleanly.
-- 3. Backfill drifted converted leads so travelers / trip / departure match
--    their linked booking.
-- 4. Transition past 'Booked' bookings (departure < today IST) to 'Completed'.

CREATE OR REPLACE FUNCTION pg_temp.canonical_phone(raw TEXT)
RETURNS TEXT AS $$
DECLARE
  p TEXT := TRIM(COALESCE(raw, ''));
  d TEXT;
  has_plus BOOLEAN;
BEGIN
  IF p = '' THEN RETURN ''; END IF;
  has_plus := LEFT(p, 1) = '+';
  d := regexp_replace(p, '[^0-9]', '', 'g');
  IF d = '' THEN RETURN ''; END IF;
  IF NOT has_plus AND LEFT(p, 2) = '00' AND length(d) >= 12 THEN
    d := SUBSTRING(d FROM 3);
    RETURN '+' || d;
  END IF;
  IF NOT has_plus AND length(d) = 11 AND LEFT(d, 1) = '0' THEN
    RETURN '+91' || SUBSTRING(d FROM 2);
  END IF;
  IF NOT has_plus AND length(d) = 10 THEN
    RETURN '+91' || d;
  END IF;
  IF length(d) = 12 AND LEFT(d, 2) = '91' THEN
    RETURN '+' || d;
  END IF;
  IF has_plus THEN
    RETURN '+' || d;
  END IF;
  RETURN d;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Step 1: Merge duplicate customers that normalize to the same canonical phone.
CREATE TEMP TABLE pg_temp_customer_merges ON COMMIT DROP AS
WITH ranked AS (
  SELECT
    id,
    tenant_id,
    pg_temp.canonical_phone(phone) AS canon_phone,
    name,
    email,
    first_seen_at,
    last_activity_at,
    FIRST_VALUE(id) OVER (
      PARTITION BY tenant_id, pg_temp.canonical_phone(phone)
      ORDER BY
        (phone = pg_temp.canonical_phone(phone)) DESC,
        (NULLIF(TRIM(email), '') IS NOT NULL) DESC,
        (NULLIF(TRIM(name), '') IS NOT NULL) DESC,
        first_seen_at ASC,
        id ASC
    ) AS keeper_id
  FROM customers
  WHERE pg_temp.canonical_phone(phone) <> ''
)
SELECT * FROM ranked;

-- Aggregate best name, email, earliest first_seen_at, latest last_activity_at onto each keeper.
WITH rollups AS (
  SELECT
    keeper_id,
    (ARRAY_AGG(NULLIF(TRIM(name), '') ORDER BY (id = keeper_id) DESC, last_activity_at DESC NULLS LAST) FILTER (WHERE NULLIF(TRIM(name), '') IS NOT NULL))[1] AS best_name,
    (ARRAY_AGG(NULLIF(TRIM(email), '') ORDER BY (id = keeper_id) DESC, last_activity_at DESC NULLS LAST) FILTER (WHERE NULLIF(TRIM(email), '') IS NOT NULL))[1] AS best_email,
    MIN(first_seen_at) AS min_first_seen,
    MAX(last_activity_at) AS max_last_activity
  FROM pg_temp_customer_merges
  GROUP BY keeper_id
  HAVING COUNT(*) > 1
)
UPDATE customers c
SET
  name = COALESCE(r.best_name, c.name),
  email = COALESCE(r.best_email, c.email),
  first_seen_at = LEAST(c.first_seen_at, r.min_first_seen),
  last_activity_at = GREATEST(c.last_activity_at, r.max_last_activity)
FROM rollups r
WHERE c.id = r.keeper_id;

UPDATE bookings b
SET customer_id = m.keeper_id
FROM pg_temp_customer_merges m
WHERE b.customer_id = m.id AND m.id <> m.keeper_id;

UPDATE leads l
SET customer_id = m.keeper_id
FROM pg_temp_customer_merges m
WHERE l.customer_id = m.id AND m.id <> m.keeper_id;

UPDATE quotations q
SET customer_id = m.keeper_id
FROM pg_temp_customer_merges m
WHERE q.customer_id = m.id AND m.id <> m.keeper_id;

DELETE FROM customers c
USING pg_temp_customer_merges m
WHERE c.id = m.id AND m.id <> m.keeper_id;

-- Step 2: Update all remaining CRM contact phones to canonical +91XXXXXXXXXX.
UPDATE customers
SET phone = pg_temp.canonical_phone(phone)
WHERE phone IS NOT NULL
  AND phone <> ''
  AND pg_temp.canonical_phone(phone) <> ''
  AND phone IS DISTINCT FROM pg_temp.canonical_phone(phone);

UPDATE leads
SET phone = pg_temp.canonical_phone(phone)
WHERE phone IS NOT NULL
  AND phone <> ''
  AND pg_temp.canonical_phone(phone) <> ''
  AND phone IS DISTINCT FROM pg_temp.canonical_phone(phone);

UPDATE bookings
SET phone = pg_temp.canonical_phone(phone)
WHERE phone IS NOT NULL
  AND phone <> ''
  AND pg_temp.canonical_phone(phone) <> ''
  AND phone IS DISTINCT FROM pg_temp.canonical_phone(phone);

UPDATE quotations
SET phone = pg_temp.canonical_phone(phone)
WHERE phone IS NOT NULL
  AND phone <> ''
  AND pg_temp.canonical_phone(phone) <> ''
  AND phone IS DISTINCT FROM pg_temp.canonical_phone(phone);

-- Step 3: Backfill drifted converted leads from their linked booking.
UPDATE leads l
SET
  customer_name = COALESCE(NULLIF(b.customer_name, ''), l.customer_name),
  email = COALESCE(b.email, l.email),
  phone = COALESCE(NULLIF(b.phone, ''), l.phone),
  interest = COALESCE(NULLIF(b.trip, ''), l.interest),
  departure_date = COALESCE(NULLIF(b.departure, ''), l.departure_date),
  travelers = COALESCE(NULLIF(b.members, 0), l.travelers),
  updated_at = NOW()
FROM bookings b
WHERE l.tenant_id = b.tenant_id
  AND l.deleted IS NOT TRUE
  AND b.deleted IS NOT TRUE
  AND (
    (l.converted_booking_id IS NOT NULL AND l.converted_booking_id = b.booking_id)
    OR b.lead_id = l.id
  )
  AND (
    l.travelers IS DISTINCT FROM NULLIF(b.members, 0)
    OR COALESCE(l.departure_date, '') IS DISTINCT FROM COALESCE(b.departure, '')
    OR COALESCE(l.interest, '') IS DISTINCT FROM COALESCE(b.trip, '')
    OR COALESCE(l.customer_name, '') IS DISTINCT FROM COALESCE(b.customer_name, '')
    OR COALESCE(l.phone, '') IS DISTINCT FROM COALESCE(b.phone, '')
  );

-- Step 4: Mark past 'Booked' bookings as 'Completed' (IST calendar date).
UPDATE bookings
SET
  travel_status = 'Completed',
  updated_at = TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
WHERE deleted = FALSE
  AND travel_status = 'Booked'
  AND departure ~ '^\d{4}-\d{2}-\d{2}'
  AND LEFT(departure, 10) < TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD');

DROP FUNCTION IF EXISTS pg_temp.canonical_phone(TEXT);
