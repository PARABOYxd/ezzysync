-- Migration 033: Allow pinning priority WhatsApp chats to top of inbox
ALTER TABLE whatsapp_chats
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ DEFAULT NULL;
