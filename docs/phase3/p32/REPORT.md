# P3.2 — Reconnect V2 Relationship Memory

**Verdict: accepted for development.** Session-end now derives transcripts from owned `conversation_messages`. It never reads `chat_memory`. Client transcripts are ignored. Guests still cannot create account memory. Prompt hashes are unchanged. P3.3 was not started.

---

## 1. Verdict

Reconnect is implemented and verified on a fresh synthetic Postgres stack (unit, integration, HTTP).

Paid provider session-end was **not** executed: the optional live stack hit login **429** after the stub HTTP pass. Measured paid calls: **0**. Stub HTTP still exercised authenticated V2 send → session-end → encrypted `last_session_summary` → context flag → memory-off skip.

---

## 2. Confirmed root cause

HavenChatV2 persists encrypted rows in `conversation_messages`. Session-end previously called `getRecentChatMessages` (`chat_memory`, no `conversation_id`) and ignored the client `transcript` field. V2 never writes `chat_memory`, so living extract and last-session summary did not follow Canvas chats, or could summarize leftover legacy rows.

---

## 3. Previous versus corrected memory data flow

**Before**

```
HavenChatV2 persist → conversation_messages
sendSessionEnd → POST /api/chat/session-end (transcript unused)
session-end → getRecentChatMessages (chat_memory)
             → extract + summary
V2 inject still read last_session_summary / living profile
```

**After**

```
HavenChatV2 persist → conversation_messages
sendSessionEnd / finalizePreviousSession
  → sessionId + conversationId (UUID only)
  → transcript still sent, still unused
POST /api/chat/session-end
  → auth cookie = account
  → claim session_signals (duplicate sessionId skips LLM)
  → personalisation: knobs / signals only (no conversation text)
  → memory_enabled: lock conversation
       load owned conversation_messages (seq ASC, last 40)
       decrypt via existing helpers; fail closed
       skip if deleted / empty / pending stream / decrypt fail
       living extract IFF memory_enabled AND personalisation_enabled
       summary IFF memory_enabled
       write only if this session is still the latest claim
```

No fallback to `chat_memory` when V2 history is missing, empty, inaccessible, or invalid. Empty/missing history does not overwrite `last_session_summary`.

---

## 4. Ownership and privacy verification

| Check | Behaviour |
| --- | --- |
| Account | `runApiPipeline` session only. `body.userId` ignored. Unknown user id → 401. |
| Conversation | `conversations.id` + `user_id` + status `active\|archived`. Other accounts → `not_found`, no write. |
| Same account, two threads | Transcript is the requested `conversationId` only. |
| Guest | HTTP 401. No living profile / summary insert. |
| `memory_enabled` | Off: no transcript load, no extract, no summary (`skipped: memory_off`). Knobs may still update if personalisation is on. |
| `personalisation_enabled` | Off: no living extract; summary still runs if memory is on. |
| Memory-off collection | **Policy conflict found and not broadened.** Old session-end extracted relationship facts whenever personalisation was on, even if memory was off (inject already stripped situation/people). Reconnecting that path would have started collecting V2 names under “Remember my conversations = off.” Transcript extract now requires **both** flags. Personalisation without memory still learns style knobs from session stats, not chat text. |

---

## 5. Lifecycle and concurrency safeguards

| Case | Handling |
| --- | --- |
| Deleted conversation | Status `deleted` or missing → skip; no summary overwrite. |
| Edited / truncated | Re-reads current persisted messages; removed seqs are not summarized. |
| Duplicate `sessionId` | `INSERT session_signals … ON CONFLICT DO NOTHING`; second request `duplicate_session`, no LLM. |
| Concurrent same conversation | `pg_try_advisory_lock` per user+conversation; loser `in_flight`. |
| Stale in-flight after a newer session-end | Latest `session_signals.created_at` for the user must match this `sessionId`, plus CAS if `last_session_summary` ciphertext changed. |
| Conversation switch | Client snapshots `conversationId` before reset (`captureSessionSnapshot`). Server never uses the newly selected thread unless that id is sent. |
| Pending assistant generation | Live `conversation_requests` streaming lease → `pending_generation`, no overwrite. |
| Decrypt failure | Encrypted ciphertext that decrypts empty → `decrypt_failed`, no overwrite. |
| Settings changed during extract | Flags re-read after lock; memory off aborts summary write. |
| Provider failure | Summary catch → `provider_failure`; existing summary kept. |
| Invalid / non-UUID conversation id (`current-live`) | Treated as missing; no overwrite. |

**Provenance limitation (not migrated):** `users.last_session_summary` and `user_living_profile` have **no conversation id or source epoch**. Existing rows cannot be classified as legacy `chat_memory` vs valid V2. Historical memories were **not** cleared. No schema change.

---

## 6. Unit and actual HTTP test results

| Suite | Result |
| --- | --- |
| `tests/unit/sessionEndMemory.test.js` + `sessionTranscript.test.js` | 10/10 pass |
| `tests/unit/p32SessionEnd.int.test.js` (fresh local Postgres) | pass (covers scenarios 1–15 except guest HTTP 401, which is in HTTP) |
| `tests/unit/livingProfile.test.js` + `crossSessionMemory.test.js` | pass |
| `tests/api/p32SessionEnd.http.test.js` via `scripts/p32-session-end-http.js` | pass (`origin http://127.0.0.1:3067`) |

Mandatory scenarios (synthetic fixtures, mocked/stub complete):

1. V2 history → summary from that history.  
2. Living extract uses the same V2 transcript.  
3. Conflicting `chat_memory` (`LEGACY_POISON` / Zara) does not appear in complete payloads or stored summary.  
4. Account A cannot summarize B’s conversation.  
5. Two conversations for A stay scoped.  
6. Empty / missing / wrong id does not overwrite.  
7. Forged client transcript ignored.  
8. Deleted conversation skipped; truncated thread omits removed text.  
9. Memory off: no extract/summary.  
10. Personalisation off: summary only, no extract call.  
11. Duplicate sessionId skips; concurrent lock skips extra work.  
12. Provider throw preserves prior summary.  
13. Bad `enc:v1` ciphertext fails closed.  
14. Guest / unknown user: HTTP 401 or 401 from `runSessionEnd`.  
15. `createConversation` still works after session-end.

HTTP flow: guest 401; login; V2 POST messages (`testStub`); session-end with forged transcript; `has_last_session_summary`; DB decrypt contains Kendra not Zara; `enc:v1:`; follow-up conversation; memory-off session-end `skipped: memory_off`.

---

## 7. Provider expenditure and latency

Pre-registered caps: **20 calls**, **US$5**. `createSessionEndBudget` wraps complete calls (`ESTIMATE_USD_PER_CALL = 0.004`).

| Path | Calls | Est. USD | Latency |
| --- | --- | --- | --- |
| Stub HTTP session-end | 0 paid (stub complete) | 0 | HTTP test ~4s including V2 send |
| Live eval.local.json session-end | **0** | 0 | Skipped: live login **429** on second synthetic stack (rate limit after stub). No eval key used. |

Duplicate-call prevention: session_id claim + conversation advisory lock. One session-end with both flags on uses **up to two** completes (extract + summary) when not stubbed.

---

## 8. Remaining memory limitations

- Single global `last_session_summary` (not per conversation).  
- People are string keys; no identity resolution (deferred).  
- Deleted living facts can still be re-extracted (no tombstones; deferred).  
- No settings UI for viewing/clearing the summary (deferred).  
- Legacy `chat_memory` and `/api/memory` still exist; unused by this path.  
- HavenChat.js still posts session-end without this audit’s product surface.  
- Historical summary/living blobs lack provenance.  
- Hidden think / prompts untouched.

---

## 9. Changed files

- `pages/api/chat/session-end.js`  
- `lib/parle/sessionEndMemory.js` (new)  
- `lib/parle/sessionTranscript.js`  
- `lib/parle/livingProfile.js` (`extractRelationshipFacts` + injectable complete)  
- `components/haven/HavenChatV2.js` (`conversationId` on session-end)  
- `tests/unit/sessionEndMemory.test.js`  
- `tests/unit/p32SessionEnd.int.test.js`  
- `tests/api/p32SessionEnd.http.test.js`  
- `scripts/p32-session-end-http.js`  
- `docs/phase3/p32/REPORT.md`  

No prompt files, no schema migrations, no production access.

---

## 10. Prompt freeze verification

Computed locally after implementation:

| | SHA-256 | Match |
| --- | --- | --- |
| Development `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | yes |
| Production `PROMPT_HASH_FILES` combined | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` | yes |

---

## 11. Recommendation for P3.3

Do **not** add relationship graphs, Moments, or Voice next.

**P3.3 — Memory control honesty (WP-B):** tombstones so deleted facts cannot bump back; show and clear last-session summary in settings; optional copy that memory-off does not extract people from chat. That matches the P3.1 agency gap now that V2 writes actually land.

Stop. P3.3 was not implemented.
