-- Migration 049: a WhatsApp message id is unique per agency, not everywhere.
--
-- WhatsApp gives a message one id on both sides. When two agencies on this
-- platform wrote to each other, the second copy hit the global unique rule and
-- was dropped, so the receiver saw an empty thread.

CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_messages_tenant_msg_id_uniq
  ON whatsapp_messages (tenant_id, message_id);

DO $$
DECLARE
  old RECORD;
BEGIN
  FOR old IN
    SELECT c.relname AS index_name, con.conname AS constraint_name
      FROM pg_index i
      JOIN pg_class c ON c.oid = i.indexrelid
      LEFT JOIN pg_constraint con ON con.conindid = i.indexrelid
     WHERE i.indrelid = 'whatsapp_messages'::regclass
       AND i.indisunique
       AND pg_get_indexdef(i.indexrelid) LIKE '%(message_id)%'
  LOOP
    IF old.constraint_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE whatsapp_messages DROP CONSTRAINT %I', old.constraint_name);
    ELSE
      EXECUTE format('DROP INDEX %I', old.index_name);
    END IF;
  END LOOP;
END $$;
