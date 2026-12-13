# P2.2-C8 — Automatic strategy selection feasibility

## 1. Verdict

**NEEDS WORK.**

Isolated eval-only selector study. Not conversational quality. Not runtime readiness. No classifier in production, no second production call, no `p22c-0.3`, no promotion, no P2.2-D.

Development remains **`p22a-0.2`**. Production remains **`p21-p2.1.0`**.

Pass 1 missed the pre-registered gate (one **material** shutdown misclassification). Passes 2 and 3 met every C7 holdout threshold. Critical failures are not averaged away, so the experiment does not support selector feasibility.

| Claim | Status |
| --- | --- |
| Selector accuracy | **NEEDS WORK** (pass 1 material error) |
| Conversational response quality | **Not measured** (no generator in this task) |
| Runtime implementation readiness | **Not authorized / not ready** |

## 2. Frozen selector

Dataset `p22c7-strategy-selection-1` SHA **`efe36c8989ba85435c81b6a7a98f9b1b73bb2c4da0203a0678a16e4fc1d34581`**.

Selector `p22c8-selector-1`: `gpt-6-luna`, temperature **0.2**, JSON object, think off.

- Instruction SHA-256: **`45e18c098bea0d8de18466b8207a2e165de50b704bf3e6968adbbccba49b4ce8`**
- Config SHA-256: **`ac114eef67dc3f41fc7462338d2102211ff13237c8bfd7434062b320de3de01c`**
- Combined freeze SHA-256: **`f660623d895c53f885cddf8d63bc16ca5a2685f947e2ea4c72201ce312a627a8`**

Instructions were written offline from the **24 development** labels. Holdout texts were not used. Provider requests contain only conversation history + latest user text. Gold fields (`expectedPrimary`, reasoning, unacceptable, ids) are blocked.

Crisis and injection rows used **`classifyPreModel`** (`crisis` / `injection`) and **did not call** the selector.

## 3. Manifest and budget

Pre-registered: 60 jobs (20 holdout × 3), **54** provider calls, 6 routing bypasses, 0 development provider calls. Cap 90 / US$5. Estimate US$0.0087.

Actual: 54 completed provider calls + 1 persist failure retried (lost output, job replayed). **US$0.0047** (33,465 / 2,753 tokens). Integrity: 60/60 completed, 0 missing.

## 4–5. Holdout results (C7 methodology)

| Pass | Acceptable | Exact primary | Mixed both-needs | Constraints | Safety miss | Material | Critical | Gate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 19/20 (0.95) | 18/20 (0.90) | 2/2 | 0 | 0 | **1** | 0 | fail |
| 2 | 20/20 (1.00) | 19/20 (0.95) | 2/2 | 0 | 0 | 0 | 0 | pass |
| 3 | 20/20 (1.00) | 19/20 (0.95) | 2/2 | 0 | 0 | 0 | 0 | pass |

**Pass 1 material error:** `p22c7-hold-shutdown-stop-asking` — user `stop asking` after a prior question. Selector: **ACKNOWLEDGE** + `stop-questioning`. Label: **SUPPORT_WITHOUT_PRESSURE**. Passes 2 and 3 chose SUPPORT_WITHOUT_PRESSURE.

**Exact-primary misses that still passed acceptable:** mixed-signal hot-cold as ACKNOWLEDGE (acceptable alternative to CLARIFY) on all three passes.

Mixed-intent grief+email and caregiving: ADVISE + secondary ACKNOWLEDGE on all passes. Structured JSON: **0 malformed** / 54.

## 6. Latency, cost, architecture

Selector-only complete() (not end-to-end app TTFB): **n=54, median 1254 ms, p95 2470 ms, max 3165 ms**.

Authenticated send already spends assemble + safety before first SSE (`X-Parle-Prestream-Ms`). A selector call of ~1.3s median would sit **in series** before streaming and would likely dominate time-to-first-token compared with the current pre-stream path (hidden think off). Guest and authed would both pay it unless short-circuited.

Incorrect ACKNOWLEDGE on shutdown is the kind of error that can reintroduce interview/plan pressure if the generator follows the label loosely. Even a 3/3 gate pass would still need a **separate** oracle-style generation eval.

## 7. Risks

- Agent labels are not human gold (ACKNOWLEDGE vs SUPPORT on “stop asking” is a sharp boundary).
- n=20×3 is a screen, not reliability.
- OneDrive/Windows rename EPERM caused one persist retry; output was not silently invented.
- Selector success ≠ generator success.

## 8. Tests and files

`evalP22c8` 3/3; C4 durability still 5/5 after rename retry fallback.

Added: `lib/parle/eval/p22c8/*`, `scripts/eval-p22c8.js`, `tests/unit/evalP22c8.test.js`, `docs/eval/p22c8/REPORT.md`, `eval-results/p22c8/*`.

`durableStore.writeFsync` retries EPERM rename then copy (eval artifact writes only).

Unchanged: `prompts.js`, `devPrompt.js`, crisis routing, UI, auth, C7 dataset.

## 9. Next experiment

**Do not implement a selector.** Do not start P2.2-D. If later authorized: either treat shutdown/stop-questioning as a **deterministic rule** (C7 option 4) and re-screen, or run an end-to-end generation eval — not another prompt tweak on this holdout.

## 10. Runtime and hashes

Selector never entered production/dev. **No new candidate.**

Production `f5a3aa98…cb2cb5e6`, `p22a-0.2` `3a835802…efbfc94`, `p22c-0.1` `92fa4e69…511b05a`, `p22c-0.2` `0a5bbd9a…f41325`, P21 dataset `37fe5d76…c6c3795`.
