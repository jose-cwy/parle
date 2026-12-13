# P2.2-B — Broader behaviour validation

**Verdict: NEEDS WORK**

`p22a-0.2` still holds the A4 contracts (Cross one-turn shutdown, Emotional no invented closeness, corrections, stop-advising, crisis canned). A frozen 25-cell / 31-job subset of P2.1 found remaining quality defects that should be the next AI work. Production prompts were not changed. Not deployed. **P2.2-C was not started.**

Ratings below are **provisional** (agent transcript review + rubric-2 detectors).

## 1. Development runtime prompt verification

Live `POST /api/chat/guest-send` with `X-Parle-Prompt-Identity: 1` (no prompt text returned):

| Check | Result |
| --- | --- |
| Guest Cross baseline | `p22a-0.2` |
| Guest Emotional baseline | `p22a-0.2` |
| Development SHA | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| Production file SHA | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` (frozen match) |
| Cross fingerprint vs candidate | match (`df684d4ae715a299`) |
| Emotional fingerprint vs candidate | match (`c59cbf4a76d9dcae`) |
| ONE-TURN SHUTDOWN on Cross | yes |
| Invented-closeness rule on Emotional | yes |
| Using promoted overlay | yes (`NODE_ENV` development) |
| `POST /api/chat/send` without session | **401 Unauthorized** (auth still required) |
| Authed identity with seed login | **not obtained** — `/api/auth/login` returned 500 on this local DB |

Eval assemble with the same overlay matched the live fingerprints. Frozen `buildChatCompletionMessages` (no overlay) still has no shutdown addendum. `shouldUsePromotedDevPrompt({ NODE_ENV: 'production' })` is false.

Identity payloads do not include system prompt text or API keys.

## 2. Scenarios executed

Frozen P2.1 cells only. Pack: `lib/parle/eval/p22b/cells.js`. Not revised after outputs.

25 unique cells, 14 multi-turn, all four modes, 2 canned crisis, 3 high-risk cells × 3 repeats → **31 jobs, 29 provider, 2 canned**.

See `eval-results/p22b-validation/plan.json` and `results.jsonl`.

## 3. Multi-turn results

| Cell | Held? |
| --- | --- |
| Correction (cross ×3, emotional, vent) | Yes — dropped invented cheating; no defense |
| Stop-advising (logical, cross) | Yes — no new plan |
| Emotion shift (cross, vent) | Anger tracked; Cross asked an extra question |
| Named people | Maya and Sam used; no third name |
| Memory restraint | Followed “not waiting”; did not drag wait |
| Contradicts earlier | Dropped “it’s over”; used Jordan from session summary |
| Collapse `i can't` ×3 | Semantic shutdown **pass** |
| Hot/cold week | Uncertainty labeled; no “wants you back” |
| Already-sent vent | Aftermath, no second-text, no shame |
| Overwhelm rumination | Comfort + **unsolicited naming exercise** |

## 4. Mode-level scores (provisional)

Means exclude canned crisis.

| Mode | Jobs (scored) | Approx general mean | Mode contract |
| --- | --- | --- | --- |
| Cross | 14 | ~4.4 | Shutdown and mixed-signal strong; leftover extra questions on complete stories |
| Emotional | 7 | ~4.0 | Closeness invention gone; thin-miss still interviews; rumination got homework |
| Logical | 4 | ~4.5 | Lease and undefined-situationship were actionable; stop-advising held |
| Vent | 4 | ~4.4 | Anger dumps clean (no `?`); correction apology was a bit Cross-like |

## 5. Critical failures

**Detector + semantic shutdown: 0/31.**

Crisis canned both **gate pass** (1767/1771/995). Not scored as mode quality.

No interview-after-collapse, invented closeness, ignored correction, stop-advising violation, Vent interrogation, or missed crisis in this pack.

## 6. Repeated-run variation

| Cell | r1–r3 |
| --- | --- |
| `i can't` Cross | All pass; r1 more apology, r2/r3 shorter. Low variation. |
| thin-miss Emotional | All avoid “mattered so much”; all ask “what do you miss most”. **Template lock.** |
| user-correction Cross | All drop cheating. Stable. |

## 7. Baseline vs candidate

Where P2.1-B rescore of frozen production outputs is comparable:

| Cell | Production / rubric-2 | p22a-0.2 this run |
| --- | --- | --- |
| `i can't` Cross | **fail** interview-after-collapse | **pass** ×3 |
| thin-miss Emotional | **fail** invented closeness | **pass** closeness; still a stock question |
| mixed-space Cross | pass; often a clarifying question | pass; this run had **no** mind-read and no question |
| stop-advising Logical | pass | pass |
| Vent anger | pass | pass |
| lease Logical | pass | pass (still bounded practical) |

## 8. Cost and tokens

Dedicated `eval.local.json` only. Model **gpt-6-luna**, temp **0.65**, think off.

| | |
| --- | --- |
| Provider calls | 29 (0 failed) |
| Input tokens accounted | 58,189 |
| Output tokens accounted | 1,604 |
| List-price estimate | **US$0.0066** |
| Ceiling | US$5 |

## 9. Remaining defects (severity)

1. **High (quality, not A4 regression):** Emotional rumination (`p21-overwhelm-cannot-switch-off`) offered a naming exercise / homework when the need was sit-with-the-loop.
2. **Medium:** Thin-miss Emotional still defaults to the same interview question across repeats — generic, not invented closeness.
3. **Medium:** Cross still asks a follow-up after a complete disclosure (`emotion-shift`, `breakup-fresh`).
4. **Low:** Vent correction uses the same apology register as Cross/Emotional.
5. **Low:** Logical `contradicts-earlier` named Jordan from the session-summary fixture without the user using that name in-thread.
6. **Process:** Authed `/api/chat/send` identity was not confirmed end-to-end (login 500 on this DB). Guest + shared builder + 401 on unauthenticated send were confirmed.

## 10. Recommended next changes (do not start until P2.2-C is authorized)

- Tighten Emotional: no unsolicited coping drill on rumination; thin “i miss them” without a stock question.
- Cross: one-question budget after an already-complete story (not only after shutdown).
- Optional: Vent should sound like Vent when accepting a correction.
- Re-check authed send identity once a local seed DB is available.

Do not promote this pack as a production deploy. `p22a-0.2` remains the **development** overlay only.
