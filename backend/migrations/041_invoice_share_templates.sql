-- Per-tenant customizable message templates when sharing invoices via Email or WhatsApp
ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS invoice_email_subject TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS invoice_email_body TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS invoice_whatsapp_message TEXT DEFAULT NULL;
