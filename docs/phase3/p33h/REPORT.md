# P3.3h — Conservative Memory Integration and Final Regression

**Verdict: PASS for local development integration.** Exact `p33g-extract-0.1` + frozen conservative compiler is wired behind `PARLE_RELATIONSHIP_LEARNING=1` in non-production only. Historical P3.3g remains FAIL. No production promotion. No P3.4.

---

## 1. Verdict

| Claim | Status |
| --- | --- |
| Runtime extractor + compiler | Match P3.3g3 identities |
| Stubbed V2 session-end + assembled context | PASS |
| Live smoke | PASS (6/6 calls, $0.00110) |
| Historical v1 facts injectable when conservative on | **No** (origin gate) |
| Summary generate + inject in development | **Disabled** |
| Production candidate activation | **Impossible** |
| Option B independent activation | **Not used** on the conservative path |
| P3.3g historical verdict | FAIL (unchanged) |

---

## 2. Exact runtime activation configuration

| Flag / env | Effect |
| --- | --- |
| Production (`isProductionEnv`) | Parent `EXTRACT_PROMPT` + v1 merge. Candidate **cannot** activate even if `PARLE_RELATIONSHIP_LEARNING=1`. Summaries generate and inject. |
| Development default | Relationship extract/merge **off**. Situation/pattern injection **off**. Summary **generate and inject off**. Existing notes remain stored, viewable, clearable. |
| `PARLE_RELATIONSHIP_LEARNING=1` (non-prod only) | Candidate extract + conservative compiler + origin-stamped facts. Legacy v1 people/patterns stay non-injectable. |
| `PARLE_MEMORY_OPS_B` | Ignored when conservative path is on. Does not enable relationship extract by itself. |
| `PARLE_CONSERVATIVE_EXTRACT_MODEL` | Defaults to `gpt-4o-mini` (eval alias). |
| `PARLE_SESSION_SUMMARY_GENERATE=1` / `PARLE_SESSION_SUMMARY_INJECT=1` | Explicit overrides in non-prod. |

Rollback: unset `PARLE_RELATIONSHIP_LEARNING`. Leave development NODE_ENV so summaries stay paused. Production code path is unchanged.

---

## 3. Evaluated-versus-runtime equivalence

| Identity | Evaluated (P3.3g3) | Runtime |
| --- | --- | --- |
| Candidate | `p33g-extract-0.1` `58fb7a01…` | `assertFrozenCandidate()` same SHA; wording imported from `eval/p33g/candidateExtract.js` |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | `require('./eval/p33g3/conservativeCompiler.js')` + SHA assert |
| Dataset | `8caf90ea…` | Not re-run as a comparative eval |
| Parent EXTRACT_PROMPT | `0ba249a564…` | Unchanged; **never** used as fallback on conservative failure (empty extract instead) |
| Overlay | `p22c-0.5` / `bdbbe285…` | Unchanged |

Provider-resolved model: P3.3g and P3.3g3 live rows used **`gpt-4o-mini-2024-07-18`**. Config asked for `gpt-4o-mini`. P3.3h smoke requested `gpt-4o-mini` and received **`gpt-4o-mini-2024-07-18`**. Treat as the same snapshot alias, not a different model.

Runtime merge stamps `origin: p33h-conservative` after the frozen apply. Keys from a Lila add match the frozen compiler. Scoring thresholds were not changed.

---

## 4. Historical memory containment

Smallest JSON approach (no SQL migration): facts written by the conservative compiler receive `origin: "p33h-conservative"` on eligible keys (`person:n:`, `person:r:`, `situation:stage`, `situation:timeline`, `direction:arc`).

When conservative learning is **on**, injection of situation/pattern/direction requires that origin. Legacy `person:mei` and `pattern:*` remain in the encrypted profile (inspect/delete) but are **not** injected. User tombstones still apply. No bulk delete. No silent key migration.

Re-enabling `PARLE_RELATIONSHIP_LEARNING` therefore cannot revive unverified v1 relationship/pattern text as conversational memory.

Eligible new-format facts still need existing hit/confidence gates (0.22 per bump ⇒ typically **three** mentions before inject).

---

## 5. Summary containment

P3.3g3 `s-injection` defect stands. `SESSION_SUMMARY_PROMPT` was not modified.

In `NODE_ENV=development`: no automatic summary **generation**, no **injection**, no returning-opening from summaries. Existing encrypted notes remain. Settings copy states that automatic notes are paused and that this is not a deletion.

Production summary behaviour is unchanged.

---

## 6. Actual HTTP integration results

`runSessionEnd` is the session-end API implementation. Stubbed provider, synthetic Postgres (`tests/unit/p33hIntegration.int.test.js`):

| Step | Result |
| --- | --- |
| Authenticated session-end + conservative extract | Lila stored as `person:n:lila` with origin |
| Repeat mentions | Count/confidence rise; injectable after threshold |
| `buildV2CompletionMessages` (skipThink) | Assembled block contains Lila; no `[PREVIOUS SESSION]` |
| Correction | `person:r:ex` superseded, not user-tombstoned; Sora stored |
| Retraction | Wren superseded, no user tombstone |
| Settings deletion | Lila tombstone; later extract cannot restore; Sora kept |
| Ambiguous Jules | Not stored |
| Memory-off / personalisation-only | No Kendra extract |
| Pause flag mid-flight | Outstanding extract not merged |
| Historical pattern | Not injected |

Guest session-end remains 401 on the HTTP handler (unchanged auth pipeline).

---

## 7. Stored and injected memory evidence

Stubbed: first Lila hit not injected (`count: 1`); after further visits, `factsForInjection` included `person:n:lila`; assembled V2 messages matched `/Lila/`.

Live smoke: same Lila eligibility + assembled context; Sora correction; Jules abstention; Lila tombstone hold; memory-off empty.

---

## 8. Browser results

Synthetic `scripts/p1-dev-serve.js` on `127.0.0.1:3065` (`NODE_ENV=development`).

| Test | Result |
| --- | --- |
| Chromium: view last-session note, remembered person, Remove, clear note | PASS |
| Chromium: original last-session clear | PASS |
| Mobile (Pixel 5): settings via sidebar, last-session + Remove | PASS |
| `RUN_P33B_BROWSER` live deletion | Skipped (flag off; mocked path covered) |

---

## 9. Privacy and lifecycle regression

P3.3f CAS/fingerprint/isolation test PASS after containment-aware extract. P3.3 memory-control tombstones PASS (re-run). P3.2 owned-transcript session-end PASS.

Destructive ops revalidated on latest profile each CAS retry (`mergeConservativeRuntime(latest, extracted)`). Stale `expectedText` rejected. Disabling relationship learning after extract starts prevents merge.

Guests still cannot create account memory. Encrypted persistence unchanged. No new SQL migration.

---

## 10. Live smoke results

Pre-registered (not a comparative eval): repeat Lila, correction, Jules abstention, tombstone, memory-off.

| | |
| --- | --- |
| ok | true |
| findings | none |
| requested model | `gpt-4o-mini` |
| resolved model | `gpt-4o-mini-2024-07-18` |
| attempts | 6 completed, 0 failed |
| cap | 20 / $5 |
| USD | $0.00110 |
| Selective retry | none |

---

## 11. Provider accounting

Durable ledger `eval-results/p33h/attempts.jsonl`. Reserve before call; usage persisted. Cumulative budget not reset.

Stubbed HTTP tests used no paid calls. Live smoke: **6** extract attempts, **0** summary generations (disabled). Conversation assembly used `skipThink` (no extra provider call).

---

## 12. Integrity manifest

Successor **`p33h-integrity-1`**. Previous **`p33g3-integrity-1`**.

| Surface | Value |
| --- | --- |
| Historical production combined | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Conversational | `44e5a12d…` (unchanged) |
| Overlay | `p22c-0.5` / `bdbbe285…` |
| EXTRACT_PROMPT | `0ba249a564…` |
| SESSION_SUMMARY_PROMPT | `b770e745…` |
| Safety | `25769275…` |
| P3.3g3 memory-processing (previous) | `05b3c9a7d2c12b34f74bb860df309379e7beb4857b7b287862780c2f668db173` |
| **P3.3h memory-processing** | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` |
| Candidate | `p33g-extract-0.1` / `58fb7a01…` |
| Compiler | `ae9069e6…` |

Historical P3.3f/P3.3g3 hashes remain named constants. Checks were not silently rebaselined.

---

## 13. Changed files

Runtime: `relationshipLearning.js`, `livingProfile.js`, `livingProfileCore.js`, `sessionEndMemory.js`, `memorySettingsCopy.js`, `crossSessionMemory.js` (existing inject gate), `pages/api/chat/returning-opening.js` (existing), `conservativeOrigin.js`, `conservativeMemory.js`, `conservativeExtract.js`.

Integrity: `lib/parle/eval/integrityManifest.js`.

Tests/scripts: `tests/unit/evalP33h.test.js`, `tests/unit/p33hIntegration.int.test.js`, `scripts/eval-p33h-smoke.js`, related test pointer updates, `tests/e2e/p33-memory-settings.spec.js`.

Not changed: conversational prompts, candidate wording, frozen compiler source, `SESSION_SUMMARY_PROMPT`, schema, `eval-results/p33g*`, historical reports.

---

## 14. Rollback instructions

1. Unset `PARLE_RELATIONSHIP_LEARNING` (development extract off).
2. Keep running Next as `development` so summaries stay ungenerated/uninjected.
3. Production deploy without these flags continues parent extract + v1 merge + summaries.
4. Do not set `PARLE_MEMORY_OPS_B` as a substitute.

---

## 15. Remaining limitations

- Conservative extract is **development-only**. Not production-ready.
- Last-session summaries remain **unsafe** (prompt-injection) until a separately authorized prompt change.
- Legacy v1 people/patterns are visible in settings but not injected when conservative learning is on.
- Hit/confidence still require more than two 0.22 bumps before inject.
- Mum vs mother synonym miss from P3.3g3 is unchanged (no new candidate).
- No relationship graph; no automatic alias linking.

---

## 16. Recommendation for final P3.3 acceptance

**Accept P3.3 development memory** as: conservative extractor + compiler when explicitly enabled; historical v1 relationship facts contained; summaries paused in development; user controls and encryption intact.

**Do not** accept production promotion of the candidate. **Do not** keep v1 relationship extract as the long-term development path. Treat last-session summary restoration as a future authorized task.

**Stop.** No automatic P3.4.
