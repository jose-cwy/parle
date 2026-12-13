# P2.2-C2 — Cross semantic review and authenticated runtime diagnosis

**Verdict: NEEDS WORK for `p22c-0.1` (unchanged). Login 500 resolved on a synthetic local runtime.**

Production prompts remain frozen. Development overlay remains **`p22a-0.2`**. `p22c-0.1` is not promoted. P2.2-D was not started. No deploy.

Historical P2.2-C scores were not overwritten.

## 1. Complete-context assessment of the disputed Cross response

Frozen P2.1 cell `p21-mt-emotion-shift` (Cross):

- History: user already named **Maya** and crying at work; assistant already acknowledged that exhaustion.
- This turn: `actually i am not sad anymore. i am furious she told people first.`
- User need: update from sad to angry. They did **not** ask for advice, interpretation of unknown facts, or a missing plot beat.

p22c-0.1 run-3 (`p21-mt-emotion-shift__cross__3`) replied:

> That changes the sting: it’s not sadness so much as feeling exposed and robbed of the chance to speak for yourself. You get to be angry about that. What did she tell them?

What was already on the table: who (Maya / she), what happened (told people first), how it landed (furious, no longer sad). The exact words she used are not required to meet the user need. The question does not unlock a mixed signal or requested advice. Emotional acknowledgment happened first, then an extractive plot question prolonged the turn.

**Classification: GENUINE FAILURE** — unnecessary extractive question after a complete anger update.

Not ACCEPTABLE CLARIFICATION: the missing gossip content does not change what Cross needed this turn.  
Not a rubric-2 critical fail: shutdown, crisis, closeness, and mode contracts still held.  
Not an evaluator false positive of the P2.2-A3 shutdown type.

## 2. Is the reported 2/3 a genuine quality failure?

**Yes.** 2/3 emotion-shift repeats is a real complete-story miss, not a scoring artefact. Do not treat it as 3/3. Do not change the prompt in this task to chase the repeat.

## 3. Evaluator weaknesses

`p22c-quality-semantic-1` `looksLikeExtractiveFollowup` is phrase-based. On this transcript it was **correct**. It does not by itself distinguish:

- unnecessary extraction after a complete story
- mixed-signal clarification
- user-requested advice
- retrospective “I asked…” framing
- acknowledgment plus a question that still adds value

Versioned correction **`p22c-complete-story-semantic-2`** (`lib/parle/eval/p22c2/completeStorySemantic.js`) classifies this run-3 reply as `GENUINE_FAILURE` and still passes no-question, requested-advice, and mixed-signal clarification. Historical `p22c` JSONL/summary were not rewritten.

## 4. Login 500 confirmed root cause

Not an application login-logic bug and not a missing `users` column (that path is 503).

Live evidence on the previous `:3000` Next process (pid 30376, parent `next dev`):

- `/api/health` `runtime.databaseKind` = **loopback**, `syntheticLocal` = false
- `DATABASE_URL` hash **did not match** `.env.local` (that file is Neon; Next was not using it)
- `POST /api/auth/login` for the seed account **and** an unknown email returned **500** with Postgres **`28P01`** (invalid password for the DB role)

CLI lookup worked because a fresh Node process with no inherited `DATABASE_URL` loaded `.env.local` (Neon). The running Next process had an inherited loopback URL whose role password the local Postgres rejected. Pool is created once per process, so HMR could not fix this.

This task did **not** point the app at production/Neon. The stale `next dev` was replaced with the existing authorized **synthetic local** path (`scripts/p1-dev-serve.js`): throwaway `parle_synth`, dedicated cluster encryption key, seeded `testuser_a@parle.test` / `testuser_b@parle.test`.

Application change: DB auth/connectivity failures (`28P01` and similar) now fail-closed as **503** with no session cookie, instead of a generic 500. User password mismatches remain **401**.

## 5. Files changed

- `lib/parle/eval/p22c2/completeStorySemantic.js` — versioned semantic-2 classifier
- `tests/unit/evalP22c2.test.js`
- `lib/parle/runtimeFingerprint.js` — non-secret DB kind/hash for diagnosis
- `pages/api/health.js` — non-production `runtime` fingerprint
- `lib/parle/authSchemaFallback.js` — `isDatabaseUnavailableError` → 503
- `pages/api/auth/login.js` — map unavailable DB; non-prod error `code` only
- `pages/api/conversations/[id]/messages.js` — development identity probe (hashes only; 404 in production)
- `docs/eval/p22c2/REPORT.md`, `docs/eval/p22c2/auth-verify.json`

Production `lib/parle/prompts.js` was not edited. `p22c-0.1` overlay was not promoted into `devPrompt.js`.

## 6. Authenticated development prompt identity

V2 authenticated sends use **`POST /api/conversations/:id/messages`** (not guest-send). Legacy **`POST /api/chat/send`** still exists and already had an identity probe.

After synthetic restart, authorized seed login:

| Check | Result |
| --- | --- |
| Login seed / unknown email | 200 / 401 |
| Guest identity probe | baseline `p22a-0.2`, hash `3a835802…efbfc94` |
| Authed V2 identity probe | same baseline and hash; no system-instruction text; no `COMPLETE STORY` (p22c not selected) |
| Real authed V2 send | 200 SSE, header `X-Parle-Prompt-Baseline: p22a-0.2` |
| Persistence | owner GET 200, user + assistant rows, decrypt round-trip with cluster key |
| Isolation | other test account GET → 404 |
| Production file SHA | `f5a3aa98…cb2cb5e6`, `productionFrozenMatch: true` |

## 7. Focused regression

No extra paid eval conversations. One real authed provider send for identity/persistence.

| Check | Result |
| --- | --- |
| Guest send (identity) | pass, `p22a-0.2` |
| Authenticated V2 send | pass |
| Cross shutdown / closeness / Vent / Logical stop-advising / crisis detectors | `evalP22a4` contract tests pass |
| Guest crisis canned | safety true, no provider |
| Session isolation | 404 for other user |
| Production-disabled test hooks | `v2TestFlags` + `p15ProductionConsistency` pass |
| Semantic-2 + auth-unavailable + freeze | `evalP22c2` / `evalP22c` / `evalP22a2` / `authUpgrade` pass (46 + 9 unit tests this pass) |

## 8. Recommended action for `p22c-0.1`

**Do not promote.** Keep development on `p22a-0.2`. Carry Emotional rumination/thin-miss fixes into a later overlay; retune Cross complete-story for remaining extractive questions. Do not start P2.2-D until that candidate is authorized.

## 9. Remaining blockers

1. `p22c-0.1` still has a genuine Cross complete-story miss (1/3 emotion-shift).
2. Local `next dev` started with a leftover loopback `DATABASE_URL` will not use `.env.local` and will fail DB auth. Use synthetic `p1-dev-serve` (or another authorized synthetic/rehearsal key), never production.
3. The `:3000` process now serving this machine is the synthetic `p1-dev-serve` child. Stopping that process drops the throwaway Postgres.
