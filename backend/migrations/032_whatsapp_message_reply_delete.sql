-- Migration 032: WhatsApp message reply/quote metadata, forward flag, and soft-delete marker
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS quoted_sender TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS quoted_text TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS is_forwarded BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
