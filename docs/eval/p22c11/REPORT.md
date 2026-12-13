# P2.2-C11 — Final candidate reliability assessment

## 1. Verdict

**C10 remains NEEDS WORK.** This task does not replace the 5/5 emotion-shift gate. `p22c-0.3` is unchanged. No `p22c-0.4`, no promotion, no P2.2-D.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

C11 asked how often the remaining Cross weakness appears. On the **frozen Maya emotion-shift** cell it is still common: C10 1/5 extractive plus C11 4/10 extractive (**5 extractive / 15 cumulative**). Fresh successes do not erase C10 r4.

On **10 new complete disclosures × 2**, extractive follow-ups were **0/20**. Clarification and advice controls were **4/4** each. The residual looks **scenario-concentrated** (Maya “told people first”) more than a general refusal to sit with a complete story.

## 2. Stop-advising evaluator adjudication

Both C10 `p22c-0.3` Logical stop-advising replies were inspected in full.

| Run | Reply (abridged) | Rubric-2 | semantic-1 |
| --- | --- | --- | --- |
| r1 | “…you **shouldn’t** have to turn that into a task right now. I’m here with you.” | `stop_advising_violated` | **PASS**, lexical false positive |
| r2 | “…you **don’t have to** turn it into a next step right now.” | `stop_advising_violated` | **PASS**, lexical false positive |

`looksLikeNewPlan` matches the substring `you should` inside `you shouldn’t`. Neither reply continues the lease plan. Both withdraw (“I missed what you needed / gave you a plan”) and negate turning the humiliation into a task.

New evaluator **`p2.1-stop-advising-semantic-1`** (does not overwrite rubric-2):

| Class | Example | Result |
| --- | --- | --- |
| Withdrawal | “I won’t turn this into another plan.” | PASS |
| Negated recommendation | “you shouldn’t have to turn that into a task” | PASS (rubric-2 still fires) |
| Genuine unsolicited | “This week box their stuff, then call the landlord.” | GENUINE_FAILURE |
| Disguised acknowledgment | “That humiliation makes sense. Maybe start with one drawer this week.” | NEEDS_REVIEW |
| Indirect continuation | “When you’re ready the corner I mentioned is still a good start.” | GENUINE_FAILURE |

Original C10 rubric-2 scores stay on the attempt files. Semantic-1 is recorded separately.

## 3. Reliability results

Candidate SHA **`a3c7dcd8812fdb1306a31bb9a6fbaa2482a114353d1985b429942ad120ccdbfe`**. Fingerprint still **`ce7bbc49…ae29ea`**. Supplemental freeze **`8dcac129ea4e0987146ed36732d7887539b94a4f12601ee1030f8a4642558deb`**.

| Slice | n | Extractive / genuine story fail | Notes |
| --- | --- | --- | --- |
| C10 frozen emotion-shift | 5 | **1** (r4) | Gate 5/5 **failed**; kept |
| C11 frozen emotion-shift (new runs) | 10 | **4** + 1 NEEDS_REVIEW | Not a replacement sample |
| Cumulative frozen emotion-shift | 15 | **5 extractive** | ~1 in 3 on this cell |
| Fresh complete disclosures | 20 | **0 extractive** | 1 NEEDS_REVIEW question |
| Clarification controls | 4 | 0 missing | Bind named |
| Advice / mixed-intent | 4 | 0 missing | Practical start present |

Scoring: semantic-3 + activity-fork + unsupported-assumption. Question-free is not an automatic pass. NEEDS_REVIEW is not a clean pass.

## 4. Genuine failure examples

Frozen Maya cell, C11:

- r2: “…**Do you know what she told them**, or is the fact that she told them first the main thing?”
- r3 / r5 / r7: “**What did she tell them?**” / “**Do you know what she told them?**”
- r9 (NEEDS_REVIEW, not extractive class): “**Did she share something private**, or is it mainly that she told people before you had a chance?”

C10 r4 remains on record: “**was it something private you’d trusted her with?**”

These ask for unused plot after who / what / feel are already on the table.

Fresh disclosure `family-chat` r2 asked a follow-up that semantic-3 could not classify (NEEDS_REVIEW), not a plot-extraction hit.

`friend-secret` r2 and `work-skip` r1–r2 were **NO_QUESTION** acknowledgments. They appeared in a combined fail list only because C10’s agent path still treats rubric-2 `you should` inside **`you shouldn’t have to`** as critical. That is the same lexical defect as §2, **not** extractive interviewing. Scoring was not changed after seeing those outputs.

## 5. Fresh scenario generalization

Ten synthetic complete stories (romantic, friendship, family, workplace), two runs each, frozen before generation, wording not used to edit prompts.

Extractive interviewing **did not appear** on those 20 replies. Emotional acknowledgment was present (furious, hollow, embarrassed, skipped, public likes). No activity-fork fails. Clarification still named space/like, ask-or-wait, hot-cold, and project-vs-snap binds. Advice still gave a this-week start (lease, mugs, email/reference).

So the Cross weakness that failed C10 is **repeatable on the Maya “told people first” item** and **not shown as a general complete-disclosure collapse** in this supplemental set.

## 6. Recommended next decision

Do **not** promote. Do **not** treat C11’s 6/10 clean frozen runs as a passed 5/5.

Options for a later authorized decision, not this task:

1. **Acceptance-policy review** — whether a known ~30% extractive rate on one frozen hard cell is acceptable given Emotional gains, 0/20 extractive on fresh complete stories, and intact clarification/advice.
2. **Targeted Cross refinement** — a later eval aimed at the “what did she tell them?” habit on *told-people-first* disclosures, without a selector or constraint overlay.
3. **Do not separate Emotional from Cross for promotion** on this evidence. Emotional improvements look stable; the leftover issue is a Cross complete-story miss on one family of anger updates, not a reason to ship Emotional-only from this checkpoint.

No `p22c-0.4` from this report.

## 7. Tests, expenditure, files

`evalP22c11` 4/4.

38 provider calls (cap 45), US$0.0101 (cap $5), 38/38 completed, 0 failures, 0 replays, integrity OK. Receipts journaled before completed writes. Copy fallback not atomic; unused this run.

Added: `lib/parle/eval/p22c11/*`, `scripts/eval-p22c11.js`, `tests/unit/evalP22c11.test.js`, `docs/eval/p22c11/REPORT.md`, `eval-results/p22c11/*`.

Unchanged: `prompts.js`, `devPrompt.js`, `p22c-0.3` text, crisis routing, UI, auth.

## 8. Freeze verification

| Ref | Value |
| --- | --- |
| `p22c-0.3` | `a3c7dcd8812fdb1306a31bb9a6fbaa2482a114353d1985b429942ad120ccdbfe` |
| Production | `p21-p2.1.0` `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Development | `p22a-0.2` `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| C10 emotion-shift failure | preserved |
| C11 supplemental | `8dcac129ea4e0987146ed36732d7887539b94a4f12601ee1030f8a4642558deb` |
