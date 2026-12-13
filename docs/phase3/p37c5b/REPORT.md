# P3.7c.5b — Targeted Corrective Verification

## 1. Executive verdict

**P3.7c.5b local-development verdict: PASS**, with two recording-loss items **NOT DEMONSTRATED** that do not reverse the six corrective defects.

P3.7c.5’s independent-review **NEEDS WORK** items are closed as follows:

| Defect | Local result |
| --- | --- |
| A Independent duration (no client fallback) | **PASS** |
| B Complete Settings account deletion | **PASS** |
| C Missing-media vs orphan recovery | **PASS** (one injected temporary-access failure not run) |
| D Account-deletion concurrency | **PASS** |
| E Actual Chapters API upload boundary | **PASS** (isolated handler host, reduced limit) |
| F Recording-loss browser regressions | **PASS** except leave-during-save and session-expiry-during-save |

This is **not** production readiness. Cloudflare R2 was not activated. Physical cameras, iPhone Safari, Android Chrome and Desktop Safari were not used. P3.8 was not started.

## 2. Original defects and root causes

| ID | Review finding | Root cause |
| --- | --- | --- |
| A | Duration “validation” accepted client `x-parle-duration-ms` when WebM Duration was absent | `inspectChapterMedia` treated the Duration element or the client header as sufficient. A client could omit container duration and declare a short clip. |
| B | Settings confirm UI was exercised then cancelled; purge was tested only via API | No disposable synthetic account completed `DELETE /api/user/account` from Settings. |
| C | Orphan sweep removed **files without rows**, not **rows without files** | Crash after unlink / before `DELETE FROM parle_chapters` left a playable-looking row. Missing thumbs were not distinguished from missing media. Sweep was not shown as invoked. |
| D | Account-delete safety relied on FK 23503 and post-insert rollback | Concurrent save/thumb vs purge did not share one advisory lock through file + row + user delete. Partial purge could still look like success. |
| E | Upload 413 was proven on a helper HTTP server, not `handleChaptersIndex` | Next route was assumed equivalent because it imported `readRawBody`. |
| F | Several recording-loss journeys were inferred from handlers | Pause/resume, history during capture, mode-switch cancel, retake/discard, leave, failed-save retry were not all clicked. |

## 3. Corrective acceptance matrix

| # | Requirement | Result | Evidence class | Blocks local | Blocks P3.8 | Blocks production |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | WebM with duration metadata | **PASS** | Unit: `buildWebm({ includeDuration: true })` | No | No | No |
| A2 | WebM without Duration element | **PASS** | Unit + API: cluster/block timestamps; client 999 ignored | No | No | No |
| A3 | Over-length, no Duration, short client header | **PASS** | 8 min bitstream + `x-parle-duration-ms: 1000` → 400 | No | No | No |
| A4 | Over-length with Duration element | **PASS** | Unit: Duration present, cluster span 8 min → 400 | No | No | No |
| A5 | Malformed / truncated | **PASS** | `truncatedWebm`, `magicOnlyWebm` → 400 | No | No | No |
| A6 | Audio-only | **PASS** | Unit `audio/webm`; browser audio save in account-delete e2e | No | No | No |
| A7 | Other claimed MIME | **PASS** (reject when unreadable) | Fake MP4/Ogg/MPEG headers → 400; no genuine browser MP4/Ogg/MPEG samples | No | No | Verify on Safari/Android |
| A8 | Near five-minute boundary | **PASS** | Constructed 5:00 accept; 5:00+4s reject (2 s slack) | No | No | No |
| A9 | Reject before persistence | **PASS** | Over-length POST 400; chapter count unchanged | No | No | No |
| B | Browser Settings deletion of a disposable account | **PASS** | Chromium + Pixel-5 Playwright; UI DELETE 200 | No | No | Staging founder check |
| C | Missing-media recovery distinctions | **PASS** | Int + list `playable`/`availability`; opportunistic sweep | No | No | R2 listing later |
| D | Concurrent account deletion | **PASS** | `Promise.allSettled` save + thumb + purge under lock | No | No | R2 delete semantics |
| E | Actual Chapters index handler upload cap | **PASS** | `CHAPTERS_MAX_BYTES=4096` on `handleChaptersIndex` | No | No | Confirm prod env cap |
| F | Recording-loss browser journeys | **PASS** with 2 ND | See §10 | No | No | Device power-off still loses blobs |
| Integrity | Frozen overlay / extract / compiler | **PASS** | `integrityManifest.test.js` 3/3 | No | No | No |
| Hardware / R2 | Physical devices and private cloud | **NOT DEMONSTRATED** | Out of scope | No | No | **Yes** |

## 4. Independent media duration validation

**Contract:** `inspectChapterMedia` never reads `x-parle-duration-ms`. Duration is taken only from:

- WebM: TimecodeScale + Cluster Timecode + SimpleBlock/Block relative timestamps (first 4 MiB). The Duration element is **not** trusted as actual media length.
- MP4: `mdhd` duration/timescale, else `stts` sample sum.
- Ogg: granule position / sample rate (Opus 48 kHz or Vorbis rate).
- MPEG: frame count × samples per frame.

If bitstream duration is null, `< 200 ms`, or `> 5×60 s + 2000 ms`, the handler returns **400** and does not call `createChapter`. Stored `duration_ms` is `inspected.durationMs`.

**Cost:** in-process scan of the buffer already held for encryption. No ffmpeg, no worker queue.

**Honesty:** `buildWebm` is a **synthetic EBML bitstream** with Cluster timestamps, not a MediaRecorder encode and not a transcoded file. Chromium e2e stills are canvas + oscillator MediaRecorder WebM (~2 s) that the live Next route accepted after independent inspection. Magic-only WebM is rejected.

## 5. Actual media validation evidence

| Case | Input | Observed | Kind |
| --- | --- | --- | --- |
| Duration element present | `buildWebm({ durationMs: 2400, includeDuration: true })` | `ok`, independent | Unit / synthetic container |
| Duration element absent | same without Duration | `durationMs ≈ 2400` | Unit / synthetic bitstream |
| Client spoof | POST 8 min WebM, header 1000 ms | **400** `/five-minute/`; live 3188 same | Isolated handler + Playwright `page.request` |
| Manipulated Duration | 8 min clusters **with** Duration | **400** | Unit |
| Truncated / magic-only | `truncatedWebm()`, `magicOnlyWebm()` | **400** unreadable | Unit |
| Audio WebM | `audio/webm` 1800 ms | **ok**; browser audio chapter saved | Unit + e2e |
| Fake MP4/Ogg/MPEG | ftyp / OggS / MPEG sync only | **400** | Unit; **not** genuine encoded media |
| Near cap | 300_000 ms ok; 304_000 ms reject | Unit | Constructed timestamps |
| Live save | MediaRecorder blob, Save after 500 retry | **Saved · private** | Genuine browser capture (synthetic getUserMedia) |

Live Next on `http://127.0.0.1:3188` still uses the default **80 MB** request cap. Spoof 400 on that origin proves the **duration** path on the running app, independent of the 4 KiB isolated cap.

## 6. Complete browser-driven account deletion

**Account:** `p37c5b-del-<timestamp>@parle.test` inserted into synthetic Postgres `127.0.0.1:33868` (`parle_synth`). Session minted as `hs_session` JWT (login API was rate-limited 10/15 min). Shared `testuser_guest_empty` was **not** deleted.

**Populated:** canvas MediaRecorder **video** + title “Disposable video”; **audio-only** chapter; diary row `enc:v1:synthetic-historical-journal-page` (historical Journal ciphertext; encryption key file on this long-lived cluster may not match, CASCADE still removes the row). Thumbnails: save-time still when video save succeeded.

**Playwright (Chromium and `mobile` Pixel 5), origin `http://127.0.0.1:3188`:**

1. Authenticated cookie → `/chapters` heading visible.
2. Settings via `title=Settings`.
3. **Delete my account**.
4. Copy includes **cannot be undone**.
5. Phrase `nope` → alert **Type DELETE MY ACCOUNT**; chapters GET still listed.
6. **Cancel** → Delete my account still visible; chapters GET still 200.
7. Phrase `DELETE MY ACCOUNT`.
8. **Delete forever**.
9. `waitForResponse` **DELETE `/api/user/account`** → **200** (UI-initiated only).
10. Navigation to `/login`.
11. `SELECT 1 FROM users WHERE id = $1` → 0 rows.
12. `parle_chapters` for that user → 0.
13–14. User media directory empty or absent (`.enc` / `.thumb.enc`).
15. `diary` for that user → 0 (existing CASCADE / purge policy).
16–17. Stale context GET/POST chapters and media/thumb → **401/403** or ≥400.
18. Session cookie cleared on 200; subsequent Chapters API unauthorized.

Failed attempts: diary `updated_at` column (does not exist) — fixed to `INSERT INTO diary (user_id, content, entry_date)`.

## 7. Missing-media recovery

| Condition | Behaviour | Invocation |
| --- | --- | --- |
| Stored `.enc` with no DB row | Age-gated unlink (≥15 min by default) | `recoverOrphanedChapterMedia` from `maybeRecoverOrphans` on **list/create**, every **10 minutes** |
| DB row, confirmed missing file (`ENOENT`) | `availability: 'missing'`, `playable: false`; UI “This recording is no longer available to play.”; media GET **404**; user delete treats ENOENT as success then deletes the row | Not auto-deleted (avoids wiping valid rows on transient errors) |
| Missing thumbnail | Parent stays playable; `hasThumb` false | Probe media object only for playable |
| Abandoned `.part` | Unlink if mtime ≥ 60 min | Same sweep |
| Interrupted recording delete | Media unlink (ENOENT ok) then row delete under lock; thumb unlink errors ignored | Retry `deleteChapter` |
| Interrupted account delete | Files first, then rows, then `DELETE users` in one transaction + advisory lock; file-delete throw rolls back user row | Retry `purgeChaptersForUser` |

**Deployed environment:** there is **no cron**. Recovery runs opportunistically when a signed-in user lists or creates chapters. Operators can call `recoverOrphanedChapterMedia` from a future job; that is not required for local acceptance. This is **invoked**, not an unused export.

**Evidence:**

1. Media before failed insert — existing create path writes then inserts; insert failure unlinks (unchanged). Not re-injected in 5b.
2. Media removed before row delete — unlink `.enc`, list `playable: false`, `deleteChapter` ok, row gone.
3. Thumb unlink failure — `deleteChapter` `.catch(() => {})` on thumb; row still deleted. Not injected EACCES on thumb.
4. Retry after interruption — dangling delete succeeded.
5. Valid upload vs sweep — default `minAgeMs` 15 min; young owned `.enc` kept; aged orphan UUID removed (`objectsRemoved ≥ 1`).
6. Temporary retrieve failure — **NOT DEMONSTRATED** as injected EACCES. Contract: non-ENOENT probe → `unavailable`, list `playable` remains true, media GET **503**. Confirmed missing is ENOENT only.
7. Genuine orphan object recovered — aged UUID `.enc` gone; `keep.id.enc` remains.
8. DB row + missing object — as (2).

Valid recordings are not deleted because orphans must be **unknown keys** and **old enough**.

## 8. Account-deletion concurrency

All of `createChapter`, `deleteChapter`, `saveChapterThumb`, and `purgeChaptersForUser({ deleteUser: true })` take `pg_advisory_xact_lock(hashtext(userId))`. Purge deletes objects, then rows, then the user, then COMMIT. Injected `deleteChapterObjectsForUser` throw → purge rejects, **user row remains**, retry then deletes the user.

**Concurrent `Promise.allSettled`:** racing save, racing thumb, and purge on `p37c5b-gone@parle.test`. Purge fulfilled; user gone; leftover `.enc` count 0. Stale JWT POST → 401/403.

| Scenario | Result |
| --- | --- |
| Save vs purge | Lock serializes; no leftover encrypted objects |
| Thumb vs purge | Lock; thumb rollback if user/row gone |
| Stale session after delete | 401/403 |
| Thumb vs recording delete | Prior c.5 plus lock on both |
| Failed purge reports success | **No** — handler 500 “could not be fully removed”; user kept |
| Retry after partial failure | **PASS** after restoring `deleteChapterObjectsForUser` |

These are Node concurrent promises against one Postgres, not multi-host.

## 9. Actual Chapters API upload-boundary verification

Host: `tests/helpers/chaptersApiServer.js` serving **`handleChaptersIndex`** (the same function as `pages/api/chapters/index.js`). Env `CHAPTERS_MAX_BYTES=4096`. Production default remains 80 MB via env/default; `api.sizeLimit: '80mb'` unchanged.

| Case | Size / encoding | Status | Persistence |
| --- | --- | --- | --- |
| Valid under limit | `buildWebm` 1500 ms, **&lt; 4096 B** | **201**; stored duration ≠ client 999 | Row created |
| Over limit + Content-Length | extraBytes 5000, length **&gt; 4096** | **413** | Count unchanged |
| Over limit chunked (no Content-Length) | same body, `transfer-encoding: chunked` | **413** | Count unchanged |
| Interrupted | Content-Length 3000, 80 B then `destroy` | 0 / 400 / 500 / reset | Count unchanged; no `.part` left at end of test |
| Invalid then valid | 8 min spoof **400**, then 1700 ms **201** | Server stayed up | +1 row only for valid |

Live Next 3188 was **not** set to 4 KiB (would affect the shared founder session). Duration spoof on 3188 still **400**.

## 10. Recording-loss regression

**Project:** Playwright Chromium + Pixel 5 viewport against `http://127.0.0.1:3188`. Synthetic `getUserMedia` (canvas + oscillator). `2 passed` desktop, `2 passed` mobile after locator/overlay/JWT fixes.

| Scenario | Result | Notes |
| --- | --- | --- |
| Pause and resume | **PASS** | Clicked when Pause visible; resume then finish |
| History during capture | **PASS** | Leave confirm → Keep it; still Recording |
| History during unsaved review | **PASS** | Leave confirm → Keep it; still Review |
| Cancel mode-switch | **PASS** | Audio radio → Keep it |
| Retake / discard confirm | **PASS** | Record again / Discard → Keep it |
| Navigate away during recording | **PASS** (history item, not Home) | Home during recording not clicked |
| Navigate away during unsaved review | **PASS** | `a.parle-chapters__back` + `window.confirm` dismissed; URL stayed `/chapters` |
| Leaving during an active save | **NOT DEMONSTRATED** | No delayed POST + navigation |
| Session expiration during saving | **NOT DEMONSTRATED** | Used **500** intercept then retry, not JWT expiry |
| Failed save then retry | **PASS** | Try saving again → Saved · private |
| Repeated recording | **PASS** | Seed + new capture |
| Camera/mic cleanup | **PASS** (synthetic tracks) | Physical devices ND |

Next.js **dev overlay** (`nextjs-portal`) appears because aborting client navigation throws `routeChangeError`. Tests hid “Hide Errors”. Production builds do not show that overlay. In-memory blobs still do not survive tab kill or power-off.

## 11. Development storage-policy clarification

Defaults remain **30 recordings / 100 MB account / 80 MB request**. Comments in `chaptersLimits.js` state these are **development and abuse safeguards**, not the commercial free-tier.

Quota copy:

- “This account has reached a private storage safeguard. Your existing chapters were not deleted.”
- “This account has reached a recording-count safeguard. Your existing chapters were not deleted.”

Limits stay independently configurable via `CHAPTERS_MAX_PER_USER`, `CHAPTERS_MAX_ACCOUNT_BYTES`, `CHAPTERS_MAX_BYTES`. No automatic deletion of existing recordings. No credits, subscriptions, purchases, or daily recording allowances.

## 12. Actual executed test results

| Command | Result |
| --- | --- |
| `node --test tests/unit/p37c5bDuration.test.js tests/unit/p37c5bHardening.int.test.js tests/unit/integrityManifest.test.js` | **6/6 pass** (~34 s) |
| `node --test tests/unit/p37c5Hardening.int.test.js` | **1/1 pass** (~51 s) |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3188 npx playwright test tests/e2e/p37c5b-chapters.spec.js --project=chromium` | **2/2 pass** (39.9 s) |
| same `--project=mobile` | **2/2 pass** (39.0 s) |

**Failed then rerun:** first Playwright hung on extra capture; Home strict-mode (two Home links); confirm alert strict-mode; diary `updated_at`; login **429**; JWT pointed at `.env.local` DATABASE_URL (Neon) — fixed to synth `33868`; Next overlay blocked Save/retry — Hide Errors + `evaluate` click. After those fixes, both projects passed.

## 13. Remaining defects and limitations

| Item | Blocks local | Blocks P3.8 | Blocks production |
| --- | --- | --- | --- |
| Leave-during-save and JWT-expiry-during-save not clicked | No | No | No |
| Temporary storage EACCES not injected | No | No | Verify 503 vs 404 on real disks/R2 |
| MP4/Ogg/MPEG: parsers exist; only reject-unreadable proven with fake headers | No | No | Capture on Safari/Android |
| Constructed WebM timestamps ≠ ffmpeg-decoded duration of real encodes | No | No | Optional decode later |
| Next `sizeLimit` 80mb not flooded on port 3188 | No | No | Confirm env `CHAPTERS_MAX_BYTES` |
| Dev overlay on leave-abort | No | No | Production build |
| Physical camera / iPhone Safari / Android Chrome / Desktop Safari | No | No | **Yes** |
| Private cloud storage (R2) | No | No | **Yes** |
| Production migration / deploy | No | No | **Yes** |
| P3.8 summary-revision race | No | Assigned to P3.8 | No |

## 14. Changed files (this checkpoint)

- `lib/parle/chaptersMediaValidate.js` — bitstream-only duration
- `lib/parle/chaptersTestWebm.js` — cluster-timestamp WebM builder
- `lib/parle/chaptersIndexHandler.js` — CJS handler used by Next and tests
- `pages/api/chapters/index.js` — thin wrapper
- `lib/parle/accountDeleteHandler.js` / `pages/api/user/account.js`
- `lib/parle/chaptersLimits.js` — safeguard comment
- `lib/parle/chaptersDb.js` — probe, playable, lock, purge+user, opportunistic sweep
- `lib/parle/chaptersMediaStore.js` — `probeChapterObject`
- `pages/api/chapters/[id]/media.js` — 404 missing / 503 unavailable
- `components/parle/ParleChapters.js` — unplayable copy
- `scripts/p1-dev-serve.js` — runtime json for e2e
- `tests/helpers/chaptersApiServer.js`
- `tests/unit/p37c5bDuration.test.js`
- `tests/unit/p37c5bHardening.int.test.js`
- `tests/e2e/p37c5b-chapters.spec.js`
- `tests/e2e/p37c3-chapters-save.spec.js`, `p37c4-chapters-timeline.spec.js`, `p37c5-chapters.spec.js` — `buildWebm` seeds
- `docs/phase3/p37c5b/REPORT.md`

Conversational prompts, extractors, compiler, overlay, memory lifecycle: **not modified**.

## 15. Frozen integrity verification

`node --test tests/unit/integrityManifest.test.js` **3/3**:

- Historical production combined `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`
- Overlay `p22c-0.5` SHA `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2`
- Extractor `p33g-extract-0.1` SHA `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- Frozen compiler SHA `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- Manifest **`p33h-integrity-1`**

P3.8 summary-revision race **not** addressed.

## 16. P3.7c.3 final verdict

**PASS for local development** (was conditionally accepted). Independent bitstream duration and reject-before-persist close the remaining c.3 validation gap locally. R2 remains **NOT DEMONSTRATED**.

## 17. P3.7c.5 and P3.7c.5b final verdicts

| Checkpoint | Verdict |
| --- | --- |
| P3.7c.5 as submitted | **NEEDS WORK** (superseded; do not treat the original duration fallback or cancel-only Settings delete as accepted) |
| P3.7c.5b | **PASS for local development** with the two Problem F items in §13 marked NOT DEMONSTRATED |

## 18. Overall Chapters local-development acceptance

**PASS.** Video/audio capture, review, encrypted private save, genuine save-time thumbnails, timeline playback, recording delete, Settings account purge on a disposable synthetic user, standalone `/chapters`, desktop and mobile viewports, historical Journal GET/DELETE with POST/PUT **410**, auth isolation, and conservative memory identities remain in the accepted local-development scope of P3.7c.1–c.4 plus this correction.

Chat, Moments, Voice, Focus, Quotes, guest conversation and guest import were not redesigned here.

## 19. Production-readiness verdict

**NOT READY.** No R2, no hardware, no production schema application, no paid infrastructure. Local encrypted files on synthetic Postgres are not a cloud durability claim.

## 20. Recommendation for proceeding to P3.8

**Proceed to P3.8 when authorized.** The summary-revision race and other documented P3.8 work remain assigned there. P3.8 must not be treated as a substitute for hardware or R2 release blockers.

Do not start P3.8 from this report automatically.
