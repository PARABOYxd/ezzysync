-- Migration 039: Store per-message 32-byte WhatsApp messageSecret (base64) to decrypt SecretEncryptedMessage edits/updates
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS message_secret TEXT DEFAULT NULL;
