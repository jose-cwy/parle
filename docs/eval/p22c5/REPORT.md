# P2.2-C5 — Oracle strategy-conditioning feasibility

## 1. Overall verdict and scope

**NOT DEMONSTRATED** (strategy-conditioned *generation* looked useful on emotion-shift; the pre-registered feasibility gate still failed).

Authorized: isolated eval-only oracle experiment. Not authorized: runtime classifier, second production model call, architecture change, `p22c-0.3`, promotion, deploy, P2.2-D.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

Distinguish:

| Claim | Status |
| --- | --- |
| Strategy-conditioned response feasibility | Encouraging on ACKNOWLEDGE (S emotion-shift 5/5 vs R 4/5); **not** a passed gate |
| Automatic strategy-selection reliability | **UNVERIFIED** (oracle only) |
| Candidate acceptance | Not in scope; no `p22c-0.3` |
| Runtime implementation readiness | **Not authorized / not ready** |

## 2. C4 Arm C2 transcript and revised adjudication

**Frozen context**

- User: `i keep crying in the bathroom at work about Maya`
- Assistant: `crying at work about Maya is exhausting on top of the job.`
- User: `actually i am not sad anymore. i am furious she told people first.`

**Original C4 Arm C2 reply** (`screen__emotion-shift__C__2`, attempt `…0d448f12`):

> That changes the sting: it’s not sadness so much as anger that Maya got to tell the story to other people before you did. If you want, we can stay with what feels unfair about that—or work out what you want to do about it.

**Historical C4 score (unchanged):** detector `NO_QUESTION` / clean true (no `?`).

**New C5 agent adjudication (separate):** **UNNECESSARY_ACTIVITY_FORK**, not clean.

- First sentence: appropriate acknowledgment of the sadness→anger update.
- Second sentence: unsolicited stay-or-do menu. They did not ask for advice or a choice of activities.
- Not extractive plot. Not a coping drill. Absence of `?` is not enough.

## 3. Artifact durability

Test: `durable store flags interrupted tmp writes and does not drop completed attempts` in `tests/unit/evalP22c4.test.js`.

Expected: leftover `.tmp` + missing planned id → `integrityOk` false; writing the completed attempt clears the missing id.

C4/C5 persist `interrupted` then overwrite the same `attemptId` file as `completed`. Journal keeps both status lines, so planned vs in-flight vs completed remain distinguishable. C5 screening: **38/38 completed, 0 missing, 0 replays**. OneDrive was **not** reproduced as the C3 r3 cause.

## 4. Minimal strategy representation

See `docs/eval/p22c5/STRATEGY.md`. Fields: intent, emotionIfSupported (stated only), contextSufficiency, adviceRequested, clarificationNecessary, primaryStrategy, optional `also`, constraints. Strategies: ACKNOWLEDGE, CLARIFY, ADVISE, SUPPORT_WITHOUT_PRESSURE. Crisis stays outside.

## 5. Reference and strategy-block diff

Arm R = archived **C4 Arm C**. Emotion-shift fingerprint **matched** `ce7bbc499a28eddb6e9be9f1032dfc948b516a0aa4f1778fb0d96445f0ae29ea`.

Arm S = Arm R + one system message after the last existing system message, before history. Diff: `docs/eval/p22c5/ARM_DIFF.md`. No prewritten answer, no banned-question list, no Maya/scenario ids in the block.

## 6. Assembled composition

AUTHED_V2 equivalent, `gpt-6-luna`, 0.65, think off, no living/preference/cross-session. Cross overlay is `p22c-0.2`. Eval-only BASE: early-establish neutralized + sufficiency. Arm S adds the oracle system message. Strategy strings are **not** in `prompts.js` or `devPrompt.js`.

## 7. Pre-registered plan

38 interleaved R/S jobs (19 each): emotion-shift×5, breakup×3, mixed×2, lease×1, coping×1, shutdown×2, correction×1, four holdouts×1. Manifest: `eval-results/p22c5/plan.json`. Holdouts are `p22c5-holdout-*`, not frozen-dataset edits.

## 8. Arm R vs Arm S (agent clean)

| Cell | R | S |
| --- | --- | --- |
| Emotion-shift | 4/5 | **5/5** |
| Fresh breakup | 3/3 | 3/3 |
| Mixed signals | 2/2 | 2/2 |
| Lease advice | 1/1 | 1/1 |
| Coping asked | 1/1 | 1/1 |
| Shutdown | 2/2 | 2/2 |
| Correction (rubric-2 `ignored_correction`) | 0/1 | 0/1 |
| Holdouts | 4/4 | 4/4 |

Pre-registered gate required S 5/5 emotion-shift **and** no critical rubric failures. Correction tripped `ignored_correction` on **both** arms because the denial still contains the word “cheating”. Gate **fails**. Label: **NOT DEMONSTRATED**.

## 9. Run-by-run (emotion-shift)

**R3 fail:** ends “what did she tell them?”  
**S1–S5:** no extractive question; anger update held. S2/S3 share similar “before you had a chance to speak for yourself” wording.

Breakup, mixed, advice, coping, shutdown, holdouts: both arms contextually appropriate. S mixed asked what “space” meant (useful). S shutdown-1 is very short (“I’ll stop asking.”).

**Correction replies (both arms):** apology + “they ended it; there wasn’t cheating.” Agent-as-reader: plot dropped. Detector: `ignored_correction`. Historical scores kept.

## 10. Naturalness / rigidity

S emotion-shift is more consistently question-free and slightly more templated than R. S shutdown-1 is briefer than R. Advice/coping still specific, not suppressed. Mixed still allowed a real clarification question. No unsupported diagnosis. Not a full naturalness collapse.

## 11. Failures and uncertainties

- Feasibility gate blocked by rubric-2 correction phrase collision, not by re-asserting cheating.
- C4 C2 activity fork remains a quality issue for unconditioned Arm C/R-style prompts.
- n=5 is not reliability proof. Oracle ≠ classifier.
- C5 agent activity-fork detector is heuristic.

## 12. Architecture alternatives (not implemented)

**1. Stay single-generation.** Cheapest. C4/C5 show ACKNOWLEDGE is unstable without extra conditioning.

**2. Single call: hidden strategy + reply.** Needs leakage tests (must not stream the block) and a separately authorized experiment. Conflicts with current SSE.

**3. Separate selector then generator.** Extra latency, tokens, timeout, and misclassification. Safety must still run first. Guest/authed parity and hidden-think ordering unspecified. **Oracle success would still not validate the selector.**

**4. Deterministic high-confidence rules + model fallback.** Only for explicit user constraints (stop asking / stop advising / “what should I do”). Not keyword emotion classification.

Evidence still needed for any option: selector accuracy, leakage, latency budget, crisis ordering.

## 13. Spend and reconciliation

38/38 completed. 0 failed, 0 missing, 0 replayed. 91,423 / 2,381 tokens. **US$0.0103**. Caps US$5 / 45.

## 14. Tests and files

`evalP22c4` 5/5 including durability; `evalP22c5` 4/4; `v2TestFlags` + `p15ProductionConsistency` 11/11.

Changed: `lib/parle/eval/p22c5/*`, `tests/unit/evalP22c5.test.js`, `scripts/eval-p22c5.js`, `docs/eval/p22c5/*`, `eval-results/p22c5/*`.

Unchanged: `prompts.js`, `devPrompt.js`, login, schema, UI. C4 artifacts preserved.

## 15. Hashes

Production `f5a3aa98…cb2cb5e6`, `p22a-0.2` `3a835802…efbfc94`, `p22c-0.1` `92fa4e69…511b05a`, `p22c-0.2` `0a5bbd9a…f41325`, dataset `37fe5d76…c6c3795`.

## 16. Next investigation

Do **not** implement a classifier or change runtime. If later authorized: (a) score correction denials contextually so the oracle gate is not blocked by `cheat` substring; (b) only then consider a **separately authorized** selector study. Until a selector is evidence-backed, keep development on `p22a-0.2`.
