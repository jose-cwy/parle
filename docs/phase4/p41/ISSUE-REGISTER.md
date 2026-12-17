# P4.1 issue register (continuation)

Original 20 IDs preserved. New IDs start at P41-021.

Severity: **Critical** privacy/security/data-loss/safety or product unusable · **High** core friction or serious a11y · **Medium** meaningful UX/trust · **Low** cosmetic/editorial.

Evidence: isolated Next `http://127.0.0.1:3220`, `PARLE_V2_TEST_STUB=1`, Playwright Chromium 1280×720 and Pixel 5 (393×727). Deterministic stubs, not live provider.

## Confirmed product issues

| ID | Surface | Journey | Observed | Expected | Evidence | Impact | Sev | Repro | Direction | Deps | Checkpoint | Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P41-001 | Landing | First impression | Unchanged: heal; six modes; Private journal / Start writing; Guest leaves no trace; Encrypted chats and journal; generic-AI comparison | Claims match four modes + Chapters | `screenshots/cont/*-landing.png`; `ParlerLandingPage.js` | Wrong mental model | **High** | Open `/` | Founder-approved rewrite | Copy | P4.2 + P4.3 | Four modes; Chapters not writing journal; no heal-as-outcome; no “no trace” |
| P41-002 | Chat terms | Guest | Banner: “Anonymised chats may be used to improve our AI.” | Honest processor disclosure | `GuestConsentBanner.js`; guest idle shots | Trust/legal | **High** | Guest `/chat` | Align with OpenAI processing; no invented training | Legal | P4.3 | No anonymised-training claim unless contracted |
| P41-003 | Quotes / dashboard | Browse | Dashboard “Oscar Wilde lines”; mix of verified, incorrect, unverified Wilde + parlé | Honest provenance | `QUOTES-PROVENANCE.md`; `*-quotes-browse.png` | Misattribution | **High** | `/quotes` | Editorial pass | Content | P4.2 | Dashboard not Wilde-only; each line classified |
| P41-004 | Dashboard / Chat | Return | Greeting still uses `testuser_guest_empty` | Displayed name or “you” | `*-dashboard.png`, `*-authed-chat.png` | Cold identity | **Medium** | Seed login | Default name empty → generic greeting | Settings | P4.2 | No email local-part greeting |
| P41-005 | Nav | Authed | Rail: Home, AI Chatbot, Chapters, Quotes. Journal not in rail. Moments in Chat rail | Chat central; Journal ≤2 hops | `*-dashboard.png`, `*-chat-nav.png` | Hidden archive | **Medium** | `/dashboard` | Rename Chat; Journal hop in Settings | IA | P4.2 | Chat not “AI Chatbot”; Journal findable |
| P41-006 | Loading | Cold/warm | Next-dev warm DOM 540–767ms; blank first paint still occurs on cold compile. 200ms was a compile-confused target | Branded chrome on first paint; do not treat compile as prod | `perf-warm.json`; prior blank paints | Distress on black screen | **Medium** | Cold `/chat` | Persistent shell; P4.4 measures first branded paint not TTFB | P4.4 | P4.4 | Warm navigation never shows unbranded black; method: Playwright screenshot 100ms after goto |
| P41-007 | Settings | Overlay | Desktop overlay usable; mobile Settings via Chat menu works after sidebar open | Focus trap; not clipped | `*-settings.png` | Inspection friction | **Medium** | Chat → Settings | Trap + stacking | A11y | P4.2 | Esc closes; focus returns; not clipped by rail |
| P41-008 | Landing CTA | Start talking | **Reclassified.** Playwright: href `/chat`, hit-test SPAN inside link, `pointer: auto`, navigates desktop+mobile. Original Cursor-browser miss is **tooling**, not app | Always reach `/chat` | `evidence/landing-cta.json` | Distress CTA | **Low** (was Medium) | Click Start talking | No product change required unless visual overlay added later | — | P4.2 optional | Playwright click → `/chat` (already) |
| P41-009 | Voice | Synthetic | Dual speak controls remain. Copy: edit before send. Mic off in SR. Physical untested | Clear states | `*-voice-listening.png`, `*-voice-review.png`; `voice.json` draft preserved | Device unknown | **Low** now / **High** P4.5 | Voice flow | Keep copy; hardware later | P4.5 | P4.5 | Physical Safari/Chrome matrix |
| P41-010 | Focus | Populated chat | **Confirmed discoverable after first reply** (Chat/Focus toggle). Idle empty has no Focus (acceptable). Not a fifth mode | Presentation toggle | `*-focus.png`, `*-long-response.png` | Low if users never send | **Low** (was Medium) | Send then Focus | No IA expansion | — | P4.2 optional | Focus labeled; same thread/mode |
| P41-011 | Reflect API | Cost | `POST /api/chat/reflect` still `openaiChatComplete` | Gated/410 | source | Spend | **High** | Authenticated POST | Inventory; 410 | P4.6 | P4.6 | No unbudgeted reflect |
| P41-012 | Gamification GET | Legacy | GET still returns streaks | 410 if unused | source | Tracking leftover | **Medium** | GET | 410 | P4.6 | P4.6 | No live gamification payload |
| P41-013 | Memory GET | Legacy | GET `/api/memory` still lives | Single living-profile path | source | Dual models | **Medium** | GET | Deprecate | P4.6 | P4.6 | One read path |
| P41-014 | Meta / PRODUCT.md | Brand | Anonymous meta; Heartstrings Club PRODUCT.md | Parlé + Chapters | `_app.js`, `PRODUCT.md` | SEO/agent drift | **Medium** | View source | Update with founder | P4.2 | P4.2 | Meta matches product |
| P41-015 | Neon | Ops | Unchanged: SELECT happened; identity unverified; writes not ruled out; isolation fail-closed | Founder investigation | P3.8b | Security | **Critical** (external) | Do not reproduce | Separate auth | Founder | P4.6 | Written close or residual risk |
| P41-016 | Prod config | Release | Overlay/extract/summary gap unchanged | Explicit cutover | P3 reports | Wrong memory in prod | **Critical** (external) | — | Go/no-go | Auth | P4.6 | Written decision |
| P41-017 | Chapters limits | Save fail | 429 copy: “private storage safeguard. Your existing chapters were not deleted.” Retry “Try saving again” | Understandable, not commercial tier | `*-chapters-storage-limit.png` | Confusion | **Low** | Mock 429 | Keep safeguard language | Monetisation | P4.2 if copy sold as plan | No pricing language |
| P41-018 | Modes | Picker vs landing | Picker: Cross-Mode, Emotional, Logical, **Just Vent**. Landing still six modes | Agree on four | `*-mode-picker.png` | Confusion | **Medium** | Compare `/` vs picker | Landing only | P41-001 | P4.2 | Four modes everywhere |
| P41-019 | Quotes | Attribution | id 12 not Wilde; 7, 9 unverified; 8/15 duplicate | No invented authors | `QUOTES-PROVENANCE.md` | Integrity | **Medium** | Heartbreak | Unattribute/remove listed IDs | P41-003 | P4.2 | Documented retain/remove list |
| P41-020 | Landing a11y | Testimonials | Duplicate carousel nodes; journal-progress testimonials | Unique, honest | landing a11y | SR noise | **Medium** | `/` | Dedupe | P41-001 | P4.2 | Unique testimonials |

## Newly confirmed

| ID | Surface | Observed | Expected | Evidence | Sev | Checkpoint | Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P41-021 | Chat mobile | After first send, docked onboarding sheet (`friendship or family`) intercepts Save to Moments and composer chrome until Skip | Onboarding must not block saving a line or sending | Playwright intercept log; `OnboardingSheet.js` `aria-modal=false` | **High** | P4.2 | Skip/select; Moments reachable without overlay intercept on Pixel 5 |
| P41-022 | Journal mobile | Delete confirm “cannot be undone” exists in DOM (`confirmVisible: false`) | Confirm visible and operable | `journal-confirm.json`; `mobile-journal-delete-confirm.png` | **High** | P4.2 | Pixel 5: confirm + Keep/Remove visible without force-click |
| P41-023 | Chat send fail | Deterministic fail shows alert; composer `draft` recorded **empty**; conversation still created | Failed send keeps unsent text; retry obvious | `send-fail.json`; `*-send-fail.png` | **Medium** | P4.4 | Failed send: user text still in composer or clearly in thread; Retry labeled |
| P41-024 | Account delete fail | 500 mock; Settings remain; no clear “couldn’t delete” in captured body | Calm failure + account intact | `account-delete-fail.json` | **Medium** | P4.4 | Failed delete announces error; user still signed in |
| P41-025 | Touch targets | Privacy info 18×18; Quotes teaser height 16–20; Private space height 23 | ~24×24 CSS px minimum for pointers | `layout.json` | **Medium** | P4.2 | Primary/icon controls ≥24px (44px preferred) |
| P41-026 | Session expiry | Cookie cleared + 401; chat still shows idle/guest chrome rather than explicit “session ended” | Clear re-auth | `session-expired.json`; `*-session-expired.png` | **Medium** | P4.4 | Expired session explains login needed; no silent guest mix |
| P41-027 | Guest import | Dialog **did appear** after form login + `/chat` (desktop+mobile) | Explicit consent | `guest-import.json` dialog true | n/a | — | Not a defect. Consent path works in stub env |

## Disproved / reclassified

- **P41-008** product CTA broken → **disproved** in Playwright (tooling hypothesis).
- **P41-010** Focus undiscoverable → **disproved** after first message; lowered to Low.
- **P41-017** limit copy missing → **partially disproved**; 429 copy is calm and accurate.

## Hypotheses (not defects)

- Chat tab contrast sample 1.14 may be transparent-on-transparent sampling, not a WCAG fail.
- Browser STT may leave the device (vendor-dependent). Unverified.
- Physical mic/camera cleanup. P4.5.

## Totals

| Severity | Count (confirmed product, excluding n/a and external) |
| --- | --- |
| Critical (external release) | 2 (P41-015, P41-016) |
| High | 6 (001, 002, 003, 011, 021, 022) |
| Medium | 14 |
| Low | 4 (008 remaining, 009, 010, 017) |

## P4.2 resolution (original observations above are unchanged)

| ID | P4.2 status | Notes |
| --- | --- | --- |
| P41-001 | Resolved | Landing copy: four tones, Chapters, no heal-as-outcome, no “no trace” |
| P41-002 | Deferred P4.3 | Guest terms unchanged |
| P41-003 | Resolved | Dashboard not Wilde-only; editorial pass |
| P41-004 | Resolved | Email local-part greetings hidden; no DB mutation |
| P41-005 | Resolved | Rail label Chat; Journal archive hop in rail/account/Settings |
| P41-006 | Deferred P4.4 | |
| P41-007 | Resolved | Settings portaled, scrollable, Esc, Close, focus restore |
| P41-008 | Disproved | CTA re-verified after copy change |
| P41-014 | Resolved | PRODUCT, DESIGN, meta, Footer |
| P41-018 | Resolved | Landing four tones; picker unchanged |
| P41-019 | Resolved | Ids 12 and 15 removed; 9 unattributed; 14 verified |
| P41-020 | Resolved | Illustrative scenes; looping tracks `aria-hidden` |
| P41-021 | Resolved | Skip for now; bottom zone; Save to Moments without requiring Skip |
| P41-022 | Resolved | Desktop panel not in mobile DOM; sticky confirm |
| P41-023–026 | Deferred P4.4 | |
| P41-025 | Resolved | Privacy 44×44; quote save 44px |
| P41-027 | Preserved | Consent path still passes |
