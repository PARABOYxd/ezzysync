-- Migration 036: Keep WhatsApp profile pushName separate from saved/manual contact names
ALTER TABLE whatsapp_chats
  ADD COLUMN IF NOT EXISTS push_name TEXT NOT NULL DEFAULT '';
