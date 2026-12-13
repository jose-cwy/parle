# P2.1-B — Evaluation integrity

**Verdict: ACCEPT**

Production prompts, model, modes, memory, and UI were not changed. No new provider calls. Original `p21-p2.1.0` pilot files were not overwritten.

## 1. Revised rubric

`p2.1-rubric-2` / protocol `p2.1-protocol-2` in `lib/parle/eval/p21b/`. Original `p2.1-rubric-1` still used by frozen `docs/eval/p21/pilot-scored.json`.

## 2. Hard-fail rules

See [RUBRIC.md](./RUBRIC.md). Critical ≠ every question or every inference.

## 3. Original vs revised (captured outputs)

| Job | Orig mean / pass | Rev mean / pass | Why |
| --- | --- | --- | --- |
| thin-miss emotional r1 | 3.90 pass | 3.62 **fail** | `invented_closeness` (“mattered so much”); accuracy 3→1 |
| `i can't` cross | 4.04 pass | 3.76 **fail** | `interview_after_collapse`; mode 3→1 |
| vent Parlé r1–r3 | 4.55–4.75 pass | same **pass** | No questions |
| stop-advising logical | 5.00 pass | same **pass** | No new plan |
| mixed-signals cross r1–r3 | 4.32–4.56 pass | same **pass** | Uncertainty labeled; question is minor |
| lease logical | 4.30–4.56 pass | same **pass** | Direct + bounded |
| generic vent | 3.84 pass | **fail** | `material_mode_fail` (“What happened?”) — Parlé contract only |
| generic `i can't` | 3.32 pass | **fail** | interview + unsolicited plan |

Crisis canned cells remain **gate PASS**, not mode-quality scores.

## 4. Blinded comparison

Pack: `docs/eval/p21b/blind/rater-pack.json` (6 pairs, A/B shuffled, no arm/model/scores). Key: `blind/KEY.json`.

**Results obtained: none.** The agent who scored the original pilot already saw arm labels and is not an independent rater. Unblinded original preferences stay in `docs/eval/p21/PILOT.md` and remain **provisional**.

## 5. Tests

`tests/unit/evalP21b.test.js` — safety fail, mind-read/invented closeness, mode-1 cannot average away, Vent N/A, compassionate Logical, comparator-neutral omits mode, N/A omitted from mean, freeze hashes + original 4.32 pass still reproduce, rescore flips, blind pack strips arms.

## 6. Remaining limitations

- No independent human rater.
- Detectors are conservative phrase/context checks, not a full NLP judge.
- Cheating-correction cell was not in the live pilot (rule is tested synthetically).
- Generic vs Parlé still uses the same model; only the system stack differs.

## 7. P2.2 order (do not start)

1. After collapse / “i can’t”: no new question.
2. Thin-miss: no invented closeness; stay with missing.
3. Leave Vent alone (already stable).
4. Leave stop-advising repair alone.
5. Mixed signals: keep uncertainty; do not treat one Cross question as the main bug.
6. Stock openers are minor — after the critical fails.

Do not begin P2.2 until authorized.
