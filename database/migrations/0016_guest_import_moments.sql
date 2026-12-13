-- Local/rehearsal: idempotent guest Moment import keys.
-- Do not apply in production without approval.

ALTER TABLE parle_moments
  ADD COLUMN IF NOT EXISTS guest_source_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_parle_moments_guest_source
  ON parle_moments (user_id, guest_source_key)
  WHERE guest_source_key IS NOT NULL;
