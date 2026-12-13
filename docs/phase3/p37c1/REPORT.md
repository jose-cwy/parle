# P3.7c.1 — Chapters: Product Foundation and Responsive Experience

## 1. Verdict

**PASS for the authorized checkpoint.** A standalone Chapters surface now replaces Journal in the active product navigation. Desktop landscape (~60/40) and mobile portrait layouts are live in the local development app. Historical written journal rows remain encrypted, owned, retrievable and deletable through an unobtrusive archive at `/journal`. Real recording, upload, playback of user media, paid storage and freemium enforcement were **not** implemented.

## 2. Existing architecture and Journal dependency findings

Journal was a Haven AppShell route (`/journal`, protected), not a Canvas/Chat mode. Persistence is the `diary` table: encrypted `content`, unique `(user_id, entry_date)`, `ON DELETE CASCADE` from `users`. APIs: `GET/POST /api/journal`, `GET/PUT/DELETE /api/journal/[id]`. P3.7b made `entry_date` the calendar identity and added accurate privacy copy plus UI deletion.

Moments remains Canvas-only (`/moments`). Quotes remains `/quotes`. Chat remains `/chat` with overlay `p22c-0.5`. Canvas sidebar never linked Journal.

**Replacement choice:** add `/chapters` as a new protected AppShell route; keep `/journal` as archive-only (read + delete, no compose). No schema change. Journal POST/PUT APIs remain for ownership tests and existing data; the UI no longer creates or edits pages.

## 3. Implemented standalone Chapters experience

- Route: `/chapters` (`pages/chapters.js` → `ParleChapters`).
- Protected like Home/Quotes. Guests redirect to login.
- Main nav label **Chapters** (Home, Chat, Chapters, Quotes). Dashboard quick access points at `/chapters`.
- Independent of Chat: no composer, no Canvas sidebar, no `/api/chat`.
- Original circular `ParleMark` is the primary capture control.
- Video / Audio only mode selection.
- Empty collection vs development fixtures (`/chapters?preview=1`, non-production only).
- Capture-appearance and playback-appearance states, labeled as previews.

## 4. Desktop and mobile design decisions

Chapters uses Canvas charcoal identity, not Haven cream: background `#19191D`, lavender `#C5B7E3`, text `#F2F0F5` / `#BDB9C6`, dividers `#343239`, Cormorant headings.

**Desktop (≥960px):** two columns, capture ~60%, timeline ~40%. App rail stays so users can return Home / Chat / Quotes.

**Mobile:** capture stack on top, timeline below, 44px targets, extra bottom padding above the tab bar.

No ivory theme, no extra cards, no camera-icon record button.

## 5. Historical Journal preservation strategy

| Action | Status |
| --- | --- |
| Silent delete of `diary` rows | Not done |
| Text compose / Save today | Retired from UI |
| GET list + DELETE | Preserved |
| Encrypted at rest / owner-only | Unchanged |
| Account deletion cascade | Unchanged (`diary.user_id` CASCADE) |
| Competing “prefer to write” | Not offered |

`/journal` is labeled **Past writing**, linked from Chapters only when the account has at least one written row. APIs still allow POST/PUT so existing integration tests and recovery tooling are not destroyed; the product UI does not call them.

## 6. Actual supported interactions versus future presentation states

**Supported now**

- Open Chapters from app navigation.
- Switch Video / Audio only (UI state only).
- Open/close recording *appearance* (no `getUserMedia`, no `MediaRecorder`).
- Open fixture playback *appearance* (no media).
- Return Home; open Chat and Moments.
- Read/delete historical written pages at `/journal`.

**Not supported (must not be inferred from screenshots)**

- Camera/microphone capture.
- Pause/resume, save, discard, titles, duration of real media.
- Upload, authenticated playback of files, deletion of recordings.
- Credits, daily caps, payments.

## 7. Recommended recording architecture (P3.7c.2+)

Client-only MediaRecorder on explicit tap.

- Video: `getUserMedia({ video: true, audio: true })`; prefer `video/webm` then Safari `video/mp4`.
- Audio-only: microphone only; same container fallback.
- Visible rec state, elapsed time, hard stop at 300s.
- Pause/resume when `MediaRecorder.pause` exists; otherwise hide pause.
- Hold blob in memory until explicit Save (later checkpoint). Record again / Discard drop the blob.
- Never start capture on page load. Never upload before Save.
- Keep Chapters off the conversational stack (no transcription, faces, biometrics).

## 8. Recommended private storage architecture (P3.7c.3, not activated)

**Recommend Cloudflare R2** for object bytes, Postgres for metadata only.

Why R2 vs current stack:

- Parlé already uses Postgres + AES-GCM (`enc:v1:`) for text. Video blobs do not belong in Neon.
- R2 is S3-compatible, no egress to Cloudflare Workers, cheap at small scale.
- Alternatives: AWS S3 (higher egress), Vercel Blob (convenient but weaker cost control / lock-in), storing in Postgres (unsafe at video size).

Proposed later shape (no migration now):

- Table e.g. `chapters` (`id`, `user_id`, `mode`, `duration_ms`, `title_enc`, `object_key`, `preview_key`, `byte_size`, `created_at`) with owner RLS-equivalent API checks.
- Upload: authenticated POST → short-lived signed PUT to a private bucket; object key `chapters/{userId}/{uuid}`.
- Playback: authenticated GET → short-lived signed GET; no permanent public URLs.
- Encryption: R2 SSE + application wrapping of object keys; titles encrypted like journal text.
- Delete: delete objects then row; account delete must drain objects then CASCADE metadata.
- Interrupted upload: incomplete multipart abort; no row until complete.
- Abuse: max 5 minutes, max bytes, later configurable daily count.

**Do not create the bucket or spend money in this checkpoint.**

## 9. Estimated operational costs

Assumptions for a small early cohort (order-of-magnitude, not a quote):

- ~40 saved recordings/month, average 2 minutes, ~12 MB/min compressed 720p ≈ 1 GB stored after a few months.
- R2 storage ≈ $0.015/GB-month → well under $1 at 1–10 GB.
- Class A/B operations at this volume are cents.
- Egress via Worker signed GET is typically $0 in the R2-to-Worker path; avoid public S3-style egress.

**Other costs besides storage:** Cloudflare account if not already used; Worker or Next API CPU for signed URLs; Postgres row storage (tiny); transcoding if ever added (do not add); bandwidth if a non-R2 origin is used; support/moderation is N/A because there is no sharing.

US$5/month is a realistic **headroom** budget at small scale if recordings stay short and uncompressed intermediates are not kept. It is not a commitment to spend.

## 10. Privacy and security considerations

Non-negotiables for later checkpoints: explicit permission, no background capture, visible recording state, no auto-upload, owner-only access, encryption at rest, no public playback URLs, reliable delete, no recording content in logs/analytics, no AI on Chapters.

Current UI copy does not claim recordings are saved or encrypted, because they are not. Journal privacy copy remains accurate for written pages only.

Fixtures cannot appear as production records (`NODE_ENV !== 'production'` and `?preview=1`).

## 11. Future freemium compatibility

Do not encode “one free per day” in the client. Keep a later server policy (`max_free_per_local_day`, credit grant) beside save authorization. Playback and delete stay free. This checkpoint stores no balances and applies no caps so local testing can repeat.

## 12. Actual verification results

| # | Check | Result | How |
| --- | --- | --- | --- |
| 1 | Chapters from main app | Pass | Playwright `/dashboard` → `a[href="/chapters"]` |
| 2 | Independent of Chat | Pass | No `.parle-chat-layout` on `/chapters`; `/chat` still loads |
| 3 | Journal replaced in nav | Pass | AppShell href `/chapters`; no primary `/journal` link |
| 4 | Historical writing not lost | Pass | `/journal` archive + GET/DELETE; p37b e2e |
| 5–6 | Desktop / mobile layouts | Pass | chromium + Pixel 5 |
| 7 | Original Parlé logo | Pass | `ParleMark` capture control |
| 8 | Video / audio selection | Pass | radios |
| 9–10 | Empty + fixture timeline | Pass | `/chapters` and `?preview=1` |
| 11 | Recording vs playback appearance | Pass | labeled previews |
| 12–14 | Contrast, no overflow, no overlap | Pass with notes | charcoal page; mobile capture fits above tab bar |
| 15–17 | Home, Chat, Moments, auth | Pass | e2e |
| 18 | Frozen integrity | Pass | `integrityManifest.test.js` |

**Executed browser tests (not inspection):** Playwright against `http://127.0.0.1:3188` (`p1-dev-serve`).

- `tests/e2e/p37c1-chapters.spec.js` chromium + mobile: 4 passed.
- `tests/e2e/p37b-journal.spec.js` chromium + mobile: 4 passed.

**Source inspection:** `tests/unit/p37c1Chapters.test.js`, inventory, integrity.

Real recording/upload/playback of user media: **not claimed**.

## 13. Desktop and mobile screenshots

Captured from the local app (synthetic fixtures only).

**Desktop**

- Empty + video: `screenshots/desktop-empty-video.png`
- Empty + audio: `screenshots/desktop-empty-audio.png`
- Populated timeline: `screenshots/desktop-populated.png`
- Landscape layout: `screenshots/desktop-landscape.png`
- Populated audio: `screenshots/desktop-populated-audio.png`
- Recording appearance: `screenshots/desktop-recording-presentation.png`
- Playback appearance: `screenshots/desktop-playback-presentation.png`

**Mobile (Pixel 5)**

- Empty + video: `screenshots/mobile-empty-video.png`
- Empty + audio: `screenshots/mobile-empty-audio.png`
- Populated: `screenshots/mobile-populated.png`
- Populated audio: `screenshots/mobile-populated-audio.png`
- Recording appearance: `screenshots/mobile-recording-presentation.png`
- Playback appearance: `screenshots/mobile-playback-presentation.png`

## 14. Changed files

- `pages/chapters.js`
- `components/parle/ParleChapters.js`
- `lib/parle/chaptersFixtures.js`
- `styles/parle-chapters.css`
- `pages/_app.js`
- `lib/routes.js`
- `lib/parle/chatNavigation.js`
- `components/AppShell.js`
- `components/haven/HavenJournal.js`
- `components/haven/HavenPageTopbar.js`
- `components/haven/HavenDashboard.js`
- `components/ParleNavSidebar.js`
- `components/landing/MarketingNav.js`
- `components/landing/HeartstringsMenu.js`
- `components/landing/LandingMenuSheet.js`
- `components/landing/JournalToolTabs.js`
- `tests/unit/p37c1Chapters.test.js`
- `tests/unit/p37ReflectionInventory.test.js`
- `tests/e2e/p37c1-chapters.spec.js`
- `tests/e2e/p37b-journal.spec.js`
- `docs/phase3/p37c1/REPORT.md`
- `docs/phase3/p37c1/screenshots/*`

## 15. Integrity verification

Unchanged:

- Development overlay `p22c-0.5` SHA `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2`
- Integrity manifest `p33h-integrity-1`
- Conservative extractor `p33g-extract-0.1` SHA `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- Frozen compiler SHA `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- Memory-processing SHA `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28`
- Historical production combined `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`

`tests/unit/integrityManifest.test.js` passed. No prompt, extractor, compiler or memory-lifecycle edits.

## 16. Outstanding limitations

- No real camera/microphone, blob, upload or media playback.
- Safari MediaRecorder quirks deferred to P3.7c.2.
- Journal POST/PUT still exist server-side; only the product UI retired compose.
- Haven cream chrome (rail, mobile header) remains around the charcoal page so the rest of the app stays consistent.
- P3.8 / production blockers from prior reports remain active.
- No paid R2 (or other) resources were created.

## 17. Recommended scope for P3.7c.2

Authorize separately:

1. Explicit permission + MediaRecorder capture (video primary, audio-only alternative).
2. Visible recording state, 5:00 cap, pause/resume where supported.
3. In-memory preview, record again, discard — **no save/upload**.
4. Honest failure copy for unsupported browsers.
5. Keep fixtures out of production paths.
6. Still no R2, schema, credits, transcription or AI.

Stop. P3.7c.2 is not started.
