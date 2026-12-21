-- Counts wrong password-reset codes per account. The per-IP rate limit alone
-- let a guesser spread attempts across addresses; after 5 misses the code is
-- cleared and a new one has to be requested.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS reset_otp_attempts INT NOT NULL DEFAULT 0;
