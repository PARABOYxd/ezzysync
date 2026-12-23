-- Add optional Boys & Girls traveler breakdown counts on bookings
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS boys_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS girls_count INTEGER NOT NULL DEFAULT 0;
