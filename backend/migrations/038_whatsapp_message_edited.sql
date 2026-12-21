-- Migration 038: Track edited_at timestamp when WhatsApp messages are edited
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ DEFAULT NULL;
