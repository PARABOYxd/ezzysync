-- B2B Partner bookings (Own vs B2B, guest cash collection, partner settlement ledger)
-- and multi-date boarding window on tour batches (e.g. 26 Dec Delhi + 27 Dec Rishikesh).

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS booking_type TEXT NOT NULL DEFAULT 'own',
  ADD COLUMN IF NOT EXISTS b2b_partner_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS b2b_partner_phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guest_collect_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS guest_collected_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_bookings_tenant_b2b
  ON bookings(tenant_id, booking_type, b2b_partner_name)
  WHERE deleted = FALSE;

ALTER TABLE tour_batches
  ADD COLUMN IF NOT EXISTS boarding_end_date TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS b2b_partner_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  partner_key TEXT NOT NULL,
  partner_name TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'received', -- 'received' (partner paid agency) | 'paid_to_partner' (agency refunded excess)
  amount NUMERIC(12,2) NOT NULL,
  method TEXT NOT NULL DEFAULT 'Bank Transfer',
  reference TEXT NOT NULL DEFAULT '',
  settled_on TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_b2b_settlements_tenant_partner
  ON b2b_partner_settlements(tenant_id, partner_key, settled_on DESC);
