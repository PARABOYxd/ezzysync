-- Migration 044: Starter / Growth plans, extra seats, GST-aware payments and the AI Wallet.
--
-- Plans are now sold as Starter (3 logins, 2,000 AI credits) and Growth
-- (10 logins, 8,000 AI credits), every feature on both. SOLO and PRO stay in
-- the table untouched: existing customers keep renewing them at their old
-- price, they just are not offered to anyone new (see config/planCatalog.js).
--
-- "AI actions" become weighted AI credits. The monthly allowance still lives
-- in ai_usage_monthly; anything beyond it is paid from the tenant's AI Wallet,
-- a prepaid balance bought in packs that never expires.

INSERT INTO plans (id, name, max_bookings, max_team_members, can_download_invoice, can_send_whatsapp,
                   can_connect_gmail, can_view_audit_logs, can_export_reports, can_use_ai, ai_actions_per_month)
VALUES
  ('STARTER', 'Starter', -1, 3, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, 2000),
  ('GROWTH', 'Growth', -1, 10, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, 8000)
ON CONFLICT (id) DO UPDATE
  SET name = EXCLUDED.name,
      max_bookings = EXCLUDED.max_bookings,
      max_team_members = EXCLUDED.max_team_members,
      can_use_ai = EXCLUDED.can_use_ai,
      ai_actions_per_month = EXCLUDED.ai_actions_per_month;

-- Seats bought on top of the plan's included logins. Set by support / super
-- admin for now; self-serve seat purchase can write the same column later.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS extra_seats INTEGER NOT NULL DEFAULT 0;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenants_extra_seats_nonnegative') THEN
    ALTER TABLE tenants ADD CONSTRAINT tenants_extra_seats_nonnegative CHECK (extra_seats >= 0);
  END IF;
END $$;

-- What a payment bought, and how the charged amount splits into price + GST.
-- `amount` stays the total Razorpay charged, so existing reports keep working.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'subscription';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS billing_cycle TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS credits INTEGER;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS base_amount INTEGER;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gst_amount INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_kind_valid') THEN
    ALTER TABLE payments ADD CONSTRAINT payments_kind_valid CHECK (kind IN ('subscription', 'ai_wallet'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_billing_cycle_valid') THEN
    ALTER TABLE payments ADD CONSTRAINT payments_billing_cycle_valid CHECK (billing_cycle IS NULL OR billing_cycle IN ('month', 'year'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS ai_wallets (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every movement of wallet credits. `credits` is signed: + for top-ups,
-- refunds and positive adjustments, - for debits and negative adjustments.
CREATE TABLE IF NOT EXISTS ai_wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('topup', 'debit', 'refund', 'adjustment')),
  credits INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  order_id TEXT,
  feature TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_wallet_txn_tenant ON ai_wallet_transactions (tenant_id, created_at DESC);

-- One top-up per paid order, however many times verify and the webhook race.
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_wallet_topup_order
  ON ai_wallet_transactions (order_id) WHERE type = 'topup';
