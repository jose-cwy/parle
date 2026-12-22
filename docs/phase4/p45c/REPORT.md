# P4.5c Mobile-first Interface Refinement

## 1. Verdict

READY FOR FOUNDER REVIEW

Final visual acceptance still requires founder inspection on the physical iPhone.

## 2. Main layout problems identified

Founder iPhone screenshots were not present in the workspace, so before evidence is live isolated-origin capture at the required widths.

- Chat header packed sidebar, truncated title (`New ...`), Chat/Focus, explore, and overflow into one row. The selected Chat label was faint. Composer mode truncated to `Cross-...`. Many controls were 28–34px.
- Dashboard used a horizontal card strip that clipped `Find a line`, plus a redundant FEATURES heading.
- Landing repeated Start free / Start talking and Log in, with 30px nav CTAs.
- Guest consent stacked Privacy/Terms and used a short Got it control.
- Signed-in Chat could briefly flash the guest consent notice before auth resolved.

## 3. Visual improvements implemented

- Mobile Chat uses a two-row header: title and actions on the first row, full-width Chat/Focus on the second. Selected Chat is dark on a light pill. Controls are 44px.
- Composer shows the full Cross-Mode label. On 320px the mode sits on its own row above the action icons.
- Dashboard cards stack full width with short labels. FEATURES is removed on mobile. Desktop cards are unchanged.
- Mobile landing keeps logo, Log in, and Start talking. Duplicate Start free and the secondary login link are hidden on small screens only.
- Guest consent keeps the full disclosure, places Privacy and Terms on one row, and uses a 48px Got it button. The notice now waits until auth is resolved, so signed-in Chat does not flash guest consent.
- Safe-area padding, bottom navigation height, and overflow checks were kept in scope. Desktop layout was not redesigned.

## 4. Before-and-after screenshots

Before: `docs/phase4/p45c/before/`  
After: `docs/phase4/p45c/after/`

Representative pairs:

- Chat thread: `before/390-chat-thread.png` → `after/390-chat-thread.png`
- Dashboard: `before/390-dashboard.png` → `after/390-dashboard.png`
- Landing: `before/390-landing.png` → `after/390-landing.png`
- Guest consent: `before/390-guest-consent.png` → `after/390-guest-consent.png`
- Narrow phone: `before/320-dashboard.png` → `after/320-dashboard.png`
- Desktop Chat: `before/desktop-chat-thread.png` → `after/desktop-chat-thread.png`

Widths captured: 320, 375, 390, 430, tablet 768, desktop 1280.  
Overflow metrics: `docs/phase4/p45c/after-metrics.json` (`overflowX: 0` on measured surfaces). After Chat metrics show title `New Chat` and mode `Cross-Mode`.

## 5. Exact regression test results

Origin: `http://127.0.0.1:3220`  
Log: `docs/phase4/p45c/logs/playwright-regression-final.txt`

```
npx playwright test tests/e2e/p42-interface.spec.js tests/e2e/p43-privacy.spec.js tests/e2e/p16b-mobile-chat.spec.js tests/e2e/canvas-view.spec.js tests/e2e/p42-corrective.spec.js
70 passed (4.0m)
```

That suite covers navigation, Chat, guest consent, crisis accessibility, Canvas layout, and shared application shells on Chromium and mobile projects.

`node --test tests/unit/p43PrivacyCopy.test.js`: 4 passed.

## 6. Frozen integrity verification

`docs/phase4/p45c/frozen-integrity.json`: `allMatch: true`

- conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
- safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
- extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

## 7. Remaining issues within scope

- Empty Chat still uses the large voice illustration. That is existing product identity, not removed in this checkpoint.
- At 320px the composer placeholder wraps onto two lines, and reply actions wrap onto two rows so 44px targets can fit.
- Keyboard/landscape, Focus/sidebar, voice recording, double-tap login, Settings redesign, and Chapters playback remain assigned to P4.5d–P4.5m.
- Viewport screenshots are engineering evidence only.

## 8. Founder testing instructions

See `docs/phase4/p45c/FOUNDER-SESSION.md`.

1. Reinstall and trust `C:\Project\parle\.cache\p45a-device\p45a-device.cer` (thumbprint `71D5BC4F61FBA7AFB0AC5EAEE819A94183B35661`).
2. On the iPhone, open `https://192.168.68.57:3243`.
3. Sign in with `testuser_a@parle.test` / `TestPassword123!`, or use guest Chat for consent.
4. Inspect landing, dashboard, Chat, consent, and navigation in portrait.
5. Confirm desktop presentation on this PC is unchanged.

HTTPS local and LAN checks returned 200 after the origin was restarted on the current Wi-Fi address.
