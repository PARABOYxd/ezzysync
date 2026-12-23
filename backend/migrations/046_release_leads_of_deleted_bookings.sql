-- Migration 046: free leads still tied to a deleted booking.
--
-- Deleting a booking used to leave its lead "Won" with the deleted booking's
-- id on it, so the lead could not be converted, transferred or marked "Not a
-- Lead" again. Deleting now releases the lead (leadRepository
-- .releaseLeadsOfDeletedBooking); this does the same for bookings deleted
-- before that. Cancelled bookings still exist, so their leads are untouched.

WITH stuck AS (
  SELECT l.id, b.booking_id
    FROM leads l
    JOIN bookings b ON b.tenant_id = l.tenant_id AND b.booking_id = l.converted_booking_id
   WHERE b.deleted = TRUE AND l.deleted IS NOT TRUE
), released AS (
  UPDATE leads l
     SET converted_booking_id = NULL,
         stage = CASE WHEN l.stage = 'Won' THEN 'Negotiating' ELSE l.stage END,
         updated_at = now()
    FROM stuck s
   WHERE l.id = s.id
  RETURNING l.id, l.tenant_id, s.booking_id
)
INSERT INTO follow_up_logs (tenant_id, lead_id, note, activity_type, created_by, status, completed_at)
SELECT tenant_id, id, 'Booking #' || booking_id || ' was deleted. Lead is open again.', 'note', 'System', 'done', now()
  FROM released;
