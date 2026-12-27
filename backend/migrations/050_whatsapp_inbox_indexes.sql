-- Performance indexes for WhatsApp Live Chat full-inbox counts and deep pagination.
-- Keeping counts accurate across 1,000+ conversations requires fast lookups on
-- chat ordering, latest non-deleted message direction, and phone-matched bookings.

CREATE INDEX IF NOT EXISTS idx_whatsapp_chats_tenant_order
  ON whatsapp_chats (tenant_id, (COALESCE(is_pinned, FALSE)) DESC, pinned_at DESC NULLS LAST, last_message_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_tenant_chat_latest
  ON whatsapp_messages (tenant_id, chat_id, message_timestamp DESC, seq DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_tenant_phone_key
  ON bookings (tenant_id, RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 10))
  WHERE deleted = FALSE;
