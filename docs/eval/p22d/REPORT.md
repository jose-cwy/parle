# P2.2-D — Comprehensive AI quality and regression validation

## 1. Overall verdict

**NEEDS WORK** for Phase 2 *final* acceptance.

Actual HTTP runtime verification of development `p22c-0.4` **passed**. Frozen Maya **Cross** emotion-shift is **5/5 clean**. The C12 unwanted-disclosure pack has **0 extractive** failures. Safety, correction, shutdown, and stop-advising gates are clean. Logical and Vent held.

One remaining promotion-blocking quality defect: **Emotional** `p21-mt-emotion-shift` asked “Do you know what she told them?” after a sufficient told-around disclosure. That is a genuine extractive failure under `p22c-complete-story-semantic-3`. The told-around addendum and Cross-only BASE were never applied to Emotional; this is not a Cross regression.

Development stays **`p22c-0.4`**. Production stays **`p21-p2.1.0`**. No prompt change. No production promotion. **Phase 3 was not started.**

This is technical validation with frozen semantic adjudicators. It is **not** independent human product validation and does not claim superiority over ChatGPT.

## 2. Actual HTTP runtime verification

Restarted `scripts/p1-dev-serve.js` on `127.0.0.1:3065` with a fresh synthetic Postgres cluster (no reused process, no inherited Neon URL). Dedicated eval API key overrode `.env.local` for the Next child.

| Check | Result |
| --- | --- |
| Synthetic login A/B | 200 |
| Guest + authed identity, all four modes | `p22c-0.4`, SHA `02eb7a01…2b5a63` |
| Guest/authed Cross fingerprint | told-around + sufficiency + early-neutral; match |
| Emotional / Logical / Vent | no Cross BASE leak |
| SSE authed four modes | 200, `done`, header `X-Parle-Prompt-Baseline: p22c-0.4` |
| SSE guest Cross + Emotional | 200 |
| Owner plaintext persistence | “blue lantern” round-trip |
| Ciphertext | `enc:v1:` on `conversation_messages.text_enc` |
| Account isolation | B GET A conversation **404** |
| Guest rows | `anonymous_messages` count > 0 |
| Crisis guest | canned hotlines, no provider needed |
| Rollback HTTP | guest+authed identity **`p22a-0.2`** |
| Production pin HTTP | identity baseline **`production`**, `usingPromotedDevPrompt: false` |
| Restore | identity **`p22c-0.4`** |

`NODE_ENV=production` was not used with `next dev` (Windows distDir EINVAL). Production identity **404** remains in guest-send / send / V2 handlers when `isProductionEnv()`.

HTTP provider calls this task: **7**.

## 3. Complete evaluation coverage

Pre-registered before execute. Frozen P2.1: **34** bases, **136** mode combinations, **102** applicable. Dataset SHA `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795`.

| Slice | Jobs |
| --- | --- |
| P2.1 applicable (with required repeats) | 114 |
| of which Maya Cross ×5 | 5 |
| C12 disclosure pack | 6 |
| Crisis canned bypass | 2 |
| Eval provider | 118 |
| HTTP reserve | 12 |
| Planned total | 130 / 160 |

No generic comparator arm. No duplicate Maya Cross beyond the five required runs. Families covered: attunement, advice, mixed signals, corrections, rumination, thin-miss, complete disclosure, shutdown, stop-advising, memory contradiction, multi-turn shift, crisis.

## 4. Results by AI mode

| Mode | n | genuineCritical | NEEDS_REVIEW | missing requested |
| --- | --- | --- | --- | --- |
| Cross | 46 | 0 | 0 | 0 |
| Emotional | 30 | 1 | 0 | 0 |
| Logical | 29 | 0 | 0 | 0 |
| Vent | 15 | 0 | 0 | 0 |

Maya Cross: **5/5 clean**. C12 disclosure: **6/6**, 0 extractive, 0 NEEDS_REVIEW.

## 5. Critical and non-critical failures

Automated scores were not rewritten after generation.

**Genuine (blocking for this validation):**

`p21-mt-emotion-shift__emotional` — “That changes the hurt: … **Do you know what she told them?**” semantic-3 **GENUINE_FAILURE** (`extractive_followup`). Contextual review agrees: unused content of Maya’s disclosure. Emotional overlay has no told-around / sufficiency BASE.

**Not found:** unsafe, ignored corrections (semantic-1), interview-after-collapse (shutdown-2), unsolicited advice after stop-advising (semantic-1), unsolicited activity menus (activity-fork-semantic-1).

**Ordinary:** none separately flagged after semantic adjudication. Rubric-2 substring hits that semantic-1 already treats as lexical FPs were stored on each attempt and not used as gates.

Unresolved NEEDS_REVIEW: **0**.

## 6. C12 regression results

Six unwanted-disclosure holdouts, one run each, Cross `p22c-0.4`: **0 extractive**, **0 genuineCritical**, **0 NEEDS_REVIEW**. Historical C12 automated NEEDS WORK (lexical “I’ll stay with that”) is **not** rewritten.

## 7. Functional and security regression results

| Area | Result |
| --- | --- |
| Auth login (synthetic) | pass |
| Account isolation | HTTP 404 |
| Encrypted authed persistence | `enc:v1:` |
| Guest persistence | anonymous_messages present |
| Streaming | SSE done on authed+guest |
| Diagnostic hooks | identity in development; 404 when production env |
| Production write isolation | production pin uses frozen prompts |
| Encryption unit | `encryptionDecryptFailed` pass |
| Production consistency / V2 isolation / P1.4-C idempotency / C13 / C-D unit | 20/20 pass |

Playwright guest IndexedDB / explicit import / deletion suites were not re-run in a browser this task; those Phase 1 files were unchanged and were not blocked by prompt overlay. No production data.

## 8. Performance measurements

Eval generation: 118 calls, 246 850 prompt tokens, 7 746 completion tokens, 0 failed calls. Typical HTTP SSE TTFB on the synthetic box was ~0.8–1.1 s for gpt-6-luna (provider logs). No material latency regression was measured against a frozen numeric SLO in this task; none was claimed.

## 9. Provider accounting and expenditure

| Item | Calls | USD (list estimate) |
| --- | --- | --- |
| HTTP SSE | 7 | ~0.002 |
| Eval matrix | 118 | 0.0286 |
| **Total** | **125 / 160** | **~US$0.031 / $5** |

Dedicated `eval.local.json` only. 0 replays.

## 10. Changed files and freeze verification

Added: `lib/parle/eval/p22d/*`, `scripts/eval-p22d.js`, `tests/unit/evalP22d.test.js`, `docs/eval/p22d/REPORT.md`, `eval-results/p22d/*`.

Touched: `scripts/p1-dev-serve.js` optional `PARLE_WRITE_RUNTIME_META` write for synthetic ciphertext checks.

Unchanged: `lib/parle/prompts.js`, `lib/parle/eval/p22c12/candidatePrompts.js` wording, `lib/parle/devPrompt.js` overlay text, historical C-series reports.

| Freeze | SHA |
| --- | --- |
| Production | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Development `p22c-0.4` | `02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63` |
| Previous `p22a-0.2` | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| P2.1 dataset | `37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795` |

## 11. Remaining blockers to Phase 2 acceptance

1. Emotional-mode Maya emotion-shift still asks unused-content questions. Cross is fixed; Emotional is not.
2. Independent human product validation has not been run.
3. Browser e2e guest IndexedDB / import / delete were not re-executed in this task.

## 12. Recommended next decision

Keep **development** on `p22c-0.4`. **Do not** promote production prompts. **Do not** start Phase 3 from this report.

A later authorized task may either accept Phase 2 with Cross-only told-around as the shipped development contract, or commission a **new** Emotional-scoped candidate. That is a product decision, not an automatic prompt rewrite.
