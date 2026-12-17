# P4.1 — Product experience audit (continuation complete)

Isolated app: `http://127.0.0.1:3220`. Stub: `PARLE_V2_TEST_STUB=1`, dummy `OPENAI_API_KEY`, summaries off, synthetic Postgres. Playwright Chromium 1280×720 and Pixel 5. Date: 2026-12-14.

Original idle-only submission: `docs/phase4/p41/original/`.

## Executive brief

1. **Verdict:** P4.1 audit coverage **COMPLETE**. Product is **not** production-ready. Mandatory journeys, mobile viewport (Playwright Pixel 5, no split-canvas), accessibility sampling, failure states, privacy/quotes classification, and local warm timings are now evidenced. Frozen integrity **PASS**. No P4.2 product implementation.
2. **Key problems:** Landing still obsolete; guest training/anonymisation claim; Quotes provenance; greetings; **mobile onboarding intercepts Moments**; **Journal delete confirm hidden on Pixel 5**; failed-send draft empty; leftover paid `reflect`; Neon and prod memory cutover still external Critical.
3. **Progress:** Phase 3 rollback `3e30cf3`. Playwright: first suite 32/40 pass then targeted rerun 11/12; remaining hang was Moments “return to chat” after coverage already captured. CTA **works** in Playwright (P41-008 disproved as app bug).
4. **Next:** Founder-authorize **P4.2** (copy, mobile onboarding, Journal confirm, Quotes editorial). Do not start it from this document.

---

## 1. Executive verdict

P4.1 is an audit PASS for coverage, not a product-quality PASS.

Deterministic stub replies (`stub-ok`, long fixture, `partial` interrupt) are **not** live-provider intelligence evidence.

## 2. Phase 3 baseline

| Field | Value |
| --- | --- |
| Commit | `3e30cf3f144da50a4d136daf84ae5883d8caf657` |
| Message | `phase 3 completed` |
| Branch | `v2/b1-conversations` (matched origin at original audit) |

No commit/push/deploy in P4.1. Unrelated dirty files: `docs/phase3/p37b/screenshots/*` (not P4.2 product). Audit tooling: `scripts/p41-audit-serve.js`, `tests/e2e/p41-complete-audit.spec.js`.

## 3. Methodology

| Method | Used |
| --- | --- |
| Isolated stub Next 3220 | Yes |
| Playwright desktop + Pixel 5 | Yes |
| Cursor CDP mobile | Abandoned (split-canvas artifact) |
| Live OpenAI | **None** |
| Synthetic Voice/Media | MockSpeechRecognition + canvas/oscillator streams |
| Failures | Stub `fail`/`partial`; route 401/429/500 |
| Perf | next-dev warm/cold DOM; **no** isolated `next start` build this continuation |
| Axe | Not installed; keyboard + contrast sampling |

## 4–18. Current experience (active states)

**Landing CTA:** `Start talking` → `/chat` (desktop 1115–1301ms cold DOM; mobile ~1000ms). Hit-test: SPAN inside link, `pointer: auto`. Original Cursor miss = tooling.

**Guest chat:** Terms banner; Cross-Mode; send stub-ok; long message; mode **Just Vent**.

**Focus:** Visible after first reply; long response readable; Chat/Focus toggle. Draft: Voice prepends recognition to `existing draft I miss them tonight`.

**Moments:** Save feedback; populated list; delete. **Mobile:** onboarding sheet blocked Moments until Skip (P41-021).

**Voice:** Listening, Pause/Resume, Done, review; error copy present (`voice-error.json` hasCopy true). Not physical mic.

**Chapters:** Idle, preview, record, pause, review, timeline, playback, permission denied, 429 storage safeguard + Try saving again. Synthetic streams only.

**Quotes:** Browse, chapter, Saved.

**Journal:** Privacy ack; populated entry; desktop confirm visible; **mobile confirm hidden**.

**Settings:** Name, memory switches, fact list (mocked Kendra), failed fact delete, account delete confirm. Failed account delete announcement weak (P41-024).

**Guest import:** Dialog true after login (P41-027 not a defect).

**Session expiry:** URL remains chat; not a dedicated expired screen (P41-026).

## 19. Errors (observed UX, not only unit tests)

| Failure | User understands? | Saved state | Retry | Calm? |
| --- | --- | --- | --- | --- |
| Bad login | Yes (invalid copy) | n/a | Yes | Yes |
| Guest send fail | Alert yes | Draft empty (P41-023) | Partial | Mixed |
| Stream interrupt | Mobile: “Couldn't respond… Retry” | User line kept | Yes | Yes |
| Memory delete 500 | Weak | Fact remains | Unclear | Weak |
| Moments POST 500 | Error copy after skip | Not saved | Unclear | Mixed |
| Chapters permission | Permission copy | Not recorded | Yes | Yes |
| Chapters 429 | Safeguard; not deleted | Unsaved review remains | Try saving again | Yes |
| Session 401 | Weak | — | — | No |
| Account delete 500 | Weak | Still in Settings | — | Weak |

## 20. Performance baselines

Environment: Windows, isolated `next dev` 3220, stub, n=1 per project unless noted.

| Event | Desktop ms | Mobile ms | Kind |
| --- | --- | --- | --- |
| Landing cold to CTA | 1115–1301 | 976–1002 | next-dev DOM |
| `/dashboard` warm | 540 | 549 | next-dev |
| `/chat` warm | 640 | 616 | next-dev |
| `/quotes` warm | 555 | 562 | next-dev |
| `/chapters` warm | 544 | 606 | next-dev |
| Settings open | ~recorded `perf-settings.json` | same | UI |

**P4.4 target revision:** Do **not** require 200ms TTFB on `next dev`. Require: no unbranded black canvas after warm `goto`; first branded chrome on next paint. Verify later with isolated `next start` (not done here — **NOT DEMONSTRATED** production-mode local build).

## 21. Devices

Playwright Pixel 5 viewport **PASS as viewport**. Physical iPhone/Android/Safari/Voice/camera: **P4.5**.

## 22. Legacy

Unchanged: live `reflect`, gamification GET, memory GET; mutations 410.

## 23–25. Neon, prod gaps, blockers

Unchanged from original. Prevention verified historically. No Neon this checkpoint.

## 26. Issues

See `ISSUE-REGISTER.md`. New High: P41-021, P41-022.

## 27. Phase 4 sequence

See `PHASE-4-IMPLEMENTATION-PLAN.md`.

## 28. Screenshots

`docs/phase4/p41/screenshots/cont/` desktop+mobile populated Chat, Focus, Voice, Moments, Chapters record/review/timeline/playback, Quotes saved, Journal, Settings, failures.

## 29. Changed files (audit only)

- `docs/phase4/p41/**`
- `scripts/p41-audit-serve.js`
- `tests/e2e/p41-complete-audit.spec.js`
- Unrelated: `docs/phase3/p37b/screenshots/*`

## 30. Integrity

`node --test tests/unit/integrityManifest.test.js tests/unit/p34DeprecatedCleanup.test.js` — **10/10 PASS**. Overlay p22c-0.5, conversational `44e5a12d…`, safety `25769275…`, extractor `58fb7a01…`, compiler `ae9069e6…`, manifest `p38-integrity-1`, memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`, historical prod `f5a3aa98…`. Summaries remain off.

## 31. P4.1 acceptance

Mandatory coverage **met**. Product defects remain assigned to P4.2–P4.6. Isolated production-mode build **not** run (documented limitation, not a coverage hole for UX journeys).

## 32. P4.2 scope

Landing honesty (founder visual), Quotes editorial, greetings, Chat label, Journal hop, **mobile onboarding vs Moments**, **Journal mobile confirm**, touch targets, settings focus. No prompt/extractor changes. No Chat/Chapters redesign.

## Privacy claims (refined)

| Wording | Behaviour | Status |
| --- | --- | --- |
| Guest Mode leaves no trace | Guest IndexedDB + OpenAI on send | **Inaccurate** |
| Encrypted chats and journal | Authed at rest `enc:v1`; TLS in transit; **OpenAI sees plaintext**; guest Moments localStorage plaintext | **Incomplete / misleading** |
| Anonymised chats may train AI | No product evidence of training pipeline | **Unverified / treat as inaccurate** until DPA |
| Memory off | Pause new learning; not delete | **Accurate** (Settings) |
| Tombstone | Supported fact recreation blocked (P3) | **Accurate** for supported keys; **not** semantic forgetting |
| Guest Moments not encrypted in the cloud | localStorage | **Accurate** |
| Safely and anonymously (meta) | Authenticated accounts exist | **Inaccurate** |

TLS ≠ “never leaves device”. Processor access ≠ “unencrypted HTTP”.

## Quotes provenance

See `QUOTES-PROVENANCE.md`. Remove/unattribute id **12**; unattribute **7, 9**; dedupe **8/15**; keep verified Wilde with work titles; parlé lines remain original-claimed until authorship log.
