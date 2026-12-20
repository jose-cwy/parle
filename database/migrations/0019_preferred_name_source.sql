-- Display-name source for deliberately chosen names.
-- Additive and locally testable. Not authorized for production or Neon in P4.2-R2.
-- Compatibility: existing rows keep preferred_name; NULL source means the name
-- was not recorded as a Settings choice. Chosen names, including email local-parts,
-- are preserved once source is 'settings'. Generic greetings remain when no chosen
-- name exists. Application requests must not ALTER this column at runtime.

ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_name_source VARCHAR(32);
