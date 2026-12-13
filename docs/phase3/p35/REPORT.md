# P3.5 — Voice and Focus Experience

**Verdict: PASS for a bounded product-experience checkpoint.** Browser speech recognition remains the default. Paid transcription stays off. Focus is still the same conversation, not a new AI. Frozen identities are unchanged. No P3.6.

---

## 1. Verdict

Voice is easier to start, understand, review, and abandon. Focus is easier to read and to return to the latest reply. Neither path auto-sends speech or creates a second conversation.

| Claim | Status |
| --- | --- |
| Inspected live V2 before changing | Yes (`/chat` on local Next) |
| Clear idle / requesting / listening / finishing / review / error | Yes |
| Never auto-send | Yes (mocked e2e + `takeSend` while listening/requesting) |
| Typed draft not silently overwritten | Yes (cancel restores snapshot; permission-only errors stay out of review) |
| Late callbacks cannot rewrite another capture | Yes (`generation` + conversation key) |
| Paid transcription remains disabled | Yes |
| Chat ↔ Focus continuity | Yes (same history, mode, draft, Moments) |
| Integrity `p33h-integrity-1` | Unchanged |
| Safari/iOS real microphone | **Not verified** |

---

## 2. Initial Voice and Focus usability findings

Inspected `useVoiceSession.js`, `voiceSession.js`, `VoiceListenSession.js`, `ChatInputBar.js`, `CanvasFocus.js`, `HavenChatV2.js`, `voiceTranscribeConfig.js`, and live `/chat`.

Concrete problems (not missing features):

1. **Listening was claimed too early.** The UI said “I’m listening” before the engine started and before permission was granted.
2. **Capture was invisible until Done.** Empty-home listening did not show interim/final words, so a first-time user could not tell whether anything was heard.
3. **Done still looked like recording.** Closing/finalizing had no distinct copy; users could think the mic was still live.
4. **Permission / unsupported / no-speech were weak.** Unsupported browsers disabled the mic with little explanation. `no-speech` was swallowed. Permission denial with a typed draft could fall into voice *review* as if the typed text were captured speech.
5. **Late recognition could follow a conversation switch.** `conversationKey` cancelled the session, but `onresult` did not stamp a generation, so a late callback could land on a new capture.
6. **Privacy copy existed in code but was not shown while listening.** `BROWSER_NOTICE` correctly says the *browser* may send audio; the UI did not surface it. Claiming on-device-only would be false.
7. **Focus navigation was easy to get lost in.** “Exchange N of M” had no Latest marker, no jump-to-latest, and long replies used the same density as Chat.
8. **Cursor’s embedded browser has no SpeechRecognition.** First desktop pass showed “Voice is not available in this browser” with the composer disabled behind guest terms — a real unsupported-browser state, not a product bug.

Design choice: keep Parlé’s existing lavender/cream Canvas language. UI UX Pro Max’s cyan/FAQ recommendation was rejected as off-brand.

---

## 3. Implemented improvements and their user value

| Change | User value |
| --- | --- |
| `requesting` state + “Waiting for microphone…” | Knows they must allow the mic; typing remains possible |
| Live transcript while listening | Can see (and later edit) what was captured |
| “Finishing…” when Done is pressed | Does not imply the mic is still on |
| Review copy: nothing is sent until Send | Control after emotional speech |
| Idle caption: “Tap to speak. You can edit before sending.” | Sets the review expectation immediately |
| Greeting uses the real empty-state greeting | Less generic than a hardcoded second headline |
| Permission/unsupported error + type fallback | Straightforward typing path |
| `no-speech` notice: pauses are OK | Emotional speech is not punished for silence |
| Cancel restores typed snapshot | Draft is not lost |
| Focus Latest / Jump to latest + long-line height | Calmer reading; latest reply stays findable |
| Mic button `is-live` + pause/resume labels | Thread composer matches recording state |

No new voice provider, no real-time AI voice, no onboarding, no streaks.

---

## 4. Voice interaction state handling

States: **idle → requesting → listening ↔ paused → (closing/finishing) → reviewing | transcribing | error**.

| Event | Behaviour |
| --- | --- |
| Start | Snapshot the typed draft; do not send |
| Permission denied / no mic | `error`; typed snapshot is **not** treated as captured speech |
| Unsupported browser | Caption + disabled wave; composer type path |
| Network after speech | Review with captured words; retry only if server path |
| No-speech | Stay listening; “Pause is fine” |
| Engine `onend` while listening | Restart flag; do not send |
| Done | `beginClose` → finish to review; never auto-send |
| Cancel | Restore snapshot into the composer |
| Conversation switch | Cancel active session |
| Late `onresult` | Ignored if `generation` or conversation key mismatch |
| Tab hide | Pause |
| Unmount / navigate away | Stop recognition and tracks |
| Chat ↔ Focus | Shared `ChatSessionProviders` draft and voice session |

`takeSend` rejects `listening` and `requesting`.

Browser STT is not promised as uninterrupted long-form. `continuous` + restart on `onend` is best-effort; the UI tells people they can pause.

---

## 5. Privacy and cost safeguards

Default path is **browser SpeechRecognition**.

Accurate boundary:

- Parlé does **not** persist audio recordings.
- Parlé does **not** upload audio unless `PARLE_VOICE_TRANSCRIBE` is on (still **off**).
- The **browser vendor** may send audio to its own speech service. That is not on-device-only.
- Listening copy: “Your browser may send audio to transcribe speech. parlé does not save recordings.”
- Crisis help still starts only after the user **sends**.

Paid flags (`PARLE_VOICE_TRANSCRIBE`, guests, allowlist) were not enabled. `/api/voice/transcribe` returns 403 when disabled. Playwright asserted **zero** transcribe POSTs during a full record/review.

No background mic, biometrics, emotion-from-voice, or extra audio processors.

---

## 6. Focus behaviour and conversation continuity

Focus still pairs the same `conversation_messages` / guest IDB thread. `handleCanvasView` only toggles presentation and sidebar collapse.

Preserved: conversation id, history, mode, unsent draft, Moments on assistant bubbles.

Added: Latest label (or “still arriving” while streaming), Jump to latest, long-layout line-height, scroll the latest assistant block while streaming.

Switching views does not create a conversation or duplicate a send. Playwright: type a draft, Focus, Chat — same user bubble and same unsent text.

---

## 7. Desktop before-and-after screenshots

Stored under `docs/phase3/p35/screenshots/`.

**Before (empty home, Cursor browser, no SpeechRecognition):** mic disabled; caption only “Tap to speak”; heading “What's on your mind?”

**Before (thread + Focus on the already-running :3065 tab):** Chat/Focus toggle existed; Focus was a single exchange with little wayfinding. After HMR, Latest appeared on that same tab.

**After (`http://127.0.0.1:3188/chat`):** heading “How are you doing?”; caption “Tap to speak. You can edit before sending.”; typing fallback still visible; mic enabled in this Chromium.

File: `screenshots/desktop-after.png`. Thread-before: `screenshots/desktop-before-thread.png`.

---

## 8. Mobile before-and-after screenshots

**Before:** same empty home on a narrow layout, with guest terms covering the composer (existing).

**After:** Playwright Pixel-5 project plus a CDP 390×844 capture (`screenshots/mobile-after.png`). Caption and greeting match desktop. The CDP capture is **emulated Chromium**, not iPhone Safari.

---

## 9. Actual browser test results

Synthetic stack: existing listener on `127.0.0.1:3065` (HMR) plus fresh `scripts/p1-dev-serve.js` on **`127.0.0.1:3188`**. Zero paid provider calls. Speech in Playwright is **mocked**.

### Unit

`tests/unit/voiceSession.test.js`, `voiceComposer.test.js`, `voiceTranscribe.test.js`, `integrityManifest.test.js`, `evalP33h.test.js` — **all PASS** (including new requesting, generation, snapshot-permission, no-speech cases).

### Playwright (mocked STT) — `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3188`

| Scenario | Chromium | Mobile (Pixel 5 / Edge channel) |
| --- | --- | --- |
| Start/stop, delayed finals | PASS | PASS |
| Interim/final, no duplicate phrases | PASS | PASS |
| Silence then continue | PASS | PASS |
| Empty Done recovery | PASS | PASS |
| Pause/resume | PASS | PASS |
| Manual edit then record again | PASS | PASS |
| Cancel restores typed draft | PASS | PASS |
| Permission denied | PASS | PASS |
| Network error keeps draft | PASS | PASS |
| Voice then type then voice | PASS | PASS |
| Three consecutive voice sends | PASS | **FAIL** (guest terms overlay intercepts Done on the 3rd take) |
| No auto-send; no `/api/voice/transcribe` | PASS | (same spec, desktop) |
| Chat ↔ Focus draft continuity | PASS | (desktop) |
| New chat while recording | PASS | PASS |
| Mobile empty record/review | PASS | PASS |

Desktop project after the generation fix: **15/16 then 16/16** (cancel heading updated). Combined chromium+mobile: **31/32**. The remaining failure is a guest-terms overlay on a 3rd consecutive Done tap, not auto-send.

Cursor IDE browser: unsupported STT on one pass; Chromium on 3188 could enable the wave. **No real microphone permission prompt was completed.** **No Safari/iOS device.**

---

## 10. Mocked versus real-device verification limitations

| Layer | What it proves | What it does not |
| --- | --- | --- |
| `voiceSession.js` unit | State machine, no auto-send, no duplicate finals | Browser engines |
| Playwright mock `SpeechRecognition` | UI wiring, review, cancel, Focus | Chrome/Safari STT quality, iOS dictation, Bluetooth mics |
| Cursor browser | Unsupported-engine copy | Real permission UX |
| CDP 390×844 | Layout at phone width | Safari, notches, iOS audio session |

Do not treat this checkpoint as full browser compatibility.

---

## 11. Changed files

- `lib/parle/voiceSession.js`
- `components/haven/useVoiceSession.js`
- `components/haven/VoiceListenSession.js`
- `components/haven/ChatInputBar.js`
- `components/haven/canvas/CanvasFocus.js`
- `components/haven/HavenChatV2.js` (Focus jump handler only)
- `styles/parle-chat.css`
- `styles/parle-canvas.css`
- `tests/unit/voiceSession.test.js`
- `tests/e2e/voice-flow.spec.js`
- `docs/phase3/p35/REPORT.md`
- `docs/phase3/p35/screenshots/*`

No prompt, extractor, compiler, summary, or memory-lifecycle edits.

---

## 12. Integrity verification

| Identity | Expected | Verified |
| --- | --- | --- |
| Manifest | `p33h-integrity-1` | Yes |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Yes |
| Memory-processing | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` | Yes |
| Candidate `p33g-extract-0.1` | `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Yes |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Yes |

No successor manifest. Historical evaluation verdicts preserved.

---

## 13. Outstanding release blockers

Carry-forward (unchanged except the P3.4 item, now diagnosed):

- Production still uses the unreliable v1 relationship extractor.
- Production still generates and injects unsafe last-session summaries.
- Migration `0017_memory_lifecycle.sql` remains unapplied to production.
- P3.3h live HTTP conversation-generation verification remains outstanding.
- P3.3h real browser deletion was not rerun against the integrated conservative memory path.
- Conservative extraction remains development-only.
- Comprehensive semantic forgetting is not supported.

**P3.4 / `tests/unit/p33MemoryControl.int.test.js` (not harmless):**

Reproduced in isolation. After `clearLastSessionSummary`, delayed stub session-end wrote `V2 session summary from persisted history…` again.

Cause (read-only inspection of `runSessionEnd`):

1. The test gate waits for `/Summarise this conversation/i` on `completeFn`.
2. With `PARLE_RELATIONSHIP_LEARNING=1`, the **first** `complete()` is conservative extract, whose system prompt does **not** match that gate, so extract does not wait.
3. `startSummaryRev` is sampled **after** earlier `await`s (`users` fetch, claim, preference updates). `clearLastSessionSummary` can run in that window and bump `last_session_summary_rev`.
4. Session-end then samples the **already-cleared** rev as its start rev, so `persistSummaryIfCurrent` does not see `stale_rev` and restores the stub summary.

Do not treat this as an environment flake. Do not fix in P3.5. Carry into **P3.8**.

P3.5-specific leftover: mobile Chromium guest-terms overlay can block a third consecutive Done; Safari/iOS mic unverified.

---

## 14. Recommendation for P3.6

Stop here. P3.6 should not continue Voice/Focus polish unless a real iPhone Safari pass is explicitly authorized.

A better next product checkpoint is **mode distinctness in the live Canvas** (Cross / Emotional / Logical / Vent) using the frozen overlay — still without prompt edits unless a separate eval overlay is authorized — or **honest memory settings copy** now that summaries are paused in development.

Do not start P3.6 from this report.
