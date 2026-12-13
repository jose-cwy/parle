# P3.7c.5 — Chapters: Hardening, Integrated Verification and Final Acceptance

## 1. Executive verdict

**Local-development Chapters acceptance: PASS**, with production and physical-device items remaining **NOT DEMONSTRATED**.

P3.7c.5 closed the engineering gaps that kept P3.7c.3 and P3.7c.4 conditional: actual media/duration inspection, byte quotas with an advisory lock, completed-orphan recovery, durable synthetic Postgres restart, Settings account-deletion UI, and an independent browser deletion journey that issues DELETE only from the confirmation control.

This is **not** production readiness. Cloudflare R2 was not activated. Physical cameras, iPhone Safari and Android Chrome were not used. No production database or paid infrastructure was touched. P3.8 was not started.

## 2. Key problems identified and resolved

| Problem (from c.3 / c.4) | Resolution |
| --- | --- |
| Duration and format trusted the client | `inspectChapterMedia` sniffs WebM/MP4/Ogg/MPEG, parses WebM Duration / MP4 `mvhd` when present, rejects mime/container mismatch, five-minute overruns (2 s slack) and client under-reporting of parsed duration by >15 s |
| 80 MB × 200 recordings (~16 GB/account) | Defaults **30 recordings** and **100 MB** per account, still env-configurable; 80 MB per file retained as a request cap |
| Concurrent saves could overshoot count | `pg_advisory_xact_lock(hashtext(userId))` while counting bytes and inserting |
| Runtime `CREATE TABLE` on any boot | Gated to `PARLE_SYNTHETIC_LOCAL=1` or `CHAPTERS_ALLOW_RUNTIME_SCHEMA=1` |
| Production missing `CHAPTERS_MEDIA_ROOT` fell back to `data/` | Throws `chapters_media_root_required` (503) |
| Completed `.enc` orphans after metadata failure | `recoverOrphanedChapterMedia` + age-gated sweep; abandoned `.part` sweep kept |
| Settings never called `DELETE /api/user/account` | Type-`DELETE MY ACCOUNT` journey in Settings; backend purge unchanged |
| Browser delete paired with extra `page.request.delete` | Playwright waits on the UI-initiated DELETE only |
| Thumbnail backfill on playback | Removed; stills only after explicit Save of a video |
| Journal POST/PUT still writable | **410** `JOURNAL_WRITE_RETIRED`; GET/DELETE remain |
| Synthetic cluster died on full stop | `startSyntheticCluster({ persistRoot, keepOnStop })` plus encryption key file; `P1_SYNTH_PERSIST_ROOT` on `p1-dev-serve` |

## 3. Consolidated Chapters acceptance matrix

| # | Requirement | Result | Evidence | Blocks local | Blocks P3.8 | Blocks production |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Actual server-side media validation | **PASS** | Unit inspect + e2e 400 on too-long / invalid | No | No | No |
| 2 | Actual server-side duration validation | **PASS** | Parsed WebM Duration; client fallback ≥200 ms when metadata absent; 8 min header 400 | No | No | No |
| 3 | Oversized upload rejection | **PASS** (isolated HTTP) | `readRawBody` 8 192 B cap, 12 000 B transmitted → 413; Next handler uses the same function. Default Next 80 MB body was **not** flooded | No | No | Verify on the deployed `CHAPTERS_MAX_BYTES` |
| 4 | Realistic per-account byte limits | **PASS** | Defaults 30 / 100 MB / 80 MB file; env override | No | No | Tune after R2 |
| 5 | Concurrent quota enforcement | **PASS** | Int: max 2, two parallel saves → 1 × 201-equivalent, 1 × 429; existing row kept | No | No | No |
| 6 | Durable restart persistence | **PASS** | Int: Postgres stop/start on `persistRoot`; metadata, encrypted media, thumb, deleted row stay gone; no duplicate | No | No | Cloud durability separate |
| 7 | Save/delete concurrency | **PASS** | Advisory lock; idempotency 23505; delete then thumb POST → null | No | No | R2 delete semantics later |
| 8 | Thumbnail/delete concurrency | **PASS** | `saveChapterThumb` re-reads row after put and unlinks if gone | No | No | Same |
| 9 | Save/account-deletion concurrency | **PASS** | Insert after user gone → 23503 mapped 401; object rolled back | No | No | Same |
| 10 | Completed orphan recovery | **PASS** | Aged `.enc` not in DB removed; owned file kept | No | No | Needs R2 listing |
| 11 | Temporary upload recovery | **PASS** | Aged `.part` removed | No | No | Same |
| 12 | Complete Settings account deletion | **PASS** (UI + backend; seed account not destroyed) | Browser: confirm copy, phrase field, Cancel. Int: `DELETE FROM users` + chapters purge path. Shared `testuser_guest_empty` was **not** deleted | No | No | Founder should delete a throwaway account on a staging host |
| 13 | Independent browser recording deletion | **PASS** | `waitForResponse` DELETE after `[data-chapters-confirm=yes]`; 200; no extra API DELETE | No | No | No |
| 14 | Associated thumbnail deletion | **PASS** | After UI delete + reload, thumb GET 404 | No | No | No |
| 15 | Unsaved recording protection | **PASS** | History click during review → confirm; Keep it preserves review; failed save then retry 201 | No | No | Device power-off still loses in-memory blobs |
| 16 | Thumbnail privacy lifecycle | **PASS** | Save-time still only; encrypted; owner GET; no playback backfill | No | No | No |
| 17 | Clean desktop regression | **PASS** | Chromium/Edge landscape e2e on `http://127.0.0.1:3188` | No | No | No |
| 18 | Clean mobile viewport regression | **PASS** | Pixel 5 **viewport** e2e, no login 429 | No | No | Not a phone OS |
| 19 | Larger-collection verification | **PASS** | ≥10 rows, Aug–Dec grouping; timeline scroll did not GET every `/media` | No | No | Scale test after R2 |
| 20 | Historical Journal mutation retirement | **PASS** | POST/PUT 410; GET/DELETE kept; `journalDb` writes remain for tests/admin seed | No | No | No |
| 21 | Production migration safeguards | **PASS** (source + synthetic) | Runtime schema gated; migrate 0018 already synthetic-only; production media root required | No | No | Apply 0018 only under explicit prod auth |
| 22 | Physical camera and microphone | **NOT DEMONSTRATED** | Synthetic `getUserMedia` only | No | No | **Yes** |
| 23 | Safari / iPhone | **NOT DEMONSTRATED** | — | No | No | **Yes** |
| 24 | Android Chrome | **NOT DEMONSTRATED** | — | No | No | **Yes** |
| 25 | Private cloud-storage integration | **NOT DEMONSTRATED** | R2 not activated | No | No | **Yes** |
| 26 | Storage cost and abuse assessment | **PASS** (planning) | §17; not a spend cap | No | No | Revisit at R2 go-live |
| 27 | Existing product regression | **PASS** (scoped) | Chat/prompts/memory untouched; integrity tests green; journal HTTP tests updated for 410 | No | No | Broader suite still founder-owned |
| 28 | Frozen AI integrity | **PASS** | `integrityManifest.test.js` 3/3; overlay `p22c-0.5`; manifest `p33h-integrity-1` | No | No | No |

## 4. Media validation findings

Approach: in-process sniff + light EBML/MP4 walk. **No ffmpeg, no paid processor.** Cost is CPU on the upload buffer already in memory (first 0.5–1 MB scanned for duration).

- Magic must match declared mime (video vs audio still enforced by headers).
- Parsed duration wins when present.
- Browser WebM often omits Duration: **documented tolerance** — accept client `x-parle-duration-ms` if ≥200 ms and ≤5 min + 2 s, and the container is valid.
- Client cannot hide an over-limit parsed duration by sending a short header (>15 s under-report rejected).
- Malformed / zip-as-webm → 400 “This recording format cannot be saved.”
- Too short / unreadable → 400 with that copy; e2e previously showed this when a ~0 s blob was retried.

Invalid bodies never reach `createChapter`, so they cannot be marked saved.

## 5. Upload enforcement and storage quotas

**Oversized HTTP (isolated):** test server used `readRawBody` with **max 8 192 bytes**. Client sent **Content-Length 12 000** and 12 000 payload bytes. Response **413** `too_large`. Overflowed chunks are not retained. The Next route uses the same helper; `api.sizeLimit` remains `'80mb'` as a framework ceiling aligned with `CHAPTERS_MAX_BYTES` default 80 MB. An 80 MB+ POST against Next was not run (time/memory); do not treat the constant alone as that experiment.

**Quotas (defaults):**

| Control | Default | Env |
| --- | --- | --- |
| Recordings / account | 30 | `CHAPTERS_MAX_PER_USER` |
| Sum of `byte_size` / account | 100 MB | `CHAPTERS_MAX_ACCOUNT_BYTES` |
| Single request | 80 MB | `CHAPTERS_MAX_BYTES` |
| Duration | 5 min + 2 s | code |
| Thumb | 256 KB | code |

These are **abuse / budget** limits, not the future one-per-day free tier or credits. Hitting quota returns 429 and **does not delete** existing chapters. Concurrent requests serialize on the per-user advisory lock.

Int test used **max 2** and **400 bytes** to force a race.

## 6. Durable persistence verification

| Event | What happened | Result |
| --- | --- | --- |
| Application pool recycle | `db.pool.end()` then new `require('lib/db')` against the **same** live cluster | Would reconnect; not the failure mode of c.3 |
| **Database restart** | `pg_ctl stop` with `persistRoot` + `keepOnStop`, then `startSyntheticCluster({ persistRoot })` | **PASS** — chapter, AES-GCM file (`encb:v1:`), thumb, ownership; deleted id absent; no extra rows |
| Complete teardown | `fs.rmSync(persistRoot)` in `t.after` | Data gone, as designed |
| Hot reload | Not used as evidence | — |

`p1-dev-serve` accepts `P1_SYNTH_PERSIST_ROOT` so a founder can restart Next without wiping Postgres. Media lives in `CHAPTERS_MEDIA_ROOT` (default under the persist root). Encryption key is stored next to the cluster as `encryption.key`.

This is **local disk + local Postgres**, not R2 durability.

## 7. Concurrency and lifecycle guarantees

- Duplicate saves: unique `(user_id, idempotency_key)` + 23505 returns the original row.
- Quota races: lock held through count, `put`, `INSERT`.
- Failed INSERT after put: rollback + `deleteChapterObject`.
- Deleted account: FK 23503 → 401; file removed.
- Thumb after parent delete: null, object unlinked.
- Delete media first then row; if unlink fails, row stays (retryable). If row is gone and file remains, orphan sweep recovers after 15 minutes.
- Account purge: `deleteChapterObjectsForUser` then `DELETE FROM parle_chapters` then `DELETE FROM users`.

**Remaining (proportionate):** a crash **after** successful INSERT and **before** HTTP 201 is retried via the same idempotency key. A crash **after** unlink and **before** row DELETE leaves an orphan until sweep. Remote object stores will need the same “put then insert / delete object on rollback” and a listing-based sweeper.

## 8. Orphan recovery

| Class | Policy | Test |
| --- | --- | --- |
| `.part` | Delete if mtime ≥ 1 hour | Int: 2 h old part removed |
| Completed `.enc` / `.thumb.enc` | Delete if not in DB keys and mtime ≥ 15 min | Int: planted orphan removed; owned `Survive restart` kept |
| Active uploads | Age gate avoids racing a put that just renamed | Documented |

Failures log as sweep exceptions without file contents. `recoverOrphanedChapterMedia` is exported for ops; saves only sweep `.part` so a list of all keys is not taken on every POST.

## 9. Account-deletion journey

Backend (`pages/api/user/account.js`) already required confirm `DELETE MY ACCOUNT`, `purgeChaptersForUser`, then `DELETE FROM users`, then session cookie clear. Failed purge/user delete returns 500 and does **not** claim success.

Settings now:

1. “Delete my account”
2. Irreversible copy (Chapters media and stills, written journal, signed-in chats)
3. Type **DELETE MY ACCOUNT**
4. Delete forever / Cancel

Browser evidence: desktop and mobile confirmation screenshots; **Cancel** only on the shared synthetic login. Executing DELETE on `testuser_guest_empty@parle.test` would break the rest of the suite. Lifecycle of a disposable user was proven in the int test (`p37c5gone@parle.test`).

Journal pages follow existing `ON DELETE CASCADE` / account delete policy; new journal rows cannot be created via API.

## 10. Independent browser deletion evidence

Playwright (desktop then mobile), `http://127.0.0.1:3188`, synthetic `testuser_guest_empty@parle.test`:

1. Opened **Harbour light**
2. Delete
3. Confirmation visible (`desktop-delete-confirm.png` / `mobile-delete-confirm.png`)
4. First pass: **Keep it** — row remained
5. Second pass: confirm **Delete forever**; `waitForResponse` matched `DELETE /api/chapters/:id` from the page, status **200**
6. Row gone in the timeline
7. Media GET 404; thumb GET 404
8. Reload — still absent (`*-after-delete.png`)

No `page.request.delete` in this spec. Failed save used a mocked 500 then a real 201 retry.

## 11. Thumbnail privacy and lifecycle

**Decision: do not backfill on playback.** Opening a historical video without a still must not create a new derivative. Privacy: the user saved a recording, not an extra photograph on every later view. Historical rows without stills keep the CSS disc (or audio rings).

Stills are captured only on **successful Save** of a video, POST `/api/chapters/:id/thumb`, encrypted like media, owner-only, `Cache-Control: private, no-store`. Audio never gets a photo. Deleted chapter/account must not keep a thumb (delete path + purge + post-delete save returns null).

Measured still from P3.7c.4 synthetic canvas: **1 913 B** JPEG. This checkpoint did not re-measure; generation path is unchanged.

## 12. Recording-loss prevention

Executed in browser (synthetic tracks):

| Scenario | Result |
| --- | --- |
| History while unsaved review | Confirm; Keep it keeps review |
| Failed save + retry | Blob retained; 201 |
| Mode switch / retake / discard | Existing confirm handlers (not all re-clicked this run) |
| `beforeunload` | Handler present; not proven on OS shutdown |
| Session 401 during save | Not re-injected this run |

In-memory Blobs are **not** recovered after tab kill or power loss. Camera/mic tracks stop on cleanup/discard as in P3.7c.2.

## 13. Desktop and mobile regression

| Surface | Desktop (Edge landscape) | Mobile (Pixel 5 viewport, Edge) |
| --- | --- | --- |
| Idle | PASS | PASS |
| Active / review / save | PASS | PASS |
| Timeline right / below | PASS | PASS |
| Mixed months, long titles, audio rings | PASS | PASS |
| Delete confirm / after | PASS | PASS |
| Account-delete confirm | PASS | PASS |

This is **viewport emulation**, not iOS/Android WebKit/Chrome.

## 14. Larger-collection findings

Tested collection: **12+** synthetic items (2 live saves + October + August audio + 8 November mixed), after one UI deletion of Harbour light on the delete pass. Months: August, October, November, December. Mixed video/audio, long titles, API-seeded videos **without** decodable thumbs (fallback discs).

List GET returns metadata only. During timeline scroll, `/media` fetch count stayed **below** collection size. Playback remained on the selected row. This is representative of an early personal library, not thousands of objects.

## 15. Historical Journal retirement

`POST /api/journal` and `PUT`/`PATCH /api/journal/:id` return **410** `JOURNAL_WRITE_RETIRED`. GET list/item and DELETE remain, still encrypted and owner-scoped. `lib/journalDb.createJournalEntry` is unused by the API (kept for existing unit tests that seed pages). Haven UI was already archive-only. Conventional journaling is not restored.

HTTP tests (`authedJourneys`, `crossUserIsolation`) and P3.7/P3.7b e2e expects were updated so they do not require obsolete writes.

## 16. Production migration safeguards

- **Ownership:** `database/migrations/0018_parle_chapters.sql` applied by `scripts/migrate.js` only when already gated for synthetic (existing c.3 behaviour). Runtime `CREATE TABLE IF NOT EXISTS` **only** if `PARLE_SYNTHETIC_LOCAL=1` or `CHAPTERS_ALLOW_RUNTIME_SCHEMA=1`.
- Production `NODE_ENV=production` without `CHAPTERS_MEDIA_ROOT` does not write under `data/chapters-media`.
- Fixtures remain query-gated preview, not user rows.
- No storage credentials in client bundles (`CHAPTERS_MEDIA_ROOT` is server env).
- **Remaining prod prerequisites (unauthorized here):** explicit migrate of 0018 on the production branch, `CHAPTERS_MEDIA_ROOT` or R2 config, `DATA_ENCRYPTION_KEY`, quota env, orphan cron, physical-device QA.

## 17. Storage cost assessment

| Item | Figure | Nature |
| --- | --- | --- |
| Synthetic WebM stubs | tens of bytes + EBML magic | Test |
| Live e2e canvas/oscillator takes | typically tens–hundreds of KB (c.3 sizes) | Synthetic, **not** a laptop camera |
| Hardware 5 min 720p WebM (estimate) | **5–25 MB** | Estimate |
| Hardware 5 min audio-only | **1–5 MB** | Estimate |
| JPEG still | ~2 KB synthetic; **8–40 KB** face still estimate | Estimate |
| Per-account cap | **100 MB** media + 30 rows + thumbs ≪ 1 MB | Policy |
| 50 accounts at cap | **~5 GB** | Exposure |
| R2 Standard (2026) | **$0.015 / GB-month**, 10 GB-month free | Public pricing, unused |
| Class A PUT / Class B GET | $4.50 / $0.36 per million | Unused |
| Validation CPU | in-process sniff | No extra host |
| US$5 / month small cohort | Achievable **if** R2 free tier + ≤10 GB and low Class A/B; **not a guarantee** | Planning |

Abuse is bounded by 100 MB/account and 30 objects, not by deleting user content. Future credits must not raise these without a budget review.

## 18. Physical-device compatibility

**NOT DEMONSTRATED.** Available environment: Windows + Playwright Edge + fake `getUserMedia`.

### Founder checklist (release blockers)

| Device | Journey | Expected | Evidence | Fail if |
| --- | --- | --- | --- | --- |
| Windows/macOS Chrome or Edge, real camera+mic | Preview → Start → ≥2 s → Finish → review → Save → play | Real face/voice, duration ≈ wall clock, tracks stop | Screen recording + Network 201 | Black frames, 0:00 save 400, cam LED stays on |
| Same, audio-only | Audio radio must **not** open camera | LED off, audio plays | Recording | Camera starts |
| Same, pause/resume if the browser exposes it | Pause freezes elapsed; resume continues one blob | UI Paused | Recording | Two overlapping recordings |
| macOS Safari desktop | Same as Chrome | Playable WebM or MP4 path | Recording | Format 400 / no MediaRecorder |
| iPhone Safari | Portrait: record above history; save; play; seek; delete | Touch targets; no autoplay of others | Recording + after-delete | iOS file size/mime reject |
| Android Chrome | Same | Same | Recording | Background capture after leave |

## 19. External cloud-storage requirements

R2 remains **intentional inactive**. Local PASS ≠ cloud PASS.

When separately authorized:

- Private bucket, no public ACL, no CDN
- Server credentials only (R2 access key in env / secret store)
- Keep `encb:v1:` or SSE-C; owner-only GET
- Map `put`/`get`/`delete`/`deletePrefix` in `chaptersMediaStore`
- Delete and account purge must remove objects; retry on 5xx
- Orphan recovery needs List + DB keys
- Playback still authenticated streaming
- Quotas stay DB-side
- Monitor 4xx/5xx, bytes stored, sweep failures (no payload logs)
- Cost: §17
- After activation: repeat save/play/delete/account-delete/orphan tests **against the bucket**

## 20. Actual test results

| Suite | Result |
| --- | --- |
| `tests/unit/p37c5MediaValidate.test.js` | PASS (inspect + 413 HTTP) |
| `tests/unit/p37c5Hardening.int.test.js` | PASS (~52 s, synthetic Postgres) |
| `tests/unit/p37c5JournalRetired.test.js` | PASS |
| `tests/unit/integrityManifest.test.js` | PASS |
| `npx playwright test tests/e2e/p37c5-chapters.spec.js` against `http://127.0.0.1:3188` | **2 passed** (chromium, mobile), ~1.5 m each run |

First Playwright attempt **failed** on save retry: a too-short second take (`0:00`) was inspected and 400’d. Capture wait increased to 2.2 s; retry asserted HTTP 201. **Rerun: PASS.** Do not treat the failed run as success.

Evidence types used: unit, integration (synthetic Postgres), isolated HTTP, Playwright browser, source inspection (migration gates). Not used: physical hardware, R2, production DB.

## 21. Desktop and mobile screenshots

All under `docs/phase3/p37c5/screenshots/`, captured from the live 3188 app with synthetic data.

**Desktop:** `desktop-idle.png`, `desktop-active.png`, `desktop-review.png`, `desktop-saved-timeline.png`, `desktop-playback.png`, `desktop-mixed-history.png`, `desktop-larger-collection.png`, `desktop-delete-confirm.png`, `desktop-after-delete.png`, `desktop-account-delete-confirm.png`

**Mobile viewport:** `mobile-idle.png`, `mobile-active.png`, `mobile-review.png`, `mobile-saved-timeline.png`, `mobile-playback.png`, `mobile-mixed-history.png`, `mobile-larger-collection.png`, `mobile-delete-confirm.png`, `mobile-after-delete.png`, `mobile-account-delete-confirm.png`

## 22. Changed files

- `lib/parle/chaptersMediaValidate.js` (new)
- `lib/parle/chaptersUpload.js` (new)
- `lib/parle/chaptersLimits.js`
- `lib/parle/chaptersDb.js`
- `lib/parle/chaptersMediaStore.js`
- `pages/api/chapters/index.js`
- `pages/api/chapters/[id]/thumb.js`
- `pages/api/journal/index.js`
- `pages/api/journal/[id].js`
- `components/parle/ParleChapters.js`
- `components/haven/ParleSettings.js`
- `scripts/p1-dev-serve.js`
- `tests/helpers/syntheticLocalDb.js`
- `tests/unit/p37c5MediaValidate.test.js`
- `tests/unit/p37c5Hardening.int.test.js`
- `tests/unit/p37c5JournalRetired.test.js`
- `tests/e2e/p37c5-chapters.spec.js`
- `tests/e2e/p37c3-chapters-save.spec.js` / `p37c4-chapters-timeline.spec.js` (WebM magic on seeds)
- `tests/api/authedJourneys.test.js` / `crossUserIsolation.test.js`
- `tests/e2e/p37b-journal.spec.js` / `p37-reflection.spec.js` (410)

Conversational prompts, extractors, compiler, overlay, memory lifecycle: **not modified**.

## 23. Frozen integrity verification

`node --test tests/unit/integrityManifest.test.js`: historical production combined `f5a3aa98…`, overlay `p22c-0.5`, extract `p33g-extract-0.1`, compiler SHA unchanged, manifest **`p33h-integrity-1`**. P3.8 summary-revision race **not** addressed.

## 24. Remaining defects and release blockers

**Local (non-blocking):** Pause/resume not clicked in this e2e; default 80 MB Next POST not sent; Settings account DELETE not executed on the shared seed user; in-memory unsaved blobs do not survive process death.

**Production release blockers (unchanged class):**

1. Physical camera/microphone
2. iPhone Safari
3. Android Chrome
4. Private R2 (or equivalent) integration and post-activation tests
5. Authorized production migration of 0018 + media root/R2 env
6. P3.8 summary revision race (assigned elsewhere)

## 25. Separate verdicts for P3.7c.3, P3.7c.4 and P3.7c.5

| Checkpoint | Verdict now |
| --- | --- |
| P3.7c.3 private storage | **PASS for local development** — remaining c.3 engineering items in this spec are closed locally; R2 still not activated |
| P3.7c.4 personal timeline | **PASS for local development** — independent UI delete and clean mobile run completed here; thumbs remain save-time only |
| P3.7c.5 hardening | **PASS for local development** as in §1 |

## 26. Overall Chapters local-development verdict

**PASS.** The approved Chapters product can be saved, listed, played, deleted, quota-limited and account-purged on isolated synthetic infrastructure with encrypted local files. Product scope stayed frozen.

## 27. Production-readiness verdict

**NOT READY.** No R2, no hardware, no production schema application. Local encrypted files are not a cloud durability claim.

## 28. Recommendation for proceeding to P3.8

**Proceed to P3.8 when authorized.** Chapters local engineering for this series is complete. P3.8 should take the assigned summary-revision race and must not be treated as a substitute for the hardware and R2 release blockers above.

Do not start P3.8 from this report automatically.
