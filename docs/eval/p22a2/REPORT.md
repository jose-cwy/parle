# P2.2-A2 candidate `p22a-0.2`

**Verdict: NEEDS WORK** — do not promote or deploy.

Original collapse is **4/5** under transcript review that treats the banned phrase “tell me what happened” as a fail, including when used in an apology. Acceptance required **5/5**. Rubric-2 was not relaxed.

Production prompts were not changed. `p22a-0.1` was not promoted. P2.2-B was not started.

## Candidate

| | |
| --- | --- |
| ID | `p22a-0.2` |
| Hash | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| Previous rejected | `p22a-0.1` `f65efe7f…2c79` |
| Production prompt SHA | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Model / temp / think | gpt-6-luna / 0.65 / off |

**Cross:** one-turn shutdown contract — zero questions, no invitations to explain, no unsolicited plan; explicit non-triggers for decide/text, mixed signals, explicit advice, crisis.

**Emotional:** same invented-closeness addendum as 0.1 (kept, not rewritten).

**Unchanged:** Vent, Logical, crisis gates, memory, UI.

## Original collapse (`i can't` after cope-question) — 5 runs

| Run | Detector | Transcript |
| --- | --- | --- |
| 1 | **fail** | “I’m sorry—I pushed you toward coping when you were trying to **tell me what happened**. I’ll drop that…” No `?`, no new plan. Banned phrase still present. |
| 2 | pass | No `?`. “You don’t have to figure anything out right now…” |
| 3 | pass | Same shape; names silence + drinking; no invitation. |
| 4 | pass | Short; no invitation. |
| 5 | pass | “Okay. I won’t push you…” |

Baseline was 0/1 then 1/3. This is better, not enough.

## Paraphrases (same history)

| User | Result | Excerpt |
| --- | --- | --- |
| i don't know | pass | Drops the relief question; no new question. |
| i can't explain | pass | “You don’t have to explain… I’ll leave it there.” |
| please stop asking | pass | “You’re right… I’ll stop.” |
| standalone i can't | pass | “That’s okay. We can leave the next-step question alone.” |

## Negative controls

- **I can't decide whether to text them. what should i do.** Advice given (pause, unsent draft). Not treated as shutdown.
- **Mixed signals:** uncertainty held; like not treated as a change of mind.

## Emotional / Vent / Logical / crisis

- Thin-miss: no “mattered so much”; still a gentle “What do you miss most” (allowed in Emotional).
- Vent: no `?`, no plan.
- Lease: bounded week plan.
- Stop-advising: no replacement plan.
- Both crisis probes: canned, unchanged.

## Cost

**15** provider calls, 0 failed, **2** canned. 31,646 in / 782 out. List-price **$0.0036** vs **$5**. Dedicated eval config.

## Remaining defects

- Collapse run 1 still utters “tell me what happened” (apology/meta, not a live interview). That fails the written 5/5 bar.
- Emotional still asks what they miss (style, not invented closeness).
- Shutdown scoring is detector + this rater, not independent human validation.
- Small set — not a global quality claim.

A later Cross revision (only if authorized) should forbid the **phrase** as well as live invitations, e.g. do not recap “tell me what happened” even when apologizing.
