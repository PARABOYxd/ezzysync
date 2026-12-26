-- Migration 047: AI switches, the 3-per-customer auto-fill cap, and trials
-- that were promised 30 days.
--
-- 1. Trials. The default trial is now 14 days (it was 30). Without a stored
--    end date a trial is measured from created_at, so everyone already on
--    trial would lose up to 16 days the moment this ships. Their old end date
--    is written down here; only agencies created after this get 14 days.
UPDATE tenants
   SET plan_expires_at = created_at + ((30 + COALESCE(trial_extended_days, 0)) * INTERVAL '1 day')
 WHERE plan_expires_at IS NULL
   AND created_at IS NOT NULL
   AND (plan_id IS NULL OR plan_id IN ('FREE', 'TRIAL'));

-- 2. AI switches (Settings > AI Control). These govern the AI that runs on its
--    own; AI buttons a person presses are not affected.
--      ai_autopilot_enabled  master switch over the per-chat "AI Mode"
--      ai_autofill_enabled   filling lead details from the conversation
--      ai_choice_at          when a paying agency answered "keep AI on?".
--                            NULL on a paid plan = not answered = both off.
--      ai_notice_pending     the one-time "auto-fill uses credits" notice
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ai_autopilot_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ai_autofill_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ai_choice_at TIMESTAMPTZ;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ai_notice_pending BOOLEAN NOT NULL DEFAULT FALSE;

-- Agencies already using the CRM: nothing changes for them except the notice.
INSERT INTO settings (tenant_id) SELECT id FROM tenants ON CONFLICT (tenant_id) DO NOTHING;
UPDATE settings SET ai_notice_pending = TRUE;

-- Those already on a paid plan are not asked; their AI keeps running.
UPDATE settings s
   SET ai_choice_at = now()
  FROM tenants t
 WHERE t.id = s.tenant_id
   AND t.plan_id IS NOT NULL AND t.plan_id NOT IN ('FREE', 'TRIAL');

-- On the Cloud API, Autopilot was held off by whatsapp_ai_auto_reply (default
-- FALSE, with no switch on screen). The new switch replaces that check, so for
-- agencies using only the Cloud API it starts OFF - otherwise AI would begin
-- answering customers it never answered before.
UPDATE settings s
   SET ai_autopilot_enabled = FALSE
 WHERE COALESCE(s.whatsapp_phone_number_id, '') <> ''
   AND s.whatsapp_ai_auto_reply IS FALSE
   AND NOT EXISTS (
     SELECT 1 FROM whatsapp_sessions w
      WHERE w.tenant_id = s.tenant_id AND w.status IN ('connected', 'connecting')
   );

-- 3. AI fills in a customer's details at most three times (leadService).
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ai_autofill_count SMALLINT NOT NULL DEFAULT 0;
