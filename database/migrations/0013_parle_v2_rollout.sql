-- Additive V2 write/UI rollout control. Default disabled. Fail-closed if missing.
-- Separate from parle_legacy_write_barrier and parle_ops_controls (generation).
-- Does not rewrite chat_memory or conversation rows.

CREATE TABLE IF NOT EXISTS parle_v2_rollout (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  epoch BIGINT NOT NULL DEFAULT 0 CHECK (epoch >= 0),
  reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO parle_v2_rollout (key, enabled, epoch, reason)
VALUES
  ('writes', FALSE, 0, 'default_off'),
  ('ui', FALSE, 0, 'default_off')
ON CONFLICT (key) DO NOTHING;
