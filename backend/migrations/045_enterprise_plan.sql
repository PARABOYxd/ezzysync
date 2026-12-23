-- Migration 045: an assignable Enterprise plan.
--
-- Enterprise is sold by the team (no online checkout) and assigned by a super
-- admin. tenants.plan_id references plans(id), so the row has to exist or the
-- assignment fails. Unlimited logins and bookings; a large AI allowance that
-- support can top up through the AI Wallet for heavier users.

INSERT INTO plans (id, name, max_bookings, max_team_members, can_download_invoice, can_send_whatsapp,
                   can_connect_gmail, can_view_audit_logs, can_export_reports, can_use_ai, ai_actions_per_month)
VALUES ('ENTERPRISE', 'Enterprise', -1, -1, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, 25000)
ON CONFLICT (id) DO NOTHING;
