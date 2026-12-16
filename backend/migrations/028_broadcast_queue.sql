-- Migration 028: Background broadcast queue status & per-recipient progress tracking.
-- Allows up to 200 leads per broadcast to queue asynchronously without hitting
-- the browser HTTP timeout, supports pause/cancel and resume on server restart,
-- and tracks rolling 24-hour recipient counts against daily limits.

ALTER TABLE broadcast_logs
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS failed_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE broadcast_recipients
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'sent',
  ADD COLUMN IF NOT EXISTS lead_code TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Backfill any pre-existing failed rows so their status reflects failed accurately.
UPDATE broadcast_recipients
SET status = 'failed'
WHERE sent = FALSE AND status = 'sent';

CREATE INDEX IF NOT EXISTS idx_broadcast_logs_active
  ON broadcast_logs(tenant_id, created_at)
  WHERE status IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_pending
  ON broadcast_recipients(broadcast_id, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_quota
  ON broadcast_recipients(tenant_id, created_at DESC)
  WHERE status IN ('sent', 'pending');
