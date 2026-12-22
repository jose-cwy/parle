# P4.5a — Device Compatibility and Hardware Test Preparation

Date: 2026-12-20
Branch: `recovery/phase4-restore`
Isolated stub origin: `http://127.0.0.1:3220`
Isolated device HTTPS origin: `https://127.0.0.1:3243` and current LAN URL in `.cache/p45a-device/runtime.json`
No paid provider calls, Neon, production access, commits, or P4.6 work.

Playwright Chromium, Firefox, and WebKit results are engine and viewport emulation only. They are not physical-device evidence. Playwright WebKit on Windows is not real Safari.

## 1. Verdict — COMPLETE

P4.5a is complete as compatibility preparation. Available automated browser tests passed, the demonstrated Chapters hide/background defect was fixed, unsupported capabilities have usable fallbacks, frozen integrity is unchanged, and a safe isolated HTTPS environment plus manual hardware checklist are ready. This does not constitute physical-device acceptance or closure of P4.5.

## 2. Browser compatibility findings

Cross-engine audit covered Chromium, Firefox, and WebKit at desktop 1280×720, tablet 768×1024, and mobile 390×844.

- Landing, guest Chat, composer visibility, keyboard focus, rotation, Moments, crisis 1767, and Chat/Focus return passed on all three engines after the guest-cap rerun. Combined matrix 9/9. Authenticated Settings and Chapters heading 3/3.
- Guest Chapters and Historical Journal correctly require login.
- Chromium exposes SpeechRecognition plus WebM and MP4 recording. Firefox has no SpeechRecognition and shows “Voice needs Chrome, Edge, or Safari on this device.” Firefox records WebM and not MP4. Typing remains available.
- Playwright WebKit on this Windows machine exposes neither SpeechRecognition, MediaRecorder, nor getUserMedia. Chapters shows the unsupported fallback. Real iPhone/Mac Safari still needs hardware testing.
- Paid server transcription stayed off (`/api/voice/status` `enabled: false`).
- Demonstrated defect: Chapters recording continued after the page was hidden. After the fix, Chromium and Firefox finished the capture into review. Preview hide releases the camera and shows an honest interrupted message.
- First Playwright regression attempt failed after the 3220 process stopped mid-run. The rerun on a restored 3220 origin passed.

Evidence: `docs/phase4/p45a/evidence/browser-audit.json`, `browser-audit-summary.json`, `guest-send-rerun.json`, `focus-chapters-probe.json`, screenshots in `docs/phase4/p45a/browser/`.

## 3. Changes implemented

- Chapters now finishes an active recording into review when the page is hidden or backgrounded, and releases an unused preview with clear copy. Duration, upload, privacy, and ownership checks were left unchanged.
- Isolated device origin: Next stays on `127.0.0.1:3240`; HTTPS listens only on localhost and the current LAN address, port 3243. Synthetic database, local media, stub chat, dummy provider key, paid transcription off.
- Founder access notes and hardware checklist written under `docs/phase4/p45a/`.

## 4. Exact automated test results

- Cross-engine matrix after guest-cap reset: 9/9 journeys, authenticated 3/3.
- Chapters/Focus probe: Chromium and Firefox recording hide → review; WebKit unsupported fallback.
- Unit: 40/40 Chapters, genuine media, and Voice tests. `docs/phase4/p45a/logs/unit-chapters-voice.txt`
- Playwright on 3220, Chromium desktop + Pixel 5 emulation: 116 passed, 4 skipped, 0 failed. Skips are project-specific desktop/mobile cases. `docs/phase4/p45a/logs/playwright-regression.txt`
- HTTPS origin smoke: health 200, chat branded, secure context true, synthetic login 200, voice transcription off. LAN health 200.
- Frozen recompute `allMatch: true`.

## 5. Remaining physical-device requirements

Not executed, and not claimed:

- iPhone Safari
- Android Chrome
- Desktop Safari
- Physical desktop Chrome or Edge camera/microphone confirmation

Required hardware checks remain: real permission prompts, virtual keyboard, rotation, Voice recognition, Chapters record/play/seek, backgrounding and screen lock, and account isolation on the device.

## 6. Founder instructions for accessing the isolated application

1. Confirm the isolated synthetic database is running.
2. From `C:\Project\parle` run `node scripts/p45a-device-serve.js`.
3. Wait for `P45A_READY` and read `.cache/p45a-device/runtime.json`.
4. Trust `.cache/p45a-device/p45a-device.cer` on the test device. On iPhone, install the profile and enable full trust.
5. Open the printed HTTPS LAN URL, currently `https://172.20.10.3:3243/chat` if that address is unchanged. Restart the script after a network change.
6. Use only `@parle.test` accounts and password `TestPassword123!`. Do not enter real personal content.
7. Allow the Node process on private networks only. Do not port-forward this service.
8. Shut down with Ctrl+C in the script terminal and confirm port 3243 is closed.

Full notes: `docs/phase4/p45a/DEVICE-ACCESS.md`.

## 7. Manual device-testing checklist

Use only the isolated HTTPS origin. Record pass/fail, browser/OS version, and cropped screenshots of synthetic content.

Shared expected outcomes: branded pages; composer usable with keyboard and after rotation; crisis phrase returns 1767; Voice never auto-sends; unavailable Voice keeps typing with honest copy; Chapters asks permission after tap and starts only after Start; unsupported recording does not pretend a file was saved; account B cannot open account A media.

iPhone Safari — not executed. Open LAN HTTPS URL; guest send; rotate; crisis; Voice review then Send; Settings after login; Chapters preview/Start/Pause/Resume/Finish/play/seek/Retake/Discard/Save; deny camera; lock or background during recording; Moments and Journal.

Android Chrome — not executed. Repeat iPhone steps. Also check back gesture on unsaved Chapters, audio-only record/play, and permission restore.

Desktop Safari — not executed. Unavailable on this Windows machine. On a Mac, repeat Chat, Focus, Settings, Voice, Chapters, Moments, and Journal, including MP4 playback.

Desktop Chrome or Edge — automated Chromium/Edge coverage exists; physical camera/microphone confirmation is still required. Repeat guest Chat, Focus, crisis, Settings, Voice cancel/switch, real Chapters record/save/reload/play, and second-account isolation.

Failure symptoms: blank route, composer covered by keyboard, crisis blocked or stubbed, Voice auto-submit, paid transcription while the isolated flag is off, recording start on preview, unreadable saved file, camera remaining on, cross-account media.

Evidence hygiene: synthetic sentences only; no faces or rooms; label files as physical-device evidence.

Full checklist: `docs/phase4/p45a/CHECKLIST.md`.

## 8. Frozen integrity and environment safety

Frozen hashes unchanged:

- conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
- safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
- extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

The device origin uses the local synthetic database, local Chapters media, stub replies, and a 14-day self-signed certificate. Next is bound to localhost. HTTPS is bound to localhost and the current LAN address only. No Neon, production credentials, R2, or paid provider calls.

## 9. Recommended next action

Founder runs the physical-device checklist in `docs/phase4/p45a/CHECKLIST.md` against the isolated HTTPS origin. Do not treat P4.5a as P4.5 closure. Stop after P4.5a. Do not start P4.6.
