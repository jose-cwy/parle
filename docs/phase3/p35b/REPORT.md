# P3.5b — Voice Interaction Closure

**Verdict: PASS.** The remaining mobile consecutive-Done failure was a layout hit-test defect, not a guest-consent or usage-cap restriction. Guest terms were not removed. Voice-flow is **32/32**. Paid transcription stayed off. Frozen identities are unchanged. P3.6 was not started.

---

## 1. Verdict

| Claim | Status |
| --- | --- |
| Third consecutive mobile Done reachable | Yes (Playwright Pixel 5 + desktop) |
| Guest Got-it / Terms still required | Yes |
| Send locked while listening / requesting / paused / closing / transcribing | Yes (`takeSend`) |
| Review-and-send preserved | Yes |
| Zero automatic sends in mocked suites | Yes |
| Zero `/api/voice/transcribe` requests | Yes (intercepted, empty) |
| Integrity `p33h-integrity-1` | Unchanged |
| Safari / real microphone | **Not verified** |

---

## 2. Mobile overlay root cause

Playwright named `<div class="parle-chat__disclaimer">`, which wraps `PrivacySpaceNote` (“Private space”), **not** `GuestConsentBanner` (“Got it”).

Cause: **product interaction / stacking defect**, not:

- Incorrect guest-terms timing (Got it is accepted once per session; the third Done still failed).
- A legitimate guest usage cap (tests mock `remaining: 20`).
- Voice session state failing to clear (session reached listening; Done was the blocked control).
- Test-only fixture behaviour (the same intercept was a real hit-test overlap).

After two messages the home wave is gone. Thread recording sits in `bottom-fixed` with `position: relative`. The disclaimer is a later sibling and a full-width flex row. On short mobile viewports it overlapped the Done hit target. Playwright `force: true` still delivered the click to the topmost node, so review never opened.

Guest consent (`parle_guest_consent`) and the daily cap were left in place.

---

## 3. Implemented fix

Layout (consent kept):

- During recording/review, `.parle-chat__disclaimer` has `pointer-events: none` so the privacy footnote cannot steal Done.
- Thread voice controls sit at `z-index: 6`; mobile recording `bottom-fixed` at `z-index: 46`.
- Guest “Got it” banner is unchanged and still blocks first use until accepted.

Legitimate restriction during capture:

- Guest cap no longer unmounts `ChatInputBar`, so a draft is not discarded behind `GuestLimitBlock`.
- `usageLocked` (cap only, not “thinking”) calls `keepDraftAndClose`: mic stops, speech is not sent, text returns to the composer.

Send lock:

- `takeSend` rejects `closing`, `paused`, `listening`, `requesting`, and `transcribing`.
- Review Send still goes through `onSend` then `takeSend`.
- Thread permission errors surface under the composer so typing remains possible.

Conversation switch:

- `voiceEpoch` increments on `resetToPreChatSync`, so New chat is a new `conversationKey` even when both sides are live. Active recognition is cancelled.

---

## 4. Desktop and mobile regression results

`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3188` (synthetic local Next, not production).

**voice-flow.spec.js — 32/32** (16 cases × chromium + mobile/Pixel 5).

All previously reported cases passed, including three consecutive voice messages on both projects.

**P3.5b extras** (`p35b-voice-closure.spec.js`, mocked SpeechRecognition):

| Scenario | Evidence |
| --- | --- |
| Guest voice | voice-flow + p35b guest routes |
| Authenticated voice | mocked `/api/auth/me` user; record → review; Settings → “Remember my conversations” |
| Chat/Focus draft continuity | existing voice-flow test + Focus long reply |
| Long-response streaming in Focus | synthetic long SSE; Focus Latest exchange |
| Moments in Focus | Save to Moments → “Saved to Moments” |
| Memory settings | Guest → Log in; authed → Settings memory toggle |
| Zero auto-sends | consecutive + dedicated transcribe intercept |
| Zero paid transcription | `**/api/voice/transcribe` count `[]`; `/api/voice/status` `enabled: false` |

These are **mocked recognition events**, not a real microphone.

---

## 5. Voice lifecycle verification

| Case | Result |
| --- | --- |
| Conversation switch while recording | New chat cancels; nothing sent; engine `stop()` |
| Conversation switch while finalizing | Done then New chat; no user bubble |
| Late callbacks after cancel | Draft restored; later `onresult` ignored when handlers cleared |
| Navigate / dismiss recording | Epoch + unmount `stopRecognition`; same-document New chat asserted |
| Microphone cleanup | Mock `stop()` after New chat |
| Permission denial with draft | Typed snapshot restored; error copy; type path |
| Unsupported browser | SpeechRecognition deleted; composer still types |
| Unexpected `onend` | Stays listening; no send |
| Chat → Focus while recording | After a seeded thread; listening continues; unsent |
| Send during closing/transcribing | Rejected in `takeSend`; accepted only in review |

Full document unloads (`page.goto('/')`) drop the in-page mock; cleanup is asserted on in-app New chat instead.

---

## 6. Actual screenshots

Captured by Playwright against the local V2 `/chat` with mocked STT and synthetic copy. Not reconstructed.

Genuine P3.5 before captures (copied, not redrawn):

- `docs/phase3/p35b/screenshots/before-desktop-after.png`
- `docs/phase3/p35b/screenshots/before-desktop-thread.png`
- `docs/phase3/p35b/screenshots/before-mobile-after.png`

After (this checkpoint):

1. Desktop idle — `desktop-01-idle-composer.png`
2. Desktop listening — `desktop-02-active-listening.png`
3. Desktop review — `desktop-03-transcript-review.png`
4. Desktop Focus long reply — `desktop-04-focus-long-response.png`
5. Mobile idle — `mobile-01-idle-composer.png`
6. Mobile listening — `mobile-02-active-listening.png`
7. Mobile review — `mobile-03-transcript-review.png`
8. Mobile Focus — `mobile-04-focus.png`
9. Mobile permission-denied + type fallback — `mobile-05-permission-denied.png`

![Desktop idle composer](screenshots/desktop-01-idle-composer.png)

![Desktop active listening](screenshots/desktop-02-active-listening.png)

![Desktop transcript review](screenshots/desktop-03-transcript-review.png)

![Desktop Focus long response](screenshots/desktop-04-focus-long-response.png)

![Mobile idle composer](screenshots/mobile-01-idle-composer.png)

![Mobile active listening](screenshots/mobile-02-active-listening.png)

![Mobile transcript review](screenshots/mobile-03-transcript-review.png)

![Mobile Focus](screenshots/mobile-04-focus.png)

![Mobile permission-denied fallback](screenshots/mobile-05-permission-denied.png)

---

## 7. Remaining real-device limitations

- No iPhone, Safari, or hardware microphone pass.
- SpeechRecognition is a Playwright mock (`onstart` microtask, injected `onresult`).
- Edge channel, not WebKit.
- Guest IndexedDB persistence can restore a thread after reload; permission shot used the thread type-fallback, not a Safari prompt.
- Do not claim Bluetooth, iOS dictation, or background-audio behaviour.

---

## 8. Changed files

- `lib/parle/voiceSession.js` — Send lock while paused/closing
- `components/haven/ChatInputBar.js` — review-only Send; cap hold; thread permission copy
- `components/haven/HavenChatV2.js` — keep composer on cap; `voiceEpoch` on new chat
- `styles/parle-chat.css` — disclaimer hit-test vs voice Done
- `tests/unit/voiceSession.test.js`
- `tests/e2e/voice-flow.spec.js`
- `tests/e2e/p35b-voice-closure.spec.js`
- `docs/phase3/p35b/REPORT.md`
- `docs/phase3/p35b/screenshots/*`

No prompt, extractor, compiler, summary CAS, memory-lifecycle, schema, or paid-STT changes.

---

## 9. Integrity verification

| Identity | Expected | Verified |
| --- | --- | --- |
| Manifest | `p33h-integrity-1` | Yes (`integrityManifest.test.js`) |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Yes |
| Memory-processing | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` | Yes (unchanged files) |
| Candidate `p33g-extract-0.1` | `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Yes |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Yes |

Historical evaluation results were not rewritten.

**P3.8 blocker (unchanged):** `p33MemoryControl.int.test.js` summary-rev capture race in `runSessionEnd` (`startSummaryRev` sampled after awaits; conservative extract misses the Summarise gate). Not fixed here.

---

## 10. Recommendation for P3.5 closure

Close P3.5 on this overlay + lifecycle checkpoint.

Do not start P3.6 from this report. A real Safari/iPhone microphone pass remains optional product evidence, not a reason to reopen Voice/Focus design.

Stop.
