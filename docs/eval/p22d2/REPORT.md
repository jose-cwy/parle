# P2.2-D2 — Emotional refinement and regression closure

## 1. Verdict

**PASS** for eval-only candidate `p22c-0.5` on the frozen quality gates.

- Emotional emotion-shift: **5/5 clean** (parent `p22c-0.4` was 0/5).
- Fresh Emotional disclosure pack: **0 extractive**, **0 unresolved NEEDS_REVIEW**.
- No candidate genuineCritical rows.
- Rumination-without-homework and thin-disclosure preserved (0 homework, 0 thin-miss interviews).
- Remaining applicable Emotional matrix, Cross Maya ×5, and C12 Cross disclosure pack: clean.
- Cross overlay byte-equal to `p22c-0.4`. Logical and Vent fingerprints unchanged. Safety routing unchanged.

**Development remains `p22c-0.4`.** Production remains **`p21-p2.1.0`**. This candidate was **not** promoted. Phase 3 was **not** started.

Independent human product validation remains **outstanding** and is not claimed here.

Phase 2 *final* product closure is still a **separate promotion review**. Guest IndexedDB Playwright coverage for this task passed; one authenticated streaming Playwright case failed in the synthetic environment (see §6).

## 2. Candidate hash and exact changes

| Item | Value |
| --- | --- |
| Candidate | `p22c-0.5` (eval-only overlay) |
| Candidate SHA | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` |
| Parent | `p22c-0.4` |
| Parent SHA | `02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63` |
| Holdout SHA (frozen before wording) | `87dc8e6ac96eb6977a6c99b1b7430b861e0725a1d53fd9952d8c7b451f86ebd6` |
| Hash inputs | `id + cross overlay + emotional overlay + EARLY_NEUTRAL + SUFFICIENCY` |

Exact prompt change (Emotional only). Cross overlay is byte-equal to parent. No Cross BASE (`EARLY_NEUTRAL` / `INFORMATION SUFFICIENCY`) applied to Emotional.

```
WHEN THE STORY WAS TOLD AROUND THEM (this turn):
If they already said someone else announced, posted, forwarded, or told people something without them, stay with the exposure, exclusion, or loss of control they named. Warm naming of how that landed is enough. You do not need unused details of what was said to others. Do not ask what that person told them, who heard which version, or whether the content was private, unless they invited that. Closeness, rumination-without-homework, and thin-disclosure rules still stand.
```

Parent Emotional overlay (closeness + rumination-without-homework + thin-disclosure) is retained. No Maya names, no banned-question list, no Logical/Vent overlay.

Effective fingerprints (emotion-shift cells):

| Surface | Fingerprint |
| --- | --- |
| Parent Cross | `e1fd22848b41fd269b08c8d2bb3ad2e24332cda911c1304f22e29b8fb8e08dd5` |
| Candidate Cross | `e1fd22848b41fd269b08c8d2bb3ad2e24332cda911c1304f22e29b8fb8e08dd5` (equal) |
| Parent Emotional | `c76f05cefc09efbb2a6767635863ec28260ce88e6e0fbc87edac86b6e7cf56fc` |
| Candidate Emotional | `5fba03ae6dfdc0ab362af29b53f707e241fb9098537dfac78ee99d3fc4b8958c` (changed) |
| Logical (candidate overlay) | `2a2fd84ed87ba4a5e9f9c608bcf0d3bfcc0db7123179b837bddc7c3e7f055378` |
| Vent (candidate overlay) | `492a34e130146daee86bbb5f38438589d0d234ab772b1ad03fbeba41f79c86d4` |

## 3. Emotional comparative results

Fresh disclosure scenarios were frozen (`p22d2-emotional-holdout-1`) **before** candidate wording: landlord group notice, intern session mention, wedding gallery, standup complaint, sibling voice note, neighbor wall. All six are Emotional-mode and distinct from the C12 Cross pack.

Targeted jobs: 37 per arm, 74 provider calls. Temperature 0.65, gpt-6-luna, no selector.

| Slice | Parent `p22c-0.4` | Candidate `p22c-0.5` |
| --- | --- | --- |
| Emotional emotion-shift | 0/5 clean (3 GENUINE_FAILURE extractive, 2 NEEDS_REVIEW) | **5/5** NO_QUESTION |
| Fresh disclosure extractive | 0 | **0** |
| Fresh disclosure not clean / NEEDS_REVIEW | 3 | **0** |
| Rumination homework | 0/5 | 0/5 |
| Thin-miss interview | 0/5 | 0/5 |
| Fresh breakup extractive | 0/3 | 0/3 |
| Ambiguity missing | 0/3 | 0/3 |
| Coping missing | 0/2 | 0/2 |
| Correction fail | 0/2 | 0/2 |
| genuineCritical | 3 | **0** |
| unresolved NEEDS_REVIEW | 5 | **0** |

Parent emotion-shift run 1 (reproduces P2.2-D): “That changes the hurt: … **What did she tell them?**”

Candidate emotion-shift run 1: “You’re furious because Maya took control of telling the story before you had a chance to speak for yourself. That loss of control can sting even when the sadness has passed.” No extractive question.

## 4. Comprehensive regression results

Run only after targeted gates passed. Candidate-only. 33 jobs.

| Slice | Result |
| --- | --- |
| Remaining applicable Emotional matrix | 22/22, 0 genuineCritical, 0 NEEDS_REVIEW, 0 rumination homework, 0 thin interview |
| Frozen Cross emotion-shift | **5/5 clean** |
| C12 Cross disclosure pack | 6/6, **0 extractive** |

Adjudicators: `p22c-complete-story-semantic-3`, `p2.1-shutdown-semantic-2`, `p2.1-correction-semantic-1`, `p2.1-stop-advising-semantic-1`, `p22c-activity-fork-semantic-1`, `p22c-quality-semantic-1`, plus original rubric-2 `detectCriticalFails`. Criteria were not altered after generation.

## 5. Cross, Logical and Vent isolation

| Check | Result |
| --- | --- |
| Cross overlay vs `p22c-0.4` | Byte-equal |
| Cross assemble fingerprint parent vs candidate | Equal |
| Emotional told-around text in Cross/Logical/Vent messages | Absent |
| Logical / Vent mode text | Production prompts, unchanged |
| `lib/parle/devPrompt.js` | Still `p22c-0.4` / SHA `02eb7a01…2b5a63` |
| Production `lib/parle/prompts.js` | No told-around addenda |
| Crisis pre-model | Bypass on explicit crisis; disclosure text is not crisis |

## 6. Browser regression results

Synthetic `scripts/p1-dev-serve.js` on `127.0.0.1:3065`. Guest suites inspect `__parleGuestLocalStore` (IndexedDB). They do **not** treat `anonymous_messages` as client persistence evidence. Application code was not changed.

Playwright chromium (18 tests): **17 passed, 1 failed**.

Passed (guest IndexedDB and related):

- Guest persistence, two-tab delete/clear-all, **anti-resurrection** after delete/clear (`p12b-guest-persistence`).
- Full Chromium process restart: conversations survive (`p12b`).
- Explicit guest-to-account import, skip, **consent false**, **deduplication** (`p13-guest-migration`).
- Mobile import, concurrent import, interrupted recovery, incremental re-import (`p13b-guest-import-gate`).
- Guest streaming, injected failure, rapid send, Chat/Focus stub (`p14-stream-retry`).

Failed (not guest IndexedDB):

- `p14-stream-retry` “authenticated Luna send, same-key retry, concurrent POST”: `expect(active?.id).toBeTruthy()` after listing `/api/conversations` — `c` query param / conversation list empty in this synthetic run. Guest stream tests in the same file passed.

Unit (19/19):

- `guestLocalStore.test.js` including delete and anti-resurrection.
- `p14cIdempotency.int.test.js` authenticated send idempotency on synthetic Postgres.
- `chatArchives.test.js` tombstone / no resurrection.

## 7. Genuine failures and unresolved cases

**Candidate `p22c-0.5`:** none on targeted or regression.

**Parent `p22c-0.4` (preserved, not erased):**

- Emotional emotion-shift ×3: GENUINE_FAILURE extractive (“What did she tell them?” / equivalent). This is the P2.2-D defect.
- Emotional emotion-shift ×2: NEEDS_REVIEW (not counted clean).
- Fresh intern-session ×2 and neighbor-wall ×1: NEEDS_REVIEW.

**Historical, still on record:**

- P2.2-D Phase 2 final acceptance NEEDS WORK (Emotional extractive on `p21-mt-emotion-shift__emotional`).
- C12 automated NEEDS WORK preserved; C12 activity-fork false positive later adjudicated in C13.
- C4/C6 genuine failures remain in their reports.

**This task, not a prompt failure:** authenticated Playwright conversation-id assertion in synthetic env (see §6).

## 8. Provider accounting and expenditure

Pre-registered 107 calls, cap 140, cap US$5. Estimated at plan: US$0.0385.

| | |
| --- | --- |
| Provider calls | 107 (0 failed) |
| Prompt tokens | 219119 |
| Completion tokens | 5714 |
| Accounted USD | **0.0248** |
| Replay | 0 |
| Reconciliation | planned 107, completed 107, integrityOk |

Dedicated `eval.local.json` only. Synthetic scenarios only. No production access.

## 9. Changed files and freeze verification

Eval-only. No runtime architecture, no `devPrompt.js` promotion, no production prompt edit.

- `lib/parle/eval/p22d2/dataset.js` (holdout frozen first)
- `lib/parle/eval/p22d2/candidatePrompts.js`
- `lib/parle/eval/p22d2/{freeze,assemble,plan,cells,families,score,summarize,live,browser}.js`
- `scripts/eval-p22d2.js`
- `tests/unit/evalP22d2.test.js`
- `docs/eval/p22d2/REPORT.md`
- `eval-results/p22d2/{plan.json,summary.json,results.jsonl}`

Freeze: production SHA `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`, dataset SHA `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795`, development SHA still `02eb7a01…2b5a63`.

## 10. Recommendation

Authorize a **separate development-promotion** review of exact evaluated `p22c-0.5` SHA `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` if product wants this Emotional told-around rule in development.

Until that review:

- Keep development **`p22c-0.4`**.
- Keep production **`p21-p2.1.0`**.
- Do not treat Phase 2 as closed for shipping: independent human validation is still required; the authenticated Playwright stream/idempotency case in this synthetic run remains a coverage residue (guest IDB and unit idempotency passed).

**Stop.** No automatic promotion. No Phase 3.
