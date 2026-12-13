# P3.7c.2 — Chapters: Recording Experience

## 1. Verdict

**PASS for the authorized checkpoint**, with the verification caveats in §10–11. Chapters now records video (camera + microphone) and audio-only on the user’s device, with live preview, explicit start, visible duration, pause/resume where the browser supports it, finish, review, retake and discard. Nothing is uploaded or saved to an account. Synthetic Playwright media exercised the flow on local Edge; **real camera hardware, Safari and iPhone were not run in this checkpoint.**

## 2. Implemented recording experience

Journey:

1. Open `/chapters`.
2. Choose Video or Audio only.
3. Tap the circular Parlé mark.
4. Browser permission prompt via `getUserMedia` (video+audio, or audio only).
5. Live preview. Status: “Camera ready · not recording” / “Microphone ready · not recording”.
6. **Start recording** is a second deliberate action. Preview does not record.
7. Elapsed time vs 5:00, red recording indicator.
8. Pause / Resume when `MediaRecorder.pause` exists; Finish always.
9. Auto-finish at the cap.
10. Review: native playback, optional title (local only), Record again, Discard (with confirm).
11. Copy states the take is **only on this device** and **not saved**.

Idle copy no longer claims recording is unavailable.

## 3. Video recording capabilities

- Constraints: user-facing camera, ideal 720×720 @ 24fps, microphone on.
- Circular live preview (`object-fit: cover`, mirrored).
- Review uses a taller rounded frame with `object-fit: contain` so the take is not cropped for playback.
- Mime preference: `video/webm` (vp9/vp8+opus), then `video/mp4`.
- Quality is personal-reflection, not production encode.

## 4. Audio-only recording capabilities

- `getUserMedia({ audio: true, video: false })` — no camera track.
- Same start / pause / finish / review / retake / discard model.
- Branded circular pulse instead of a live image.
- No transcription.

## 5. Review and playback experience

- Native `<video>` / `<audio>` controls (play, pause, seek). Users do not have to watch the whole take.
- Duration and mime shown.
- Optional title, max 80 characters, not persisted.
- No Save control that pretends to succeed. Copy: saving arrives later.
- Record again and Discard confirm when a take exists, so a new take cannot silently replace another.

## 6. Technical architecture and rationale

Kept recording out of Chat’s voice/transcription stack.

| Piece | Role |
| --- | --- |
| `lib/parle/chaptersRecorder.js` | Constraints, mime pick, pause detect, error mapping, 5:00 cap, stream stop |
| `lib/parle/useChaptersRecorder.js` | Stream, MediaRecorder, elapsed ticker, blob URL, cleanup |
| `ParleChapters.js` | Approved UI, confirms, history vs unsaved take |

Blobs stay in memory (`Blob` + `URL.createObjectURL`). Tracks stop on finish, discard, unmount and leave. No `/api/chapters`. Development-only `?maxSeconds=` for cap tests (ignored in production).

## 7. Recording reliability

Handled in this checkpoint:

- Permission denied → explanation, no capture.
- Missing/unreadable devices → unavailable copy.
- No `getUserMedia` / `MediaRecorder` → unsupported copy.
- Track `ended` while recording → stop into review or error.
- Mode switch with an unsaved take → confirm discard.
- Opening a synthetic history item while holding a take → confirm.
- Route change with an unsaved take → `beforeunload` + Next `routeChangeStart` confirm.
- Cap auto-stop.
- Pause hidden when the recorder cannot pause.
- Repeated takes after confirm.

## 8. Privacy and device cleanup verification

- No `getUserMedia` until the logo is tapped.
- No MediaRecorder until Start.
- Audio-only does not request video (unit + e2e: no live `<video>`).
- Playwright recorded **no** non-GET `/api/chapters`, upload, R2 or S3 requests.
- Discard/cleanup stops tracks and revokes object URLs.
- No transcription, face, emotion or biometric code.
- UI does not claim account storage or encryption of recordings.

## 9. Actual recording file sizes

**Measured (synthetic automation, not a laptop camera):** Playwright Edge, `canvas.captureStream(12)` + oscillator, `video/webm`, 2.00s cap → **33,469 bytes** (`screenshots/synthetic-size-sample.json`). That stream is nearly still and is **not** a size forecast for real faces.

**Expected real hardware** at the implemented 720p / 24fps WebM target (order of magnitude, VP8/VP9 + Opus):

| Length | Comfortable personal video | Audio-only |
| --- | --- | --- |
| 1 minute | ~5–12 MB | ~0.5–1.5 MB |
| 3 minutes | ~15–35 MB | ~1.5–4 MB |
| 5 minutes | ~25–60 MB | ~2.5–7 MB |

At a small early cohort (tens of saved takes per month, mostly under three minutes) object storage stays inside the **US$5/month** headroom discussed in P3.7c.1. No storage was activated here.

## 10. Browser compatibility findings

| Surface | What ran | Result |
| --- | --- | --- |
| Playwright Edge, desktop 1280×720 | Synthetic MediaStream | Preview, record, pause, finish, review, audio-only, deny, cap |
| Playwright Edge, Pixel 5 viewport | Same synthetic stream | Same flow; viewport only, not Android Chrome |
| Desktop Chrome (human, real camera) | Not run | Unverified |
| Safari macOS / iPhone | Not run | Unverified. Code prefers `video/mp4` when WebM is unsupported. |
| Android Chrome | Not run | Unverified |

Do not treat these Playwright passes as hardware compatibility. Safari often needs HTTPS (localhost is fine) and `video/mp4`; pause may be missing, in which case Pause is hidden.

## 11. Actual verification results

Executed against `http://127.0.0.1:3188`.

| # | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| 1–8 | Init, permissions, preview, start, duration, pause/resume, finish | Pass (synthetic) | p37c2 e2e |
| 9 | Five-minute cap | Pass via `?maxSeconds=2` | auto review |
| 10–12 | Video/audio review | Pass; native controls | screenshots |
| 13 | Audio-only no camera | Pass | no `.parle-chapters__live-video` |
| 14 | Seek | Native controls present | screenshot |
| 15–18 | Retake, discard confirm, keep, repeat | Pass | e2e |
| 19 | Navigation while unsaved | Source + `beforeunload` / route confirm | not a full browser leave matrix |
| 20 | Track cleanup | Hook stops tracks | source + unmount |
| 21 | Unsupported / deny | Deny pass; unsupported mapped in unit tests | screenshots |
| 22–23 | Desktop / mobile layout | Pass | screenshots |
| 24–26 | No record before start; no upload; no AI | Pass | e2e + source |
| 27 | Chat/Moments still reachable | p37c1 e2e after copy update | pass |
| 28 | Integrity | Pass | unit |

**Not claimed:** real webcam/microphone on a physical machine; Safari; iOS; Android Chrome; production.

## 12. Desktop and mobile screenshots

All from the local app with synthetic media.

**Desktop**

- Idle: `screenshots/desktop-idle.png`
- Camera preview: `screenshots/desktop-camera-preview.png`
- Active video: `screenshots/desktop-video-recording.png`
- Paused: `screenshots/desktop-paused.png`
- Video review: `screenshots/desktop-video-review.png`
- Audio-only recording: `screenshots/desktop-audio-recording.png`
- Audio review: `screenshots/desktop-audio-review.png`
- Permission denied: `screenshots/desktop-permission-denied.png`
- Discard confirm: `screenshots/desktop-discard-confirm.png`

**Mobile (Pixel 5 viewport)**

- Camera preview: `screenshots/mobile-camera-preview.png`
- Active recording: `screenshots/mobile-video-recording.png`
- Paused: `screenshots/mobile-paused.png`
- Review: `screenshots/mobile-video-review.png`
- Audio-only: `screenshots/mobile-audio-recording.png`
- Permission denied: `screenshots/mobile-permission-denied.png`
- Discard confirm: `screenshots/mobile-discard-confirm.png`

Walkthrough covered in `tests/e2e/p37c2-chapters-record.spec.js` (logo → preview → start → pause → finish → review → retake → discard → audio).

## 13. Changed files

- `lib/parle/chaptersRecorder.js`
- `lib/parle/useChaptersRecorder.js`
- `components/parle/ParleChapters.js`
- `styles/parle-chapters.css`
- `tests/unit/p37c2ChaptersRecorder.test.js`
- `tests/unit/p37c1Chapters.test.js`
- `tests/e2e/p37c2-chapters-record.spec.js`
- `tests/e2e/p37c1-chapters.spec.js`
- `docs/phase3/p37c2/REPORT.md`
- `docs/phase3/p37c2/screenshots/*`

## 14. Integrity verification

Unchanged:

- Overlay `p22c-0.5` SHA `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2`
- Manifest `p33h-integrity-1`
- Extractor `p33g-extract-0.1` SHA `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- Compiler SHA `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- Memory-processing SHA `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28`
- Historical production combined `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`

`tests/unit/integrityManifest.test.js` passed. No prompt, extractor, compiler or memory-lifecycle edits.

## 15. Remaining limitations

- No private save or upload (P3.7c.3).
- Optional titles are local to the review session only.
- Real-device Safari/iPhone/Android Chrome unverified.
- Synthetic canvas preview can look dark until the first frame.
- Journal POST/PUT APIs still exist server-side; compose remains retired in UI.
- Prior P3.8 / production blockers remain active.
- Freemium caps not implemented (intentional).

## 16. Recommended scope for P3.7c.3

Authorize separately:

1. Private object storage (R2 recommended) and owner-only metadata in Postgres.
2. Explicit Save from review; authenticated upload; no public URLs.
3. Encrypted titles; duration and mime already on the blob.
4. Reliable delete of objects + rows; account-deletion drain.
5. Timeline of **real** saved chapters, distinct from development fixtures.
6. Still no transcription, AI, credits, or paid activation until explicitly authorized.

Stop. P3.7c.3 is not started.
