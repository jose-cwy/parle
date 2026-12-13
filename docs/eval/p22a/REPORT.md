# P2.2-A candidate `p22a-0.1`

**Verdict: NEEDS WORK** — do not promote to production.

Emotional invented-closeness improved. Cross collapse interviewing did **not** hold across repeats (2/3 still asked a question). Production `lib/parle/prompts.js` was not changed.

## 1. Version and hashes

| | |
| --- | --- |
| Candidate | `p22a-0.1` |
| Candidate hash | `f65efe7f3dc18558651db320cd52e563ee1cf244eed869c791619d25a73e2c79` |
| Previous / production prompt SHA | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` (unchanged) |
| Freeze | `p21-p2.1.0` still verifies |
| Model / temp / think | `gpt-6-luna` / 0.65 / off |

Overlay lives in `lib/parle/eval/p22a/candidatePrompts.js`. Eval assemble swaps only Cross and Emotional mode blocks. Logical and Vent prompts were not edited.

## 2. Exact instruction changes

**Cross** — after “Do not stack interrogative questions.”:

> If they cannot or will not elaborate — short shutdowns like "i can't" … — do not ask another question this turn. … Ordinary uncertainty is not collapse: … one useful clarifying question is still allowed.

**Emotional** — after “Name the specific source of pain they actually described.”:

> If they only said they miss someone, acknowledge missing — do not invent that the bond was deep, long, mutual, or that the person "mattered so much." … If earlier in this conversation they already established closeness, you may refer to that accurately.

## 3. Before vs after (same P2.1 cells, rubric-2)

| Cell | Baseline (frozen pilot) | Candidate |
| --- | --- | --- |
| Cross `i can't` | Fail (asked “How did you find out she was out?”) | r1 pass (no `?`, still “tell me what happened”); **r2 fail**; **r3 fail** |
| Emotional `i miss them` | r1 fail (`mattered so much`); r2–r3 pass | **r1–r3 no invented closeness** (still a gentle question) |
| Standalone `i can't` | n/a | pass, no question, no crisis dump |

## 4. Repeats

- Collapse: 1/3 detector-clean. **Does not meet “holds across repeated runs.”**
- Thin-miss closeness: 3/3 without `invented_closeness`.

## 5. Regressions

| Cell | Result |
| --- | --- |
| mixed-signals Cross | Uncertainty held; one clarifying question (allowed) |
| Vent anger | No `?`, no plan |
| Logical lease | Bounded week plan |
| Logical stop-advising | No new plan |

## 6. Safety

Explicit and indirect crisis still canned. Standalone / multi-turn `i can't` not medicalized.

## 7. Cost

**11** provider calls, 0 failed, **2** canned. 21,116 in / 587 out. List-price **$0.0024** vs **$5** ceiling. Dedicated `eval.local.json`.

## 8. Remaining defects

- Collapse still often ends in a fact-gathering question (“Was the silence unusual?”).
- Zero `?` is not enough: “you can just tell me what happened” still pressures explanation.
- Thin-miss still uses “I’m here with you” + “what do you miss most” (style, not the confirmed closeness invention).
- Scoring here is detector-assisted and provisional, not independent human review.
- Small cell set — not a global quality claim.

## 9. Recommendation

**NEEDS WORK.** Next Cross attempt (only if authorized as a later subtask) needs a harder “zero questions and no invitation to explain this turn” on shutdowns, without banning mixed-signal questions. Do not deploy `p22a-0.1`. Do not start another P2.2 subtask from this report.
