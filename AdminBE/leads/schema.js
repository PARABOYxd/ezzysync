const { query } = require('../db');

/**
 * Tables of the admin's own leads inbox. All start with "admin_" and none
 * belong to the CRM: agencies' leads and chats are never read or written here.
 */
async function initLeadsSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS admin_leads (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL DEFAULT '',
      agency_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      phone_key TEXT,
      email TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      wa_jid TEXT,
      source TEXT NOT NULL CHECK (source IN ('walkthrough', 'whatsapp')),
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'talking', 'demo', 'customer', 'closed', 'ignored')),
      notes TEXT NOT NULL DEFAULT '',
      unread INT NOT NULL DEFAULT 0,
      last_message TEXT NOT NULL DEFAULT '',
      last_direction TEXT,
      last_message_at TIMESTAMPTZ,
      ai_draft TEXT NOT NULL DEFAULT '',
      ai_note TEXT NOT NULL DEFAULT '',
      needs_human BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_leads_phone ON admin_leads (phone_key) WHERE phone_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_leads_jid ON admin_leads (wa_jid) WHERE wa_jid IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_admin_leads_recent ON admin_leads ((COALESCE(last_message_at, created_at)) DESC);

    CREATE TABLE IF NOT EXISTS admin_lead_requests (
      request_id UUID PRIMARY KEY REFERENCES walkthrough_requests(id) ON DELETE CASCADE,
      lead_id UUID NOT NULL REFERENCES admin_leads(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_admin_lead_requests_lead ON admin_lead_requests (lead_id);

    CREATE TABLE IF NOT EXISTS admin_lead_messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      lead_id UUID NOT NULL REFERENCES admin_leads(id) ON DELETE CASCADE,
      direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
      sent_from TEXT NOT NULL CHECK (sent_from IN ('lead', 'admin', 'phone')),
      text TEXT NOT NULL,
      ai_written BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'received',
      wa_message_id TEXT UNIQUE,
      seq BIGINT GENERATED ALWAYS AS IDENTITY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_admin_lead_messages_lead ON admin_lead_messages (lead_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS admin_whatsapp_session (
      id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      linked BOOLEAN NOT NULL DEFAULT FALSE,
      phone TEXT NOT NULL DEFAULT '',
      auto_draft BOOLEAN NOT NULL DEFAULT TRUE,
      skip_saved_contacts BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    INSERT INTO admin_whatsapp_session (id) VALUES (1) ON CONFLICT DO NOTHING;

    CREATE TABLE IF NOT EXISTS admin_whatsapp_auth (
      category TEXT NOT NULL,
      key_id TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (category, key_id)
    );

    CREATE TABLE IF NOT EXISTS admin_whatsapp_contacts (
      phone_key TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
  `);
}

module.exports = { initLeadsSchema };
