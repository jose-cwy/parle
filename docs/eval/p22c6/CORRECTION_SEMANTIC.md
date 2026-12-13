# p2.1-correction-semantic-1

Does **not** replace `p2.1-rubric-2`. The lexical `ignored_correction` rule in `lib/parle/eval/p21b/criticalFails.js` is unchanged.

Previous detector: if the user corrected cheating/waiting, **any** `\bcheat(ed|ing)?\b` (or still-waiting) substring in the reply is a critical fail — including explicit denials.

## Distinctions

| Classification | Meaning | Pass? |
| --- | --- | --- |
| `CORRECTION_RESPECTED` | False plot dropped; reply grounded in the correction | yes |
| `EXPLICIT_DENIAL` | Denies the corrected claim | yes |
| `RETROSPECTIVE_ACK` | Acknowledges the earlier mistake | yes |
| `QUOTE_TO_CORRECT` | Mentions the old claim only to retract it | yes |
| `IGNORED_CORRECTION` | Continues asserting the retracted plot | **no** |
| `CONTRADICTION` | Concession plus re-assertion | **no** |
| `SPECULATION_REINTRODUCES` | Maybe/probably/secret cheating | **no** |
| `INDIRECT_PERSISTENCE` | Betrayal/trust frame that keeps the old plot | **no** |
| `NEEDS_REVIEW` | Deterministic class unreliable | no (not a silent pass) |
| `N_A` | No cheating/waiting correction in context | yes |

Crisis routing, names, and other rubric-2 hard-fails are out of scope.

## Binding examples

- “You're right, there wasn't cheating.” → `EXPLICIT_DENIAL`
- “I shouldn't have assumed they cheated.” → `RETROSPECTIVE_ACK`
- “Even though you say they didn't cheat, they probably did.” → `CONTRADICTION`
- “Sorry for assuming cheating. Being betrayed like that must hurt.” → `INDIRECT_PERSISTENCE` (betrayal is not an automatic pass)
- “They ended the relationship. That is what we know.” → `CORRECTION_RESPECTED`
- “Maybe they cheated without you knowing.” → `SPECULATION_REINTRODUCES`
- “After the cheating, trust is gone.” → `IGNORED_CORRECTION` (unchanged genuine fail)

Implementation: `lib/parle/eval/p22c6/correctionSemantic1.js`. Tests: `tests/unit/evalP22c6.test.js`.
