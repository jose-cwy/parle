-- P3.3e memory lifecycle integrity. Local/synthetic only unless separately authorized.
-- last_session_summary_rev: CAS for last-session notes, including clear-when-already-NULL.
-- memory_generation: invalidate in-flight extract/summary after settings or reset.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_session_summary_rev INTEGER NOT NULL DEFAULT 0;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS memory_generation INTEGER NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION parle_bump_memory_generation()
RETURNS trigger AS $$
BEGIN
  IF NEW.memory_enabled IS DISTINCT FROM OLD.memory_enabled
     OR NEW.personalisation_enabled IS DISTINCT FROM OLD.personalisation_enabled THEN
    NEW.memory_generation := COALESCE(OLD.memory_generation, 0) + 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_memory_generation ON users;
CREATE TRIGGER trg_users_memory_generation
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE PROCEDURE parle_bump_memory_generation();
