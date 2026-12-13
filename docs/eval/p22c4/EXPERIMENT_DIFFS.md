# P2.2-C4 experiment diffs (eval-only)

Production `lib/parle/prompts.js` was not edited. Cross/Emotional overlays are unmodified `p22c-0.2`. Diffs apply only to the assembled BASE system message at evaluation time.

## Arm A — reference

No BASE transform. Assembled Cross overlay is `p22c-0.2` (meaning-only example + reconciled step 2 + ONE-TURN SHUTDOWN).

## Arm B — global early-establishment ablation

Replace, in BASE only:

```
Early: establish what happened; acknowledge what is already clear; ask a useful question only if an important gap remains.
```

with:

```
Early: acknowledge what is already clear from what they already said.
```

## Arm C — B plus information sufficiency

Arm B, then after:

```
Understanding: use facts they already gave. Stop asking for information they already provided.
```

append:

```
INFORMATION SUFFICIENCY (this turn):
Treat a fact as necessary only if lacking it would change what you can honestly say, would block advice they explicitly asked for, or is required for safety. Do not ask in order to satisfy curiosity, to keep the conversation moving, or to collect unused plot. If they already gave enough for the meaning of this turn, respond to that meaning.
```

No forbidden-question list. No Maya / emotion-shift wording.
