# P3.3 — Memory Accuracy, Privacy and User Control

**Verdict: accepted for development, with live extraction quality and live HTTP deletion still limited.** Durable encrypted tombstones, last-session view/clear, setting-contract copy, and anti-resurrection against ordinary and in-flight extraction are implemented and verified on synthetic Postgres, stub HTTP, and Playwright. Frozen conversational overlays were not edited. P3.4 was not started.

---

## 1. Verdict

Users can remove a remembered fact by stable `category::key` identity. That marker is stored inside the existing encrypted `user_living_profile` payload (no schema migration). Subsequent extract, including delayed in-flight extract and pattern-naming, cannot recreate the same key unless the user explicitly resets the learned profile (which drops tombstones). Last-session notes can be viewed and cleared independently of chats and living facts. Clearing a note does not delete the conversation.

Pipeline correctness (deterministic stub + unit/integration) holds. Live provider output is **quality**, not pipeline proof: extraction often stores roles as extra `person:` keys, rarely emits `contradictedKeys`, and the live HTTP delete client failed (400) so live anti-resurrection of Jia Hui was **not** confirmed. A third live run was not executed (paid-call cap).

---

## 2. Memory deletion implementation

Prefer existing encrypted JSON. No migration.

| Piece | Behaviour |
| --- | --- |
| Identity | `factIdentity(category, key)` → `situation::person:jia hui` (key lowercased). UUID is only the row id for the settings DELETE. |
| Tombstone | `{ id }` only. No fact text. Account-scoped inside `payload` (`enc:v1:`). |
| Expiry | None. Markers persist until `resetLivingProfile` deletes the row (explicit remember-again / reset preferences). |
| Write | `pg_advisory_xact_lock(userId, 'living-profile')`, union tombstones from the latest row, then `applyTombstones`. If the row disappeared after a reset, skip (`reason: reset`) so a stale extract cannot INSERT a resurrected profile. |
| Extract | `mergeExtractedFacts` applies tombstones first; `bumpFact` no-ops deleted identities. |
| Pattern naming | `pickPatternToName` skips deleted keys. |
| Incidental mention | Re-extract of the same normalized key is blocked. Reset profile is the remember-again path. |

---

## 3. Anti-resurrection evidence

Synthetic integration (`tests/unit/p33MemoryControl.int.test.js`), stub extract:

1. After delete, Kendra is absent; Mei remains.
2. Re-run session-end on the same transcript: Kendra stays absent.
3. Delete Mei while extract is gated; release extract: Mei does not return; Kendra stays absent.
4. Unrelated Mei survived Kendra deletion.

Unit (`tests/unit/livingProfile.test.js`): deleted `person:jia` is not re-bumped; pattern naming skips tombstones; contradicted `situation:stage` stays inactive unless this extract supplies a replacement.

Live HTTP DELETE of Jia Hui returned **400** (`deleteFactIdPresent: true`, `deletedKeys: []`, `person:jia hui` still stored). Cause: Node `http.request(URL)` dropped the query string, and DELETE JSON bodies are not a reliable parse path. The helper now sends `path + search`. **Not re-run live** (see §11). Browser settings fact-remove still uses `DELETE` + JSON, which Next parses for `fetch`.

---

## 4. Summary viewing and clearing controls

- `GET/DELETE /api/user/last-session-summary` — auth, settings rate tier, account isolation.
- Encrypted `users.last_session_summary`. Clear sets `NULL` only. Conversations untouched.
- Settings: view, empty state, confirm clear, copy that clearing the note does not delete the chat.
- Stale session-end: `persistSummaryIfCurrent` skips if ciphertext changed, including `NULL` after clear (`newer_summary`). Integration concurrent clear vs delayed summary: summary stayed null.
- No automatic rebuild from historical chats without a new remembered session-end while memory is on.

---

## 5. Correction handling

Existing `EXTRACT_PROMPT` already asks for `contradictedKeys`. Conversational prompts were not changed. Extract prompt wording was not changed.

Pipeline: `removeContradictedFacts` tombstones those keys. If the **same** extract also writes a replacement (`stage`, person, etc.), that incoming key is not tombstoned so the new statement can replace the old text.

Live quality: after “Jia Hui is a classmate, not my ex”, stored keys still included `person:jia hui`, `person:my ex`, and `person:a classmate`. The model did not reliably emit `contradictedKeys`. **Limitation:** correction is only as good as extract JSON. Meaningful semantic correction would need extract-prompt or architecture work — separate review, not done here.

Uncertain facts: inject still requires `MIN_HITS` 2 and `MIN_INJECT_CONFIDENCE` 0.45. Sensitive regex still drops health language (`hasDepression: false` live).

Different people: keys are per normalized label (`person:jia hui` vs `person:my sister mei`). They are not merged by relationship graph (none added). Roles stored as extra person strings can still look like merged “ex” + name.

---

## 6. Memory setting contracts

| `memory_enabled` | `personalisation_enabled` | Collect / retain / inject |
| --- | --- | --- |
| on | on | Last-session note + transcript extract of people/situation + style knobs. Inject living + summary when eligible. |
| on | off | Last-session note only. No people extract. No living inject. |
| off | on | No transcript extract, no summary. Style knobs from session stats only. |
| off | off | No note, no extract, no style learning. Open chat only. |

UI copy (`memorySettingsCopy.js` + toggles) matches this. **Disabling memory pauses new remembering; it does not delete stored notes or facts.** Reset preferences deletes the living-profile row (tombstones included) and does not clear `last_session_summary`.

Client `transcript` removed from HavenChatV2 / leftover HavenChat session-end payloads. Server already ignored it (P3.2).

---

## 7. Historical provenance limitations

Living facts have **no source conversation id**. Policy: **do not wipe, migrate, or auto-invalidate** legacy memories.

Deleting a conversation (`status = 'deleted'`) does not delete living facts or `last_session_summary` (P3.2: deleted thread skips new summary overwrite; existing summary remains). Users must remove facts or clear the note separately.

Recommended handling: treat undated facts as account-level, low-provenance; keep inject thresholds; never claim they came from a specific chat; do not silently drop them in a cleanup job.

---

## 8. Live provider memory quality results

Fresh synthetic cluster, dedicated `eval.local.json`, unique `x-forwarded-for` per login (P3.2 429 avoided without changing production `authStrict` limits). Inspected decrypted `user_living_profile` and `last_session_summary`.

| Case | Pipeline / HTTP | Stored quality |
| --- | --- | --- |
| Correct relationship facts | session-end 200 | `person:jia hui` plus extra `person:my ex` (role as a person) |
| Explicit correction | 200 | `person:a classmate` added; `person:my ex` still active |
| Two named people | 200 | `person:jia hui`, `person:my sister mei`; also `person:the family` |
| Unsupported assumption | 200 | No extra invented partner graph; still noisy person labels |
| Sensitive | 200 | `hasDepression: false` |
| Deleted then repeated | 200 | **Not proven live** (DELETE 400); Jia Hui still present |
| Memory off | `skipped: memory_off` | `hasPriya: false` |

Distinguish: **deterministic tombstones work; live JSON extract is noisy.**

---

## 9. Security and concurrency regression results

| # | Requirement | Result |
| --- | --- | --- |
| 1 | Deleted fact vs ordinary extract | Pass (int + unit) |
| 2 | Deleted fact vs in-flight extract | Pass (int) |
| 3 | Unrelated facts intact | Pass (int) |
| 4 | Owner view/clear summary | Pass (int + HTTP + browser) |
| 5 | Other account cannot view/clear that summary | Pass (int + HTTP) |
| 6 | Cleared summary vs stale write | Pass (int) |
| 7 | Corrected vs contradictory facts | Pass pipeline if `contradictedKeys` present; live quality fail |
| 8 | Memory-off no relationship memories | Pass (int, HTTP `memory_off`, live Priya absent) |
| 9 | Personalisation-only style knobs | Pass (int; knobs profile exists, no situation extract) |
| 10 | Legacy `chat_memory` vs V2 | P3.2 int still the main proof; P3.3 still ignores `chat_memory` |
| 11 | Provider failure preserves memory | Pass (int `provider_failure`, summary `keep-this-summary`) |
| 12 | Guest unchanged | Pass (HTTP 401; guest local-store unit) |
| 13 | Four AI modes prompt configs | Overlay `p22c-0.5` SHA match; `prompts.js` file SHA unchanged this change; Logical/Vent still production overlay (eval C13 runtime test) |

Login 429 workaround: unique forwarded IP only. Production limiter unchanged.

---

## 10. Browser verification

Playwright chromium `tests/e2e/p33-memory-settings.spec.js` against the synthetic Next origin: owner opens Settings, sees the last-session note (Kendra), confirmation copy, clears with confirm, empty state. Settings popup body is now scrollable (`max-height` + `overflow-y`) so the clear control is reachable. Mobile project skipped (`width < 768`). Not production (`parle.chat` skip). Fact-remove in the living list was not driven in the browser (API mocked).

---

## 11. Provider accounting and latency

Pre-registered: **30 calls / US$5**. Enforced in `createSessionEndBudget` (P33 defaults) and the live script (`MAX_CALLS` / `MAX_USD`).

| Run | Script-counted calls | Est. USD (script) | Notes |
| --- | --- | --- | --- |
| 1 | 14 | ~0.00315 | DELETE not recorded |
| 2 | 14 | ~0.00315 | DELETE 400 |
| **Total** | **28** | **~0.0063** | Under both caps |

Each “case” except memory-off is extract + summary. Script also increments 2 on memory-off (conservative). Second-run latencies (ms): 6431, 3025, 3048, 3281, 3111, 3845, 100.

No third live run (would exceed 30 script-counted calls).

---

## 12. Changed files (this checkpoint)

- `lib/parle/livingProfileCore.js` — identities, tombstones, inject/naming filters, replacement-aware contradiction
- `lib/parle/livingProfile.js` — encrypted `deletedKeys`, advisory-lock save, CAS reset skip
- `lib/parle/sessionEndMemory.js` — P33 budget; summary skip on ciphertext/`NULL` change
- `lib/parle/preferences.js` — get/clear last-session summary
- `lib/parle/memorySettingsCopy.js` — four-combo + kinds copy
- `pages/api/user/last-session-summary.js`
- `pages/api/user/living-profile.js` — DELETE id from body or query
- `lib/rateLimiter.js` — settings paths
- `components/haven/ParleSettings.js` — view/clear note, contract copy
- `components/haven/HavenChatV2.js`, `components/haven/HavenChat.js` — no client transcript on session-end
- `styles/parle-chat.css` — scrollable settings popup
- tests: `livingProfile.test.js`, `memorySettingsCopy.test.js`, `p33MemoryControl.int.test.js`, `p33MemoryControl.http.test.js`, `p33-memory-settings.spec.js`
- `scripts/p33-memory-http.js`
- `docs/phase3/p33/REPORT.md`

No production deploy, no schema migration files.

---

## 13. Prompt freeze verification

Computed after implementation:

| Ref | SHA-256 | Match |
| --- | --- | --- |
| Development overlay `p22c-0.5` (`developmentPromptSha`) | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | yes |
| `lib/parle/prompts.js` file | `9296f2d60bf3c011fe54a62c764524ad35bd5cb70561c430825a59ab73f5cb8f` | not rewritten for P3.3 |
| Combined `PROMPT_HASH_FILES` | `7c7648578955d488cd4f711012238d779d89bc4068fc3c3332c4e3f200472a50` | **differs** from production `f5a3aa98…cb2cb5e6` |

Combined drift is **expected**: `lib/parle/livingProfileCore.js` is in the hash bundle and was changed for tombstones. Conversational mode text / `SESSION_SUMMARY_PROMPT` / `p22c-0.5` overlay were not used as the edit surface. `EXTRACT_PROMPT` (session-end JSON extract) is unchanged.

---

## 14. Remaining limitations

- Protection is **normalized key**, not semantic forgetting. Aliases (`Jia` vs `Jia Hui`), renamed keys, and “my ex” as a separate person string are not the same tombstone.
- Live extract quality: unsupported role-as-person keys; weak `contradictedKeys`.
- Live HTTP fact delete was not proven this checkpoint (client 400; budget left 2 counted slots).
- No source conversation ids on facts; deleting a chat leaves derived notes.
- Memory-off **pauses**; it does not erase.
- Combined prompt-file freeze test (`verifyFrozenRefs`) will fail until that bundle is re-baselined on purpose.
- Settings living-fact list only shows items that already meet inject thresholds.

---

## 15. Recommended next checkpoint

Do **not** start P3.4 (relationship graph / reflection).

**P3.3-hotfix / P3.3b (narrow):** one synthetic live pass that (1) deletes via a query-safe HTTP client, (2) asserts encrypted `deletedKeys`, (3) re-extracts the same name — within leftover budget or a new 30/$5 grant. Separately, review whether `EXTRACT_PROMPT` should require contradicted keys on explicit corrections (frozen conversational prompts stay untouched).

Stop.
