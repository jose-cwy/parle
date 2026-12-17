# Phase 4 implementation plan (P4.1 continuation)

P4.1 is audit-only. Do not start P4.2 until the founder authorizes it. Rollback: `3e30cf3`.

## P4.2 — Interface consistency and experience refinement

- **Objective:** Honest first impression; Chat usable on mobile without overlay traps; archive/Journal operable.
- **Ordinary copy:** P41-001 (with visual approval), 004 greetings, 005 Chat label, 014 meta/PRODUCT, 018 mode alignment, 003/019 Quotes editorial.
- **Accessibility:** P41-007 settings focus, 020 testimonial duplication, 022 Journal confirm visibility, 025 touch targets.
- **Navigation:** P41-005 Journal hop (not equal rail).
- **Responsive:** P41-021 onboarding intercept on Pixel 5.
- **Content/attribution:** P41-003/019 using `QUOTES-PROVENANCE.md`. Do not fabricate quotes.
- **Material visual redesign:** Landing rewrite only. **Founder approval required.** Before-state: `screenshots/cont/desktop-landing.png`, `mobile-landing.png`. Benefit: distressed users are not promised heal/six modes/writing journal.
- **Exclude:** Prompts, extract, Neon, R2, devices, monetisation, Chat/Chapters visual rebuild.
- **Acceptance:** Playwright Pixel 5: skip onboarding, save Moments, Journal confirm visible; landing matches four modes; greetings not email-derived.
- **Paid/hardware:** No.

## P4.3 — Privacy, transparency and user trust

- **Include:** P41-002 terms; landing encryption/no-trace; distinguish TLS vs at-rest vs processor access; memory pause vs delete vs tombstone vs semantic forgetting; guest IndexedDB vs authed enc; Voice STT vendor unknown.
- **Exclude:** Lawyer-certified policy; new collection.
- **Acceptance:** Claim table with no unsupported anonymisation/training/on-device/complete-forgetting.
- **External:** Legal/provider DPA review still required.

## P4.4 — Performance and reliability

- **Include:** P41-006 branded shell (not 200ms TTFB); P41-023 failed-send draft; P41-024 delete-account error; P41-026 session expiry UX; stream interrupt already has Retry on mobile stub (`Couldn't respond just now. Please try again.`).
- **Method:** Isolated `next start` after local build (still synthetic DB). Measure first branded paint, warm navigation, Chapters list, Quotes, Settings open. Sample n≥3. Do not use `next dev` compile as prod.
- **Exclude:** Caching of ciphertext; paid latency.
- **Acceptance:** Warm routes never unbranded black; failed send preserves text; expired session explained.

## P4.5 — Device and browser

- **Include:** P41-009 physical Voice; Chapters camera/mic; iPhone Safari; Android Chrome; desktop Safari; mobile keyboard; WebM seek.
- **Exclude:** Viewport-only as device PASS.
- **Hardware:** Founder devices required.

## P4.6 — Infrastructure and operational readiness

- **Include:** P41-011/012/013 leftover APIs; P41-015 Neon investigation (founder-only); P41-016 overlay/extract/summary/0017/0018/R2.
- **Exclude:** Connecting Neon in this plan without new auth; credits.
- **External auth:** Required.

## P4.7 — Final quality assessment

Re-verify P4.2–P4.6; frozen integrity; no Phase 3 reopen without regression.

## Grouping

Do not fragment Low cosmetics. Landing+Quotes+IA = P4.2. Privacy claims = P4.3 even when on landing.
