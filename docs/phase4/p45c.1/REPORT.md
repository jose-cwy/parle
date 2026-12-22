# P4.5c.1 Mobile Chat Layout Corrections

## 1. Verdict

READY FOR FOUNDER REVIEW

Final visual acceptance still requires founder inspection on the physical iPhone.

## 2. Resolution status of all three defects

| Defect | Status |
|---|---|
| New Chat centring | Resolved in engineering captures at 320 / 375 / 390 / 430 |
| Existing Chat header clipping | Resolved in engineering captures, including after opening preferences |
| Response-preference options | Resolved: labels fully readable, 44px targets, no overflow |

## 3. Root causes and improvements

**New Chat centring.** P4.5c page padding leaked onto Chat, insetting the shell and leaving unused side gutters. Empty Chat also lacked enough top clearance for the sidebar button. Chat now uses the full mobile viewport, and the greeting, illustration, and hint are centred in the space above the composer.

**Existing Chat header clipping.** The same padding made the app content a second vertical scroller. Opening response preferences scrolled that shell and pushed the title row off-screen. At 320px the header moved to `top: -61px`. Chat content padding is now `0`, the shell no longer scrolls, and conversation content scrolls inside the message region. The header stayed at `top: 0` after preferences opened.

**Response-preference options.** A P4.5c rule forced every button inside assistant actions to 44×44, including preference chips. Labels wrapped, overflowed, and collided. Preference chips now size to their labels, keep a 44px minimum height, wrap onto new rows, and scroll into the visible area above the composer.

Desktop Chat layout was not redesigned.

## 4. Before-and-after screenshots

Founder iPhone evidence: `docs/phase4/p45c.1/founder/`

Before: `docs/phase4/p45c.1/before/`  
After: `docs/phase4/p45c.1/after/`

Representative pairs:

- New Chat: `before/390-new-chat.png` → `after/390-new-chat.png`
- Existing Chat: `before/390-existing-chat.png` → `after/390-existing-chat.png`
- Preferences: `before/390-preferences.png` → `after/390-preferences.png`
- Narrow header clip: `before/320-preferences.png` → `after/320-preferences.png`
- Desktop: `before/desktop-preferences.png` → `after/desktop-preferences.png`

Widths captured: 320, 375, 390, 430, tablet 768, desktop 1280.  
Metrics: `before-metrics.json`, `after-metrics.json`. After Chat content padding is `0px`. Preference chips report `overflow: false` and height `44`.

## 5. Exact regression results, including the six previously failed cases

Origin: `http://127.0.0.1:3220`

Previously failed P4.5c cases:

```
[chromium] audit.spec.js › crisis message returns Singapore hotlines — FAILED
[chromium] canvas-view.spec.js › authenticated shell still uses Canvas layout — PASSED
[chromium] canvas-view.spec.js › failed authenticated deletion stays open with an error — PASSED
[mobile] audit.spec.js › crisis message returns Singapore hotlines — FAILED
[mobile] canvas-view.spec.js › authenticated shell still uses Canvas layout — PASSED
[mobile] canvas-view.spec.js › failed authenticated deletion stays open with an error — PASSED
```

Log: `docs/phase4/p45c.1/logs/playwright-six-failed.txt`  
Result: `4 passed, 2 failed`

The two audit crisis cases still fail because that spec is stale. It first looked for the retired placeholder `say what's on your mind`. After that selector was updated, the same cases reached the crisis reply and then failed on a retired onboarding dialog expectation. Current crisis coverage passed:

```
p42-corrective › first-message crisis stays reachable without onboarding — chromium PASSED, mobile PASSED
p43-privacy › guest consent is accurate and crisis remains reachable — chromium PASSED, mobile PASSED
```

Log: `docs/phase4/p45c.1/logs/playwright-crisis-current.txt`  
A separate probe with the current composer placeholder found 1767, 1771, and 995 on Chromium and mobile.

## 6. Frozen integrity verification

`docs/phase4/p45c.1/frozen-integrity.json`: `allMatch: true`

- conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
- safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
- extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

## 7. iPhone retesting instructions

See `docs/phase4/p45c.1/FOUNDER-SESSION.md`.

1. Confirm Safari no longer shows Not Secure. Earlier founder screenshots still showed Not Secure, so certificate trust is not confirmed on the phone.
2. Open `https://192.168.68.57:3243`.
3. Sign in with `testuser_a@parle.test` / `TestPassword123!`.
4. Check New Chat centring, existing Chat header, and response-preference options in portrait.

HTTPS local and LAN checks returned 200. Keyboard/landscape remains P4.5d.
