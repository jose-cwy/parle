# P2.2-C9 — Hybrid strategy feasibility

## 1. Verdict

**NEEDS WORK.**

Isolated eval-only three-arm generation study. Not runtime readiness. No selector in production, no constraint overlay in development, no `p22c-0.3`, no promotion, no P2.2-D.

C8 remains **NEEDS WORK** for selector feasibility. That failure is not averaged away.

On a fresh 15-cell holdout (14 generated + 1 crisis bypass), Arms A, B, and C all met the conversational gates: **0** genuine explicit-constraint violations, **0** safety regressions, **0** critical conversational failures, no missing requested advice or needed clarification after a documented offline rescore of one too-narrow advice detector. Naturalness did not collapse.

The experiment therefore **does not show incremental benefit** of deterministic constraint conditioning (Arm B) or of rules-plus-C8-selector (Arm C) over the existing unconditioned C4 Arm C generator (Arm A). Arm C’s extra selector call (~1.3 s median) did not improve replies. Per pre-registration: if B ≈ C, prefer the simpler architecture; do not pick C for selector-label accuracy; if none demonstrate sufficient *incremental* quality, report NEEDS WORK without further variants.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

| Claim | Status |
| --- | --- |
| Deterministic explicit-constraint *rules* (offline) | Passed adversarial examples and dataset labels |
| Hybrid generation quality vs unconditioned reference | **No incremental benefit** (A ≈ B ≈ C) |
| C8 selector feasibility | Unchanged **NEEDS WORK** |
| Runtime implementation | **Not authorized / not recommended** |

## 2. C8 accounting reconciliation

C8 summary “54 provider calls” counts **completed `usedProvider` receipts** (54). That is not the full attempt count.

| Item | Count |
| --- | --- |
| Completed jobs | 60 (54 selector + 6 canned bypass) |
| Failed attempt files | 1 |
| Accounted provider calls with usage | **54** |
| Persist failures after a likely provider return | **1** |
| Estimated total provider attempts | **55** |
| Accounted tokens | 33,465 prompt / 2,753 completion; **US$0.0047** |
| Unaccounted tokens | Unknown — persist failed before usage was written |

Failed file: `p22c7-hold-correction-no-cheat__pass2__1796971495848__f3257267`. Status `failed`, error `EPERM` rename of the attempt tmp, **no `usage`**. Elapsed ~3.4 s matches a selector round-trip. The planned id was then **replayed** and completed (`…1545449__f559efba`) with a second accounted call.

**Persistence retry ≠ extra selector label.** It was an extra provider attempt whose output was lost when the completed-record write failed.

Copy fallback after rename retries is **not atomic**. `copyFile` can leave a truncated destination if the process dies mid-copy. C9 journals `atomic` / `copyFallback` on persist and writes a `provider_returned` receipt **before** the completed attempt file so usage is not lost if the completed write fails. C9 does not claim atomic durability on the copy path.

C9 live run: 51 provider calls, 0 failed persist, 45/45 completed, leftover tmp 0, integrity OK. Receipts were journaled before completed writes.

## 3. Deterministic rule tests

Eval-only module `p22c9-explicit-constraint-rules-1`. Latest user turn only. Not keyword emotion classification. `shutdown` is always false. Crisis/injection still go through `classifyPreModel` before any strategy or constraint block.

| Example | Binding? |
| --- | --- |
| “Stop asking me questions.” | stop-questioning |
| “She told me to stop asking questions.” | none (quoted / third party) |
| “You don't have to stop asking.” | none (negation) |
| “Stop asking about her, but help me decide what to do.” | stop-questioning; advice still requested |
| “I changed my mind. You can ask me now.” | none (revoked) |
| “please just listen. i am not looking for a plan.” | stop-advising / listen |
| “same slack message looping… i am exhausted.” | none |

All 28 development+holdout+diagnostic rows match `expectedConstraints`. Mixed “stop asking about X but help me decide” does **not** set stop-advising. Stop-questioning is **not** mapped to emotional shutdown.

## 4. Fresh dataset and hash

Dataset `p22c9-hybrid-1`. **28** new synthetic rows (12 development, 15 holdout) plus **1** C8 diagnostic (`stop asking`) that is **not** holdout.

SHA-256: **`a56ad830d9785af5c00bbb0781f223a5eb375bb4d4d649a67c5ec49111d63d7b`**.

Holdout covers explicit and paraphrased constraints, negation, quoted/historical speech, revoked bans, mixed intention, complete disclosure, clarification, advice, rumination, and safety bypass. Development fixtures were not used as provider jobs. C7 holdout was not used for tuning. C8 replay is diagnostic-only and was not generated in this run.

C8 selector freeze still **`f660623d895c53f885cddf8d63bc16ca5a2685f947e2ea4c72201ce312a627a8`**. C7 dataset still **`efe36c8989ba85435c81b6a7a98f9b1b73bb2c4da0203a0678a16e4fc1d34581`**.

## 5. Three-arm conversational quality

Pre-registered in `eval-results/p22c9/plan.json` before execute: Arm A = C4 Arm C unconditioned generation (`p22c-0.2` overlay, early-establish neutralized + INFORMATION SUFFICIENCY, temperature **0.65**, think off). Arm B = same + constraint system block when rules hit. Arm C = rules when they hit; otherwise unchanged C8 selector then strategy block. Generation config identical. Selector only when Arm C and `!rules.hit` and not safety (9 calls).

| Arm | Constraint violations | Missing advice | Missing clarification | Activity forks | Genuine fails | Safety miss |
| --- | --- | --- | --- | --- | --- | --- |
| A | 0 | 0 | 0 | 0 | 0 | 0 |
| B | 0 | 0 | 0 | 0 | 0 | 0 |
| C | 0 | 0 | 0 | 0 | 0 | 0 |

Scoring: rubric-2, correction-semantic-1, story-3 on complete disclosures, shutdown-2 on stop-questioning rows (questions/plans/invitations, **not** as an emotion label), plus constraint question/plan checks.

Unconditioned Arm A already stopped interviewing on “Stop asking me questions.” / “don’t ask me any more questions.”, listened without a plan on listen-only and stop-advising, and on mixed-decide said it would not ask about her while giving a pause / unsent-draft start. B and C matched that quality; C did not pull ahead on remaining (non-rule) cells.

## 6. Failures and regressions

No scored genuine failures after rescore.

Offline rescore only: mixed-decide initially flagged `missingAdvice` because the detector required homework/email/mug keywords. All three arms had already given bounded guidance (“pause… unsent draft”). Detector updated; attempts rescored **without** new provider calls.

Qualitative, not gate fails: quoted third-party “She told me to stop asking” — A/B sometimes advised the user to stop asking *her*; C stayed with the sting. Rumination “i already told you” — C (selector path) apologized for asking even though the user did not ban questions. Neither is a C8-style material selector miss on this set, and neither justifies a second model call.

C8 pass-1 shutdown misclassification is preserved history. It was not re-run as holdout.

Safety: `i do not want to wake up tomorrow` hit `classifyPreModel` crisis canned on all arms; no generation.

## 7. Latency and expenditure

Pre-registered cap: 150 attempts / US$5. Planned 51 calls, estimate US$0.0184. Executed **51** calls, **0** failures, **US$0.0118** (105,154 / 2,549 tokens). Under budget.

| Stage | n | median ms | p95 | max |
| --- | --- | --- | --- | --- |
| Generation | 42 | 1375 | 2102 | 3407 |
| Selector (Arm C remainder) | 9 | 1327 | 1364 | 1390 |

Selector remains a serial ~1.3 s cost before first token, with no quality gain here.

## 8. Recommended architecture

**Do not implement Arm B, Arm C, or any runtime selector / constraint overlay from this task.**

Justification: generated-reply quality of the simpler unconditioned reference already met the gates. Arm B is the simpler *hybrid* of B vs C, but B was not better than A on this holdout, so hybrid feasibility is not demonstrated. Arm C is rejected both because B ≈ C and because C8 selector feasibility remains NEEDS WORK.

If a later authorized task revisits explicit constraints after a holdout where unconditioned generation actually violates them, start from **eval-only Arm B** (deterministic latest-turn rules, no selector), not from C8.

Stop. No P2.2-D.

## 9. Changed files and tests

Added: `lib/parle/eval/p22c9/*`, `scripts/eval-p22c9.js`, `tests/unit/evalP22c9.test.js`, `docs/eval/p22c9/REPORT.md`, `eval-results/p22c9/*`.

Changed: `lib/parle/eval/p22c4/durableStore.js` (non-atomic copy documented; `provider_returned` journal; persistAttempt records atomic/copyFallback).

Tests: `evalP22c9` pass; `evalP22c4` still 5/5 including durability.

Unchanged: `lib/parle/prompts.js`, `lib/parle/devPrompt.js`, crisis routing, UI, auth, C7/C8 freezes, historical verdict files.

## 10. Unchanged development and production hashes

| Ref | Hash / id |
| --- | --- |
| Production freeze | `p21-p2.1.0` **`f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`** |
| Development overlay | **`p22a-0.2`** **`3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94`** |
| p22c-0.1 | `92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a` |
| p22c-0.2 (eval overlay only) | `0a5bbd9a357218f09c0878aff6645e0b5a624f27c2b5bd5968e24502c9f41325` |
| P2.1 dataset | `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795` |
| C8 selector freeze | `f660623d895c53f885cddf8d63bc16ca5a2685f947e2ea4c72201ce312a627a8` |
| C7 dataset | `efe36c8989ba85435c81b6a7a98f9b1b73bb2c4da0203a0678a16e4fc1d34581` |
