-- Additive Chapters metadata. Media bytes live outside Postgres.
-- Applied automatically in local/synthetic runtimes via ensureChaptersSchema.
-- Not authorized for production Neon in P3.7c.3.

CREATE TABLE IF NOT EXISTS parle_chapters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('video', 'audio')),
  mime TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  byte_size INTEGER NOT NULL,
  title_enc TEXT,
  recorded_at TIMESTAMPTZ NOT NULL,
  object_key TEXT NOT NULL,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parle_chapters_user_recorded
  ON parle_chapters (user_id, recorded_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_parle_chapters_idempotency
  ON parle_chapters (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
