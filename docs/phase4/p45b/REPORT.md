# P4.5b — Physical Device Verification

Date: 2026-12-20
Isolated HTTPS origin: `https://127.0.0.1:3243` and `https://172.20.10.3:3243`
No paid provider calls, production access, Neon, prompt changes, commits, or P4.6 work.

## 1. Verdict — NEEDS WORK

Desktop Chrome and Edge hardware checks ran on this Windows PC, and a Chapters review-playback defect was found and fixed. iPhone Safari was selected but not yet executed. Voice speech recognition was approved, but no spoken transcript was captured. P4.5 remains open.

## 2. Physical devices actually tested

- ASUS Zenbook 15 UM3504DA, Windows 10.0.26200, Google Chrome 158.0.8127.109, real webcam and microphone
- Same PC, Microsoft Edge 159.0.4402.72, real webcam and microphone

These are installed-browser hardware checks, not Playwright viewport emulation.

## 3. Compatibility defects discovered

Chapters review playback failed on real Chrome. The review player uses a `blob:` URL. CSP had `default-src 'self'` and no `media-src`, so Chrome rejected the blob with `Media load rejected by URL safety check`. Saved playback from `/api/chapters/.../media` already worked.

## 4. Changes implemented

- `middleware.js` now sets `media-src 'self' blob:`
- Added `tests/unit/p45bCspMedia.test.js`
- Restarted the isolated HTTPS origin so the new certificate and CSP were served

Duration, upload, privacy, and ownership checks were not weakened.

## 5. Actual test results

Desktop Chrome:
- Chat load, guest stub send, crisis 1767: pass
- Voice button available and listening UI opened: pass
- Spoken review/send: not executed
- Video preview, explicit Start, pause, resume, finish: pass
- Review playback after fix: pass
- Save and saved playback: pass
- Audio-only record, review play, save: pass

Desktop Edge:
- Video review and saved playback after fix: pass
- Audio-only record, review, save: pass

Targeted regressions:
- Unit: 39/39
- Playwright Chapters/Voice: 37 passed, 1 skipped, 0 failed

The isolated HTTPS service is still running for iPhone testing. Certificate removal and shutdown have not been done yet.

## 6. Unavailable devices and outstanding coverage

- iPhone Safari: selected, not yet tested. Need model, iOS, Safari version, keyboard, rotation, Voice, Chapters, permissions, interruption, Moments, Journal
- Android Chrome: not selected
- Desktop Safari: not selected and unavailable on this Windows PC
- Physical Voice transcript on desktop: outstanding
- Desktop Edge Chat/Settings/keyboard: outstanding

## 7. Frozen integrity verification

`allMatch: true`

- conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
- safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
- extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

## 8. Recommended next action

Founder tests iPhone Safari on `https://172.20.10.3:3243/chat` using the checklist in `docs/phase4/p45a/CHECKLIST.md`, after trusting the current `.cache/p45a-device/p45a-device.cer`. Then complete desktop Voice by speaking a short synthetic phrase. Do not start P4.6.
