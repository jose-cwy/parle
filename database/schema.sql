-- DESIRED SCHEMA SNAPSHOT (KEEP + still-deprecated REVIEW tables).
-- Editing this file does NOT change Neon. Apply deltas with:
--   node scripts/migrate.js --require-branch=<neon.branch_id>
-- See docs/database.md.

-- NeonDB / Postgres schema for Parlé (legacy Heartstrings Club names remain on some tables)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  accepted_terms_at TIMESTAMPTZ,
  accepted_terms_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS accepted_terms_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS accepted_terms_version TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_name_source VARCHAR(32);

CREATE TABLE IF NOT EXISTS diary (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE diary ADD COLUMN IF NOT EXISTS entry_date DATE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_diary_user_entry_date_unique ON diary(user_id, entry_date);

CREATE TABLE IF NOT EXISTS chat_memory (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, -- 'user' or 'assistant'
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_memory (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  memory JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gamification (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  streaks INTEGER DEFAULT 0,
  entries_count INTEGER DEFAULT 0,
  quotes_read INTEGER DEFAULT 0,
  chat_interactions INTEGER DEFAULT 0,
  badges TEXT[] DEFAULT ARRAY[]::text[]
);

CREATE TABLE IF NOT EXISTS quote_favorites (
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  quote_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quote_id)
);

CREATE TABLE IF NOT EXISTS letters_to_self (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_diary_user ON diary(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_memory(user_id);
CREATE INDEX IF NOT EXISTS idx_user_memory_updated ON user_memory(updated_at);
CREATE INDEX IF NOT EXISTS idx_quote_favorites_user ON quote_favorites(user_id);
CREATE INDEX IF NOT EXISTS idx_letters_to_self_user_completed ON letters_to_self(user_id, is_completed);

-- parlé chatbot columns (database/parle_chat.sql is superseded; see docs/database.md)
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_session_summary TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS memory_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS personalisation_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS training_consent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences_reset_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_reason VARCHAR(32);
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_answered BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS image_attach_consent_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_session_summary_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS memory_generation INTEGER NOT NULL DEFAULT 0;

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

CREATE TABLE IF NOT EXISTS session_signals (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_count INTEGER NOT NULL DEFAULT 0,
  user_avg_message_length INTEGER NOT NULL DEFAULT 0,
  avg_reply_gap_seconds INTEGER NOT NULL DEFAULT 0,
  mode_switches INTEGER NOT NULL DEFAULT 0,
  final_mode VARCHAR(64),
  silence_after_response_count INTEGER NOT NULL DEFAULT 0,
  repeat_sentiment_detected BOOLEAN NOT NULL DEFAULT FALSE,
  session_length_minutes INTEGER NOT NULL DEFAULT 0,
  training_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE session_signals ADD COLUMN IF NOT EXISTS training_eligible BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE session_signals ALTER COLUMN training_eligible SET DEFAULT TRUE;

ALTER TABLE chat_memory ADD COLUMN IF NOT EXISTS training_content TEXT;

CREATE TABLE IF NOT EXISTS anonymous_sessions (
  session_token VARCHAR(128) PRIMARY KEY,
  mode_used VARCHAR(64),
  message_count INTEGER NOT NULL DEFAULT 0,
  training_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS anonymous_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token VARCHAR(128) NOT NULL REFERENCES anonymous_sessions(session_token) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL,
  content TEXT NOT NULL,
  mode_id VARCHAR(64),
  training_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  reply_kind VARCHAR(16) NOT NULL DEFAULT 'normal',
  training_content TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE anonymous_sessions ADD COLUMN IF NOT EXISTS training_eligible BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE anonymous_messages ADD COLUMN IF NOT EXISTS mode_id VARCHAR(64);
ALTER TABLE anonymous_messages ADD COLUMN IF NOT EXISTS training_eligible BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE anonymous_messages ADD COLUMN IF NOT EXISTS reply_kind VARCHAR(16) NOT NULL DEFAULT 'normal';
ALTER TABLE anonymous_messages ADD COLUMN IF NOT EXISTS training_content TEXT;

CREATE INDEX IF NOT EXISTS idx_anonymous_messages_session ON anonymous_messages(session_token);
CREATE INDEX IF NOT EXISTS idx_anonymous_messages_training
  ON anonymous_messages(training_eligible, created_at DESC)
  WHERE training_eligible = TRUE;
CREATE INDEX IF NOT EXISTS idx_session_signals_user ON session_signals(user_id);
CREATE INDEX IF NOT EXISTS idx_session_signals_created ON session_signals(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage_tracking (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_identifier VARCHAR(64) NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_identifier, usage_date)
);

CREATE TABLE IF NOT EXISTS guest_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(320) NOT NULL,
  reason VARCHAR(32),
  session_message_count INTEGER,
  source VARCHAR(32) NOT NULL DEFAULT 'guest_chat',
  followup_due_at TIMESTAMPTZ,
  followup_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS guest_emails_email_lower_idx ON guest_emails (LOWER(email));
CREATE INDEX IF NOT EXISTS guest_emails_followup_due_idx
  ON guest_emails (followup_due_at)
  WHERE followup_sent_at IS NULL;

CREATE TABLE IF NOT EXISTS message_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  session_id VARCHAR(128),
  message_id VARCHAR(128),
  rating VARCHAR(16) NOT NULL,
  reason VARCHAR(64),
  mode_id VARCHAR(64),
  reply_excerpt TEXT,
  user_excerpt TEXT,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE message_feedback ADD COLUMN IF NOT EXISTS reason VARCHAR(64);
ALTER TABLE message_feedback ADD COLUMN IF NOT EXISTS reply_excerpt TEXT;
ALTER TABLE message_feedback ADD COLUMN IF NOT EXISTS user_excerpt TEXT;

CREATE TABLE IF NOT EXISTS product_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  session_id VARCHAR(128),
  variant VARCHAR(8),
  response VARCHAR(64) NOT NULL,
  note TEXT,
  message_count INTEGER,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE product_feedback ADD COLUMN IF NOT EXISTS dimension VARCHAR(16);
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_activated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS user_living_profile (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session_length_history (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_avg_message_length INTEGER NOT NULL DEFAULT 0,
  starting_mode VARCHAR(64),
  final_mode VARCHAR(64),
  mode_switches INTEGER NOT NULL DEFAULT 0,
  repeat_sentiment_detected BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_session_length_history_user
  ON session_length_history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_preference_profile (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferred_response_length TEXT NOT NULL DEFAULT 'medium'
    CHECK (preferred_response_length IN ('short', 'medium', 'long')),
  preferred_tone TEXT NOT NULL DEFAULT 'balanced'
    CHECK (preferred_tone IN ('warm', 'balanced', 'direct')),
  responds_well_to_questions BOOLEAN NOT NULL DEFAULT TRUE,
  prefers_validation_over_advice BOOLEAN NOT NULL DEFAULT TRUE,
  average_message_length INTEGER NOT NULL DEFAULT 0,
  average_reply_speed_seconds INTEGER NOT NULL DEFAULT 0,
  mode_switch_count INTEGER NOT NULL DEFAULT 0,
  most_used_mode VARCHAR(64) NOT NULL DEFAULT 'Just listen',
  session_count INTEGER NOT NULL DEFAULT 0,
  average_session_length_messages INTEGER NOT NULL DEFAULT 0,
  repeat_sentiment_count INTEGER NOT NULL DEFAULT 0,
  last_updated TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(64) NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  mode_id VARCHAR(64),
  session_key VARCHAR(64),
  rating VARCHAR(16),
  reason VARCHAR(64),
  dimension VARCHAR(16),
  response VARCHAR(64),
  message_count INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('applied', 'failed')),
  error TEXT
);

-- V2-B.1 conversation tables (additive). Applied via 0005 on rehearsal only.
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  title_enc TEXT,
  mode_id TEXT,
  origin TEXT NOT NULL DEFAULT 'live'
    CHECK (origin IN ('live', 'legacy_timeline', 'guest_import', 'archive_import')),
  legacy_import_key TEXT,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  timeline_revision BIGINT NOT NULL DEFAULT 0,
  UNIQUE (id, user_id)
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL,
  user_id UUID NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  seq BIGINT NOT NULL,
  text_enc TEXT NOT NULL,
  training_content_enc TEXT,
  revision_of UUID REFERENCES conversation_messages(id),
  client_message_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, seq),
  FOREIGN KEY (conversation_id, user_id)
    REFERENCES conversations (id, user_id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS conversation_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'accepted'
    CHECK (status IN ('accepted', 'streaming', 'completed', 'cancelled', 'failed')),
  lease_owner TEXT,
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  user_message_id UUID REFERENCES conversation_messages(id),
  assistant_message_id UUID REFERENCES conversation_messages(id),
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, conversation_id, idempotency_key),
  FOREIGN KEY (conversation_id, user_id)
    REFERENCES conversations (id, user_id)
    ON DELETE CASCADE
);

-- V2-D.1 wrap-copy tracking (additive). Applied via 0007 on rehearsal only.
CREATE TABLE IF NOT EXISTS user_chat_migration (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'legacy_only'
    CHECK (state IN (
      'legacy_only',
      'migrating',
      'interrupted',
      'pending_quiesce',
      'migrated'
    )),
  wrap_conversation_id UUID,
  snapshot_xmin TEXT,
  snapshot_at TIMESTAMPTZ,
  last_batch_at TIMESTAMPTZ,
  mapped_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (wrap_conversation_id, user_id)
    REFERENCES conversations (id, user_id)
);

CREATE TABLE IF NOT EXISTS conversation_legacy_map (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_memory_id INTEGER NOT NULL,
  conversation_id UUID NOT NULL,
  conversation_message_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, chat_memory_id),
  UNIQUE (conversation_message_id),
  FOREIGN KEY (chat_memory_id, user_id)
    REFERENCES chat_memory (id, user_id),
  FOREIGN KEY (conversation_id, user_id)
    REFERENCES conversations (id, user_id),
  FOREIGN KEY (conversation_message_id, conversation_id, user_id)
    REFERENCES conversation_messages (id, conversation_id, user_id)
);

-- V2-F ops generation control (additive). Applied via 0010 on rehearsal only.
CREATE TABLE IF NOT EXISTS parle_ops_controls (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (value IN ('live', 'read_only')),
  revision BIGINT NOT NULL DEFAULT 0,
  updated_by UUID NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parle_ops_control_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT NOT NULL CHECK (new_value IN ('live', 'read_only')),
  revision BIGINT NOT NULL,
  actor_id UUID NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Stage 4 rehearsal write barrier (additive). Applied via 0011 on rehearsal only.
CREATE TABLE IF NOT EXISTS parle_legacy_write_barrier (
  key TEXT PRIMARY KEY,
  frozen BOOLEAN NOT NULL DEFAULT FALSE,
  epoch BIGINT NOT NULL DEFAULT 0 CHECK (epoch >= 0),
  reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
