-- Migration 035: Store original human-readable attachment filename on WhatsApp messages
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS media_filename TEXT DEFAULT NULL;
