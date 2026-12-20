-- Track exact completion timestamp on follow_up_logs so "All (Today)" shows
-- tasks completed today even if they were scheduled days earlier.
ALTER TABLE follow_up_logs ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_follow_up_logs_completed_at
  ON follow_up_logs(tenant_id, COALESCE(completed_at, created_at) DESC)
  WHERE status = 'done';
