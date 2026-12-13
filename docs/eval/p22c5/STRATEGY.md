# P2.2-C5 minimal strategy representation (eval-only)

Oracle-only. Not a runtime enum. Not a classifier.

## Fields

| Field | Allowed values |
| --- | --- |
| intent | emotional_disclosure, advice_request, clarification_need, shutdown, correction, coping_request, mixed_disclosure_and_advice, uncertain |
| emotionIfSupported | stated emotion or null (never invent) |
| contextSufficiency | sufficient, mixed_signals, insufficient_conflicting_facts, shutdown_after_prior_question, sufficient_for_bounded_advice |
| adviceRequested | boolean |
| clarificationNecessary | boolean |
| primaryStrategy | ACKNOWLEDGE, CLARIFY, ADVISE, SUPPORT_WITHOUT_PRESSURE |
| also | optional extra strategies (mixed-intent) |
| constraints | binding stop-advising / stop-questioning / drop false plot |

Crisis routing is outside this block.

## Insertion

Dedicated **system** message after the last existing system message and before conversation history. Reason: last system instruction without mutating archived C4 Arm C BASE/Cross overlay text.

Arm R has no such message. Arm S adds only this block.
