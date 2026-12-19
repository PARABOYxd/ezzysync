-- Migration 037: Mark personal / B2B contacts as "Not a Lead" with reversible restore
ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS not_a_lead BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS not_a_lead_at TIMESTAMPTZ DEFAULT NULL;

CREATE TABLE IF NOT EXISTS whatsapp_non_leads (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  phone_key TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  marked_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, phone_key)
);

CREATE INDEX IF NOT EXISTS idx_leads_not_a_lead
  ON leads(tenant_id, not_a_lead, not_a_lead_at DESC)
  WHERE not_a_lead = TRUE;
