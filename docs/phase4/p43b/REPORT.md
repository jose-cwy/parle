# P4.3b — Final Privacy Verification and Closure

Date: 2026-12-20
Branch: `recovery/phase4-restore`
This is a technical privacy review. It is not professional legal approval.

## 1. Verdict — COMPLETE

Isolated stored-data checks confirmed memory deletion/reset, deleted-conversation privacy, guest server records, and fresh-migrate guest send. Remaining items are external release blockers.

## 2. Memory deletion and reset evidence

Isolated origin `http://127.0.0.1:3220`, synthetic DB `127.0.0.1` / `br-synthetic-local-only`.

- Settings-equivalent `DELETE /api/user/living-profile` removed Kendra from the encrypted `user_living_profile` payload and kept Mei.
- Tombstone `situation::person:n:kendra` persisted. A later persist of extracted `person:kendra` did not restore Kendra. Stubbed session-end remention of Kendra also left the fact absent and the tombstone present.
- `POST /api/user/parle-settings` reset deleted the living-profile row.
- Seeded last-session summary was readable, then `DELETE /api/user/last-session-summary` set `users.last_session_summary` to null and bumped `last_session_summary_rev` from 0 to 1.
- Memory off persisted `memory_enabled=false`, kept stored facts, skipped extraction (`memory_off`), and wrote no summary. Re-enable persisted `memory_enabled=true` and stubbed extraction of Priya succeeded.
- Gated P3.3b tests need `RUN_P33B_BROWSER=1` and seeded eligible facts. After seeding, desktop fact removal and mobile Remove access passed against the live origin.

Evidence: `docs/phase4/p43b/evidence/live-verification.json`

## 3. Deleted conversation privacy evidence

- Soft delete set `conversations.status='deleted'` and left encrypted `conversation_messages` in place.
- `GET /api/conversations/:id`, restore to active, and send all returned 404. The conversation was absent from active and `status=deleted` lists. Another user also received 404.
- `POST /api/chat/session-end` skipped with `not_found`. Stubbed extraction from a deleted conversation did not write Jordan.
- Living-profile facts seeded before conversation delete remained afterwards.
- Account deletion removed the user row, the soft-deleted conversation, its messages, and the living-profile row.

Privacy wording now states that a deleted signed-in conversation cannot be reopened, encrypted records can remain until account deletion, and remembered notes extracted earlier are not removed by conversation deletion.

## 4. Guest retention findings

Ordinary guest-send stored:
- `anonymous_sessions`: session token, mode, message count, `training_eligible=true`
- `anonymous_messages`: encrypted email/phone-scrubbed user and assistant text, plus `training_content`

Why: `guest-send` calls `logGuestTrainingExchange` after a persisted reply. Names and other personal content remain. Admin metrics count guest sessions. No in-repo job reads these rows for model training.

No expiry/TTL columns exist. No application cleanup job deletes these rows. Clearing browser history removes local IndexedDB guest chats and local guest storage only. Server guest records, usage records, and provider copies remain.

Undefined guest retention is a release-policy blocker. The privacy notice now states that no automatic expiry or cleanup period is defined, without inventing a deletion guarantee.

Fresh synthetic migrate created `anonymous_sessions` and `anonymous_messages`. Guest-send on that database returned 200 and stored scrubbed encrypted rows without runtime schema creation.

Evidence: `docs/phase4/p43b/evidence/fresh-guest.json`

## 5. Changes made, if any

- Privacy notice: undefined guest-server retention; deleted signed-in conversations cannot be reopened; remembered notes survive conversation deletion.
- Claim register: P4.3b retention and deleted-conversation rows; development vs production vs proposed-release note.
- Unit assertions for the new privacy sentences.
- Verification scripts and evidence under `docs/phase4/p43b/`.

No deletion-architecture, prompt, extractor, compiler, or memory-identity changes.

## 6. Exact test results and integrity verification

- Live stored-data verification: pass
- Fresh-migrate guest-send: pass
- Unit privacy/guest/memory ops: 30/30
- Integration memory control and session-end: 2/2
- Playwright privacy + memory + gated living-profile: 20 tests, 17 pass, 0 fail, 3 viewport skips
- P3.3b desktop fact removal rerun after reseed: 1/1
- Crisis first-message desktop+mobile: 2/2
- Cross-user isolation desktop+mobile: 2/2
- Frozen integrity: allMatch true

Log: `docs/phase4/p43b/logs/test-results.txt`

## 7. Remaining external release blockers

- Guest server-record retention period is undefined.
- OpenAI account-specific retention, Zero Data Retention, and training opt-in were not verified.
- Production hosting, production memory cutover, and production database contents were not accessed.
- Browser speech-vendor retention remains unverified.
- Backups, logs, analytics, and provider copies remain outside application deletion.
- This review is not legal approval.

## 8. Recommended next action

Founder review of the P4.3/P4.3b privacy notice and claim register. Define a guest-record retention policy before release. Do not start P4.4 until that review. Keep production verification and legal review as separate tracked work.
