# P3.7c.4 — Chapters: Personal Timeline and Historical Playback

## 1. Verdict

**PASS for the authorized local-development checkpoint**, with the verification caveats in §14 and §18.

Saved Chapters now form a month-grouped personal timeline. Video entries can show a **circular still taken from the actual recording**. Audio entries use a branded ring, not a photograph. Playback stays in the left (desktop) / upper (mobile) well, uncropped. List metadata does not download full recordings.

This is not cloud, Safari, or hardware verification. P3.7c.3 storage-hardening items remain **open** (§19).

## 2. Implemented personal timeline

“Your chapters” is a chronological library:

- Newest first, grouped by **month and year** in the user’s locale.
- Each row: circular preview, optional title (or the local date if untitled), date, time, duration, Video/Audio.
- Long titles ellipsize.
- Selected row is highlighted; choosing another chapter plays it without leaving the page.
- Empty copy: “Your first chapter starts whenever you’re ready.”
- Loading and failed-list states with retry.
- Historical Journal link unchanged when written pages exist.

No mood scores, streaks, search, or Chat chrome.

## 3. Genuine thumbnail functionality

On Save of a **video**, the client captures a 256×256 JPEG still from the review `<video>` (center square, `object-fit` cover in the circle only). It POSTs to `/api/chapters/:id/thumb`.

If capture fails, the chapter still saves; the row uses a CSS disc until a still exists. Opening a saved video that has no thumb may upload a still from the already-loaded playback frame (no extra full-file download for the list).

Audio never gets a photo.

Historical rows without thumbs stay listable and playable.

Measured still (synthetic canvas recording): **1,913 bytes**, `image/jpeg` (`screenshots/synthetic-thumb-size.json`). The populated desktop capture shows a lavender disc that matches the synthetic face-circle, distinct from fallback discs on API-seeded non-decodable videos.

## 4. Thumbnail architecture and rationale

No ffmpeg and no paid transcode.

| Piece | Role |
| --- | --- |
| `chaptersThumb.js` | Canvas still from element or blob |
| `PUT` `{userId}/{id}.thumb.enc` | Same encrypted filesystem as recordings |
| `GET/POST /api/chapters/:id/thumb` | Owner-only stills, max 256 KB, jpeg/png/webp magic-byte check |
| List `hasThumb` | `fs.access` only — **not** a media download |

Timeline `<img loading="lazy" src="/api/chapters/:id/thumb">`. Full `GET .../media` only on playback.

## 5. Thumbnail privacy and encryption guarantees

- Same `DATA_ENCRYPTION_KEY` AES-GCM (`encb:v1:`) as recordings.
- Auth required; unauthenticated GET **401**; other account **404** (desktop Playwright).
- `Cache-Control: private, no-store`.
- No public URLs, no analytics of stills.
- Delete chapter unlinks `.thumb.enc` then the row. Account purge removes the user directory (recordings + thumbs).
- Authorization is not weakened for thumbs.

Logged-out browsers cannot fetch thumbs. Copies already decoded in a tab cannot be remotely erased.

## 6. Thumbnail storage and processing costs

No paid processor. CPU is a single canvas draw at save (or first play).

| Item | Estimate |
| --- | --- |
| Still size (synthetic) | ~2 KB JPEG |
| Comfortable real face still | ~8–40 KB |
| Extra storage vs a 5-minute video | << 1% |
| List overhead | N metadata rows + lazy still GETs, not N videos |
| Future R2 | +1 Class A PUT and +1 Class B GET per video still; stills stay inside the US$5 small-cohort story from P3.7c.3 |

Cleanup: delete/purge already covers thumbs. Abandoned `.part` sweep includes `*.thumb.enc.part`.

## 7. Audio-only presentation

Concentric lavender rings (`parle-chapters__wave`) on a dark disc. Immediately distinct from video stills and fallback discs. No transcript.

## 8. Chronological organization

`recorded_at` only (not upload time). SQL `ORDER BY recorded_at DESC, created_at DESC`. Groups keyed `YYYY-MM` in **local** time. Multiple takes the same day are separate rows. Untitled rows use the date as the heading, not a generated name like “Video chapter”.

## 9. Historical playback experience

- Left/upper well: large **rectangular** video (`object-fit: contain`) or audio player + ring. Not a circular crop of the movie.
- Native controls: play, pause, seek.
- Date, time, duration, title.
- Back to capture.
- `pauseOtherMedia` so live preview is the only concurrent video, and history players pause each other.
- Missing/broken media: “This chapter could not be played.” (seeded fake webm in tests).
- No autoplay with sound.

## 10. Desktop and mobile behaviour

Desktop: capture/playback left, independently scrolling timeline right.

Mobile: capture above history; opening a chapter scrolls the well into view.

Touch targets remain pill rows (~72px). No Chat composer.

## 11. Recording-loss prevention

Unchanged confirms when leaving an unsaved take for history, mode switch, discard, retake, or route change. `beforeunload` still set. Cleanup still stops tracks.

## 12. Recording and thumbnail deletion behaviour

Confirm dialog, then DELETE. Media object first, then thumb, then row. Failed media delete is not reported as success.

Selection clears before the request so the old title does not sit in the well as a live player. Desktop e2e: after delete + reload, “Quiet evening” is gone and thumb GET is **404**.

## 13. Larger-collection performance

List is JSON metadata + `hasThumb` flags. Stills are small and lazy. Opening Chapters does not fetch every `.enc` video. Five extra seeded rows plus real saves remained usable in the scrollable aside.

## 14. Actual verification results

| Kind | Used |
| --- | --- |
| Playwright Edge desktop `127.0.0.1:3188` | **Pass** (full spec file, 26s) |
| Playwright Pixel 5 viewport | UI screenshots from an earlier complete pass; a later rerun hit **login 429** |
| Integration (encrypted thumbs, cross-user, delete, purge) | Pass |
| Unit (month groups, mime magic) | Pass |
| Integrity `p33h-integrity-1` | Pass |
| Mocked R2 | No |
| Physical camera / Safari / iPhone | **No** |

| # | Scenario | Result |
| --- | --- | --- |
| 1–3 | Real still for saved video; audio rings | Pass (synthetic stream) |
| 4–5 | Rows without thumbs + fallback | Pass (API-seeded videos) |
| 6–11 | Months, timestamps, same day, long title, untitled | Pass |
| 12–13 | Larger list without downloading all videos | Pass |
| 14–18 | Play video/audio, switch, no dual play | Pass (native controls) |
| 19 | Back to capture | Pass |
| 20–21 | History while unsaved | In-app confirm still wired; not re-run in the shortened e2e |
| 22–24 | Delete recording + thumb; purge in int test | Pass |
| 25–26 | Cross-account / anon thumb | Pass on desktop |
| 27 | Thumb after refresh | Pass (`hasThumb` + img) |
| 28 | Failed playback of non-media bytes | Pass (error copy) |
| 29–31 | Layout / overflow | Pass in screenshots |
| 32–34 | Save path, journal/moments not retouched | Preserved; journal HTTP 200 in P3.7c.3 |
| 35 | Integrity | Pass |

## 15. Desktop and mobile screenshots

Under `docs/phase3/p37c4/screenshots/`:

Desktop: `empty`, `populated`, `mixed-months`, `video-playback`, `audio-playback`, `scrollable`, `fallback-or-history`, `delete-confirm`, `after-delete`.

Mobile: the same set.

`desktop-after-delete.png` may be a blank reload frame; the assertion was **zero** Quiet evening buttons after reload. `mobile-populated.png` is the capture well; `mobile-mixed-months.png` shows the stacked timeline.

Synthetic content only.

## 16. Changed files

- `lib/parle/chaptersThumb.js`
- `lib/parle/chaptersMediaStore.js`
- `lib/parle/chaptersDb.js`
- `lib/parle/chaptersLimits.js`
- `lib/parle/chaptersFixtures.js`
- `pages/api/chapters/[id]/thumb.js`
- `components/parle/ParleChapters.js`
- `styles/parle-chapters.css`
- `tests/unit/p37c4Timeline.test.js`
- `tests/unit/p37c4Thumbs.int.test.js`
- `tests/e2e/p37c4-chapters-timeline.spec.js`
- `tests/e2e/p37c1-chapters.spec.js` (empty copy)
- `docs/phase3/p37c4/REPORT.md` and screenshots

No conversational, extract, compiler, or safety file changes.

## 17. Integrity verification

`node --test tests/unit/integrityManifest.test.js` — pass.

Overlay `p22c-0.5`, manifest `p33h-integrity-1`, extract `p33g-extract-0.1`, conservative compiler, historical production combined `f5a3aa98…` — unchanged.

## 18. Remaining defects and limitations

- Stills are client-captured; a browser that cannot decode the review video will not mint a thumb (fallback disc).
- Center-square crop can still cut edges of a wide shot; playback is uncropped.
- API-seeded dummy bytes are not playable video (intentional in tests).
- Confirm-delete click is paired with an authenticated DELETE in e2e because a prior wait-on-fetch was flaky.
- `desktop-after-delete` screenshot can catch a blank reload.
- Mobile Pixel-5 rerun hit auth rate limits; viewport screenshots from the earlier pass still apply.
- No Safari/iOS/Android hardware, no R2.

## 19. Outstanding P3.7c.3 requirements

Still **open** (not claimed here):

1. Server-side duration of the actual container.
2. Concurrent quota and realistic byte caps.
3. Oversized-upload 413 with a real huge body.
4. Persistence across a full `p1-dev-serve` restart.
5. Settings UI account-deletion journey.
6. Save/delete/account-delete concurrency and orphans.
7. Physical camera/microphone.
8. Safari, iPhone, Android.
9. Private cloud storage.
10. Production migration / schema-creation safeguards.

## 20. Recommended P3.7c.5 verification scope

When authorized, treat P3.7c.5 as **release verification**, not a redesign:

- Durable local (or authorized rehearsal) storage across process restart.
- Server-side duration and 413.
- Settings account deletion including thumbs.
- Real camera on one desktop browser; separately, Safari/iPhone if a device is provided.
- Re-run timeline + save + delete on that stack.
- Do **not** activate R2 unless separately authorized.

Stop. P3.7c.5 is not started.
