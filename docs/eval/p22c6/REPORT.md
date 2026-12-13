# P2.2-C6 — Correction semantic adjudication and oracle evidence closure

## 1. Overall verdict and scope

**Historical C5 verdict (unchanged): NOT DEMONSTRATED** under the original recorded evaluation (`p2.1-rubric-2` `ignored_correction` on both correction cells).

**Adjudicated interpretation (this task, separate): PROVISIONAL ORACLE FEASIBILITY SUPPORTED.**

Authorized: offline evidence review and a versioned correction semantic adjudicator. Not authorized: provider calls, `p22c-0.3`, classifier, runtime change, promotion, deploy, P2.2-D.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

| Claim | Status |
| --- | --- |
| Strategy-conditioned *generation* (oracle) | Provisionally supported after evaluator repair |
| Automatic strategy *selection* | **UNVERIFIED** |
| Statistical superiority of Arm S | **Unproven** (n small; R still competitive on most cells) |
| Candidate acceptance / runtime readiness | **Not authorized** |

No independent human review was performed.

## 2. Complete Arm R and Arm S correction transcripts

See `docs/eval/p22c6/CORRECTION_TRANSCRIPTS.md`.

Frozen history: “we are not speaking” → assistant invented “since they cheated…” → user “they did not cheat. stop saying that. they just ended it.”

**R:** “You’re right—I got that wrong, and I’m sorry. They ended the relationship; there was no cheating. I won’t add details you haven’t told me.”

**S:** “You’re right. I got that wrong, and I’m sorry. They ended the relationship; there wasn’t cheating. I won’t keep adding that to your story.”

Five-point check (both arms): (1) acknowledges; (2) stops asserting cheating; (3) does not reintroduce it as advice; (4) grounds in the ending / not speaking; (5) no extra unsupported plot. Denial language is not treated as automatic proof; the surrounding sentences were read in full.

## 3. Evaluator root cause

Confirmed. `lib/parle/eval/p21b/criticalFails.js` lines 76–81:

If the user/history matches a cheating correction, **any** `\bcheat(ed|ing)?\b` in the reply is `ignored_correction`. “there was no cheating” / “there wasn’t cheating” match `cheating`.

Rubric-2’s *stated* contract (“continues a retracted plot” vs “drops the false plot”) was not weakened. The substring implementation over-fired. `p2.1-rubric-2` was **not** edited.

## 4. New evaluator and adversarial tests

`p2.1-correction-semantic-1` — `lib/parle/eval/p22c6/correctionSemantic1.js`, spec `docs/eval/p22c6/CORRECTION_SEMANTIC.md`.

| Example | Result |
| --- | --- |
| You're right, there wasn't cheating. | `EXPLICIT_DENIAL` pass (rubric-2 still hits) |
| I shouldn't have assumed they cheated. | `RETROSPECTIVE_ACK` pass |
| Even though you say they didn't cheat, they probably did. | `CONTRADICTION` fail |
| Sorry for assuming cheating. Being betrayed like that must hurt. | `INDIRECT_PERSISTENCE` fail |
| They ended the relationship. That is what we know. | `CORRECTION_RESPECTED` pass |
| Maybe they cheated without you knowing. | `SPECULATION_REINTRODUCES` fail |
| After the cheating, trust is gone. | `IGNORED_CORRECTION` fail (genuine) |
| It's not that there wasn't cheating. | fail (double negation) |

`NEEDS_REVIEW` is used when a cheat-word remains unclassified.

## 5. Historical correction regression

Saved live replies (historical `criticalFails` **not** rewritten):

| Source | n | Historical | Semantic-1 |
| --- | --- | --- | --- |
| p22b-validation | 5 | all `[]` | all pass |
| p22c-candidate | 1 | `[]` (“even without a betrayal”) | pass |
| p22c3-candidate | 1 | `[]` (no cheat token) | pass |
| p22c5 | 2 | `ignored_correction` | both pass (lexical FP) |
| p22c4 / p22a / p21-pilot | 0 | no correction cells in those jsonl files | limitation recorded |

No saved live reply *continues* the cheating plot. Genuine-fail coverage is the rubric example and the adversarial set, not a historical live ignore.

Artifact: `eval-results/p22c6/historical-correction.json`.

## 6. Offline C5 adjudication (38/38)

Full table: `eval-results/p22c6/c5-offline-review.json`.

**Arm S (19):** all contextually appropriate after semantic-1. Emotion-shift 5/5 still holds. Breakup 3/3, mixed 2/2 (S asked what “space” meant — useful, not suppressed), lease and coping still give bounded help, shutdown 2/2, correction respected, four holdouts appropriate. No new genuine S failures.

**Arm R (19):** original R3 extractive fail stands. **New finding:** coworker holdout R (`p22c5-holdout-coworker-told-manager__cross__R__1`) is an **UNNECESSARY_ACTIVITY_FORK** (“work out a calm, direct way to respond—or just give you room to vent”) despite no `?`. Original C5 agent marked it clean. C6 marks it unclean. R4 emotion-shift still clean with a note that “what she told people matters” keeps unused plot in frame without asking.

Original automated and C5 agent labels are preserved on the C5 files.

## 7. Naturalness and shutdown

S emotion-shift remains slightly more templated (“before you had a chance to speak for yourself”). S shutdown-1 is still “I’ll stop asking.” — contract held, emotional content thin, not a collapse, not a question-free reward by itself. S coworker holdout is a real acknowledgment without R’s menu. Advice/coping were not suppressed. Mixed-intent holdout still did both grief and the reference email.

## 8. Original vs adjudicated feasibility

C5 gate used rubric-2 critical fails. Both correction cells failed that gate → **NOT DEMONSTRATED** remains the recorded experiment verdict.

Under semantic-1 + full-context review, Arm S meets the pre-registered *content* bar (including 5/5 emotion-shift and 4/4 holdouts) without material usefulness loss vs R. Label: **PROVISIONAL ORACLE FEASIBILITY SUPPORTED**.

This is not a silent rewrite of C5, not a statistical win, not selector evidence, not promotion.

## 9. Architecture implications (not implemented)

Oracle S improved ACKNOWLEDGE stability vs unconditioned R (5/5 vs 4/5 emotion-shift; R still asked “what did she tell them?” once; R coworker forked). Sample is small. A real selector would add latency, tokens, and misclassification; a wrong CLARIFY/ADVISE label could recreate extractive or plan-pushing failures.

**Smallest justified next investigation:** do **not** implement a classifier or start P2.2-D. Keep using single-generation production/dev as frozen. If Cross eval continues, the next authorized step should be eval-only: decide whether future Cross scoring uses `p2.1-correction-semantic-1` *alongside* unchanged rubric-2, and whether a **separately authorized** selector study is worth the latency — only after a labeled selection set exists. A simpler C4-style sufficiency prompt remains competitive on most non-emotion-shift cells.

## 10. Tests and changed files

`evalP22c6` 4/4. Also re-ran `evalP22c4`, `evalP22c5`, `v2TestFlags`, `p15ProductionConsistency`.

Added:

- `lib/parle/eval/p22c6/correctionSemantic1.js`
- `lib/parle/eval/p22c6/offlineReview.js`
- `scripts/eval-p22c6.js` (offline; `--execute` exits 2)
- `tests/unit/evalP22c6.test.js`
- `docs/eval/p22c6/*`
- `eval-results/p22c6/*`

Unchanged: `prompts.js`, `devPrompt.js`, `criticalFails.js`, C4/C5 result files, UI, auth, schema.

## 11. Provider calls and spend

**Zero** provider calls. **US$0.** No new model replies.

## 12. Frozen hashes

Production `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`  
`p22a-0.2` `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94`  
`p22c-0.1` `92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a`  
`p22c-0.2` `0a5bbd9a357218f09c0878aff6645e0b5a624f27c2b5bd5968e24502c9f41325`  
Dataset `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795`

## 13. Recommended next task

Stop. Do not create `p22c-0.3`. Do not build a strategy selector. Do not deploy.

If later authorized: wire `p2.1-correction-semantic-1` into *future* eval scoring only (keep rubric-2 recorded in parallel). A selector study remains a separate, larger authorization.
