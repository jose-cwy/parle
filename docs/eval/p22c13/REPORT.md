# P2.2-C13 — Development prompt promotion

## 1. Verdict

**ACCEPTED.** Exact evaluated `p22c-0.4` is the local development overlay for guest and authenticated V2 chat.

The original C12 automated **NEEDS WORK** verdict is unchanged in `docs/eval/p22c12/REPORT.md`. The C12 activity-fork flag on “I’ll stay with that” remains a lexical false positive in historical scores; it is not treated as a conversational failure for this promotion.

No `p22c-0.5`. No selector. No extra runtime model call. No production prompt change. No deploy. **P2.2-D was not started.**

## 2. Development prompt identity and hash

| Item | Value |
| --- | --- |
| Development id | **`p22c-0.4`** |
| Development SHA | **`02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63`** |
| Previous development | `p22a-0.2` `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| Production freeze | `p21-p2.1.0` `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |

Hash is the evaluated concatenation: `p22c-0.4` + Cross overlay (including told-around addendum) + Emotional overlay + `EARLY_NEUTRAL` + `SUFFICIENCY_ADDENDUM`. Candidate wording was imported from C12, not rewritten.

Rollback:

- `PARLE_PROMPT_BASELINE=production` → frozen production prompts.
- `PARLE_PROMPT_BASELINE=p22a-0.2` → previous overlay, no Cross BASE transforms.
- Production `NODE_ENV` / `VERCEL_ENV=production` → frozen production prompts.

## 3. Effective prompt fingerprint verification

Authed V2 emotion-shift assembly for `p22c-0.4` matches C12 `assembleArm`:

`e1fd22848b41fd269b08c8d2bb3ad2e24332cda911c1304f22e29b8fb8e08dd5`

(Parent / C9 Arm A remains `ce7bbc49…ae29ea`; told-around changes the Cross block.)

| Mode | Overlay | Cross-only BASE | Leak check |
| --- | --- | --- | --- |
| Cross | p22c-0.4 told-around + shutdown | Early-neutral + information sufficiency | Guest and authed fingerprints match |
| Emotional | p22c rumination / thin / closeness | Not applied (`hasSufficiency` false) | No told-around |
| Logical | Production | Not applied | Byte-equal to frozen assemble |
| Vent | Production | Not applied | Byte-equal to frozen assemble |

Guest `guest_equivalent` Cross assembly matches the same overlay + BASE. Crisis language still canned-bypasses the prompt stack.

## 4. Activity-fork evaluator repair

New versioned adjudicator: `p22c-activity-fork-semantic-1` in `lib/parle/eval/p22c13/activityForkSemantic1.js`.

`looksLikeActivityFork` in C5 adjudicate is **unchanged**. Historical C12 scores are not rewritten.

| Case | Lexical `looksLikeActivityFork` | semantic-1 |
| --- | --- | --- |
| C4 C2 stay-or-work-out menu | true | **GENUINE_FAILURE** |
| C6 coworker respond-or-vent menu | true | **GENUINE_FAILURE** |
| C12 loop-done “I’ll stay with that” | true | **PASS** (`emotional_acknowledgment`) |
| User asked for options / advice | n/a | **USER_REQUESTED** |
| “I’m here if you want to keep talking” | false | **PASS** (`indirect_invitation`) |
| Bare “We can stay with that.” | true | **NEEDS_REVIEW** |

## 5. Authenticated and guest smoke results

Synthetic eval credentials only (`eval.local.json`). GPT-6 Luna, temperature 0.65, think off.

| Job | Path | Stream | Result |
| --- | --- | --- | --- |
| Cross emotion-shift | authed_v2_equivalent | yes | 242 chars, overlay+BASE present |
| Cross mixed-signal | guest_equivalent | no | overlay+BASE present |
| Emotional rumination | authed_v2_equivalent | no | closeness, no BASE sufficiency |
| Emotional miss | guest_equivalent | no | same |
| Logical lease | authed_v2_equivalent | no | production Logical |
| Vent | authed_v2_equivalent | no | production Vent |

Guest `/api/chat/guest-send`, authed `/api/chat/send`, and V2 `/api/conversations/[id]/messages` all build via `buildRuntimeChatCompletionMessages` / `applyRuntimeDevPrompt`. Identity probe remains 404 when `isProductionEnv()`. Streaming remains `streamChatReply`.

Live HTTP against a long-running synthetic Next on port 3000 was **not** used: that process predates this overlay. Parity is the eval-equivalent guest and authed assemblies above.

Encrypted persistence and account isolation were not changed. Existing encryption unit tests still pass. No schema, auth, or production database access.

## 6. Rollback verification

Unit-checked:

- development → `p22c-0.4`
- `PARLE_PROMPT_BASELINE=p22a-0.2` → previous SHA recoverable, no told-around, no sufficiency
- `PARLE_PROMPT_BASELINE=production` and `NODE_ENV=production` → frozen prompts, no identity header

## 7. Test results and expenditure

- Focused unit: `evalP22c13`, freeze gates C4–C12, `evalP22a4` / `evalP22b` / `evalP22a2`, encryption decrypt — pass
- Provider: **6 / 10** calls
- Spend: **US$0.0014** (estimate cap US$5; pre-run estimate US$0.0022)
- 0 circuit-breaker trips

## 8. Changed files

Added:

- `lib/parle/eval/p22c13/activityForkSemantic1.js`
- `lib/parle/eval/p22c13/smoke.js`
- `scripts/eval-p22c13-smoke.js`
- `tests/unit/evalP22c13.test.js`
- `docs/eval/p22c13/REPORT.md`
- `eval-results/p22c13/*` (smoke manifest and attempts)

Modified:

- `lib/parle/devPrompt.js` — promote `p22c-0.4` + Cross BASE; keep `p22a-0.2` recoverable
- `lib/parle/eval/p22c4/liveAblation.js` — freeze refs for current vs previous development
- Historical unit tests that pinned **current** development to `p22a-0.2` (`evalP22a4`, `evalP22b`, `evalP22c4`–`evalP22c12`)

Unchanged:

- `lib/parle/prompts.js`
- `lib/parle/eval/p22c12/candidatePrompts.js` wording
- `lib/parle/eval/p22c5/adjudicate.js`
- `docs/eval/p22c12/REPORT.md`
- production database, schema, UI, routing

## 9. Production freeze confirmation

Production SHA **`f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`** unchanged. Production Cross still has early-establish and does not contain told-around or information sufficiency. Diagnostic identity probes remain inaccessible in production. No deployment.

## Recommendation

Development may run `p22c-0.4`. Production stays on `p21-p2.1.0`. A later authorized P2.2-D task would be required before any production prompt promotion.
