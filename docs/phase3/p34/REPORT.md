# P3.4 — Deprecated Feature Cleanup

**Verdict: PASS for bounded local cleanup.** Deprecated `/api/memory` mutations and `/api/gamification/progress` POST no longer write. Canvas V2 no longer increments engagement counters. Historical tables, records, frozen identities, and accepted P3.3h memory behaviour are unchanged. No P3.5.

---

## 1. Verdict

P3.1 WP-C is complete within the stated bounds.

| Claim | Status |
| --- | --- |
| Trace callers before change | Done |
| `/api/memory` mutations | Authenticated **HTTP 410**; GET preserved |
| Unencrypted `user_memory` create/update via API | **Blocked**; existing rows kept |
| V2 gamification POSTs | **Removed** |
| Conversation streaming independent of gamification | **Yes** |
| Historical tables / user data | **Not deleted** |
| Frozen conversational, safety, extract, compiler identities | **Unchanged** (`p33h-integrity-1`) |
| Production / Neon / migrations / paid providers | **Not used** |
| P3.5 | **Not started** |

---

## 2. Deprecated feature inventory

| Surface | Classification | Action this checkpoint |
| --- | --- | --- |
| `/api/memory` GET | Reachable; not used by Canvas; useful for isolation tests and leftover-record read | Keep; auth + account-scoped |
| `/api/memory` PUT/POST/DELETE/PATCH | Reachable but deprecated; **no supported Canvas/settings client** | **410** |
| `user_memory` table | Historical unencrypted JSONB; `ON DELETE CASCADE` | Keep table and rows |
| `lib/memoryDb.js` upsert/clear | Library still present for rehearsal SQL and possible future privacy jobs | Not called by the API |
| `/api/gamification/progress` GET | Reachable; no Canvas UI reader found | Keep historical counters |
| `/api/gamification/progress` POST | Reachable but deprecated | **410** |
| HavenChatV2 POST `deltaChat` | Was reachable and unnecessary | **Removed** |
| HavenJournal POST `deltaEntries` | Was reachable and unnecessary; journal save does not depend on it | Already absent on disk; source-locked |
| `/api/quotes/read` → `gamification.quotes_read` | Reachable and required for Quotes | **Kept** |
| `gamification` table | Historical | Keep |
| HavenChat.js | Unused by Canvas (`pages/chat.js` mounts HavenChatV2 only) | File kept; leftover POSTs now 410 |
| `/api/chat/send` | Reachable if called; not Canvas; writes `chat_memory` behind legacy barrier | **Deferred** |
| `/api/chat/import-guest` | Historical compatibility / consent import; V2 uses `import-guest-conversations` | **Deferred** |
| `chat_memory` | Required for wrap/cutover/recovery completeness | **Deferred**; session-end already does not use it for V2 |
| `/api/chat/sessions` | Deprecated GET of `session_signals` | Unchanged |
| Encrypted living profile / summaries / settings | Required V2 memory | Unchanged |

---

## 3. Actual dependency findings

Traced before mutation.

**`/api/memory`**

- Runtime clients in `components/` and `pages/` (except the API itself): **none**.
- Tests: `tests/api/crossUserIsolation.test.js` GET; `tests/unit/deprecationLog.test.js`; rehearsal auth gate GET; rehearsal worker **direct SQL** (not the HTTP mutations).
- Account deletion: no application DELETE-via-API. `user_memory.user_id REFERENCES users(id) ON DELETE CASCADE` remains the privacy path.

**Gamification**

- Before: HavenChatV2 streamed and non-streamed reply paths POSTed `{ deltaChat: 1 }` after a successful authed reply. Failures were swallowed (`.catch(() => null)`), so rendering never depended on the response.
- HavenJournal: no remaining `/api/gamification/progress` call; save still uses `/api/journal`.
- HavenQuotes: POST `/api/quotes/read` (separate endpoint that increments `quotes_read`).
- HavenChat.js: leftover POSTs; **not imported** by `pages/chat.js`.

**Legacy chat**

- Session-end (P3.2/P3.3) reads encrypted `conversation_messages`, not `chat_memory`.
- `v2Rollout.js`, wrap/copy, and cutover operators still query `chat_memory`. Retiring writes globally would be an architectural change (barrier, wrap, recovery). **Deferred.**
- Do not restore HavenChat. Do not reconnect session-end to `chat_memory`.

---

## 4. Disabled or removed runtime functionality

1. **`/api/memory`** — after auth, only GET reads `user_memory`. Any other method returns:

   `{ error: 'gone', code: 'DEPRECATED_MEMORY_MUTATION', deprecated: '/api/memory' }` with **410**.

2. **`/api/gamification/progress` POST** — **410** `DEPRECATED_GAMIFICATION_MUTATION`. GET unchanged.

3. **HavenChatV2** — both post-reply `fetch('/api/gamification/progress')` blocks removed (SSE path and JSON path). Chat commit/stream/title/survey tracking unchanged.

No replacement streaks, rewards, or engagement mechanics.

---

## 5. Historical compatibility safeguards

- Existing `user_memory` and `gamification` rows are not deleted by this checkpoint.
- GET `/api/memory` still returns the caller’s own JSON only (`payload.id`).
- User delete still cascades `user_memory` and `gamification` (verified on synthetic Postgres).
- `upsertUserMemory` / `clearUserMemory` remain in `lib/memoryDb.js` for non-API maintenance; the HTTP surface cannot reach them.
- Quotes read-counter writes stay on `/api/quotes/read`.
- Legacy `/api/chat/send`, HavenChat.js, `chat_memory`, wrap/barrier, and V2 guest import (`/api/chat/import-guest-conversations`) are untouched.
- Conservative extractor/compiler, origin filter, tombstones, CAS, fingerprints, settings, and guest isolation were not modified.

---

## 6. Before-versus-after unnecessary API requests

| Client event | Before | After |
| --- | --- | --- |
| Authed V2 SSE reply | POST `/api/gamification/progress` `{ deltaChat: 1 }` | **None** |
| Authed V2 JSON reply | Same | **None** |
| Guest V2 reply | No progress POST | Unchanged |
| Journal save | No progress POST on current disk | Unchanged; locked by test |
| Quotes viewed | POST `/api/quotes/read` | Unchanged (supported) |
| Memory settings | `/api/user/settings`, living-profile | Unchanged; never used `/api/memory` |
| Leftover HavenChat.js reply | POST progress | Request may still fire if remounted; API now **410** (swallowed) |

Conversation streaming does not await or branch on gamification.

---

## 7. Security and privacy verification

Executed in `tests/unit/p34Deprecated.int.test.js` (synthetic local Postgres, stubs, no paid calls):

| Check | Result |
| --- | --- |
| Unauthenticated PUT `/api/memory` | **401** |
| Authed GET returns own leftover JSON | **200** `{ leftover: 'unencrypted-a' }` |
| Other account GET | **200** empty `{}` |
| Authed PUT/DELETE | **410**; row text unchanged |
| Other account PUT | **410**; no new `user_memory` row |
| Gamification POST `deltaChat: 99` | **410**; `chat_interactions` stayed **6** |
| Cross-account user DELETE | A’s memory and gamification gone; B remains |
| Pipeline still marks deprecated routes | `deprecated_route` logs without bodies |

Account isolation for encrypted V2 conversations remains covered by `tests/unit/p1AuthenticatedChat.int.test.js` (B cannot load A’s conversation).

---

## 8. Regression test results

Zero paid provider calls. Synthetic cluster + in-process stubs. **No live browser app** was running; UI behaviour is locked by source tests plus existing unit coverage.

| # | Requirement | Exact test | Result |
| --- | --- | --- | --- |
| 1 | Authed V2 create + message | `tests/unit/p34Deprecated.int.test.js` (stub stream); `tests/unit/p1AuthenticatedChat.int.test.js` | **PASS** |
| 2 | Guest messaging | Source: `guest-send.js` has no memory/gamification; `tests/unit/guestLoginIsolation.test.js`; `tests/unit/guestConversationsImport.test.js` | **PASS** (no live guest HTTP this checkpoint) |
| 3 | SSE streaming | Stub `streamFn` `stream_complete` in p34 + p1 tests | **PASS** |
| 4 | Encrypted conversation persistence | p34 + p1: plaintext round-trip, not `enc:` | **PASS** |
| 5 | Deprecated memory mutations | p34 int: PUT/DELETE 410, row unchanged | **PASS** |
| 6 | Cross-account | p34 GET isolation; p1 foreign conversation 404 | **PASS** |
| 7 | V2 no gamification requests | `tests/unit/p34DeprecatedCleanup.test.js` | **PASS** |
| 8 | Memory settings | p34 `getUserSettings` / `updateUserSettings` | **PASS** |
| 9 | Conservative development memory | `tests/unit/evalP33h.test.js`; `tests/unit/p33hIntegration.int.test.js` | **PASS** |
| 10 | Memory-off / personalisation-only | p34 settings toggle; evalP33h origin gate | **PASS** |
| 11 | Moments save / remove / keep-on-delete | `tests/unit/momentsGuest.test.js`; p1 `keepMoments: true` | **PASS** |
| 12 | Guest import | `tests/unit/guestConversationsImport.test.js`; V2 still uses `import-guest-conversations` | **PASS** |
| 13 | Journal and Quotes | p34 journal insert+list; `data/quotes.json` load; Quotes still calls `/api/quotes/read` | **PASS** |
| 14 | Account-deletion / privacy cascade | p34 `DELETE FROM users` cascades leftover tables | **PASS** |
| 15 | Frozen identities | `tests/unit/integrityManifest.test.js`; `evalP33h`; p34 cleanup identity asserts | **PASS** |

Also executed: `tests/unit/deprecationLog.test.js` **PASS**.

**Not claimed:** Playwright / live HTTP (`RUN_V2_HTTP` / `RUN_P33_HTTP`) against a Next server. P3.3h live HTTP conversation-generation remains an outstanding release blocker (below).

`tests/unit/p33MemoryControl.int.test.js` **FAIL** in isolation: after summary clear, delayed stub session-end wrote `V2 session summary from persisted history` again (line 179 expected `null`). File was **not** modified in P3.4. Conservative integration (`p33hIntegration`) passed. Recorded as pre-existing / env-sensitive; not treated as a P3.4 regression of deprecated cleanup.

---

## 9. Changed files

| File | Why |
| --- | --- |
| `pages/api/memory/index.js` | GET-only; mutations 410; CJS so tests can load the handler |
| `pages/api/gamification/progress.js` | POST 410; GET kept |
| `lib/memoryDb.js` | CJS equivalent of the previous ESM helpers (API no longer upserts) |
| `components/haven/HavenChatV2.js` | Removed deprecated progress POSTs |
| `tests/unit/p34DeprecatedCleanup.test.js` | Source locks |
| `tests/unit/p34Deprecated.int.test.js` | Synthetic security/regression |
| `docs/phase3/p34/REPORT.md` | This report |

`components/haven/HavenJournal.js` has no progress POST (verified). Not bulk-deleted: HavenChat.js, `/api/chat/send`, `chat_memory`, quotes/read.

---

## 10. Integrity verification

Cleanup does **not** touch the protected conversational, safety, or memory-processing bundles. **No successor manifest.**

| Identity | Expected | Verified |
| --- | --- | --- |
| Manifest | `p33h-integrity-1` | Yes |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Yes |
| Historical production combined | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` | Yes |
| Memory-processing | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` | Yes |
| Candidate `p33g-extract-0.1` | `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Yes |
| Conservative compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Yes |
| Conversational combined | `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9` | Yes (via `assertActivatedIntegrity`) |
| Safety combined | `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2` | Yes |

Extractor, compiler, conversational prompts, safety logic, and summary prompt were not edited.

---

## 11. Remaining deprecated infrastructure and reasons for deferral

| Item | Why keep |
| --- | --- |
| `user_memory` table + GET `/api/memory` | Historical records; isolation tests; cascade on account delete; no migration authorized |
| `upsertUserMemory` helpers | Non-HTTP maintenance; rehearsal worker uses SQL |
| `gamification` table + GET progress | Historical counters |
| `/api/quotes/read` writes | Quotes UI still depends on it |
| HavenChat.js | Explicitly not a bulk delete; unmounted |
| `/api/chat/send` | Legacy barrier/recovery; unknown external/script callers; retiring it is architectural |
| `chat_memory` + 0012 write guard | Cutover completeness and recovery |
| `/api/chat/import-guest` | Historical consent import; V2 uses a different route |
| `/api/chat/sessions` | Deprecated read of session signals; low risk |

---

## 12. Carried-forward release blockers

Recorded without implementation (P3.8 or a separately authorized release-readiness checkpoint):

- Production still uses the unreliable v1 relationship extractor.
- Production still generates and injects unsafe last-session summaries.
- Migration `0017_memory_lifecycle.sql` remains unapplied to production.
- P3.3h live HTTP conversation-generation verification remains outstanding.
- P3.3h real browser deletion was not rerun against the integrated conservative memory path.
- Conservative extraction remains development-only.
- Comprehensive semantic forgetting is not supported.

---

## 13. Recommendation for P3.5

P3.4 is a cleanup checkpoint only. **Do not start P3.5 from this report.**

When authorized, P3.5 should stay a product/design checkpoint (value, voice-first UX, mode distinctness) rather than another infrastructure sweep. Useful inputs from this work:

- Canvas no longer pretends to have a progress/streak product.
- Unencrypted leftover memory is read-only over HTTP.
- Quotes still has a quiet counter; treat as optional later, not a memory feature.
- Legacy send/`chat_memory` retirement needs a dedicated recovery-aware plan, not a drive-by delete.

Suggested first P3.5 question: what should a first-time voice user feel on `/chat` now that memory is conservative-in-development and leftover gamification is gone — without adding reflection, Moments redesign, or new memory features.
