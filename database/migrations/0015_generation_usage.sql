-- Development/rehearsal AI token metering. Do not apply on production without approval.
-- Additive only. No message content, raw IPs, or API credentials.

CREATE TABLE IF NOT EXISTS generation_usage (
  request_id TEXT PRIMARY KEY,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'guest')),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_ref TEXT,
  conversation_id UUID,
  mode_id TEXT,
  model TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  cached_input_tokens INTEGER,
  reasoning_tokens INTEGER,
  usage_source TEXT NOT NULL CHECK (usage_source IN ('provider', 'absent', 'unavailable')),
  usage_reported BOOLEAN NOT NULL DEFAULT FALSE,
  generation_status TEXT NOT NULL
    CHECK (generation_status IN ('completed', 'incomplete', 'interrupted', 'error')),
  delivery_status TEXT NOT NULL
    CHECK (delivery_status IN ('delivered', 'not_delivered', 'unknown')),
  provider_success BOOLEAN NOT NULL DEFAULT FALSE,
  endpoint TEXT,
  provider_request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_generation_usage_created
  ON generation_usage (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_generation_usage_actor_created
  ON generation_usage (actor_kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_generation_usage_user_created
  ON generation_usage (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;
