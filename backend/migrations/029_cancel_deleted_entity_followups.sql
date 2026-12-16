-- Migration 029: Clean up any pending follow-ups belonging to soft-deleted leads,
-- soft-deleted bookings, or deleted WhatsApp chats so ghost rows stop showing
-- in Follow-ups, Notification Bell, and daily digest emails.

UPDATE follow_up_logs f
SET status = 'cancelled'
FROM leads l
WHERE f.lead_id = l.id
  AND l.deleted IS TRUE
  AND f.status = 'pending';

UPDATE follow_up_logs f
SET status = 'cancelled'
FROM bookings b
WHERE f.booking_id = b.id
  AND b.deleted IS TRUE
  AND f.status = 'pending';

UPDATE follow_up_logs f
SET status = 'cancelled'
WHERE f.lead_id IS NULL
  AND f.booking_id IS NULL
  AND (
    f.chat_id IS NULL
    OR NOT EXISTS (SELECT 1 FROM whatsapp_chats c WHERE c.id = f.chat_id)
  )
  AND f.status = 'pending';
