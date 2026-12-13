-- Local/rehearsal Moments storage. Do not apply in production without approval.
-- Account deletion already cascades via users(id) ON DELETE CASCADE.

CREATE TABLE IF NOT EXISTS parle_moments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID,
  text_enc TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'response'
    CHECK (source IN ('response', 'excerpt')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parle_moments_user_created
  ON parle_moments (user_id, created_at DESC);

ALTER TABLE parle_moments
  DROP CONSTRAINT IF EXISTS parle_moments_conversation_fk;

ALTER TABLE parle_moments
  ADD CONSTRAINT parle_moments_conversation_fk
  FOREIGN KEY (conversation_id)
  REFERENCES conversations(id)
  ON DELETE SET NULL;
