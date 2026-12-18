-- Migration 031: Hotel PMS Foundation (Phase 1)
-- 1. Adds property_type ('own' | 'vendor') and description to hotels.
-- 2. Adds hotel_seasonal_rates for date-range & percentage tariff rules.
-- 3. Adds hotel_room_allocations as single source of truth for availability,
--    CRM booking/lead sync, and (Phase 2) calendar & P&L reporting.
-- 4. Backfills active existing bookings that already carry hotel check-in/out dates.

ALTER TABLE hotels
  ADD COLUMN IF NOT EXISTS property_type TEXT NOT NULL DEFAULT 'vendor',
  ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS hotel_seasonal_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  hotel_id UUID NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  room_type TEXT NOT NULL DEFAULT '',
  season_name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  adjustment_type TEXT NOT NULL DEFAULT 'fixed', -- 'fixed' | 'percent'
  selling_price NUMERIC(12,2) DEFAULT NULL,
  cost_price NUMERIC(12,2) DEFAULT NULL,
  percent_delta NUMERIC(6,2) DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hotel_seasonal_rates_lookup
  ON hotel_seasonal_rates(tenant_id, hotel_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS hotel_room_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  hotel_id UUID NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  stay_index INT NOT NULL DEFAULT 0,
  room_type TEXT NOT NULL,
  room_unit TEXT DEFAULT '',
  rooms_count INT NOT NULL DEFAULT 1,
  source_type TEXT NOT NULL DEFAULT 'crm_booking', -- 'crm_booking' | 'crm_lead_hold' | 'vendor_b2b' | 'direct_walkin' | 'blocked'
  guest_name TEXT DEFAULT '',
  guest_phone TEXT DEFAULT '',
  external_vendor_name TEXT DEFAULT '',
  check_in DATE NOT NULL,
  check_out DATE NOT NULL,
  rack_rate_per_night NUMERIC(12,2) NOT NULL DEFAULT 0,
  custom_rate_per_night NUMERIC(12,2) NOT NULL DEFAULT 0,
  cost_per_night NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_revenue NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_profit NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'Pending',
  confirmation_no TEXT DEFAULT '',
  meal_plan TEXT DEFAULT 'CP',
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Confirmed', -- 'Hold' | 'Confirmed' | 'Checked-In' | 'Checked-Out' | 'Cancelled'
  created_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hotel_alloc_dates
  ON hotel_room_allocations(tenant_id, hotel_id, check_in, check_out);

CREATE INDEX IF NOT EXISTS idx_hotel_alloc_booking
  ON hotel_room_allocations(tenant_id, booking_id);

-- Backfill existing non-deleted, non-cancelled bookings that have valid hotel stays.
INSERT INTO hotel_room_allocations (
  tenant_id, hotel_id, booking_id, stay_index, room_type, rooms_count,
  source_type, guest_name, guest_phone, check_in, check_out,
  confirmation_no, meal_plan, status, created_by
)
SELECT
  b.tenant_id,
  (stay->>'hotelId')::uuid,
  b.id,
  (ord - 1)::int,
  COALESCE(NULLIF(TRIM(stay->>'roomCategory'), ''), 'Standard Room'),
  GREATEST(1, COALESCE(NULLIF(regexp_replace(COALESCE(stay->>'roomsCount', ''), '[^0-9]', '', 'g'), '')::int, 1)),
  'crm_booking',
  COALESCE(b.customer_name, ''),
  COALESCE(b.phone, ''),
  (stay->>'hotelCheckIn')::date,
  (stay->>'hotelCheckOut')::date,
  COALESCE(stay->>'hotelConfirmationNo', ''),
  COALESCE(NULLIF(stay->>'mealPlan', ''), 'CP'),
  CASE
    WHEN COALESCE(stay->>'hotelBookingStatus', 'Pending') = 'Cancelled' THEN 'Cancelled'
    WHEN COALESCE(stay->>'hotelBookingStatus', 'Pending') = 'Confirmed' THEN 'Confirmed'
    ELSE 'Hold'
  END,
  COALESCE(b.created_by, 'System')
FROM bookings b
CROSS JOIN LATERAL jsonb_array_elements(
  CASE
    WHEN jsonb_typeof(b.hotels_stay) = 'array' AND jsonb_array_length(b.hotels_stay) > 0 THEN b.hotels_stay
    WHEN b.hotel_id IS NOT NULL THEN jsonb_build_array(jsonb_build_object(
      'hotelId', b.hotel_id::text,
      'roomCategory', COALESCE(b.room_category, ''),
      'hotelCheckIn', b.hotel_check_in::text,
      'hotelCheckOut', b.hotel_check_out::text,
      'hotelConfirmationNo', COALESCE(b.hotel_confirmation_no, ''),
      'hotelBookingStatus', COALESCE(b.hotel_booking_status, 'Pending'),
      'mealPlan', COALESCE(b.meal_plan, 'CP')
    ))
    ELSE '[]'::jsonb
  END
) WITH ORDINALITY AS t(stay, ord)
WHERE b.deleted = FALSE
  AND b.travel_status NOT IN ('Cancelled', 'Refunded')
  AND (stay->>'hotelId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (SELECT 1 FROM hotels h WHERE h.tenant_id = b.tenant_id AND h.id = (stay->>'hotelId')::uuid)
  AND (stay->>'hotelCheckIn') ~ '^\d{4}-\d{2}-\d{2}'
  AND (stay->>'hotelCheckOut') ~ '^\d{4}-\d{2}-\d{2}'
  AND (stay->>'hotelCheckOut')::date > (stay->>'hotelCheckIn')::date
  AND NOT EXISTS (
    SELECT 1 FROM hotel_room_allocations a
    WHERE a.tenant_id = b.tenant_id AND a.booking_id = b.id AND a.stay_index = (ord - 1)::int
  );
