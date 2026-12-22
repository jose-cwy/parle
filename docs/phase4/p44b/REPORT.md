# P4.4b — Final Performance and Reliability Verification

Date: 2026-12-20
Branch: `recovery/phase4-restore`
Isolated production-mode origin: `http://127.0.0.1:3222` (`next start`, dist `.cache/p44b-after`)
Isolated stub origin: `http://127.0.0.1:3220` (`next dev`, `PARLE_V2_TEST_STUB=1`)
P4.4 before/after files were not overwritten. Newly collected evidence is under `docs/phase4/p44b/`.
No paid provider calls, Neon, production access, commits, or P4.5 work.

## 1. Verdict — COMPLETE

Crisis support stays reachable after guest and authenticated daily caps and during burst limiting, including the legacy authenticated send path that previously blocked it. Primary navigation samples at 200ms showed meaningful content or a real loading state. Failed sends, retries, conversation switching, Chapters save/delete failures, and Moments deletion failures stayed honest. The one failing browser test is a consumed living-profile fixture, not a new deletion defect.

## 2. Crisis exemption verification

Executed against isolated guest and authenticated limits. Crisis replies matched the frozen canned text and included 1767. They were not stub replies and did not call the provider.

- Guest daily cap exhausted (`remaining: 0`): ordinary send `429 daily_limit_reached`; crisis `200` safety. Desktop and mobile composers stayed usable and showed the hotline.
- Guest burst: 11th ordinary send `429 rate_limited`; crisis during that window `200`; the next ordinary send stayed `429`.
- Authenticated V2 daily cap: ordinary `429 daily_limit_reached`; crisis `200` canned.
- Authenticated burst on the stub server: 41st ordinary send `429`; crisis `200` canned.
- Legacy `/api/chat/send` initially returned `429 daily_limit_reached` for crisis after the authenticated cap. After the fix, crisis returns the canned reply and ordinary messages still return `429`.
- While a slow ordinary guest reply was in flight, crisis still returned `200` canned and the ordinary stub completed `200`.
- Another account reading the crisis conversation received `404`.
- Eight repeated guest crisis requests wrote 16 `reply_kind=safety` rows. Four extra authenticated crisis requests increased conversation messages from 2 to 10. Those are the canned exchange records, not provider generation or memory extraction.

Evidence: `docs/phase4/p44b/evidence/crisis-exemption.json`, `crisis-exemption-before-legacy-fix.json`, `crisis-during-processing.json`, `docs/phase4/p44b/browser/desktop-crisis-after-cap.png`, `mobile-crisis-after-cap.png`.

## 3. Completed performance measurements

Equivalent isolated `next start`, Playwright Edge, desktop 1280×720 and Pixel 5. Each sample is classified as meaningful content, a loading indicator, or neither. A branded empty canvas is not counted as loading feedback. P4.4 originals remain in `docs/phase4/p44/before/` and `after/`.

Corrected measurement, 32 route samples plus Chat/Focus on an existing conversation:

| Journey | At 200ms | Interactive |
|---|---|---|
| Mobile landing cold | meaningful, Start talking visible | 476ms |
| Mobile landing warm | meaningful | 332ms |
| Desktop landing cold | meaningful | 646ms |
| Mobile journal cold | meaningful, “Tap a day…” | 271ms |
| Mobile journal warm | meaningful | 267ms |
| Desktop journal cold | meaningful | 339ms |
| Desktop quotes warm at 100ms | loading, “Opening quotes…” | 294ms |
| Chat to Focus, existing turn | meaningful exchange | desktop 272ms, mobile 284ms |
| Focus back to Chat | meaningful thread | desktop 273ms, mobile 257ms |

Neither state at 200ms: desktop 0, mobile 0. Loading was recorded only when the destination had not already rendered. The first measurement pass left landing and mobile journal `interactiveMs` null because hidden desktop labels were matched; that pass is kept as `measurements/nav-next-start-selector-gap.json`.

These times are local production-mode navigation, not live provider latency.

Evidence: `docs/phase4/p44b/measurements/nav-next-start.json`.

## 4. Reliability regression results

Source inspection, automated Playwright, isolated scripts, and one browser click-through. No real-device run.

- Crisis API and UI: pass, as above.
- Reliability gaps, desktop and mobile: session expiry kept the unsent draft and did not show guest chat; interrupted partial stream retried to one user turn and `stub-ok`; New Chat during generation did not show the late reply; long drip stayed recoverable; Chapters save failure kept the review, retry saved once, playback error was announced, delete failure kept the chapter; Moments delete failure kept the line. `docs/phase4/p44b/evidence/reliability-gaps.json`
- P4.4 Playwright on 3222: 12/12. `docs/phase4/p44b/logs/playwright-p44.txt`
- Chapters, Moments, voice, memory, and stream-retry suites on 3220: 53 passed, 1 failed, 4 skipped. The failure is P3.3b desktop living-profile deletion looking for “Someone you talk about as Kendra”; that seeded fact is no longer present. Voice review, Chat/Focus continuity, Chapters save/isolation/delete, Moments persistence, and stream retry passed. `docs/phase4/p44b/logs/playwright-reliability-suites.txt`
- Browser click-through on 3222: landing, chat, chapters, quotes, journal, dashboard, settings, moments. Journal first paint showed “Opening past writing…”, then the mobile hint. Settings still shows the privacy controls.
- Reused unchanged P4.4 evidence for quotes favourite failure, journal delete failure, account isolation, and delayed Chapters leave-during-save.

## 5. Changes implemented

- Legacy `/api/chat/send` returns the canned crisis reply before daily, burst, and processing gates. Ordinary messages still pass those gates.
- Guest crisis is checked before the processing lock, so an in-flight ordinary reply does not block the canned response.
- Classifier text and crisis wording were not changed.

## 6. Exact test counts and frozen integrity

- Non-int unit: 708 tests, 707 pass, 0 fail, 1 skip (`personalization schema…` because `DATABASE_URL` unset). `docs/phase4/p44b/logs/unit-non-int.txt`
- Relevant isolated int: 5/5. `docs/phase4/p44b/evidence/unit-int.json`
- P4.4 Playwright: 12/12.
- Supporting Playwright: 53 passed, 1 failed, 4 skipped. Failure is the consumed Kendra fixture.
- Crisis script pass, processing probe pass, reliability-gap script pass on desktop and mobile.
- Production build compiled, `contactedNeon: false`. `docs/phase4/p44b/evidence/next-build-p44b-after.json`
- Frozen recompute `allMatch: true`:
  - conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
  - safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
  - extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
  - compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
  - memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

Evidence: `docs/phase4/p44b/evidence/frozen-integrity-recompute.json`

## 7. Remaining release limitations

- Repeated crisis requests still persist the canned exchange. Guest rows remain training-eligible. That collection decision stays on the P4.6 register.
- Live provider latency, interruption, and vendor speech retention were not measured. Production `NODE_ENV` disables stubs.
- Hardware and real-device performance were not measured. The browser pass used the local Cursor browser, including a phone-sized viewport, not a physical phone.
- P3.3b’s Kendra deletion assertion cannot pass until that living-profile fixture is reseeded. Other memory controls passed.
- `/api/journal` can still 429 on the default 60/min tier during a long local suite.
- Carry-forward release blockers remain in `docs/phase4/p46/OPERATIONAL-READINESS-REGISTER.md`.

## 8. Recommended next action

Stop after P4.4b. Do not start P4.5 until this checkpoint is accepted. Keep the P4.6 operational-readiness register as the release-blocker list.
