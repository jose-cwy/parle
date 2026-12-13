# P3.7c.3 — Chapters: Private Storage and Persistence

## 1. Verdict

**PASS for the authorized local-development checkpoint.** Private save, authenticated retrieval, playback and deletion work against isolated synthetic Postgres plus encrypted files on disk. Saving is explicit. Cross-account metadata and media access are rejected on the API, not only hidden in the UI.

This is **not** verified production cloud storage. Cloudflare R2 was **not** activated. No paid bucket, no production database change, no credits or daily caps.

## 2. Implemented saving experience

Journey on `/chapters` (standalone, no Chat composer):

1. Record and finish (P3.7c.2).
2. Review locally. Optional title. Native controls. Watching the whole take is not required.
3. **Save** is the only upload. Preview and Finish do not POST media.
4. Progress: “Saving privately to your account…” / button “Saving…”.
5. Success only after HTTP 201: “Saved · private”, capture discarded, row appears in “Your chapters”.
6. Failure keeps the in-memory blob: “It is still on this device if you want to try again.” / “Try saving again”. Same idempotency key is reused.
7. Concurrent clicks are ignored via `saveLockRef`.
8. Unsaved takes: `beforeunload`, route-change confirm, mode/history/discard confirms.

No upload-management dashboard.

## 3. Storage architecture and rationale

**Chosen for this checkpoint:** Postgres metadata (`parle_chapters`) + AES-256-GCM encrypted objects on a private local filesystem (`CHAPTERS_MEDIA_ROOT`, default `data/chapters-media/`, gitignored). Runtime `CREATE TABLE IF NOT EXISTS` matches Moments. Migration `0018_parle_chapters.sql` exists for synthetic clusters only. `scripts/migrate.js` **skips 0018** unless `PARLE_SYNTHETIC_LOCAL=1`, so accidental Neon apply is blocked.

**Why not R2 in this checkpoint:** R2 remains the preferred production object store (no egress fee, Standard storage currently **US$0.015 / GB-month**, 10 GB-month free, Class A **US$4.50 / million**, Class B **US$0.36 / million**; Cloudflare announced Standard storage **US$0.0185 / GB-month** for new PAYG from 1 Jan 2027). Activating it would create a paid (or account-tied) resource, which is not authorized. Local encrypted files give real persistence, owner-scoped keys, delete/purge and encryption-at-rest without new vendors.

**Why not Postgres BYTEA:** 80 MB recordings would bloat backups and connections. **Why not public CDN URLs:** Chapters media must stay owner-only. Playback is an authenticated GET that streams decrypted bytes with `Cache-Control: private, no-store`.

Future R2 mapping: keep `object_key`, swap `chaptersMediaStore` put/get/delete for private bucket + server-side encryption (or continue app-level `encb:v1:`), never expose the bucket publicly.

No separate preview transcodes. Thumbs are CSS discs.

## 4. Actual supported persistence capabilities

Verified on `http://127.0.0.1:3188` (synthetic cluster):

| Capability | Status |
| --- | --- |
| Save video and audio-only | Yes |
| Optional title / untitled | Yes |
| Multiple recordings the same calendar day | Yes |
| Survive refresh | Yes |
| Survive logout + login | Yes |
| Second authenticated browser context | Yes (cross-account 404) |
| Survive Next hot reload while the synthetic cluster stays up | Yes (files + Postgres) |
| Survive **full** `p1-dev-serve` restart | **No** — synthetic Postgres is ephemeral; do not treat that as cloud durability |
| Independent of Chat sessions | Yes |
| Production R2 | **Not activated** |

## 5. Recording metadata

Stored per chapter:

- `id` (UUID)
- `user_id` (owner)
- `mode` (`video` \| `audio`)
- `mime`
- `duration_ms` / listed `durationSec`
- `byte_size`
- `title_enc` (AES-GCM text, or null)
- `recorded_at` (capture start, not upload completion)
- `object_key` (`{userId}/{chapterId}.enc`)
- `idempotency_key` (unique per user when present)
- `created_at` (insert time)

Example from Playwright: `durationMs` 1452 vs `createdAt` ~4s later; `recordedAt` is the capture clock.

## 6. Private playback behaviour

- `GET /api/chapters/:id/media` requires the session user to own the row.
- Decrypted bytes, `Content-Type` from stored mime, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store, no-cache, must-revalidate`.
- Native `<video>` / `<audio>` controls. No autoplay-with-sound. `controlsList="nodownload"` is a hint only.
- Fixtures are labelled and are not saved media.
- No third-party media beacons.

**Unavoidable limits:** a browser that has already buffered the response may keep bytes until the tab or disk cache is cleared. We cannot remotely erase copies the user downloaded. Short-lived in-memory object URLs are used only for **unsaved** review.

## 7. Privacy and encryption guarantees

- Camera/mic only after the logo tap; MediaRecorder only after Start (P3.7c.2, still true).
- No upload until Save.
- Auth required for POST/GET/DELETE.
- Titles: `enc:v1:` via existing journal key (`DATA_ENCRYPTION_KEY`).
- Media: `encb:v1:` + IV + GCM tag + ciphertext. Disk files are not playable webm.
- Path jail on object keys.
- Chapters APIs do not `console.log` buffers or titles.
- No transcription, face analysis, emotion, biometrics, AI titles, or memory extraction.
- Recorder hook still has no `fetch`. UI talks only to `/api/chapters` and historical `/api/journal` counts, not `/api/chat`.

## 8. Account isolation verification

Owner-scoped SQL (`id AND user_id`). Cross-account `GET` list, `GET` metadata, `GET` media and `DELETE` returned **404** for `testuser_b` against `testuser_guest_empty`’s id. Unauthenticated POST returned **401**. Hiding rows in the UI is not the control.

## 9. Individual and account deletion behaviour

Individual delete: confirm “Delete this chapter?” / “Delete forever”. Object file is removed first; metadata row is removed only after a successful object delete (`ENOENT` counts as already gone). Failed media delete does not report success. After refresh the row stays gone and media GET is 404.

There are no separate preview files.

Account deletion (`DELETE /api/user/account` with `confirm === 'DELETE MY ACCOUNT'`): `purgeChaptersForUser` removes the user’s media directory, then `DELETE FROM users`. Cascade would drop rows but **not** files; purge is first. Verified with synthetic users in the integration test (not historical accounts). Settings UI does not yet call this endpoint.

**Backup / delayed delete:** local disk has no versioning. Future R2 versioning or object-lock would delay true erasure; that is not configured. Previously downloaded copies cannot be erased.

## 10. Upload failure and recovery behaviour

| Situation | Behaviour |
| --- | --- |
| Network / 5xx | Blob remains; retry; same idempotency key |
| Duplicate / concurrent save | Unique `(user_id, idempotency_key)`; second insert rolls back extra object |
| Invalid mime / audio-video mismatch | 400, no object |
| Duration outside 200ms–5:02 | 400 |
| Body over `CHAPTERS_MAX_BYTES` (80 MB default) | 413 / destroy stream |
| Incomplete `.part` files | Swept after 1 hour |
| Insert after object write fails | Object deleted |
| Quota `CHAPTERS_MAX_PER_USER` (200) | 429 |
| Rate `chaptersSave` 20/min | 429 |
| Expired session | 401; take still on device |

Interrupted TCP leaves `.part` or no row; incomplete objects are not listed as saved.

Duration is taken from the client header (stopwatch), not a container parse. Size and mime are still server-enforced.

## 11. Actual measured recording sizes

**Synthetic Playwright (canvas + oscillator, Edge, not a laptop camera):**

| Sample | Duration | Bytes | Mime |
| --- | --- | --- | --- |
| P3.7c.3 saved video | 1452 ms | **24,544** | video/webm |
| P3.7c.2 2.00s cap | 2000 ms | 33,469 | video/webm |

Source: `docs/phase3/p37c3/screenshots/synthetic-saved-sizes.json`.

**Order-of-magnitude hardware (unchanged from P3.7c.2, 720p/24fps WebM):**

| Length | Video | Audio-only |
| --- | --- | --- |
| 1 minute | ~5–12 MB | ~0.5–1.5 MB |
| 3 minutes | ~15–35 MB | ~1.5–4 MB |
| 5 minutes | ~25–60 MB | ~2.5–7 MB |

Accepted saves still respect the **five-minute** client cap plus 2s slack and **80 MB** server cap.

## 12. Estimated operational costs

Pricing from Cloudflare R2 docs as of 13 Dec 2026. **No R2 bill was incurred.**

**Assumptions (stated, not measured usage):** 8 saved chapters per active user per month; 70% video / 30% audio; mean length 2 minutes; planning sizes 8 MB/min video and 1 MB/min audio; 2 playbacks per saved chapter per month; Standard class; no Infrequent Access.

Per user per month ≈ 8 × (0.7×16 MB + 0.3×2 MB) ≈ **94 MB** new storage.

| Active users | 1 month stored | 6 months | 12 months |
| --- | --- | --- | --- |
| 10 | ~0.9 GB | ~5.7 GB | ~11.3 GB |
| 50 | ~4.7 GB | ~28 GB | ~57 GB |
| 100 | ~9.4 GB | ~57 GB | ~113 GB |
| 1,000 | ~94 GB | ~566 GB | ~1.13 TB |

R2 Standard: first **10 GB-month** and **1M Class A / 10M Class B** free. Storage over free: **$0.015 / GB-month** ( **$0.0185** for new PAYG in 2027). Egress **$0**. Deletes are free.

At 10–50 users for a year, storage often stays near or under the free 10 GB if people delete, or a few dollars if they do not. At 1,000 users retaining a year of media, storage alone is on the order of **~$17/month at year-end stock** (1.13 TB × $0.015), plus Class A/B for uploads and plays — still compatible with a **US$5/month** planning target only at **small** cohorts, not at 1,000 heavy retainers.

Local development cost: disk only.

## 13. Storage-abuse safeguards

Server-side (not only the browser):

- Auth on every mutating and media route
- Mime allowlist
- Mode/mime consistency
- Duration bounds
- 80 MB body cap
- 200 chapters per user (env)
- Save rate 20/min
- Idempotency
- Encrypted objects, no public listing
- Abandoned `.part` sweep
- Object-path jail

Client five-minute cap remains. Daily free-tier caps are **off**.

## 14. Future freemium compatibility

Today: unlimited saves within quota/rate for development.

Later, without rewriting storage:

- Count `recorded_at` per UTC day for “one free save”
- Credits on extra `POST /api/chapters` only
- Playback and DELETE stay free
- `CHAPTERS_MAX_PER_USER` / `CHAPTERS_MAX_BYTES` already env-driven

Work still required: product copy, balance ledger, purchase, timezone rules, grandfathering. **Not started.**

## 15. Actual verification results

**Kinds of evidence**

| Kind | Used |
| --- | --- |
| HTTP + Playwright browser | Yes, `127.0.0.1:3188` |
| Synthetic MediaStream | Yes (canvas/oscillator) |
| Mocked storage | One Playwright **failed Save** intercept; retry hit real API |
| Real persistent **dev** storage | Yes: encrypted files + synthetic Postgres |
| Real cloud (R2/S3) | **No** |
| Physical camera / Safari / phone OS | **No** |

| # | Requirement | Result |
| --- | --- | --- |
| 1 | Save video | Pass |
| 2 | Save audio-only | Pass |
| 3 | Untitled save | Pass (audio) |
| 4 | Titled save | Pass (“Quiet evening”) |
| 5 | Original timestamp | Pass (`recordedAt` ≠ `createdAt`) |
| 6 | Duration and size | Pass (1452 ms, 24544 B) |
| 7 | Same-day multiples | Pass |
| 8 | Refresh | Pass |
| 9 | Logout / login | Pass |
| 10 | Other session isolation | Pass (404) |
| 11 | Full serve restart | **Not claimed** (ephemeral PG) |
| 12–13 | Play saved video/audio | Pass (synthetic webm) |
| 14–16 | Cross-account / unauth | Pass |
| 17 | Invalid mime / over-duration | Pass (400) |
| 18–20 | Fail, retry, lock, idempotency | Pass (UI + int) |
| 21–24 | Delete + media gone + refresh | Pass |
| 23 | Preview derivatives | N/A (CSS only) |
| 25 | Partial delete recovery | Int: object before row; ENOENT treated gone |
| 26 | Account purge | Int: synthetic user; files removed |
| 27 | Orphan `.part` | Int sweep |
| 28 | Abuse limits | Pass |
| 29 | No upload before Save | Pass (fail intercept only after Save) |
| 30–31 | No AI/logs of media | Pass (source + no chapter consoles) |
| 32–33 | Journal / chat / moments HTTP | Pass (200 on 3188) |
| 34 | Desktop + Pixel 5 viewport | Pass (viewport, not a phone) |
| 35 | Integrity `p33h-integrity-1` | Pass |

P3.7c.2 cap, track cleanup and independence from Chat remain unit-tested. Hardware Safari/iPhone still **unverified**.

## 16. Desktop and mobile screenshots

Synthetic content only. Paths under `docs/phase3/p37c3/screenshots/`:

- `desktop-review-before-save.png` / `mobile-review-before-save.png`
- `desktop-saving.png` / `mobile-saving.png`
- `desktop-saved-playback.png` / `mobile-saved-playback.png`
- `desktop-saved-collection.png` / `mobile-saved-collection.png`
- `desktop-audio-playback.png` / `mobile-audio-playback.png`
- `desktop-save-failed.png` / `mobile-save-failed.png`
- `desktop-delete-confirm.png` / `mobile-delete-confirm.png`
- `desktop-after-delete.png` / `mobile-after-delete.png`

Approved charcoal / lavender / Parlé mark. Desktop: capture left, history right. Mobile: capture above history. Chat composer not present.

`desktop-after-delete.png` may still show the leaving playback frame for a moment; the list already dropped the video row. Reload 404s the media.

## 17. Changed files (this checkpoint)

- `lib/parle/chaptersDb.js`
- `lib/parle/chaptersMediaStore.js`
- `lib/parle/chaptersLimits.js`
- `lib/security/encryption.js` (`encryptBytes` / `decryptBytes`)
- `lib/rateLimiter.js` (`chaptersSave`)
- `pages/api/chapters/index.js`
- `pages/api/chapters/[id].js`
- `pages/api/chapters/[id]/media.js`
- `pages/api/user/account.js`
- `components/parle/ParleChapters.js`
- `database/migrations/0018_parle_chapters.sql`
- `scripts/p1-dev-serve.js`
- `scripts/migrate.js` (skip unauthorized 0018)
- `tests/helpers/syntheticLocalDb.js`
- `tests/unit/p37c3Chapters.int.test.js`
- `tests/unit/encryptionDecryptFailed.test.js`
- `tests/unit/p37c2ChaptersRecorder.test.js`
- `tests/e2e/p37c3-chapters-save.spec.js`
- `.env.example`
- `.gitignore` (`data/chapters-media/`)
- `docs/phase3/p37c3/REPORT.md` and screenshots

Conversational, extract, compiler and safety files were not modified for this checkpoint.

## 18. Integrity verification

`node --test tests/unit/integrityManifest.test.js` — pass.

- Overlay `p22c-0.5` — unchanged
- Manifest `p33h-integrity-1` — unchanged
- Extract `p33g-extract-0.1` — unchanged
- Conservative compiler — unchanged
- Historical production combined `f5a3aa98…` — unchanged

P3.8 and production release blockers remain active.

## 19. Required external infrastructure or founder actions

**Not done and still requiring separate authorization:**

1. Cloudflare account + private R2 bucket (Block all public access).
2. Server-only credentials; never `NEXT_PUBLIC`.
3. Production/rehearsal `CHAPTERS_MEDIA` adapter pointing at R2.
4. Apply `0018` (or equivalent) to a named non-production database when ready — **not** production Neon now.
5. Set `DATA_ENCRYPTION_KEY` wherever Chapters should encrypt (already required for journal).
6. Optional: lifecycle rules, backup retention policy, monitoring of GB and Class A/B.
7. Wire account-deletion UI to `DELETE /api/user/account` with the confirm phrase.

Local: `P1_HTTP_PORT=3188 node scripts/p1-dev-serve.js` already sets `CHAPTERS_MEDIA_ROOT` under the cluster data dir.

## 20. Remaining defects and limitations

- Local files ≠ R2. Do not call this cloud-verified.
- Synthetic Postgres dies with `p1-dev-serve` stop.
- Duration is client-reported; a hostile client can under-report length up to the 80 MB cap.
- No resumable multipart upload; retry sends the whole blob.
- `controlsList="nodownload"` is not a security boundary.
- After-delete exit animation can still show the old title for a frame.
- Account-delete API is not in Settings.
- Real camera, Safari, iOS, Android Chrome: unverified.
- Oversized 413 not exercised with an 80 MB Playwright body (limit exists in `readRawBody`).
- P3.7c.4 timeline design not started.

## 21. Recommendation for P3.7c.3 acceptance and P3.7c.4 scope

**Accept P3.7c.3** for isolated local development: users can save, leave, return, play and delete private chapters, with owner checks on the API.

**Do not** activate paid storage or apply 0018 to production.

**P3.7c.4** (when authorized): personal timeline presentation, richer day grouping/empty states, and any playback-scrubbing polish — without changing storage contracts if possible. Optional later: R2 adapter behind the same `object_key` interface.

Stop. Next checkpoint is not started.
