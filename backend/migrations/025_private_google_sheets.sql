-- Migration 025: Private Google Sheets OAuth & enhanced lead sync.
--
-- Replaces public CSV link sharing with per-tenant Google OAuth 2.0
-- (`spreadsheets.readonly`), worksheet selection, full CRM field mapping
-- (including budget & custom fields), duplicate handling (skip or update),
-- and configurable background sync intervals.

CREATE TABLE IF NOT EXISTS google_sheets_connections (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL,
  refresh_token_encrypted TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT 'https://www.googleapis.com/auth/spreadsheets.readonly',
  status TEXT NOT NULL DEFAULT 'connected', -- 'connected' | 'expired' | 'revoked'
  last_error TEXT NOT NULL DEFAULT '',
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE lead_sheets
  ADD COLUMN IF NOT EXISTS spreadsheet_title TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sheet_tab_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS duplicate_action TEXT NOT NULL DEFAULT 'skip',
  ADD COLUMN IF NOT EXISTS auto_sync BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sync_interval_minutes INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS custom_field_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS row_hashes JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_summary JSONB DEFAULT NULL;

ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS budget TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS lead_sheet_id UUID REFERENCES lead_sheets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_record_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_leads_sheet_record
  ON leads(tenant_id, lead_sheet_id, source_record_id)
  WHERE lead_sheet_id IS NOT NULL AND source_record_id <> '';
