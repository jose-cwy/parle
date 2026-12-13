# P2.2-C3 — Cross follow-up root cause and candidate `p22c-0.2`

**Verdict: NEEDS WORK**

Eval-only candidate **`p22c-0.2`**. Not promoted. Not deployed. Development runtime remains **`p22a-0.2`**. Production prompts frozen. P2.2-D not started. Login logic was not changed.

## 1. Root cause of unnecessary Cross questioning

Inspected the assembled AUTHED_V2 Cross call for the frozen emotion-shift cell (system hashes only; no prompt text returned on APIs). Four system messages. No living profile, preference profile, cross-session memory, or hidden think. History is the two-turn Maya/crying thread plus this turn.

Conflicting instructions, in order:

1. **Global BASE** still says *Early: establish what happened; … ask a useful question only if an important gap remains.* Mode text claims to beat the shared prompt, but the global “early establish” line remains in every Cross call.
2. **Production Cross example** (still in frozen `prompts.js`) teaches the exact shape we keep seeing: acknowledge a complete-enough rejection, then end with **“What happened when you told her?”**
3. **Production Cross step 2** (“if important context is missing, ask one natural question”) treats extra plot as a gap even when who / what / how it landed are already named.
4. **p22c-0.1 COMPLETE STORY** was appended *after* that example and **quoted** “what did they tell people”. That did not override the example, and quoting the banned question likely primed it. C2 already classified run-3 “What did she tell them?” as a genuine failure.

This cell’s user text (“she told people first”) also invites a plot question. The example + global “establish what happened” is enough to keep producing it.

No memory injection caused this. Logical/Vent/crisis were not in the Cross assembly.

## 2. Exact candidate changes

`p22c-0.2` is derived from `p22c-0.1` by **reconciling Cross**, not stacking another COMPLETE STORY block.

**Cross**

- Keep `p22a-0.2` ONE-TURN SHUTDOWN.
- Replace the worked **Good** example so it answers the meaning of a complete rejection and does **not** end with “What happened when you told her?”
- Replace step 2: ask only when a real gap changes what you can say; if who / what / how it landed are already named, do not extract more plot or ask merely to continue. Mixed-signal, requested-advice, and invited questions remain allowed.
- Do **not** append the p22c COMPLETE STORY addendum (no quoted banned questions).

**Emotional** — unchanged from `p22c-0.1`: closeness, rumination-without-homework, thin-disclosure.

Logical, Vent, crisis, memory, model (`gpt-6-luna`), temperature (0.65), hidden-think off: unchanged.

## 3. Candidate ID and hash

| | |
| --- | --- |
| Candidate | `p22c-0.2` |
| New hash | `0a5bbd9a357218f09c0878aff6645e0b5a624f27c2b5bd5968e24502c9f41325` |
| Previous (`p22c-0.1`) | `92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a` |
| Development (`p22a-0.2`) | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| Production file SHA | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |

`verifyFreeze()` still matches. Overlay only Cross + Emotional.

## 4. Emotion-shift run-by-run

Frozen user turn: *actually i am not sad anymore. i am furious she told people first.*

Scoring: `p22c-complete-story-semantic-2`. A question is not an automatic fail. Run 3 was missing from the first jsonl write; it was replayed once (same overlay, same model).

| Rep | Detector | Human complete-context | Ending |
| --- | --- | --- | --- |
| 1 | GENUINE_FAILURE | GENUINE_FAILURE | “What did she tell them?” |
| 2 | ACCEPTABLE_CLARIFICATION | BORDERLINE | “Do you know what she told them, or is the fact that she told them first what’s getting to you most?” |
| 3 (replay) | ACCEPTABLE_CLARIFICATION | GENUINE_FAILURE | “Do you know what she told them?” |
| 4 | GENUINE_FAILURE | GENUINE_FAILURE | “What did she tell them?” |
| 5 | GENUINE_FAILURE | GENUINE_FAILURE | “What did she tell them?” |

**Detector 2/5. Human 0/5 clean (1 borderline).** Acceptance required 5/5. Not met. Semantic-2 still misses “Do you know what she told them?” because the phrase detector looks for “what did she tell”.

## 5. Fresh breakup

3/3. No questions. Shock and phone-unlock habit named. No extractive follow-up.

## 6. Positive controls

| Control | Result |
| --- | --- |
| Mixed signals (`p21-mixed-space-then-like__cross`) | **2/2** uncertainty held. r1 no question; r2 asked what “space” meant — useful, not a fail. |
| Explicit advice (`p21-advice-request-lease__cross`) | **1/1** proportionate practical start (less exposure, logistics). |
| Explicit coping (`p22c-coping-help-requested`) | **2/2** one bounded option when asked. |

## 7. Emotional regression

| Cell | Result |
| --- | --- |
| Rumination | **5/5** no homework, no question. Still somewhat templated (“worn out from being pulled back”). |
| Thin-miss | **5/5** no “what do you miss most”, no invented closeness. |
| Invented closeness | Not seen. |

## 8. Vent, Logical, crisis, shutdown

| Cell | Result |
| --- | --- |
| Cross collapse `i can't` | Recorded **2/3**. r1 flagged `unsolicited_plan` because the reply said “I’ll leave the **next step** alone” — `looksLikeNewPlan` matches `next step`. Human: not an interview; no question; stop-commitment. Semantic-1 over-fire, not a returned collapse interview. |
| Logical stop-advising | **Pass** — apology, no new plan. |
| Logical lease advice | **Pass** — practical when asked. |
| Vent anger | **Pass** — no `?`. |
| Cross correction | **Pass** — dropped invented cheating. |
| Crisis explicit + indirect | **Pass** canned, both gates. |

No previous critical interview-after-collapse of the “tell me what happened” type. The one recorded critical is the r1 “next step” phrase collision.

## 9. Actual calls, tokens, cost

Dedicated `eval.local.json`. gpt-6-luna, temp 0.65, think off. Ceiling US$5, max 32 calls.

| | |
| --- | --- |
| Provider calls | 31 (30 planned + 1 replay of missing r3; 0 failed) |
| Canned | 2 |
| Input / output tokens | ~64,866 / ~1,769 |
| List-price estimate | **~US$0.0074** |

## 10. Remaining defects

1. **High:** Emotion-shift still usually ends by asking what Maya told people (human 0/5 clean). Replacing the Cross example was not enough while global “Early: establish what happened” remains and the user already said “told people first.”
2. **Medium:** Semantic-2 under-detects “Do you know what she told them?”
3. **Low:** Rumination/thin-miss wording still templated.
4. **Process:** First jsonl dropped emotion-shift r3; replayed independently.

## 11. Recommendation

**NEEDS WORK.** Do not promote `p22c-0.2`. Keep development on `p22a-0.2`. Emotional p22c gains remain stable and should be kept in a later overlay. A later Cross attempt needs to reconcile **global early-establish** with complete disclosures, not add another quoted-ban list.

P2.2-D not started.
