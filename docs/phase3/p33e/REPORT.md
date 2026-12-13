# P3.3e — Memory Lifecycle Integrity

**Verdict: PASS for development on synthetic Postgres.** Summary revision, memory generation, living-profile `updated_at` CAS, and conversation ciphertext fingerprints close the P3.3d races. Option B was not implemented. `p33c-extract-0.1` remains rejected. Zero provider calls. No Neon/production migration.

---

## 1. Verdict

Mandatory concurrency defects were reproduced with gates (not sleeps) and then shown closed against **local synthetic Postgres**. Historical integrity surfaces are unchanged. Memory-processing identity is a versioned successor (`p33e-integrity-1`) because this checkpoint authorized those files.

P3.4 was not started. Structured person keys are still eval-only.

---

## 2. Exact schema migration

File: `database/migrations/0017_memory_lifecycle.sql`  
SHA-256: `28a21ae0f24a43ddbce51ff0344176809cebb7116ecdbfb0b528ff7fe2d2796d`

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_session_summary_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS memory_generation INTEGER NOT NULL DEFAULT 0;
-- trigger parle_bump_memory_generation BEFORE UPDATE ON users
```

Existing rows receive `0`. Columns also appear in `database/schema.sql` for fresh init. `tests/helpers/syntheticLocalDb.js` applies `0017` after `0016`. **Not applied to Neon, staging, or production.**

Compatibility: `ADD COLUMN IF NOT EXISTS` + `NOT NULL DEFAULT 0` is additive. Trigger only bumps when `memory_enabled` or `personalisation_enabled` actually change.

---

## 3. Summary revision implementation

- Capture `last_session_summary_rev` at the start of `runSessionEnd`, **before** the provider call.
- `persistSummaryIfCurrent` locks the user row, then in one transaction checks: memory on, `memory_generation`, `last_session_summary_rev`, latest `session_id`, conversation ownership/status, pending generation, ciphertext fingerprint, non-empty summary; then writes summary and `rev = rev + 1`.
- `clearLastSessionSummary` always `rev = rev + 1`, including when the summary is already NULL.
- Ciphertext equality is no longer the CAS key.

Evidence: test 1 (start NULL + clear during summarise → `skipped: stale_rev`, summary stays null); test 2 (existing summary cleared → `stale_rev`); test 7 (newer summary kept, older `stale_rev` or `stale_session`).

---

## 4. Memory generation implementation

Incremented when:

| Path | Mechanism |
| --- | --- |
| `PATCH /api/user/settings` | `updateUserSettings` → row UPDATE → **trigger** |
| `PATCH /api/chat/context` privacy fields | same `updateUserSettings` → **trigger** |
| Raw SQL flag UPDATE | **trigger** (cannot bypass endpoints) |
| Living profile reset (`resetLivingProfile` / Settings reset) | `bumpMemoryGeneration` then DELETE row |

Capture generation before extract. Merge and summary persist require the same integer. Disable-then-reenable and personalisation off-then-on each bump twice, so end flags can be true while generation differs.

Evidence: tests 3–5. Re-reading booleans alone is no longer sufficient.

---

## 5. Living-profile CAS implementation

`updated_at` is written with **`clock_timestamp()`** (not transaction `now()`). Load stores `updated_at::text`. Save compares in SQL: `updated_at = $expected::timestamptz`.

JavaScript `Date` is millisecond-only and is **not** used for CAS. Text round-trip preserves Postgres timestamptz precision. A dedicated revision column is **not** required for this race given SQL comparison.

On mismatch: `{ wrote: false, reason: 'conflict' }` → reload current facts, **remerge the already-fetched extract** (no second provider call), max 3 attempts.

Do **not** retry after `reset`, `stale_generation`, or conversation fingerprint change.

Tombstones are unioned from the current row on every save. Reset deletes the row and bumps generation, so recreate cannot accept the in-flight payload.

Evidence: tests 5, 6, 8.

---

## 6. Conversation snapshot integrity

Fingerprint = SHA-256 of conversation `id`, `user_id`, `status`, and ordered `seq:role:text_enc` for the same newest-40 window as the transcript. Encrypted ciphertext only; plaintext is not stored on the snapshot.

Recomputed **inside** the summary persist transaction and before each living save. Protects deletion, truncation, append, same-count `text_enc` rewrite, ownership mismatch, and streaming `conversation_requests` with live lease.

`last_message_at` and count are not used.

Evidence: tests 9–12, plus unit test `conversation fingerprint changes on same-count ciphertext rewrite`.

---

## 7. Before-versus-after concurrency evidence

| # | Defect (P3.3d) | After P3.3e |
| --- | --- | --- |
| 1 | NULL≡NULL summary write | `stale_rev`; summary remains NULL |
| 2 | Clear existing summary during generate | `stale_rev`; remains NULL |
| 3 | Disable/enable during extract | generation mismatch; Nalani not stored |
| 4 | Personalisation toggle during extract | same |
| 5 | Reset + recreate during extract | generation + missing-row; Recreated kept, extract people not restored |
| 6 | Two session-ends lost updates | CAS remarge; Kendra and Mei both present |
| 7 | Older summary overwrites newer | newer text kept |
| 8 | Delete during extract | `person:kendra` absent after merge |
| 9 | Same-count ciphertext change | Priya not stored |
| 10 | Truncation | `conversation_changed` |
| 11 | Conversation deleted | `not_found` / `conversation_changed`; Devon not stored |
| 12 | Pending generation | `pending_generation` |
| 13 | Provider throw | no FailName; Recreated remains |
| 14 | Cross-account | `not_found` |
| 15 | Memory off | `memory_off` |
| 16 | Guest | `401` |
| 17 | Old payload JSON | `version: 1` facts + deletedKeys load |

---

## 8. Unit, integration and HTTP results

| Suite | Result |
| --- | --- |
| `tests/unit/p33eLifecycle.int.test.js` | pass (synthetic Postgres, stub provider, gates) |
| `tests/api/p33eLifecycle.http.test.js` | pass (in-process HTTP, stub `PARLE_SESSION_END_STUB`, guest 401, cross-account, memory-off, clear) |
| `tests/unit/p33bConcurrency.int.test.js` | pass |
| `tests/unit/sessionEndMemory.test.js` | pass (includes fingerprint) |
| `tests/unit/livingProfile.test.js` | pass |
| `tests/unit/integrityManifest.test.js` | pass |

Paid provider calls: **0**.

---

## 9. Migration compatibility verification

Synthetic cluster applied `schema.sql` then migrations through `0017`. `information_schema` showed both new columns. Inserted users defaulted to rev `0` / generation `0`. Clear incremented rev without requiring a prior summary. No extra tables.

---

## 10. Versioned integrity manifest

Successor: **`p33e-integrity-1`**. Previous: **`p33c-integrity-1`**.

| Surface | Hash | Change |
| --- | --- | --- |
| Historical production combined | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` | Unchanged constant. Not rebaselined. |
| Conversational | `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9` | Unchanged |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Unchanged |
| EXTRACT_PROMPT | `0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a` | Unchanged |
| SESSION_SUMMARY_PROMPT | `b770e74595ae3f63655a321805ca38b8b991b88cff5d448c0717411f2b1919ff` | Unchanged |
| Safety | `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2` | Unchanged |
| Memory-processing previous | `1cf3839cafa1fca6f8d4269d181700fb8b95725351173f76fc5e8b934278018d` | Recorded, not overwritten |
| Memory-processing now | `1402080fa2f5f0b7a8a9fe8c726cbabbd4cbeb2c0644afb242a933a61f8af8fe` | Authorized lifecycle files + `memoryLifecycle.js` |

Historical eval reports were not edited.

---

## 11. Changed files

Authorized runtime / schema:

- `database/migrations/0017_memory_lifecycle.sql`
- `database/schema.sql` (columns + trigger snapshot)
- `tests/helpers/syntheticLocalDb.js` (apply 0017)
- `lib/parle/memoryLifecycle.js` (new)
- `lib/parle/sessionTranscript.js` (fingerprint)
- `lib/parle/sessionEndMemory.js`
- `lib/parle/livingProfile.js`
- `lib/parle/preferences.js` (clear increments rev)
- `lib/parle/eval/integrityManifest.js` (successor)

Tests/docs:

- `tests/unit/p33eLifecycle.int.test.js`
- `tests/api/p33eLifecycle.http.test.js`
- `tests/unit/sessionEndMemory.test.js`
- `tests/unit/integrityManifest.test.js`
- `tests/unit/evalP33dMemoryDesign.test.js`
- `tests/unit/p33MemoryControl.int.test.js` (`stale_rev` skip)
- `docs/phase3/p33e/REPORT.md`

Not changed: `prompts.js`, `EXTRACT_PROMPT` wording, overlay, Option B merge, livingProfileCore extract merge.

---

## 12. Remaining lifecycle limitations

- Fingerprint covers the **same 40-message window** as extraction. Edits outside that window are not visible (same as the transcript).
- In-flight extract may still **call** the stub/provider after a settings change; the **write** is rejected. No extra retry call.
- Conversation advisory lock does not block message INSERT; fingerprint CAS is what catches appends.
- Name-bearing `pattern:*` keys are still a different identity than person tombstones (Option B deferred).
- Direct `UPDATE users SET memory_generation = memory_generation` without flag change does not bump; flag changes cannot skip the trigger.
- Production/Neon still lack these columns until a separate migration authorization.

---

## 13. Recommendation for P3.3f

Implement **Option B** (JSON-only disambiguated keys, typed ops, `supersededKeys` vs user tombstones) **on top of this CAS**. One later extract-candidate eval only after merge can apply operations. Do not promote `p33c-extract-0.1`. Do not start P3.4. Do not apply `0017` to Neon without explicit authorization.

Stop.
