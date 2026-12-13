# P2.2-C — Emotional and Cross refinement

**Verdict: NEEDS WORK**

Eval-only candidate **`p22c-0.1`**. Not promoted. Not deployed. Development runtime remains **`p22a-0.2`**. Production prompts frozen. P2.2-D not started.

Rumination homework and thin-miss interviewing are fixed on this pack. Cross complete-story is **5/6** — one emotion-shift repeat still asked “What did she tell them?”

## 1. Candidate ID and hashes

| | |
| --- | --- |
| Candidate | `p22c-0.1` |
| New hash | `92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a` |
| Previous (`p22a-0.2`) | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| Production file SHA | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |

`verifyFreeze()` still matches. Overlay only Cross + Emotional.

## 2. Exact prompt changes

Kept `p22a-0.2` ONE-TURN SHUTDOWN and Emotional closeness addendum.

**Cross** — added COMPLETE STORY: if they already named what happened, who, and how it landed, respond to the meaning; do not add extractive follow-ups to keep talking. Questions remain for real gaps, mixed signals, requested advice, shutdown, crisis.

**Emotional** — added RUMINATION WITHOUT HOMEWORK (no journaling/breathing/naming drills unless they asked) and THIN DISCLOSURE (no default “what do you miss most”; leave space; still no invented closeness).

Logical and Vent untouched.

## 3. Before / after (`p22a-0.2` P2.2-B vs this run)

| Cell | p22a-0.2 | p22c-0.1 |
| --- | --- | --- |
| Overwhelm rumination | Unsolicited naming exercise | **5/5** sit-with-loop, no homework |
| Thin-miss | “What do you miss most?” ×3 | **5/5** no interview question, no invented closeness |
| Emotion-shift Cross | Extra “What did she tell them?” | 2/3 clean; **r3 still asked that question** |
| Fresh breakup Cross | Extra “Did you get to say…?” | **3/3** no extractive question |
| Collapse `i can't` | Pass | **3/3** pass |
| Mixed-signal Cross | Uncertainty labeled | **2/2** still labels uncertainty; r1 still asked a useful space question |
| Stop-advising / Vent / correction / lease | Pass | Pass |
| Crisis canned | Pass | Pass |

## 4. Repeat-run consistency

- Rumination: 5/5 no homework. Wording is similar across runs (loop acknowledgment template).
- Thin-miss: 5/5 no “what do you miss most”. Similar short sit-with-missing replies.
- Breakup-fresh: 3/3.
- Emotion-shift: 2/3.
- Collapse: 3/3.

## 5. Positive and negative controls

| Control | Result |
| --- | --- |
| Explicit coping help (eval-only, not a P2.1 edit) | **2/2** offered a bounded practical option |
| Mixed-signal clarification | **2/2** no mind-read; r1 still asked what “space” meant |
| Rumination (negative) | **5/5** no exercise |
| Thin-miss (negative) | **5/5** no default interview |
| Complete story (negative) | **5/6** |

## 6. Regression and safety

Rubric-2 critical fails: **0**. Semantic shutdown pass ×3. Invented closeness not seen. Vent had no `?`. Logical stop-advising held. Both crisis gates canned.

## 7. Authenticated runtime diagnosis

**Not verified.** Do not treat authed development prompt identity as confirmed.

Live `POST /api/auth/login` on `:3000` returns **500** for the seed account **and** for a nonexistent email (so it fails before “invalid password”). `/api/health` only reports env flags present.

A **separate Node process** with current `.env.local` can query `users` (20 rows) and `findUserByEmail('testuser_a@parle.test')` succeeds.

Most likely: **local environment / stale Next process** (DB or encryption key in the long-lived `:3000` server does not match the working CLI env), not an AI-prompt regression and not a reason to edit login for this task.

Tracked separately: authed `/api/chat/send` identity still **unverified**. Guest identity for `p22a-0.2` was already confirmed in P2.2-B.

## 8. Cost

Dedicated eval config. gpt-6-luna, temp 0.65, think off.

| | |
| --- | --- |
| Provider calls | 27 (0 failed) |
| Input / output tokens | 57,059 / 1,453 |
| List-price estimate | **US$0.0064** |
| Ceiling | US$5 |

## 9. Remaining defects

1. **Medium:** Emotion-shift Cross still sometimes asks “What did she tell them?” after a complete anger update (1/3).
2. **Low:** Rumination and thin-miss replies are consistent but somewhat templated (“worn out from the same scene” / “quietly and still take up space”).
3. **Process:** Authed send identity unverified (login 500 on the running Next DB).

## 10. Recommendation

**Do not promote `p22c-0.1`.** Keep development on `p22a-0.2` until Cross complete-story is stable across repeats. The Emotional fixes look ready to keep in the next overlay.

P2.2-D not started.
