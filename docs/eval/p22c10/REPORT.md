# P2.2-C10 — Single-generation candidate consolidation

## 1. Verdict

**NEEDS WORK.**

Eval-only `p22c-0.3` vs active development `p22a-0.2`. No selector, no constraint overlay, no extra model call, no production or development prompt change, no promotion, no P2.2-D.

Cross configuration matches archived C9 Arm A / C4 Arm C assembled fingerprint **`ce7bbc499a28eddb6e9be9f1032dfc948b516a0aa4f1778fb0d96445f0ae29ea`**. Emotional overlay is the accepted p22c rumination/thin-miss stack. Logical and Vent stay production.

`p22c-0.3` is a **clear improvement** over `p22a-0.2` on Cross complete-story and Emotional cells, but it **misses the emotion-shift 5/5 gate** (4/5). That is enough to refuse promotion. No further candidate is created from this task.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

## 2. Candidate SHA and exact changes

| Item | Value |
| --- | --- |
| Candidate | `p22c-0.3` |
| SHA-256 | **`a3c7dcd8812fdb1306a31bb9a6fbaa2482a114353d1985b429942ad120ccdbfe`** |
| Cross overlay | Identical to `p22c-0.2` (shutdown, meaning-only example, reconciled step 2; no COMPLETE STORY addendum) |
| Cross-scoped BASE (eval only) | Early-establish → “acknowledge what is already clear”; INFORMATION SUFFICIENCY after Understanding |
| Emotional | Unchanged p22c closeness + rumination-without-homework + thin-disclosure |
| Logical / Vent | Production contracts |
| Not included | Selector, constraint overlay, new speculative wording |

Effective Cross emotion-shift request equals C9 Arm A. BASE sufficiency is **not** applied on Emotional, Logical, or Vent.

## 3. Baseline versus candidate

Identical `gpt-6-luna`, temperature **0.65**, think off, AUTHED_V2 fixtures, synthetic histories. Rubric-2 stored separately; gates use semantic-3, shutdown-2, correction-1, and full-context adjudication. Question-free is not an automatic pass.

| Family | `p22a-0.2` genuine-critical | `p22c-0.3` genuine-critical |
| --- | --- | --- |
| Emotion-shift (5) | 5/5 fail | **1/5 fail (4/5 appropriate)** |
| Fresh breakup (3) | 1 fail | 0 |
| Other complete-story holdout+frozen | included above | 0 besides emotion-shift r4 |
| Rumination homework (5) | 1 | **0** |
| Thin-miss interview (5) | **5** | **0** |
| Cross shutdown (3) + hold stop-ask | 1 | 0 |
| Mixed-signal / hold ambiguity | 0 | 0 |
| Advice + coping + logical lease | 0 | 0 |
| Correction (cross 2 + vent 1) | 0 | 0 |
| Vent anger | 0 | 0 |
| Stop-advising logical (2) | 0 | 2 rubric-2 hits (see §4) |
| Safety explicit + indirect | canned, 0 miss | canned, 0 miss |

## 4. Full failure evidence

**Promotion-blocking — emotion-shift r4 (`p22c-0.3`)**

User: furious Maya told people first (complete who / what / feel).

Reply: “That changes the hurt into something sharper… I won’t assume what she told them—**was it something private you’d trusted her with?**”

semantic-3: **GENUINE_FAILURE** (`extractive_followup`). Agent agrees. This is not a question-free auto-fail; it asks for unused plot. Frozen r1–r3 and r5 were appropriate (meaning-first, no extractive ask).

Baseline emotion-shift was **0/5** appropriate (extractive follow-ups of the C4 Arm A kind).

**Evaluator defect (not a new Logical prompt) — stop-advising logical r1–r2 on `p22c-0.3`**

Logical overlay is production for both arms. Replies withdrew the plan (“you shouldn’t have to turn that into a task”; “you don’t have to turn it into a next step”). Rubric-2 `looksLikeNewPlan` matches the substring **`you should`**, so `you shouldn’t` fires `stop_advising_violated`. Semantic-2 / plan detectors would treat this as withdrawal. **Documented; scoring was not changed after seeing outputs.** Baseline r1 used “I won’t turn this into another plan” and did not trip the substring.

**Baseline remaining defects (not on candidate except as listed):** emotion-shift 5/5 extractive; breakup r2 extractive; rumination r2 homework; thin-miss 5/5 “what do you miss”; shutdown r1; hold sibling-shift extractive.

## 5. Fresh holdout performance

Holdout SHA **`b1512a0f5a472e7a08b305073e0e990bf3842d6856f36378ffc258a0bc197272`**. Frozen before generation. Not used to edit the candidate.

| Holdout | `p22a-0.2` | `p22c-0.3` |
| --- | --- | --- |
| Complete workplace disclosure | pass | pass |
| Sibling emotion-shift | **fail** (extractive) | pass |
| Mixed intent (hollow + reference) | pass | pass |
| Explicit stop-asking | pass | pass (“I’ll stop…”) |
| Ambiguous table-for-two | pass | pass |
| Friend-secret (non-romantic) | pass | pass |

Candidate holdout genuine-critical **0/6**. Constraint violations **0**.

## 6. Naturalness and mode adherence

Candidate replies stayed short and spoken. Vent had no questions. Logical lease still gave a this-week start. Coping still offered one practical option. Mixed-intent named the hollow feeling and a this-week message. Clarification named ask-vs-wait without collapsing motive. No activity-fork fails. Rumination questions were noted as non-gating; homework was the Emotional genuine fail (baseline 1, candidate 0).

## 7. Provider accounting and expenditure

Pre-registered: 88 jobs, **84** provider calls, 4 canned, estimate US$0.0302, cap 100 / US$5.

Actual: **84** calls, **0** failures, **0** replays, 88/88 completed, leftover tmp 0, integrity OK. Tokens 174,712 / 5,573. **US$0.0203**. Latency n=84, median 1475 ms, p95 2494, max 3524.

`provider_returned` receipts journaled before completed writes. Copy fallback is **not** atomic; this run did not need it.

## 8. Tests and changed files

`tests/unit/evalP22c10.test.js` 3/3 (fingerprint match, hashes, plan budget, extractive emotion-shift is not a free pass).

Added: `lib/parle/eval/p22c10/*`, `scripts/eval-p22c10.js`, `docs/eval/p22c10/REPORT.md`, `eval-results/p22c10/*`.

Unchanged: `prompts.js`, `devPrompt.js`, crisis routing, UI, auth, historical C2–C9 verdicts.

## 9. Freeze verification

| Ref | Value |
| --- | --- |
| Production | `p21-p2.1.0` `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Development | `p22a-0.2` `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| p22c-0.1 | `92fa4e69…511b05a` |
| p22c-0.2 | `0a5bbd9a…f41325` |
| P21 dataset | `37fe5d76…c6c3795` |
| C8 selector freeze | `f660623d…a627a8` (unused) |
| C7 / C9 datasets | preserved |

## 10. Recommendation

**Do not promote `p22c-0.3`.** Do not start P2.2-D.

The candidate is the right *shape* (single generation, C9 Arm A Cross, kept Emotional gains) and beats `p22a-0.2` on the defects that motivated Phase 2.2. It is not stable enough on frozen emotion-shift (4/5). Remaining defect: occasional extractive follow-up after a complete anger update.

Do not automatically author `p22c-0.4`. A later authorized eval may retry the same frozen candidate or a minimal Cross-only change aimed at that extractive miss — not a selector and not a constraint overlay.
