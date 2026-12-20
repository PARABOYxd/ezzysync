-- Enforce 1 active scheduled follow-up per entity (booking, lead, or chat).
-- Collapse any historical duplicate status='pending' scheduled rows into status='rescheduled'
-- (preserving history logs and completed records) keeping the most recently created active task.

WITH ranked_booking AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY tenant_id, booking_id
           ORDER BY created_at DESC, id DESC
         ) AS rn
  FROM follow_up_logs
  WHERE status = 'pending'
    AND next_follow_up_date IS NOT NULL
    AND booking_id IS NOT NULL
)
UPDATE follow_up_logs f
SET status = 'rescheduled'
FROM ranked_booking rb
WHERE f.id = rb.id AND rb.rn > 1;

WITH ranked_lead AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY tenant_id, lead_id
           ORDER BY created_at DESC, id DESC
         ) AS rn
  FROM follow_up_logs
  WHERE status = 'pending'
    AND next_follow_up_date IS NOT NULL
    AND lead_id IS NOT NULL
    AND booking_id IS NULL
)
UPDATE follow_up_logs f
SET status = 'rescheduled'
FROM ranked_lead rl
WHERE f.id = rl.id AND rl.rn > 1;

WITH ranked_chat AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY tenant_id, chat_id
           ORDER BY created_at DESC, id DESC
         ) AS rn
  FROM follow_up_logs
  WHERE status = 'pending'
    AND next_follow_up_date IS NOT NULL
    AND chat_id IS NOT NULL
    AND lead_id IS NULL
    AND booking_id IS NULL
)
UPDATE follow_up_logs f
SET status = 'rescheduled'
FROM ranked_chat rc
WHERE f.id = rc.id AND rc.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_follow_up_logs_one_pending_booking
  ON follow_up_logs(tenant_id, booking_id)
  WHERE status = 'pending' AND next_follow_up_date IS NOT NULL AND booking_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_follow_up_logs_one_pending_lead
  ON follow_up_logs(tenant_id, lead_id)
  WHERE status = 'pending' AND next_follow_up_date IS NOT NULL AND lead_id IS NOT NULL AND booking_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_follow_up_logs_one_pending_chat
  ON follow_up_logs(tenant_id, chat_id)
  WHERE status = 'pending' AND next_follow_up_date IS NOT NULL AND chat_id IS NOT NULL AND lead_id IS NULL AND booking_id IS NULL;
