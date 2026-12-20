# Proposed migration: `preferred_name_source`

Status: **proposed and locally applied on the isolated synthetic cluster only**. Not authorized for Neon or production in P4.2-R2.

## Why

P4.2-R found `pages/api/auth/preferred-name.js` applying `ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_name_source` during ordinary authenticated requests. That runtime schema mutation is removed.

## Repository-managed change

- Migration file: `database/migrations/0019_preferred_name_source.sql`
- Schema: `database/schema.sql` now includes `preferred_name_source VARCHAR(32)`
- Local synthetic clusters apply `0019` on create and again on reuse
- Ordinary API requests no longer alter schema
- If an older database still lacks the column, the API falls back to updating `preferred_name` only (`42703`)

## Compatibility

- Existing accounts remain compatible. A missing column does not block saving a display name.
- `NULL` source means the stored name was not recorded as a Settings choice.
- Names that merely match the email local-part stay suppressed unless `preferred_name_source = 'settings'`.
- A deliberately chosen display name, including one that matches the email local-part, is preserved after Settings save.
- Accounts with no chosen name receive a generic greeting.

## Authorization still required

Do **not** run this migration against Neon or production until separately authorized. Local verification used the isolated synthetic database only.
