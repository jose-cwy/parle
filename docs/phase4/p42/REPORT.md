# P4.2 Interface Consistency and Experience Refinement

Checkpoint against accepted P4.1 audit. Isolated Next `http://127.0.0.1:3220`, `PARLE_V2_TEST_STUB=1`, Playwright Chromium 1280×720 and Pixel 5. Deterministic stubs. No live provider. No commit or push.

Original P4.1 observations remain in `docs/phase4/p41/`. This file records P4.2 implementation only.

## Verdict

**PASS** for mandatory P4.2 interface, copy, navigation, accessibility, Quotes editorial, and the outstanding mobile Moments Return-to-chat failure.

## Issue-to-implementation matrix

| ID | Resolution | Evidence | Status |
| --- | --- | --- | --- |
| P41-001 | Landing copy rewrite in existing structure | `desktop-landing-after.png`, `mobile-landing-after.png` | PASS |
| P41-003 | Dashboard Quotes copy; collection classified | `*-quotes.png`, `QUOTES-EDITORIAL.md` | PASS |
| P41-004 | Presentation-only greeting filter | `*-dashboard-greeting.png`; heading “Still awake.” | PASS |
| P41-005 | Chat label; Journal archive hop | `*-nav-chat.png`, `*-journal-archive.png` | PASS |
| P41-007 | Portaled Settings, trap, Esc, Close | `*-settings.png` | PASS |
| P41-014 | PRODUCT, DESIGN, `_app` meta, Footer | source | PASS |
| P41-018 | Four tones on landing | landing body text | PASS |
| P41-019 | Remove 12/15; unattribute 9; keep 14 verified | `data/quotes.json` | PASS |
| P41-020 | Illustrative scenes; duplicate carousel hidden | `VerticalTestimonialsSpin.js` | PASS |
| P41-021 | Docked sheet no longer blocks Save to Moments | `*-onboarding-moments.png`; save succeeded with Skip visible | PASS |
| P41-022 | Mobile confirm visible; desktop panel not rendered on small viewports | `*-journal-delete-confirm.png` | PASS |
| P41-025 | Privacy 44×44; Quotes save 44px | `privacy-target.json` | PASS |
| P4.1 Return-to-chat | Persistent Moments header link | `*-moments-return.png`; p41 long-stream 8/8 | PASS |
| P41-008/010/017/027 | Not redesigned; CTA and import re-checked | p41 subset | PASS |

Deferred: P41-002, 006, 011–013, 015–016, 023–024, 026.

## Quotes counts

Reviewed 65 · retained 63 · removed 2 · deduplicated 1 pair · corrected/unattributed 9 · verified Wilde 14 · Parlé originals 40 · unresolved 9 popular lines plus missing internal authorship log for Parlé originals.

## Verification commands

1. `node --test tests/unit/displayName.test.js tests/unit/p37ReflectionInventory.test.js tests/unit/integrityManifest.test.js tests/unit/p34DeprecatedCleanup.test.js` — 16/16 PASS (first run).
2. `npx playwright test tests/e2e/p42-interface.spec.js` — first run 11/16 (HavenJournal JSX compile error + privacy overlay intercept). Fixed. Rerun **16/16 PASS**.
3. `npx playwright test tests/e2e/p41-complete-audit.spec.js --grep "landing CTA|deterministic long stream|Quotes browse|guest import"` — **8/8 PASS**.

No paid provider completions. Frozen overlay/extractor/compiler/safety/manifest identities unchanged.

## Remaining concerns

P4.3 still owns guest-terms training language. Chat picker still says “Just Vent” internally; landing says Vent. That is presentation alignment, not a mode rename. Physical devices remain P4.5.
