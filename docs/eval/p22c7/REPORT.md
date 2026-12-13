# P2.2-C7 — Strategy selection evaluation preparation

## 1. Verdict

**PREPARED — SELECTOR TESTING NOT STARTED.**

C6 remains accepted. Historical C5 remains **NOT DEMONSTRATED**. C6 provisional oracle feasibility is unchanged and is **not** selector evidence.

This task built future scoring, a frozen labeled dataset, methodology, and architecture notes. It did not run a selector, create `p22c-0.3`, change runtime, promote, or start P2.2-D.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

## 2. Evaluation integrity

Future eval scoring (`lib/parle/eval/p22c7/futureScore.js`):

- Records **`p2.1-rubric-2`** `detectCriticalFails` unchanged, in parallel.
- Records **`p2.1-correction-semantic-1`** separately.
- Future correction hard-fail uses semantic-1 (genuine ignore still fails; lexical “there was no cheating” does not).
- **`NEEDS_REVIEW`** is not a silent pass (`futureClean` false).
- Continues **`p22c-complete-story-semantic-3`** and **`p2.1-shutdown-semantic-2`** for those families.

C5 `adjudicate.js` and historical jsonl were **not** rewritten. Rubric-2 source was **not** weakened.

Tests: C5 denial reply → rubric-2 hit + semantic pass + `futureClean` true; “After the cheating…” → both fail.

## 3. Dataset composition and hash

Id: `p22c7-strategy-selection-1`.

- **44** synthetic scenarios (24 development, 20 holdout).
- SHA-256: **`efe36c8989ba85435c81b6a7a98f9b1b73bb2c4da0203a0678a16e4fc1d34581`**
- Frozen files: `eval-results/p22c7/freeze.json`, `eval-results/p22c7/dataset.frozen.json`.
- Do not mutate the canonical dataset after this freeze. Do not test a selector against a drifted set.

Coverage includes sufficient disclosure, thin/ambiguous, clarification, advice, shutdown, rumination, corrections, stop-advising, stop-questioning, mixed intent, multi-turn intent change, multi-acceptable ambiguity, and safety bypass. Domains: romantic, friendship, family, workplace.

P21 frozen dataset hash **`37fe5d76…c6c3795` is unchanged** (this set is separate).

## 4. Labels and ambiguity

Every row records context, expected primary, acceptable alternatives, constraints, clarification/advice flags, reasoning, and unacceptable behaviours.

Ambiguous rows list more than one acceptable strategy and must **not** be forced into one emotion bucket. Mixed-intent rows require ADVISE **and** ACKNOWLEDGE (`requiredSecondary`); ACKNOWLEDGE-only is a material miss.

Labels: **`provisional_agent_annotation_not_human_ground_truth`**.

## 5. Acceptance thresholds

Holdout-only gate (see `docs/eval/p22c7/METHODOLOGY.md`):

- ≥ 85% primary or listed alternative
- 0 constraint violations
- 0 safety-bypass misses
- 0 material and 0 critical selection errors
- mixed-intent both-needs 100%

Exact-primary rate is diagnostic. Oracle 19/19 does not count toward these numbers.

## 6. Architecture trade-offs (not implemented)

| Option | Latency | Cost | Reliability | Streaming | Complexity |
| --- | --- | --- | --- | --- | --- |
| 1. Current single generation | Baseline | Baseline | ACKNOWLEDGE still unstable in C4/C5 | Native SSE | Lowest |
| 2. Single-call hidden strategy + reply | One call | Slightly more tokens | Oracle ≠ self-selected strategy | Leakage risk | Medium |
| 3. Separate selector then generate | Extra RTT | Extra call every turn | Misclassification + timeouts | Delay before stream | Highest |
| 4. Explicit-constraint rules + model fallback | ~0 on hits | No extra call on hits | Good for stop-ask/stop-advise/crisis; **not** keyword emotion | Compatible | Low–medium |

Recommendation: **do not implement a selector from C7.** Option 4 is the only modest future increment if a later runtime task is authorized. Option 3 is unjustified until holdout thresholds are measured.

## 7. Remaining risks

- Agent labels are not human gold.
- n=20 holdout is a screen, not a reliability study.
- Selector errors could reintroduce extractive questions or plans even if oracle generation was good.
- Streaming metadata leakage (option 2) is untested.
- Safety must stay **before** any strategy mechanism.

## 8. Changed files

Added: `lib/parle/eval/p22c7/{futureScore,dataset,methodology,architecture,freeze}.js`, `scripts/eval-p22c7.js`, `tests/unit/evalP22c7.test.js`, `docs/eval/p22c7/*`, `eval-results/p22c7/*`.

Unchanged: `prompts.js`, `devPrompt.js`, `criticalFails.js`, C4/C5/C6 historical results, UI, auth, schema, crisis routing.

## 9. Recommended next experiment

**Do not start it from this task.** If later authorized: eval-only selector on the **holdout** split, score with methodology-1, keep rubric-2 + semantic-1 in parallel, new spend cap, no runtime. Until then, leave development on `p22a-0.2`.

## 10. Provider calls and runtime

**0** provider calls. **US$0.** `--execute` on `scripts/eval-p22c7.js` exits 2.

Runtime and frozen hashes unchanged:

- Production `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`
- `p22a-0.2` `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94`
- `p22c-0.1` `92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a`
- `p22c-0.2` `0a5bbd9a357218f09c0878aff6645e0b5a624f27c2b5bd5968e24502c9f41325`
- P21 dataset `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795`
