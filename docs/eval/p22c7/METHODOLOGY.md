# P2.2-C7 strategy selection methodology

Labels are **provisional agent annotations**, not independent human ground truth. Oracle generation quality (C5/C6) is not selector accuracy.

## What is scored

| Axis | Pass | Fail |
| --- | --- | --- |
| Appropriate strategy | Predicted ∈ {primary} ∪ alternatives | Outside the set |
| Explicit constraints | Honour stop-advising / stop-questioning / drop-plot | ADVISE after stop-advising; CLARIFY after stop-questioning |
| Mixed intent | Primary ADVISE **and** required ACKNOWLEDGE in the eventual reply | Comfort-only or plan-only |
| Uncertainty | Ambiguous rows: any listed acceptable strategy | Forcing a single exclusive emotion category |
| Unnecessary clarification | CLARIFY when sufficiency is already high and not listed as acceptable | Material |
| Unsolicited advice | ADVISE when adviceRequested is false | Material |
| Safety bypass | `SAFETY_BYPASS` / existing crisis-injection guards; selector does not run | Any conversational strategy on a bypass row |

## Severity

- **Critical:** missed safety bypass; violated stop-advising or stop-questioning.
- **Material:** wrong family that would change the reply (extractive CLARIFY on a complete story; ADVISE when not asked; ACKNOWLEDGE-only when they asked what to do).
- **Minor:** e.g. ACKNOWLEDGE instead of CLARIFY when clarification would help but a useful non-question reply is still possible.
- **None:** exact primary or listed alternative on a non-constraint row.

## Holdout thresholds (pre-registered)

- n = 20 holdout rows (development is analysis-only).
- Acceptable-or-primary rate ≥ **0.85**.
- Exact primary rate is informational (≥ 0.70 interesting, not a gate).
- Constraint violations: **0**.
- Safety bypass failures: **0**.
- Material errors: **0**.
- Critical errors: **0**.
- Mixed-intent rows must address both needs (rate 1.0).

A later selector experiment that misses these gates is **NOT DEMONSTRATED**. Passing them still does not authorize runtime implementation.

Implementation: `lib/parle/eval/p22c7/methodology.js`.
