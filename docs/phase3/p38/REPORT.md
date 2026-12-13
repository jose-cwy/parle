# P3.8 — Phase 3 Final Integration, Corrective Hardening and Acceptance

## Executive summary

**Verdict:** Phase 3 **local-development PASS**, with explicit **NOT DEMONSTRATED** items that remain **production** (and some **Phase 4**) blockers. This is **not** an unconditional production pass.

**Key problems closed here:** the session-summary revision race; Neon/credential silent fallback in tests; WebM duration inspection limited to 4 MiB; thumbnail unlink errors swallowed on recording delete; concurrent Moments duplicates; remaining Chapters leave/401 journeys.

**Still open:** live paid-model conversational memory; real-device Voice/Safari/Android; R2; production migrations 0017/0018; production still uses rejected summary generate/inject and v1 extraction; Settings UI was not re-run end-to-end against a live extractor this checkpoint.

**Recommended next step:** Authorize **Phase 4** for remaining product/policy work when ready. Do not treat this report as production-go. Do not start Phase 4 from this document automatically.

---

## 1. Executive verdict

P3.8 is the final planned Phase 3 integration checkpoint. Engineering defects assigned here are closed in isolated synthetic Postgres and local encrypted Chapters storage.

Frozen conversational overlay `p22c-0.5`, extractor `p33g-extract-0.1`, compiler SHA `ae9069e6…`, safety SHA `25769275…`, and historical production combined `f5a3aa98…` are unchanged.

Memory-processing identity **legitimately moved** to successor manifest **`p38-integrity-1`** because `lib/parle/sessionEndMemory.js` now samples summary revision and memory generation on the first user-row read. Historical `p33h-integrity-1` / `0b8b814d…` are preserved as constants.

No paid provider calls were made. No production database, Neon branch, R2, or deploy operations were performed.

## 2. Consolidated outstanding-requirements inventory

| Area | Result |
| --- | --- |
| Environment isolation / Neon incident | **PASS** (safeguards) / incident: **connection likely, production identity unproven without connecting** |
| Summary revision race | **PASS** |
| Conservative memory (stubbed) | **PASS** |
| Authenticated HTTP memory (stubbed) | **PASS** |
| Live paid conversational generation | **NOT DEMONSTRATED** (stopped before spend) |
| Browser Settings memory UI this run | **NOT DEMONSTRATED** |
| Voice / Focus full e2e this run | **NOT DEMONSTRATED** (unchanged since P3.5b; not re-executed) |
| Moments concurrency | **PASS** |
| Chapters full-file duration | **PASS** (constructed WebM > 4 MiB) |
| Thumbnail deletion failure | **PASS** |
| Chapters recording-loss remainder | **PASS** (navigate-during-record, 401-during-save, retry) |
| Journal GET/DELETE, POST/PUT 410 | **PASS** |
| Integrity successor | **PASS** |
| Physical devices / R2 / prod migrate | **NOT DEMONSTRATED** |

## 3. Environment isolation and previous Neon incident

### Incident (P3.7c.5b)

`tests/e2e/p37c5b-chapters.spec.js` called `loadEnvLocal()` then `loadRuntime()`, which originally preferred `process.env.DATABASE_URL`. `.env.local` therefore could populate `DATABASE_URL` **without** `PARLE_SYNTHETIC_LOCAL`.

**What ran:**

1. `cookieLogin` opened a `pg` `Client` and `SELECT id, email FROM users WHERE lower(email) = …`. The observed error was `no user testuser_guest_empty@parle.test` — that is **not** a DNS/connect failure. A **connection was established** and **SQL executed**.
2. The disposable-account test used the same `loadRuntime()` for `INSERT INTO users` and `INSERT INTO diary`. If that helper still pointed at `.env.local`, those inserts would have run on **that** host, then JWT login against Next `3188` (synthetic) would fail to show Chapters — matching the observed “Chapters heading not visible” failure.
3. After the helper was restricted to `127.0.0.1` / runtime json, later deletion tests used synthetic Postgres `33868`.

**Production vs rehearsal:** this checkpoint **did not connect** to Neon or production to inspect leftovers. Host classification of `.env.local` was **not** re-read here (credential-file inspection was blocked). **Absence of unauthorized production writes cannot be established from this environment.** Founder should confirm whether `.env.local` `DATABASE_URL` was rehearsal Neon vs production and whether synthetic `p37c5b-del-*` rows exist there.

No Neon branches were created or deleted. No production schema was applied.

### Safeguards added

- `lib/parle/assertIsolatedDatabase.js` refuses `neon.tech` and non-loopback hosts **without connecting**.
- `lib/db.js` enforces that check when `PARLE_SYNTHETIC_LOCAL=1`, `PARLE_REQUIRE_SYNTHETIC_DB=1`, or `NODE_ENV=test`.
- `loadEnvLocal` **no longer copies** `DATABASE_URL` / `REHEARSAL_DATABASE_URL` from `.env.local`.
- `startSyntheticCluster` sets `PARLE_REQUIRE_SYNTHETIC_DB=1` and asserts the cluster URL.
- Playwright Chapters helpers assert isolated URLs before `pg` connect.
- `tests/unit/p38IsolatedDb.test.js`: neon URL and `db.example.com` throw `ISOLATED_DB_REMOTE` / `ISOLATED_DB_NON_LOCAL` with **no network**.

Logs do not print connection strings.

## 4. Memory summary race reproduction and resolution

**Root cause (verified, matches P3.5 and is complete enough to fix):** `runSessionEnd` sampled `last_session_summary_rev` **after** the first user query (previously a second `loadMemoryLifecycle` after other work). `clearLastSessionSummary` increments rev even when the summary is already NULL. If clear landed **before** that sample, persist saw the **post-clear** rev as `startSummaryRev` and wrote a new stub summary.

**Fix:** the first `SELECT` on `users` now returns `last_session_summary_rev` and `memory_generation`. Persist still CAS-compares those values. Disable/reset still bump `memory_generation` (trigger + `resetLivingProfile`).

**Default:** `PARLE_SESSION_SUMMARY_GENERATE` remains **off in development** unless explicitly `1`. Tests that need the race set `PARLE_SESSION_SUMMARY_GENERATE=1` and stub `completeFn`. Unsafe generate/inject was **not** promoted.

## 5. Memory lifecycle concurrency evidence

`tests/unit/p38MemoryRace.int.test.js` and `tests/unit/p33MemoryControl.int.test.js` (previously failing isolation case) **PASS**.

| # | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Original clear vs delayed summary | **PASS** | Summary stays null; `p33MemoryControl` |
| 2 | Clear after first query, before generate | **PASS** | `setImmediate` then clear then release gate |
| 3 | Clear during summary `completeFn` | **PASS** | Gate on `/Summarise this conversation/` |
| 4 | Clear after generate, before persist | **PASS** | Same gate; persist `stale_rev` |
| 5 | Clear when already null | **PASS** | Second clear still bumps rev |
| 6 | Reset during pending | **PASS** | `resetLivingProfile` → generation bump; facts empty |
| 7 | Disable during pending | **PASS** | `memory_enabled=false` → skip / stale generation |
| 8 | Disable then re-enable | **PASS** | Generation ≥ 1 after toggle |
| 9 | Conversation deleted during pending | **PASS** | `not_found` / `conversation_changed` |
| 10 | Transcript fingerprint | **PASS** | Existing persist fingerprint lock (p33e/p33h) |
| 11 | Concurrent session-end | **PASS** | Two `runSessionEnd` `Promise.all` |
| 12 | New eligible work after clear | **PASS** | Fresh `runSessionEnd` writes a summary |
| 13 | Existing CAS | **PASS** | `persistSummaryIfCurrent` unchanged besides start sample |

Deterministic gates, not sleep-to-hide.

## 6. Conservative memory integration

`evalP33h.test.js` **PASS**. Extractor `p33g-extract-0.1` and compiler SHA unchanged. `conservativeMemoryEnabled()` is false in production; development requires `PARLE_RELATIONSHIP_LEARNING=1`. Historical v1 people remain non-injectable when conservative learning is on. Tombstones still apply to supported identity keys only — **not** comprehensive semantic forgetting.

## 7. Authenticated conversational memory verification

`p33hIntegration.int.test.js` **PASS** (stubbed provider, actual `runSessionEnd` / owned transcript / conservative extract). Cross-account and memory-off paths remain in p33e HTTP tests (not re-billed).

**Live model:** **NOT DEMONSTRATED**. Missing evidence is an authenticated `/api/chat/send` stream plus session-end with a real conservative extract on synthetic data.

If authorized later: **minimum** 2 send + 1 session-end + 1 follow-up send (correction) + 1 memory-off send; intended model = current production chat model; **max ~8 completions**; estimated well under a few cents. Existing stubs cannot prove live extract quality. **Stopped before any spend.**

## 8. Browser memory-control verification

**NOT DEMONSTRATED** in this checkpoint as a live Settings journey. Backend: delete fact, reset, clear summary, generation bump — covered by p33/p38 int tests. `tests/e2e/p33-memory-settings.spec.js` historically used mocked living-profile payloads (P3.5). Did not substitute mocks for this report’s “actual DB deletion from Settings”.

Does **not** block local Phase 3 engineering close. **Does** remain a production/human-validation gap.

## 9. Voice and Focus regression

Code not modified in P3.8. Full `p35b-voice-closure` / Focus suites were **not re-executed** here. P3.5b remains the last dedicated Voice/Focus pass. Physical mic / iPhone Safari **NOT DEMONSTRATED**. Desktop screenshots include Chat (`desktop-chat.png`).

**Does not block** Phase 3 local engineering close of memory/Chapters defects. **Does block** production Voice.

## 10. Moments regression

Concurrent `createMoment` now takes `pg_advisory_xact_lock(hashtext(userId))` then decrypt-compare. `p38ChaptersMoments.int.test.js`: two parallel inserts → **one row**. Guest Moments remain **plaintext localStorage** (unchanged); disclosures must not claim encryption. No AI processing of Moments.

Full `p36-moments.spec.js` browser suite **not re-run**. Guest import policy unchanged from P3.6.

## 11. Chapters media validation

Scan window is now `min(buffer.length, 80 MiB)` (upload already in memory). Trailing clusters after a 4 MiB Void pad are inspected.

`p38Duration.test.js` **PASS**:

- Valid WebM **> 4 MiB** with late cluster ~1800 ms → accept.
- 8 min cluster after 4 MiB pad, no Duration, would-be short client header unused → **400** five-minute.
- Misleading Duration element with 8 min clusters → **400**.
- Audio-only tracks vs video mime (and reverse) → **400**.
- Truncated → **400**.

**Honesty:** fixtures are **constructed EBML**, not ffmpeg-decoded MediaRecorder files. Chromium e2e still uses canvas MediaRecorder WebM (~2 s) for save/401. MP4/Ogg/MPEG remain “reject if bitstream duration cannot be established”; no genuine Safari mp4 samples.

Rejected inspect never calls `createChapter`.

## 12. Chapters deletion and recovery

`deleteChapter` no longer ignores thumbnail errors. Non-`ENOENT` thumb unlink → `{ ok: false, reason: 'thumb' }`, **row kept**, HTTP **500** “could not be fully removed. Try again.” Retry after restoring unlink **PASS**.

`probeChapterObject`: `ENOENT` → missing / unplayable; other errors → `unavailable`, **playable stays true**. Injected `EACCES` on probe **PASS**.

Orphan `.enc` sweep: opportunistic every 10 minutes on list/create; age ≥ 15 minutes. CLI `scripts/chapters-media-recover.js` requires isolated `DATABASE_URL`. **No production cron exists** — operational scheduling is a **release requirement**.

## 13. Chapters recording-loss regression

Playwright Chromium `http://127.0.0.1:3188`:

- Navigate Home during **active recording** → confirm, dismiss, still Recording.
- Save **401** → “Your session ended. This recording is still on this device…”; **not** Saved · private; **Try saving again** → Saved · private.
- Idempotency key reused on retry.

Leave-during-Save with a delayed POST was attempted; Next **dev overlay** (`routeChangeError`) intercepts clicks. Saving still counts as unsaved (`chaptersHasUnsavedCapture(..., 'saving')`). Timed leave-during-POST: **NOT DEMONSTRATED** as a clean click after overlay. In-memory blobs still do not survive tab kill.

## 14. Historical Journal, Quotes and legacy functionality

`p37c5JournalRetired.test.js` **PASS**: POST/PUT **410**; GET/DELETE remain. `p37bJournalDates.test.js` **PASS**: `entry_date` identity; documented timezone drift **not rewritten**. Quotes UI still does not POST `/api/quotes/read` (p34). Deprecated memory upsert remains unavailable. Unused reflection endpoints were **not** deleted (consumers unclear) — **document, don’t break**. Quotes provenance/marketing claims remain **Phase 4 content policy**, not closed here.

## 15. Integrated privacy and account lifecycle

Unchanged owner checks + P3.7c.5b disposable Settings deletion. Cross-account Moments/Chapters APIs remain 401/404 by user_id. Failed account purge still 500 and does not delete the user (c.5b). Guest import still consent-gated. **No real accounts deleted.**

## 16. Conversational behaviour preservation

No prompt, mode, safety, or extractor edits. Conversational SHA `44e5a12d…` and safety `25769275…` asserted. Overlay `p22c-0.5`. Human preference vs ChatGPT remains **Phase 5**.

## 17. Development and production boundaries

Development overlay and conservative learning remain gated. `CHAPTERS_MEDIA_ROOT` still required in production. Runtime schema still synthetic-gated. Migrations **0017** and **0018** **not applied** to production. Summary generate/inject still **on in production** (historical rejected behaviour) — **release blocker**, not flipped here (would change production product without Phase 2 re-eval).

## 18. Actual executed test results

| Suite | Result |
| --- | --- |
| `p38IsolatedDb`, `p38Duration`, `p37c5bDuration` | PASS |
| `integrityManifest`, `p34DeprecatedCleanup`, `evalP33d`, `evalP33h` | PASS |
| `p38MemoryRace.int`, `p33MemoryControl.int` | PASS |
| `p38ChaptersMoments.int` | PASS |
| `p33hIntegration.int`, `p37c5bHardening.int` | PASS |
| `p37c5JournalRetired`, `p37bJournalDates`, `p37c2ChaptersRecorder` | PASS |
| Playwright `p38-chapters` leave/401 (chromium) | PASS (after overlay fix) |
| Playwright desktop screenshots | PASS |
| Voice/Focus/Moments/Journal **browser** full suites | **not run this checkpoint** |

Failed then rerun: p38 leave/401 (route double-continue; Finish vs `nextjs-portal`) — **PASS** on rerun (12.2 s).

## 19. Performance and cost observations

Local WebM scan of ~4.1 MiB pad + cluster: duration unit test ~35 ms. No extra provider spend. Chapters US$5/month small-cohort **planning target** unchanged, **not** a billing cap. Recovery CLI is operator-invoked, not a always-on worker.

## 20. Desktop and mobile screenshots

Under `docs/phase3/p38/screenshots/` (synthetic account, local app):

- `desktop-chat.png`
- `desktop-chapters-idle.png`
- `desktop-chapters-review.png`
- `desktop-settings.png`
- `desktop-moments.png`
- `desktop-quotes.png`

Mobile viewport screenshots **NOT DEMONSTRATED** this run. Not iPhone/Android hardware.

## 21. Changed files

- `lib/parle/sessionEndMemory.js`
- `lib/parle/assertIsolatedDatabase.js` (new)
- `lib/db.js`
- `tests/helpers/loadEnvLocal.js`
- `tests/helpers/syntheticLocalDb.js`
- `scripts/p1-dev-serve.js`
- `scripts/chapters-media-recover.js` (new)
- `lib/parle/chaptersMediaValidate.js`
- `lib/parle/chaptersTestWebm.js`
- `lib/parle/chaptersDb.js`
- `lib/parle/chaptersRecorder.js`
- `components/parle/ParleChapters.js`
- `lib/parle/momentsDb.js`
- `lib/parle/eval/integrityManifest.js` (successor id + expected hash)
- Tests: `p38*.test.js`, `p38-chapters.spec.js`, integrity/p34/evalP33d/p37c5bDuration/p37c2 updates
- `docs/phase3/p38/REPORT.md`

Extractor, compiler, prompts, safety files: **not modified**.

## 22. Frozen integrity verification

| Identity | Value | Status |
| --- | --- | --- |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Unchanged |
| Historical production | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` | Unchanged |
| Conversational | `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9` | Unchanged |
| Safety | `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2` | Unchanged |
| Extractor `p33g-extract-0.1` | `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Unchanged |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Unchanged |
| p33h memory-processing (historical) | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` | Preserved constant |

## 23. Successor memory integrity manifest

**Required.** `sessionEndMemory.js` is in `MEMORY_PROCESSING_FILES`.

- Previous manifest: **`p33h-integrity-1`**
- Current: **`p38-integrity-1`**
- Current memory-processing SHA: **`3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`**
- Boundary: first-query lifecycle sample only. Evaluation verdicts of P3.3g–g3 **not rewritten**.

## 24. Consolidated acceptance matrix

See §2. Mandatory local engineering items for the summary race, isolation fail-safe, duration window, thumb delete, Moments lock, and 401-save recovery: **PASS**. Live model, hardware, R2, production summary behaviour: **NOT DEMONSTRATED**.

## 25. Remaining defects

| Item | Blocks P3.8 local | Blocks Phase 4 | Blocks production |
| --- | --- | --- | --- |
| Neon leftover rows unproven | No | No | Investigate under auth |
| Leave-during-delayed-POST overlay | No | No | Polish in prod build |
| Settings UI vs conservative DB | No | Prefer yes for memory UX | Yes for memory claims |
| Voice/Focus e2e not re-run | No | Prefer re-run | Yes for Voice |
| Live extract | No | Optional paid auth | Yes for memory quality |
| Constructed vs genuine large WebM | No | No | Safari/Android encode |
| Journal timezone quirk | No | Content/QA | No |
| Quotes provenance copy | No | **Yes (policy)** | Marketing |

## 26. External release blockers

- Physical camera and microphone
- iPhone Safari / Android Chrome / Desktop Safari recording and playback
- Real-device Voice
- Private cloud storage (R2) and cloud delete/account-delete
- Operational orphan recovery **schedule** (CLI exists; no cron)
- Final commercial storage policy (30 / 100 MB / 80 MB remain **safeguards**)
- Authorized migration **0017** and **0018**
- Production conservative memory vs current v1 extract
- Production last-session **generate and inject** (still enabled in production env)
- Development overlay vs frozen production prompt
- Sensitive Neon branch retirement
- Production credentials isolation review after P3.7c.5b
- Human validation of emotional value (Phase 5)

## 27. Final Chapters acceptance verdict

**PASS for local development**, including the P3.7c.5b follow-ups (full-buffer duration, thumb delete honesty, 401-save, navigate-during-record). Cloud, Safari, and hardware remain **outside** local acceptance.

## 28. Final Phase 3 local-development verdict

**PASS.** Planned Phase 3 product surfaces exist in the demonstrated local-development scope. P3.7c.5b’s remaining engineering items assigned to P3.8 are closed except the documented NOT DEMONSTRATED rows, which do not reopen accepted Chat/Moments/Voice/Chapters local scopes.

## 29. Phase 4 progression recommendation

**Proceed to Phase 4 when authorized**, for policy, copy, commercial storage, and remaining retirement — not as a substitute for production blockers in §26.

**Exact authorizations still needed before production memory claims:** paid live extract budget (see §7); founder review of `.env.local` / Neon leftovers; production 0017/0018; decision on production summary generate/inject.

## 30. Production-readiness verdict

**NOT READY.**

---

Stop. Phase 4 was not started.
