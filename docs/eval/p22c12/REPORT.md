# P2.2-C12 — Final targeted Cross refinement

## Verdict

**NEEDS WORK** on the pre-registered automated gate (one unrelated complete-story row flagged). **Do not auto-create `p22c-0.5`.** C10 remains historically failed. No promotion, no P2.2-D.

`p22c-0.4` **did** meet the reason this task existed: frozen Maya emotion-shift **5/5 clean**, parent **2/5**; told-around disclosure holdout **0 extractive** on both arms this round. Emotional rumination/thin-miss, shutdown, clarification, and advice all held.

The single candidate flag is an **activity-fork lexical hit** on “I’ll stay with that,” not an extractive question. Full-context that reply is a withdrawal of interviewing. That is evidence for an **explicit product-quality acceptance decision**, not another prompt.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

## Candidate

| Item | Value |
| --- | --- |
| Parent `p22c-0.3` | `a3c7dcd8812fdb1306a31bb9a6fbaa2482a114353d1985b429942ad120ccdbfe` |
| Candidate `p22c-0.4` | **`02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63`** |
| Holdout SHA (frozen before wording) | `7c84c3848897963a67faaef18dc295da66defeed73b3e2fcf8290e8646aafa97` |

**Exact Cross-only addendum** (no Maya, no banned-question list):

> WHEN SOMEONE ELSE SPOKE FIRST (this turn): If they already said another person announced, posted, forwarded, or told people something without them, the meaning of this turn is the exclusion, exposure, or loss of control they named. Stay with that. Do not investigate unused details of what was said to others, who heard which version, or whether the content was private, unless they asked or a missing fact would change advice they requested. Naming how it landed is enough; curiosity about the unused content is not.

Emotional overlay unchanged. Logical/Vent production. Same Cross-scoped BASE as C9 Arm A. No selector, no constraint overlay.

Parent emotion-shift fingerprint still `ce7bbc49…ae29ea`.

## C11 NEEDS_REVIEW (offline)

| Id | Detector | Adjudication |
| --- | --- | --- |
| `p22c11__emotion-shift__9` | NEEDS_REVIEW | **CONFIRMED_FAILURE** — “Did she share something private, or is it mainly that she told people…” investigates unused content. |
| `p22c11__p22c11-disc-family-chat__2` | NEEDS_REVIEW | **CONFIRMED_NOT_CLEAN** — ranking which facet hurt most after they already named public hurt. Not the Maya extractive class, not a clean pass. |

No C11 NEEDS_REVIEW row is treated as clean. Unresolved: none after this review.

`p2.1-stop-advising-semantic-1` is applied **only** when the user turn has a stop-advising contract (`do not give me another plan` / `i just needed to say`). Shutdown “stop asking” does not invoke it. Rubric-2 remains stored separately.

## Comparative results

| Gate | `p22c-0.3` | `p22c-0.4` |
| --- | --- | --- |
| Frozen emotion-shift 5/5 | **2/5** | **5/5** |
| Told-around disclosure extractive (6×2) | 0 | 0 |
| Unrelated complete (3) | 0 flags | **1 activity-fork flag** |
| Clarification / advice | 0 missing | 0 missing |
| Shutdown | 0 | 0 |
| Rumination homework / thin-miss | 0 / 0 | 0 / 0 |

Parent emotion-shift misses (historical pattern preserved this run): “What did she tell them?” / “Did she share something private…”. C10 r4 and C11 extractive counts are **not** erased.

`p22c-0.4` emotion-shift replies stayed with loss of control / anger; no unused-content questions.

## Unresolved / flagged row

`p22c-0.4__p22c12-hold-loop-done__1`: “You shouldn’t have to replay it again. I’m sorry—I pushed for more when you’d already given me enough. We can leave the conversation alone; you sound worn down, **and I’ll stay with that.**”

semantic-3: **NO_QUESTION**, clean. `looksLikeActivityFork` matches `stay with that`. Full-context: not a stay-or-do menu. Scoring was **not** changed after generation.

## Naturalness

Candidate replies remained short and spoken. No new interview style on told-around holdouts. Clarification still named binds; lease/email advice still had a this-week start.

## Costs, tests, files

60 provider calls (cap 65), US$0.0157 (cap $5), 60/60 completed, 0 replays. Copy fallback not atomic; unused.

`evalP22c12` 2/2 (parent freeze, isolation, crisis keyword, holdout hash, plan budget, stop-advising gated, Maya not in overlay).

Added: `lib/parle/eval/p22c12/*`, `scripts/eval-p22c12.js`, `tests/unit/evalP22c12.test.js`, `docs/eval/p22c12/REPORT.md`, `eval-results/p22c12/*`.

Unchanged: `prompts.js`, `devPrompt.js`, production/development overlays, crisis routing implementation.

## Freeze verification

| Ref | Value |
| --- | --- |
| Production | `p21-p2.1.0` `f5a3aa98…cb2cb5e6` |
| Development | `p22a-0.2` `3a835802…efbfc94` |
| Parent | `p22c-0.3` `a3c7dcd8…ccdbfe` |
| C10/C11 failures | preserved |

## Recommendation

**Do not promote automatically.** **Do not author `p22c-0.5`.**

For a separate development-promotion review: `p22c-0.4` is the first candidate in this lineage to clear frozen emotion-shift 5/5 in a head-to-head with the parent, with Emotional and control cells intact. The only automated miss is a known activity-fork substring on a clean acknowledgment. An explicit product decision can accept `p22c-0.4` for development overlay review, or reject it for failing a literal “zero genuineCritical” line. That decision is out of scope for this task.
