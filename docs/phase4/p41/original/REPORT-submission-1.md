# P4.1 — Product-wide UX and usability audit

Isolated local app: `http://127.0.0.1:3210` (dummy `OPENAI_API_KEY`, no paid provider calls). Synthetic account `testuser_guest_empty`. Date: 2026-12-13.

## Executive brief

1. **Verdict:** P4.1 **COMPLETE as an audit**. The accepted Phase 3 product is usable in isolation and visually coherent in Chat, but **not production-ready**. Marketing, privacy slogans, Quotes attribution, and primary navigation still describe an older product. External blockers (Neon incident, production memory cutover) remain **open**.
2. **Key problems:** Landing still sells six modes, active writing journal, “heal from heartbreak,” “Guest Mode leaves no trace,” and blanket encryption. Guest terms say anonymised chats may train AI. Dashboard labels Chat “AI Chatbot” and Quotes “Oscar Wilde lines.” Greetings use the account local-part. Cold routes paint black. `POST /api/chat/reflect` can still spend. Historical Neon identity is unverified.
3. **Current progress:** Phase 3 baseline is committed as `3e30cf3` (“phase 3 completed”) on `v2/b1-conversations`, already matching origin. Frozen overlay / extractor / compiler / safety identities **PASS**. P4.1 evidence is in `docs/phase4/p41/`.
4. **Recommended next step:** Founder-authorize **P4.2** (landing + IA + Quotes editorial + greetings) with visual approval. Do **not** treat this document as P4.2 implementation authority. Neon investigation stays separately authorized.

---

## 1. Executive verdict

P4.1 is an evidence-gathering checkpoint, not a product PASS for release.

| Question | Answer |
| --- | --- |
| Can a distressed user reach Chat? | Yes, via `/chat` or dashboard, once the app is compiled. Landing CTA click was unreliable in this browser. |
| Does the live product match founder-accepted functionality? | Core surfaces exist. Marketing and some labels do not match (six modes, writing journal, Wilde-only quotes). |
| Privacy copy vs implementation? | Settings memory copy is careful. Landing and guest terms overclaim. |
| Production-ready? | **No.** |
| Independent human benefit demonstrated? | **No.** Phase 5. |

Quality scores (rubric 1–5: 1 broken, 3 usable with friction, 5 matches intended calm private product). Average is **not** a release score.

| Dimension | Score | Basis |
| --- | --- | --- |
| First impression accuracy | 2 | Landing contradicts accepted product |
| Chat calm/focus | 4 | Idle canvas is quiet; greeting is mechanical |
| Mode understandability | 3 | In-chat picker is clear; landing is not |
| Supporting features | 3 | Chapters/Quotes strong; Journal/Focus/Moments unevenly placed |
| Privacy honesty | 2 | Settings good; marketing/terms not |
| Accessibility (sampled) | 3 | Names exist; overlay/clipping; no WCAG claim |
| Reliability (local) | 3 | Blank first paints; send/stream not re-lived |
| Visual coherence | 4 | Charcoal/lavender holds; two nav systems |

---

## 2. Phase 3 baseline and Git checkpoint status

**Phase 3 is already committed. Rollback identity:**

| Field | Value |
| --- | --- |
| Commit | `3e30cf3f144da50a4d136daf84ae5883d8caf657` |
| Message | `phase 3 completed` |
| Author | jose.cwy `<josechui.24@ichat.sp.edu.sg>` |
| Date | 2026-12-13 17:56:14 +0800 |
| Branch | `v2/b1-conversations` |
| Remote | `origin/v2/b1-conversations` (working tree tracked the same commit at audit start) |

At audit start the tree was clean of Phase 3 work. P4.1 created **untracked** `docs/phase4/` only. **No commit, push, merge, or deploy** was performed in P4.1.

The commit includes accepted P3.8b reports (`docs/phase3/p38b/REPORT.md` COMPLETE). Gitignored remain: `.env.local`, `eval.local.json`, `eval-results/` (including the P3.8b ledger). Those are **not** in the checkpoint and should stay out.

**Preserve `3e30cf3` as the Phase 3 rollback reference.** Subsequent Phase 4 implementation must branch from it or from an explicit successor.

Note: the branch was **already up to date with origin** before P4.1. This audit did not publish anything new. Founder should treat remote presence as a prior action, not a P4.1 action.

---

## 3. Audit methodology

| Method | Used |
| --- | --- |
| Isolated Next on 3210, dummy key | Yes — no additional paid OpenAI calls |
| Desktop Chromium (Cursor browser) | Landing, login, dashboard, chat, modes, settings, Moments, Quotes, Journal, Chapters idle |
| Mobile viewport emulation 390×844 | Chat; screenshot shows a split-canvas **tooling artifact**, not classified as a product layout defect |
| Synthetic account | `testuser_guest_empty` |
| Live streaming / extract | **Not** re-run (P3.8b allowance exhausted) |
| Physical camera/mic/Safari/Android | **Not** available |
| Source inspection | Landing, APIs, quotes.json, memory copy, integrity |
| Accepted P3 tests | Integrity unit **PASS** this session; Journal/Quotes/media/memory from P3.8b reports |

Evidence types are labeled in each section: **observed**, **source**, **P3 accepted**, **hypothesis**.

---

## 4. Product-wide current experience

The running product is a dark charcoal/lavender sanctuary. After login, the user has:

- **Chat canvas** (`/chat`): voice-first idle, Cross-Mode, Moments and Settings in the chat rail.
- **Home** (`/dashboard`): greeting, quotes teaser, cards for Chat / Chapters / Quotes.
- **Chapters** (`/chapters`): recording + timeline (idle observed).
- **Quotes** (`/quotes`): chaptered cards, ribbons, Saved.
- **Journal** (`/journal`): archive + privacy acknowledgement; **not** in the main rail.
- **Settings** overlay: name, memory, personalisation, Google, delete.

Two information architectures coexist: AppShell rail (Home, AI Chatbot, Chapters, Quotes) and Chat-internal rail (New chat, Moments, Settings). That split is the main mental-model cost.

---

## 5. First impression and onboarding

**Observed (landing `desktop-landing.png`, source `ParlerLandingPage.js`):**

- Hero: “Your private place to **heal from heartbreak**.”
- Feature “The chatbot”: **six modes** including “just talking” and “stop-me-from-texting-them.”
- Feature “**Private journal**” / CTA “**Start writing**” → `/register`.
- Promise: “**Guest Mode leaves no trace**” / history isn’t saved.
- Privacy pillar: chats and **journal entries are encrypted** before storage.
- Comparison: generic AI not built to keep what you said.

**Observed (guest `/chat`):** terms banner “Anonymised chats may be used to improve our AI.” Then Cross-Mode idle. Voice copy: edit before sending.

**Observed (login):** brief “Opening your space…”, then form. After auth, dashboard greets the username.

**Friction:** too many marketing claims before value; primary “Start talking” did not navigate in this browser (URL stayed `/`) — **P41-008**, possibly overlay intercept (hypothesis: tool vs real overlay). Direct `/chat` works.

**Account necessity:** Guest chat exists. Memory, Chapters recordings, Journal archive, and encrypted Moments require auth. That split is reasonable if landing said so.

**Do not** claim the landing currently explains four modes, Chapters, or honest guest storage.

---

## 6. Core Chat experience

**Observed:** Authenticated idle (`desktop-chat-idle.png`) is calm: logo orb, “Tap to speak. You can edit before sending.”, composer, Cross-Mode, Private space. Sidebar: New chat, Moments. Account chip + settings.

**Not re-observed with live provider:** send, stream, long replies, rename, delete, failed request, session expiry. **P3 accepted** HTTP streaming and memory recall remain the last live evidence.

**Issues:** greeting uses `Testuser_guest_empty` even though Settings explains displayed name (default filled with local-part). Dual speak controls (orb + mic). Focus not on empty idle. Send disabled until text — correct.

**Mobile viewport:** composer and Cross-Mode exist in the accessibility tree (`Home / Chat / Chapters / Quotes`). Screenshot split is **emulation artifact**.

---

## 7. Conversational mode discoverability

**Observed (`desktop-mode-picker.png`):** Cross-Mode, Emotional, Logical, Vent with short human descriptions. Current mode on the composer chip.

**Landing still lists six modes.** Cross-Mode is jargon but the picker text explains adaptation. **Do not** change prompts. Recommend landing/picker alignment; optional later founder label (“Adapt”) is not required to ship honesty.

---

## 8. Voice

**Observed:** Idle copy states recognition is edited before send — users should not think Voice auto-submits. “Microphone is off” appears in mobile a11y tree.

**Not observed:** permission sheet, pause/resume, recognition errors, physical mic. Browser speech recognition **must not** be claimed on-device.

**P41-009** → P4.5 hardware.

---

## 9. Focus

**Observed this session:** no Focus control on empty idle chat.

**P3 accepted / source:** `CanvasFocus.js`; e2e shows Focus as a conversation-view toggle sharing draft, mode, and identity. Benefit is reading comfort, not a fifth mode.

**P41-010:** surface Focus only once messages exist; keep label as presentation.

---

## 10. Moments

**Observed:** Chat rail Moments → empty state (`desktop-moments-empty-2.png`): “Nothing kept yet. When a reply lands, tap the bookmark… Nothing is saved automatically.” Copy is calm and user-controlled.

**Source:** Guest privacy line: “Guest Moments stay on this browser and this device. They are not encrypted in the cloud.” Honest. Authenticated path encrypts `text_enc` (**P3**).

**Guest import:** P3.8b accepted consent path — not re-run.

**Discoverability:** good **inside Chat**; absent from AppShell. Acceptable if Chat stays central.

No AI summaries recommended.

---

## 11. Chapters

**Observed idle (`desktop-chapters-idle.png`):** logo as capture, charcoal/lavender, timeline region. Matches founder direction at rest.

**Not observed this session:** camera permission, record, pause, review, save, playback, limit errors (would need hardware / fixtures). **P3.8b** still stands for genuine WebM, reject-before-persist, delayed-save leave.

Limits 30 / 100MB / 80MB are **abuse safeguards**, not commercial tiers. Do not implement credits here.

---

## 12. Quotes and content provenance

**Observed:** Heartbreak chapter opens with Wilde lines (`desktop-quotes-heartbreak.png`). Dashboard: “Oscar Wilde lines for when yours won't come.”

**Source `data/quotes.json`:** each thematic chapter starts with five `Oscar Wilde` rows, then `parlé` originals (`public_domain: true`). Mix is not disclosed on the dashboard.

**Editorial recommendation (implement in P4.2, not here):**

1. Change dashboard copy to “lines for when yours won't come” or “parlé and sourced lines.”
2. Keep well-known Wilde only with conservative attribution (e.g. *The Ballad of Reading Gaol* / *De Profundis* class lines). Treat “Some love too much, others not enough.” and similar as **unverified** — unattribute or remove.
3. Keep parlé originals labeled “parlé.”
4. Do not invent authors. Do not restore quote-read tracking.
5. Do not replace the whole collection in one sweep.

Subjective taste (lowercase parlé voice) is **not** a defect.

---

## 13. Historical Journal

**Observed:** `/journal` privacy acknowledgement then archive calendar (`desktop-journal-privacy.png`, `desktop-journal-archive.png`). Empty/archive UX exists. Not in AppShell.

**Timezone:** `lib/journalClientDate.js` documents ±1 day skew vs server local today. For **archive-only** retrieval this is a **presentation edge**, not a rewrite mandate. Do not rewrite stored dates without evidence of user-visible date errors on real entries.

Do not restore create/edit.

---

## 14. Navigation and information architecture

| Surface | Entry |
| --- | --- |
| Chat | Rail “AI Chatbot”, dashboard card, `/chat` |
| Chapters | Rail + dashboard |
| Quotes | Rail + dashboard |
| Moments | Chat rail only |
| Journal | Direct `/journal` / settings-adjacent, not rail |
| Settings | Chat gear **and** AppShell gear |
| Focus | In-conversation only |

**P41-005:** rename “AI Chatbot”; keep Chat visually first; add a single hop to Journal for archive users (Settings or Chapters footer), not equal rail weight.

Refresh of `/chat` and `/quotes` works after compile. Deep links exist.

---

## 15. Visual identity and consistency

Chat canvas, Chapters idle, Quotes cards, and landing share charcoal, serif headings, lavender orb. AppShell rail vs Chat rail are two chrome languages but one palette.

**Do not** replace with a generic SaaS system. Material visual changes need founder approval.

Cosmetic: dashboard greeting comma spacing in a11y (“Good evening , name .”) vs tighter visual.

---

## 16. Accessibility

Sampled, **not** a WCAG audit.

- Controls have accessible names (mode, speak, settings, rail).
- Settings is a dialog with Close; memory switches named.
- Overlay can sit with expanded Journal/AppShell (P3.8b + P41-007).
- Landing testimonials duplicate in the a11y tree (P41-020).
- Keyboard/focus trap, zoom, reduced-motion, screen reader: **not** fully exercised.
- Touch targets on desktop rail look adequate; physical phone **untested**.

No formal AA claim.

---

## 17. Privacy and data lifecycle

| Category | Collected | Why | Where | Encrypted | External | Memory | User control | Limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Authed chat | Message text | Conversation | DB `conversation_messages` | Yes (enc) **P3** | **Yes — OpenAI** for replies | Conservative extract if enabled **P3** | History delete; memory settings | Provider processing ≠ “on device” |
| Guest chat | IndexedDB / local guest store | Continue without account | Browser | Not cloud-encrypted | **Yes — OpenAI** on send | No account memory | Clear browser / import consent | Landing “no trace” **false** |
| Living profile | Eligible facts | Continuity | Encrypted profile | Yes | Extract model when on | Yes if eligible | Inspect/delete/tombstone/reset **P3** | Off = pause, not erase |
| Last-session note | Summary | Continuity | Encrypted user field | Yes | Generate/inject **off in this dev build** | If flags on | Clear note | Prod historically different — P4.6 |
| Moments guest | Excerpt | Keep a line | `localStorage` plaintext | **No** | No unless later import | No | Delete locally | Copy is honest in Moments UI |
| Moments authed | Excerpt | Keep a line | `parle_moments` enc | Yes **P3** | No | No | Delete | — |
| Chapters media | Video/audio + thumb | Reflection | Encrypted objects **P3** | Yes | Not transcription | No | Delete | R2 not activated |
| Journal archive | Historical diary | Archive | Encrypted diary | Yes | No (writes 410) | No | Delete entries | Timezone skew |
| Voice | Audio to STT | Draft | Browser STT | n/a | **Possibly vendor STT** | No until send | Don’t start mic | Do not claim on-device |
| Account | Email/session | Auth | Users + JWT cookie | Password hashing; JWT | Google optional | — | Delete account | Residual backups **unproven** |

**Claim mismatches (High):**

- Landing “leaves no trace” vs guest IndexedDB + provider calls.
- Landing “encrypted chats and journal” vs guest plaintext + OpenAI plaintext in transit to provider.
- Guest banner “Anonymised chats may be used to improve our AI” — **unsupported** as product policy in this audit; treat as inaccurate until legal/ops define it.
- `_app` meta “safely and **anonymously**.”
- Settings copy is **aligned** with pause-vs-delete (**observed** `desktop-settings-memory.png`).

This is not a lawyer-certified privacy policy.

---

## 18. Emotional trust and product copy

**Calm and accurate:** Moments empty, Settings memory, Voice “edit before sending,” dashboard “This is your room.”

**Overpromise / mismatch:** heal; six modes; start writing; no trace; anonymised training; Oscar Wilde book; “The chatbot”; PRODUCT.md still “Heartstrings Club.”

**Mechanical:** username greetings.

No guilt streaks in Chat (gamification mutations 410). GET progress still exists (**P41-012**).

Do not thicken Chat with therapist-brochure voice.

---

## 19. Error states and reliability

**Observed:** cold `/chat`, `/journal`, `/quotes`, `/dashboard` → **blank/black** until Next compile (local ~0.5–2s+). Branded skeleton missing.

**Not induced:** offline send, stream abort, 401 mid-save, invalid media (P3.8b HTTP 400 still the evidence), account deletion (forbidden on real accounts; not run on this synthetic beyond UI presence).

**Source:** Chapters map permission errors; Journal writes 410.

Inconsistency: marketing vs in-app honesty is the trust failure; technical error copy in Settings is clearer than landing.

---

## 20. Performance baselines (local, not production)

| Event | Observation | Type |
| --- | --- | --- |
| First `/chat` after idle | ~2s compile then UI | Dev server |
| Subsequent in-session Chat | Immediate | App |
| `/quotes` after navigate | Blank then ~2.5s wait in CDP | Dev |
| Settings open | Immediate overlay | App |
| Moments switch | Immediate in-canvas | App |
| Pre-stream / first token | **Not measured** (no paid calls) | Use P3.8b if needed later |
| Thumbnails / playback | Idle only | P4.4/P4.5 |

Do not treat compile lag as production TTFB. **Do** treat blank paint as a UX defect (shell).

---

## 21. Device and browser compatibility

| Check | Status |
| --- | --- |
| Desktop Chromium viewport | Exercised |
| Mobile CSS viewport emulation | Partial; split screenshot = tool |
| Physical desktop cam/mic | **Required P4.5** |
| Real Voice | **Required P4.5** |
| iPhone Safari | **Founder device** |
| Android Chrome | **Founder device** |
| Desktop Safari | **Required P4.5** |
| Mobile keyboard / seek / WebM | **P4.5** |

Do not mark P4.5 complete from this file.

---

## 22. Legacy functionality

| Item | Status | Risk | Recommendation |
| --- | --- | --- | --- |
| `POST /api/chat/reflect` | Live `openaiChatComplete` | Cost + unused writing assistant | Confirm clients; 410 or budget-gate **P4.6** |
| `GET /api/gamification/progress` | Live SELECT | Tracking leftover | 410 if unused |
| `POST` gamification | 410 | OK | Keep |
| `GET /api/memory` | Live `getUserMemory` | Dual model | Confirm UI; deprecate |
| Memory mutations | 410 | OK | Keep |
| Journal create/edit | 410 | OK | Keep |
| Quotes read POST | 410 | OK | Keep |
| `pages/api/chat/send.js` | Legacy barrier | Only if admitted | Do not reopen V1 as default |
| `recap` / `repeat-sentiment` / `session-title` / `returning-opening` | Paid complete | Cost | Inventory consumers **P4.6** |
| HavenChat leftover POSTs | Unmounted **P3 test** | Low if unmounted | Leave until P4.6 cleanup |
| PRODUCT.md Heartstrings | Stale | Agent/brand drift | Update with founder **P4.2** |

No destructive deletion in P4.1.

---

## 23. Historical Neon incident

**Unchanged from P3.8b:**

- Unintended connection + SELECT occurred (P3.7c.5b path via `loadEnvLocal` / `DATABASE_URL`).
- Affected database identity **unverified**.
- Unauthorized synthetic writes **cannot be ruled out**.
- **Prevention:** fail-closed isolation verified (no Neon URL in isolated tests).
- **This checkpoint:** no Neon connection, no credential dump, no branch ops, no deletes.

**Founder-authorized investigation still required:** identify which Neon project/branch `.env.local` pointed to; search for synthetic `p37c5b-*` rows; retire sensitive branches. Local engineering PASS does not close this.

---

## 24. Production configuration gaps

| Topic | Development (accepted) | Production concern |
| --- | --- | --- |
| Overlay | `p22c-0.5` | Historical freeze `p21-p2.1.0` |
| Extract | `p33g-extract-0.1` + gpt-4o-mini | Older v1 extract |
| Summary generate/inject | **Off** | Historically on; **rejected to reactivate without eval** |
| Migrations 0017 / 0018 | Local synth | Not applied in prod |
| R2 / Chapters objects | Local encrypted files | Not activated |
| Orphan recovery | Local CLI / opportunistic | No production cron |
| Credentials / deploy guards | Isolated dummy key here | Separate |

Do not silently promote development overlay or conservative extract. Do not turn summaries on.

---

## 25. External release-blocker register

1. Historical Neon investigation + sensitive branch retirement.
2. Production overlay / extract / summary decision with verification.
3. Migrations 0017/0018 under explicit auth.
4. Private object storage (R2) if Chapters leave the machine.
5. Physical device matrix (Voice, Safari, Android).
6. Legal review of training/anonymisation/encryption claims.
7. Reflect/recap/title leftover paid endpoints.
8. Independent human validation (Phase 5).

---

## 26. Prioritized product issues

See `ISSUE-REGISTER.md`. Material set: **P41-001, 002, 003, 011, 015, 016** (High/Critical). Do not inflate cosmetics.

---

## 27. Recommended Phase 4 sequence

See `PHASE-4-IMPLEMENTATION-PLAN.md`. P4.2 copy/IA → P4.3 privacy claims → P4.4 shells/errors → P4.5 devices → P4.6 ops/Neon/prod → P4.7.

---

## 28. Screenshots

Stored in `docs/phase4/p41/screenshots/`.

**Desktop (this audit):** landing, guest chat + terms, login, dashboard, chat idle, mode picker, settings/memory, Moments empty, Quotes Heartbreak, Chapters idle, Journal privacy + archive.

**Mobile viewport:** `mobile-chat-emulation.png`, `mobile-chat-viewport.png` — **emulation**, split-frame artifact.

**Not newly captured (use P3 for engineering, not as P4.1 visual pass):** live stream, long reply, Focus, Voice listening, Chapters recording/review/playback, Quotes Saved populated, failed network.

`desktop-moments-empty.png` is a black first-paint; use `desktop-moments-empty-2.png` as the populated empty state.

---

## 29. Changed files

P4.1 added documentation and screenshots only:

- `docs/phase4/p41/REPORT.md`
- `docs/phase4/p41/ISSUE-REGISTER.md`
- `docs/phase4/p41/PHASE-4-IMPLEMENTATION-PLAN.md`
- `docs/phase4/p41/screenshots/*`

No application, prompt, extractor, compiler, or integrity source edits.

---

## 30. Frozen integrity verification

`node --test tests/unit/integrityManifest.test.js tests/unit/p34DeprecatedCleanup.test.js` — **10/10 PASS** (this session).

| Identity | Expected | Result |
| --- | --- | --- |
| Overlay | p22c-0.5 / `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Unchanged |
| Conversational | `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9` | Unchanged |
| Safety | `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2` | Unchanged |
| Extractor | p33g-extract-0.1 / `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Unchanged |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Unchanged |
| Manifest | p38-integrity-1 | PASS |
| Memory-processing | `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4` | PASS |
| Historical production | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` | Preserved |

---

## 31. P4.1 acceptance verdict

| Criterion | Met |
| --- | --- |
| Primary surfaces reviewed | Yes (Chat, landing, auth, dashboard, Chapters idle, Quotes, Journal, Settings, Moments empty) |
| Journeys exercised | First impression, guest terms, login, returning dashboard, chat idle, Moments, Quotes browse, Journal privacy — **not** live send |
| Desktop + mobile viewport evidence | Yes, with emulation caveat |
| UX/a11y issues identified | Yes |
| Privacy claims vs implementation | Yes |
| Copy + Quotes | Yes |
| Performance baselines | Local only |
| Reliability | Blank paint observed; failures from P3 + source |
| Legacy risks | Yes |
| External blockers tracked | Yes |
| Neon represented accurately | Yes |
| Frozen integrity | PASS |
| Issue register | Yes |
| P4.2–P4.7 scopes | Yes |
| Substantive product code unchanged | Yes |

**P4.1 COMPLETE.** Not a product-quality PASS. Not production-ready. Not P4.2.

---

## 32. Recommended P4.2 scope

Authorize separately. Include P41-001 (founder visual), 003/019 Quotes, 004 greetings, 005 nav labels + Journal hop, 007 settings stacking, 008 landing CTA, 010 Focus entry, 014 meta/PRODUCT, 018 mode copy alignment, 020 testimonials. Exclude prompts, extract, Neon, R2, devices, monetisation.

---

## Scenario notes (internal usability, not Phase 5)

- **A Distress:** `/chat` is fast once compiled; landing may block. Mode defaults to Cross — acceptable if picker is used.
- **B Uncertainty:** picker descriptions help; landing six-mode story hurts.
- **C Return:** continuity depends on memory flags; Settings explain pause vs delete; greeting is impersonal.
- **D Insight:** Moments empty state teaches bookmark; no live save in this audit.
- **E Reflection:** Chapters idle is the right metaphor; recording untested here.
- **F Privacy:** Settings are the honest surface; landing is not.
