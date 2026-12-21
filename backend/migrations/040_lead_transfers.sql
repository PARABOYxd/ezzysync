CREATE TABLE IF NOT EXISTS lead_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_uuid UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  lead_id TEXT NOT NULL,
  from_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  from_user_name TEXT NOT NULL DEFAULT '',
  to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  to_user_name TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  declined_by_target BOOLEAN NOT NULL DEFAULT FALSE,
  decline_reason TEXT,
  declined_at TIMESTAMPTZ,
  declined_by_names TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  accepted_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  accepted_by_name TEXT,
  resolved_by_name TEXT,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_transfers_one_pending_per_lead
  ON lead_transfers(tenant_id, lead_uuid)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_lead_transfers_tenant_status
  ON lead_transfers(tenant_id, status, created_at DESC);
