-- Migration 034: Per-user access restriction (admin can block/restore a team member login without deleting history)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_restricted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS restricted_at TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS restricted_reason TEXT DEFAULT NULL;
