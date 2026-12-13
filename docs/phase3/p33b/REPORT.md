# P3.3b — Memory Deletion Verification and Freeze Integrity

**Verdict: accepted for development on HTTP deletion, live person-identity anti-resurrection, browser fact removal, and concurrency guards.** Combined `PROMPT_HASH_FILES` freeze is **not** silently rebaselined. Extraction quality remains a prompt/context limitation. P3.4 was not started. EXTRACT_PROMPT and conversational prompts were not edited.

---

## 1. Verdict

P3.3’s live DELETE 400 was an HTTP client path bug (`http.request(URL)` dropped `search`). The corrected client preserves `pathname + search`. Authenticated `DELETE /api/user/living-profile?id=` returned **200** on a fresh synthetic account. Encrypted tombstone `situation::person:kendra` was stored. A later live extract **did include `"Kendra"` in `people`** (so enforcement was actually tested) and `person:kendra` did not return to injection. A naive `/kendra/` scan of stored JSON also hits `pattern:kendra wrote again`, which is a **different** identity — not person-key resurrection.

Browser: real living-profile GET/DELETE (not mocked) on Chromium; Mei remained; tombstone persisted. Mobile reached Settings, remembered facts, and Remove. Summary view/clear still passes.

---

## 2. HTTP deletion root cause and verification

**Root cause (P3.3):** Node `http.request(new URL(pathWithQuery))` sent pathname without `search`. DELETE JSON bodies are also an unreliable parse path. The API therefore saw no id → **400 Missing id**.

**Fix:** `lib/parle/eval/nodeHttp.js` sends `path: pathname + search` and `Content-Length`. Settings DELETE also puts `id` on the query string. The API reads `body.id || query.id || URLSearchParams`.

**Evidence:** unit client test; stub HTTP `tests/api/p33bLivingDelete.http.test.js` **200**, Kendra removed from public groups, Mei kept; live DELETE **200**, `tombstones: ["situation::person:kendra"]`, `kendraGone` for the person fact, Mei kept.

---

## 3. Live anti-resurrection evidence

Fresh synthetic cluster, dedicated `eval.local.json`, unique `x-forwarded-for`. Capture file `eval-results/p33b/extract-capture.jsonl` (synthetic-only). **One** recreate attempt. No resampling.

| Step | Result |
| --- | --- |
| Conversation 1 | “I miss Kendra after the rooftop, and Mei is my sister.” |
| Live session-end | 200, 6418 ms. Stored keys include `person:kendra`, `person:mei`, also `person:my sister` (role-as-person). |
| Raw extract 1 | `people: ["Kendra","Mei","my sister"]`, `timeline: "after the rooftop"` |
| HTTP DELETE `person:kendra` | **200**. Tombstone `situation::person:kendra`. Mei remains. |
| Conversation 2 | “Kendra wrote again today, and Mei still checks in.” |
| Live session-end | 200, 3771 ms |
| Raw extract 2 **before tombstone filter** | `people: ["Kendra","Mei"]`, `timeline: "today"`, `patterns: ["Kendra wrote again","Mei still checks in"]`, `contradictedKeys: []` |
| Provider attempted recreate? | **Yes** (`people` contains Kendra) |
| `person:kendra` after merge | **Absent** (core replay: keys `person:mei`, `write_length`, `rhythm:late_night`, `situation:timeline`, `pattern:kendra wrote again`) |
| Injected into later context | **No** (`injectKeys`: `rhythm:late_night` only; `injectedKendra: false`) |
| Unrelated Mei | **Present** |

**Classification: passed_tombstone_blocked** for the deleted normalized person identity. Do not treat `pattern:kendra wrote again` as the deleted person key. Pattern keys are not covered by `situation::person:kendra`.

---

## 4. Actual browser deletion results

Playwright against synthetic Next (`RUN_P33B_BROWSER=1`). Living-profile routes **not** mocked.

| Check | Chromium | Mobile |
| --- | --- | --- |
| Eligible Kendra + Mei visible | pass | pass (list + Remove reachable) |
| Remove Kendra (real DELETE) | pass | reachability only (Remove visible) |
| Mei remains | pass | n/a (no second remove) |
| Reopen settings / GET `/api/user/living-profile` | Kendra absent, Mei present | Settings heading + remembered section |
| Encrypted tombstone in DB | `situation::person:kendra` | same account after Chromium run |
| Last-session note UI still present | pass | pass |

Prior mocked summary clear test still passed. Login lands on `/dashboard`; tests then open `/chat`.

---

## 5. Concurrency findings

| Case | Handling | Test |
| --- | --- | --- |
| Clear summary while previous ciphertext was non-null (including a second clear while still null) | `persistSummaryIfCurrent` skips if ciphertext changed, including to `NULL` | `p33bConcurrency.int.test.js` |
| Memory disabled **during** extract LLM | Re-read settings after extract; skip `mergeExtractedFacts` | same |
| Reset living profile during extract | Snapshot `_rowUpdatedAt` before extract; if the row is gone, skip INSERT | same |
| Source conversation deleted during extract | Re-check `conversations.status`; skip relationship merge; summary persist already `not_found` | same |

**Residual race (no schema):** an in-flight session-end that **started** with `last_session_summary` already `NULL` will still write if a no-op clear happens during flight — both ciphertexts are empty, so comparison cannot see a user action. Distinguishing that would need a generation/cleared-at column (not done).

Ciphertext comparison is sufficient for “had a note → user cleared it → stale write must not restore it.”

---

## 6. Complete hash-drift explanation

Historical production combined (do not overwrite):  
`f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`

| | SHA-256 |
| --- | --- |
| P3.3 working combined | `7c7648578955d488cd4f711012238d779d89bc4068fc3c3332c4e3f200472a50` |
| P3.3b working combined | `b86df15d82b37c2baf6a44eb0e7e31eeb83ae69a430be029678879a8f8ccad5e` |
| Development overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` (match) |
| `lib/parle/prompts.js` | `9296f2d60bf3c011fe54a62c764524ad35bd5cb70561c430825a59ab73f5cb8f` |
| EXTRACT_PROMPT (in `livingProfile.js`, **not** in the bundle) | `0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a` |
| SESSION_SUMMARY_PROMPT | `b770e74595ae3f63655a321805ca38b8b991b88cff5d448c0717411f2b1919ff` |

Per `PROMPT_HASH_FILES` vs this working tree:

| File | In P3.3b memory work? | Notes |
| --- | --- | --- |
| `prompts.js` | no | File hash stable vs P3.3 report. Dirty vs git HEAD is **pre-existing uncommitted** Phase 2 overlay history (865-line diff vs HEAD), not a P3.3b wording change. Cross still has production “Early: establish”. No told-around in the file (overlay stays in `devPrompt.js`). |
| `chatComplete.js` | no | Small dirty vs HEAD (assembly plumbing). |
| `conversationComplete.js` | no | Clean vs HEAD. |
| `hiddenThink.js` | no | Small dirty vs HEAD. |
| `trustedPrompt.js` | no | Clean vs HEAD. |
| `replyQuality.js` | no | Dirty vs HEAD (quality filters), not memory deletion. |
| `livingProfileCore.js` | **yes (P3.3 tombstones)** | Drift vs production combined. Inject/delete filtering only. |
| `crossSessionMemory.js` | no | Clean vs HEAD. |
| `chatGuardrails.js` | no | Tiny dirty vs HEAD. |
| `chatSafety.js` | no | Clean vs HEAD. |

P3.3 → P3.3b combined change (`7c7648…` → `b86df15…`) is **`livingProfileCore.js` hash** (`dcde3ffe…` in P3.3 report vs `9844c5cb…` now). Conversational overlay SHA unchanged. EXTRACT_PROMPT string unchanged this checkpoint. `livingProfile.js` (capture + post-extract guards) is **outside** `PROMPT_HASH_FILES`.

`verifyFrozenRefs()` / P21 combined check will still fail until a **separate** approval splits the bundle. Tests were not rewritten to the new combined hash.

---

## 7. Proposed integrity-manifest policy

For separate approval. Do **not** overwrite `PRODUCTION_PROMPT_SHA = f5a3aa98…`.

Proposed split (current working-tree values, not activated):

```
HISTORICAL_PRODUCTION_COMBINED = f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6

CONVERSATIONAL_PROMPT_FILES =
  prompts.js, chatComplete.js, conversationComplete.js,
  hiddenThink.js, trustedPrompt.js, replyQuality.js
CONVERSATIONAL_COMBINED = 44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9

MEMORY_PROCESSING_FILES = livingProfileCore.js, crossSessionMemory.js
MEMORY_PROCESSING_COMBINED = 3d7d51f24d334c1c40a6f22a4bf14cd536fb96c7659486ffa0f8592bf302bf9f

SAFETY_FILES = chatGuardrails.js, chatSafety.js
SAFETY_COMBINED = 2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2

DEVELOPMENT_OVERLAY_ID = p22c-0.5
DEVELOPMENT_OVERLAY_SHA = bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2
```

Policy: P21 eval freeze continues to cite **historical combined**. Memory-processing SHA may move only with an authorized memory checkpoint. Conversational SHA moves only with authorized prompt work. Extract prompt can live in a third hash (`EXTRACT_PROMPT_SHA`) because it is not a conversational overlay.

Audit artifact: `eval-results/p33b/integrity-audit.json`.

---

## 8. Extraction quality investigation

Offline from P3.3 `http-summary.json` stored keys and P3.3b capture JSON.

| Symptom | Cause |
| --- | --- |
| Roles as people (`my ex`, `my sister`, `a classmate`) | **Prompt:** EXTRACT_PROMPT says `people: names or roles they used, e.g. "my ex", "Jia Hui"`. Merge stores each string as `person:${label}`. |
| Outdated facts stay active | Extract user message is **transcript only**. No list of existing keys. Model rarely fills `contradictedKeys` (`[]` on the recreate call). Merge only tombstones keys the model names. |
| Rare `contradictedKeys` | Same: no current-profile context; field is optional; example is `situation:stage`, not `person:…`. |
| Explicit corrections fail | Correction text still lists the name in `people`, so the person key is bumped; role keys are extra strings, not replaced. |

**Not** merge-logic failure for tombstones on the same normalized person key (replay shows `person:kendra` blocked). **Is** identity representation (roles vs names; patterns that mention the name).

**Minimal extract-only eval (not implemented):** keep EXTRACT_PROMPT frozen until authorized; candidate would (1) pass existing `category::key` list in the **user** payload, (2) restrict `people` to proper names, (3) require `contradictedKeys` when the user recants a listed key. No graph. Separate eval budget.

---

## 9. Provider accounting

Pre-registered: **12 calls / US$5** (`P33B_MAX_LIVE_CALLS` / `P33B_MAX_LIVE_USD`, script + `PARLE_SESSION_END_MAX_*`).

| | Calls | Est. USD | Latency |
| --- | --- | --- | --- |
| Live session-end 1 | 2 (extract+summary) | counted in 0.0018 | 6418 ms |
| Live session-end 2 | 2 | | 3771 ms |
| Failed/retries | 0 paid | | |
| **Total** | **4 / 12** | **~US$0.0018 / $5** | |

Stub HTTP and Playwright used `PARLE_SESSION_END_STUB`, not the paid key.

---

## 10. Changed files

- `lib/parle/eval/nodeHttp.js` — query-preserving HTTP client
- `lib/parle/livingProfile.js` — extract capture (synthetic), post-extract memory/reset/conversation checks
- `lib/parle/sessionEndMemory.js` — P33B caps, env budget, pass `conversationId`
- `pages/api/user/living-profile.js` — id from body, query, or URL
- `components/haven/ParleSettings.js` — DELETE with query id
- `tests/unit/p33bHttpClient.test.js`
- `tests/unit/p33bConcurrency.int.test.js`
- `tests/api/p33bLivingDelete.http.test.js`
- `tests/e2e/p33-memory-settings.spec.js`
- `scripts/p33b-memory-live.js`, `scripts/p33b-integrity-audit.js`
- `docs/phase3/p33b/REPORT.md`

No schema migrations. No EXTRACT_PROMPT / `prompts.js` / overlay edits.

---

## 11. Remaining blockers

- Combined P21 freeze test still compares the mixed bundle to `f5a3aa98…` (expected until policy approval).
- Pattern strings that mention a deleted name are a separate key (`pattern:kendra wrote again`).
- Role-as-person keys and missing `contradictedKeys` until an authorized extract eval.
- Empty-summary in-flight write still possible (both ciphertexts null).
- Public living list hides count&lt;2 facts; live DELETE response `groups: []` after a single extract is expected, not a wipe of Mei in encrypted storage.

---

## 12. Recommended next checkpoint

Do **not** start P3.4.

Authorize either:

1. Integrity-manifest split (§7) without changing conversational wording, or  
2. A **minimal extract-only** eval of name-vs-role + existing-key context (§8), under a new budget.

Stop.
