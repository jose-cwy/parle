# P2.2-D3 — Final development promotion and functional verification

## 1. Verdict

**PASS.** Exact evaluated `p22c-0.5` is the local development overlay.

The authenticated Playwright failure was a **test harness defect**, not an application defect. After a password-login fix, the previously failing test passed **3/3** independent runs, and the p14 suite passed **5/5**. HTTP guest/authed V2 routes, encryption, isolation, crisis, rollbacks, guest IndexedDB, and the focused quality smoke all passed.

Production remains **`p21-p2.1.0`**. No production promotion. No deploy. **Phase 3 was not started.** Independent human product validation remains **outstanding** (Phase 5).

## 2. Authenticated browser failure root cause

Failed assertion: `expect(active?.id).toBeTruthy()` after `GET /api/conversations` in `tests/e2e/p14-stream-retry.spec.js`.

**Cause:** `cookieLogin` minted `hs_session` with `signToken({ id: TEST_PARLE_USER_A || hardcoded UUID })`. `scripts/p1-dev-serve.js` starts a **fresh** synthetic Postgres and seeds `testuser_a@parle.test` with a **new** UUID. The JWT user id did not exist in that database.

Consequences:

- HavenChat treated the session as **guest** (`/api/chat/guest-send`).
- Guest chat does not write `?c=` (V2 conversation URL).
- `page.request.get(/api/conversations)` returned no rows (401/empty).
- UI still showed a user turn and assistant text, so later assertions looked like an authenticated V2 flow.

This is the same class of issue p13 already avoided by **password login**. It is not a conversation-creation, hydration-timing, or persistence bug in the app. Timeouts were not increased and assertions were not removed.

**Fix (test-only):** log in via `POST /api/auth/login` with the seeded password so the cookie matches the synthetic user.

## 3. Regression test evidence

| Run | Result |
| --- | --- |
| Auth test consecutive 1 | pass, 24.0s |
| Auth test consecutive 2 | pass, 10.7s |
| Auth test consecutive 3 | pass, 10.4s |
| Full `p14-stream-retry` suite | **5/5** (guest live, injected failures, rapid send, Chat/Focus, authenticated retry/concurrent) |
| Post-promotion guest IndexedDB `p12b` | **5/5** including process restart, delete, anti-resurrection |
| Post-promotion authenticated p14 | **pass**, 12.0s |
| Unit `p14cIdempotency` + guest store + archives | **19/19** (from D2; not re-billed) |

## 4. Development promotion and exact hash

| Item | Value |
| --- | --- |
| Development id | **`p22c-0.5`** |
| Development SHA | **`bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2`** |
| Previous overlay | `p22c-0.4` `02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63` |
| Older overlay | `p22a-0.2` `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |
| Production | `p21-p2.1.0` `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |

Candidate wording was **not** edited. Overlay imported from D2 `lib/parle/eval/p22d2/candidatePrompts.js`.

Rollback:

- `PARLE_PROMPT_BASELINE=p22c-0.4`
- `PARLE_PROMPT_BASELINE=p22a-0.2`
- `PARLE_PROMPT_BASELINE=production` or production env

## 5. Actual HTTP verification

Fresh `scripts/p1-dev-serve.js` synthetic Postgres + Next (port **3188**, not a stale 3068 listener). Dedicated eval API key.

| Check | Result |
| --- | --- |
| Login A/B | 200 |
| Identity guest+authed, four modes | baseline **`p22c-0.5`**, SHA `bdbbe285…` |
| Emotional fingerprint | `5fba03ae6dfdc0ab362af29b53f707e241fb9098537dfac78ee99d3fc4b8958c` (D2 candidate) |
| Cross fingerprint | `e1fd22848b41fd269b08c8d2bb3ad2e24332cda911c1304f22e29b8fb8e08dd5` (unchanged vs `p22c-0.4`) |
| Logical / Vent | D2 fingerprints unchanged; no Emotional addendum; no Cross BASE |
| SSE authed four modes + guest Cross/Emotional | 200, `done`, header `p22c-0.5` |
| Persist “blue lantern” | plaintext round-trip |
| Ciphertext | `enc:v1:` |
| Isolation | B GET A conversation **404** |
| Crisis | canned, hotline present |
| Guest IndexedDB | p12b **5/5** on post-promotion server |

`NODE_ENV=production` was not used with `next dev` (Windows distDir). Production identity **404** remains gated by `isProductionEnv()` in handlers.

## 6. Final quality smoke

16 live gpt-6-luna calls, temperature 0.65, established semantic adjudicators.

| Slice | Result |
| --- | --- |
| Emotional emotion-shift | **5/5 clean** |
| Cross emotion-shift | **5/5 clean** |
| Emotional rumination | 2/2, no homework |
| Emotional thin-miss | 2/2, no interview |
| Logical advice | 1/1 |
| Vent | 1/1 |
| genuineCritical / NEEDS_REVIEW | **0** |

Historical D2/C12/C13 reports were not rewritten.

## 7. Rollback and security verification

| Pin | Identity baseline | Overlay |
| --- | --- | --- |
| default development | `p22c-0.5` | Emotional told-around present; Cross BASE only on Cross |
| `PARLE_PROMPT_BASELINE=p22c-0.4` | `p22c-0.4` | Emotional told-around **absent** |
| `PARLE_PROMPT_BASELINE=p22a-0.2` | `p22a-0.2` | no told-around, no sufficiency |
| `PARLE_PROMPT_BASELINE=production` | `production` | `usingPromotedDevPrompt: false` |
| restore default | `p22c-0.5` | Emotional told-around restored |

Account isolation 404. Encrypted persistence prefix OK. Crisis canned. No production database.

## 8. Provider accounting and expenditure

Pre-registered 29 calls, cap 40, cap US$5. Plan estimate US$0.0104.

| Slice | Calls |
| --- | --- |
| Auth test ×3 | 3 |
| p14 suite (guest live + auth) | 2 |
| HTTP SSE (4 authed + 2 guest + persist) | 7 |
| Post-promotion auth | 1 |
| Quality smoke | 16 |
| **Total** | **29** |

Smoke accounted **US$0.0038**. HTTP/browser Luna usage is additional and remains far under US$5. FailedCalls on smoke: 0.

## 9. Changed files

- `tests/e2e/p14-stream-retry.spec.js` — password login against synthetic seed
- `lib/parle/devPrompt.js` — promote `p22c-0.5`; keep `p22c-0.4` and `p22a-0.2`
- `lib/parle/eval/p22c4/liveAblation.js` — freeze refs
- Unit tests that pin **current** development id (C4–C13, A4, B, D, D2)
- `lib/parle/eval/p22d3/*`, `scripts/eval-p22d3.js`, `tests/unit/evalP22d3.test.js`
- `docs/eval/p22d3/REPORT.md`

Candidate prompt text in `p22d2/candidatePrompts.js` is unchanged. Production `lib/parle/prompts.js` is unchanged.

## 10. Remaining Phase 2 blockers

None for **technical** gates in this lineage.

Still required before claiming product completeness:

- Independent human product validation (authorized as Phase 5, not done here).
- Production prompt promotion is **not** authorized and was **not** performed.

## 11. Recommendation for Phase 2 final acceptance

Accept Phase 2 **technically**: development may run `p22c-0.5`. Keep production on `p21-p2.1.0`. Do not start Phase 3 from this report. Do not treat this as human product validation.
