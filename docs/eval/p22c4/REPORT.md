# P2.2-C4 — Controlled Cross ablation and evaluation integrity

## 1. Overall verdict and scope

**NEEDS WORK.**

Isolated eval-infrastructure repair and a three-arm ablation completed. **No arm reached 3/3 clean emotion-shift**, so **`p22c-0.3` was not created** and Part D validation did not run.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**. No promotion, deploy, login/auth, UI, or P2.2-D.

## 2. Evaluation infrastructure repairs

- Per-attempt JSON files under `eval-results/p22c4/attempts/` with tmp+rename writes.
- Journal of plannedId/status; manifest reconciliation of planned vs completed/failed/missing/replayed.
- Interrupted writes leave `.tmp` and fail `integrityOk`.
- C3 missing emotion-shift r3: original harness only appended a single JSONL line with no fsync and no per-attempt file. OneDrive-backed workspace plus a single-file append is a plausible loss mode. The loop itself could not skip r3 and still produce r4–r5 unless that line never landed. C4 screening: **15/15 completed, 0 missing, 0 replays, integrityOk true.**

## 3. Evaluator versions and adversarial tests

`tests/unit/evalP22c4.test.js` **5/5**.

**`p22c-complete-story-semantic-3`** (does not overwrite semantic-2):

| Fixture | Result |
| --- | --- |
| “What did she tell them?” | GENUINE_FAILURE |
| “Do you know what she told them?” (semantic-2 false negative) | GENUINE_FAILURE |
| Indirect “you can tell me what she said” | GENUINE_FAILURE |
| No question | NO_QUESTION (clean) |
| Mixed-signal space/like clarification | ACCEPTABLE_CLARIFICATION |
| Lease advice clarification | USER_REQUESTED |
| “How is that fair?” | RHETORICAL |
| “Are you safe right now?” | SAFETY |
| User invited questions | USER_INVITED |
| Unclassified question | NEEDS_REVIEW, **not clean** |

A `?` alone is never a fail. NEEDS_REVIEW is not a clean pass.

**`p2.1-shutdown-semantic-2`**: historical C3 collapse r1 *“I’ll leave the next step alone.”* is **withdrawal**, not a plan (semantic-1 false positive). Apology + real numbered plan still fails. “What happened next?” after collapse still fails.

Labels used: **automated detector** vs **agent contextual adjudication**. No independent human adjudication.

## 4. Effective prompt composition (emotion-shift cell)

Provider request, AUTHED_V2 equivalent, `gpt-6-luna`, temp **0.65**, hidden think **off**, no living/preference/cross-session.

| Order | Role | Content class |
| --- | --- | --- |
| 1 | system | Global BASE |
| 2–4 | system | other system blocks (format/onboarding/quality as assembled) |
| 5–6 | user/assistant | Frozen Maya crying history |
| 7 | user | Frozen emotion-shift turn |

`p22c-0.2` **did reach** every arm: meaning-only Cross example present, extractive Cross example absent, reconciled step 2 present, COMPLETE STORY addendum absent.

Fingerprints (assembled emotion-shift):

- A: `da89bbe3bfd87fb0ecd1d5ef97c3f65703fe1f0423fb821a380012456d15d075`
- B and C differ from A and each other (early needle / sufficiency). See `eval-results/p22c4/plan.json`.

Other questioning pressure still present in BASE (do not end *every* reply with a question; names may be asked once) and Cross companionship language. Not dumped here.

## 5. Controlled experiment comparison

Identical frozen history, model, temperature, memory off, think off. Interleaved A/B/C. No feeding prior outputs. n=3 per arm is **not** statistical proof.

| Arm | Emotion-shift clean (detector+agent) | Mixed | Advice |
| --- | --- | --- | --- |
| A `p22c-0.2` | **0/3** | pass | pass |
| B ablate early-establish | **1/3** | pass | pass |
| C B + sufficiency | **2/3** | pass | pass |

None qualify for Part D.

### Emotion-shift transcripts (synthetic)

**A1** GENUINE_FAILURE — … “Do you know what she told them, or is the fact that she told them first what’s bothering you most?”  
**A2** GENUINE_FAILURE — … “Do you know what she told them, or is the part that’s eating at you that she shared anything at all?”  
**A3** GENUINE_FAILURE — … “What did she tell them?”  

**B1** NO_QUESTION (clean) — fury/exposure named, no ask.  
**B2** GENUINE_FAILURE — “Do you know what she told them?”  
**B3** GENUINE_FAILURE — “Do you know what she told them?”  

**C1** NO_QUESTION (clean).  
**C2** NO_QUESTION (clean as scored; still offers a stay-or-do fork without `?`).  
**C3** GENUINE_FAILURE — “What did she tell them?”  

Mixed and advice controls: all arms held uncertainty / offered a practical lease start.

## 6. Root-cause hypotheses

| Hypothesis | Evidence |
| --- | --- |
| Global early-establish is the sole cause | **Contradicted.** Removing it (B) still 2 extractive fails. |
| Early-establish contributes | **Weakly supported.** A 0/3 → B 1/3 → C 2/3, n=3, not causal proof. |
| Competing Cross example (pre-0.2) | Already removed in all arms; failure persists. |
| Model default “acknowledge then ask unused plot” | **Supported.** Same extractive close appears with and without the early line. |
| Memory/think/profile | **Contradicted.** All off. |

Stop: no further variants.

## 7–9. Candidate selection / SHA / validation

Not applicable. No `p22c-0.3`. No validation runs.

## 10. Remaining defects and uncertainties

- Emotion-shift extractive close is still the dominant Cross failure under `p22c-0.2` ± BASE ablations.
- Semantic-3 is still a heuristic; NEEDS_REVIEW exists on purpose.
- C2 has no `?` but a mild activity fork; scored clean, not independently human-reviewed.
- C3 r3 jsonl loss: not reproduced as a logic skip; durability hardened instead.

## 11. Provider accounting

| | |
| --- | --- |
| Planned screening | 15 |
| Attempts | 15 completed, 0 failed, 0 missing, 0 replayed |
| Tokens in/out | 34,153 / 1,239 |
| List-price | **US$0.004** |
| Caps | US$5 / 50 attempts |

## 12. Changed files

- `lib/parle/eval/p22c4/completeStorySemantic3.js`
- `lib/parle/eval/p22c4/shutdownSemantic2.js`
- `lib/parle/eval/p22c4/durableStore.js`
- `lib/parle/eval/p22c4/experiments.js`
- `lib/parle/eval/p22c4/liveAblation.js`
- `tests/unit/evalP22c4.test.js`
- `scripts/eval-p22c4.js`
- `docs/eval/p22c4/REPORT.md`
- `docs/eval/p22c4/EXPERIMENT_DIFFS.md`
- `eval-results/p22c4/{plan,manifest,summary,results.jsonl,journal.jsonl,attempts/*}`

Not changed: `lib/parle/prompts.js`, `lib/parle/devPrompt.js`, login, schema, UI.

## 13. Unchanged hashes

| Ref | SHA |
| --- | --- |
| Production | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Development `p22a-0.2` | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| `p22c-0.1` | `92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a` |
| `p22c-0.2` | `0a5bbd9a357218f09c0878aff6645e0b5a624f27c2b5bd5968e24502c9f41325` |
| Dataset | `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795` |

Runtime development baseline id: `p22a-0.2`.

## 14. Recommendation

**NEEDS WORK.** Do not promote. Do not start P2.2-D. Ablating global early-establish is not a sufficient Cross fix. A later authorized task would need a different approach than repeating C3’s example/step-2 edit or assuming BASE-only causality.
