# Phase 4 implementation plan (from P4.1 evidence)

P4.1 is audit-only. Do not start P4.2 until the founder authorizes it. Phase 3 baseline remains `3e30cf3`.

## Sequence

### P4.2 — Interface consistency and experience refinement

- **Objective:** Make the live product match the accepted product, reduce first-session confusion, keep Chat central.
- **Include:** P41-001 (founder-approved landing rewrite), P41-004 greetings, P41-005 navigation labels and Journal/Moments hops, P41-007 settings overlay, P41-008 CTA, P41-010 Focus entry, P41-014 PRODUCT/meta, P41-017 limit copy if visible, P41-018 mode presentation, P41-019/003 quotes editorial (content, not tracking), P41-020 testimonials.
- **Exclude:** Prompt/extractor/compiler; monetisation; R2; physical devices; Neon.
- **Dependencies:** Founder visual approval for landing and any Chat rename.
- **Benefit:** Distressed users reach Chat honestly; archive users find Journal; Quotes stop misattributing.
- **Evidence:** Desktop+mobile journeys, before/after screenshots, copy checklist vs claims.
- **Acceptance:** Landing and in-app IA agree on four modes + Chapters; no “heal” outcome claim; greetings never use email local-part; Journal reachable; settings readable.
- **External auth:** Founder visual yes. Hardware no. Paid no.

### P4.3 — Privacy, transparency and user trust

- **Objective:** User-facing privacy language equals implementation.
- **Include:** P41-002 terms banner, guest Moments, encryption exceptions, memory-off vs delete, account deletion limitations (source-confirm), training/anonymisation claims.
- **Exclude:** Legal policy as lawyer-certified; new collection.
- **Dependencies:** P4.2 copy if shared surfaces.
- **Benefit:** Privacy-conscious users can decide accurately.
- **Evidence:** Claim vs behaviour table; Settings, guest chat, Chapters, Journal.
- **Acceptance:** No “never leaves device”, “anonymous”, “no trace”, or “complete forgetting” unless true.
- **External:** Legal review recommended, not claimed here.

### P4.4 — Performance and reliability

- **Objective:** Measure and fix user-visible stalls and failure honesty. Dev compile lag is not production, but blank screens are still a UX defect in local verification and may hint at missing skeletons.
- **Include:** P41-006 loading shells; inventory of failed send/stream (no live provider in P4.1 — implement with stub/offline); Chapters save errors already engineered in P3.
- **Exclude:** Speculative caching of encrypted content; paid latency tests.
- **Dependencies:** None.
- **Benefit:** Distressed users do not abandon a black screen.
- **Evidence:** Navigation timings with branded skeleton; failure copy.
- **Acceptance:** Primary routes show shell &lt;200ms; failed send does not duplicate or lose draft.
- **Paid:** No.

### P4.5 — Device and browser

- **Objective:** Physical Voice, Chapters camera/mic, iPhone Safari, Android Chrome, desktop Safari.
- **Include:** P41-009; playback/seek; keyboard; WebM variants.
- **Exclude:** Viewport-only as “device pass”.
- **Hardware:** Founder devices required.
- **Paid:** No.

### P4.6 — Infrastructure and operational readiness

- **Objective:** Production transition register, not silent cutover.
- **Include:** P41-011 reflect endpoint, P41-012/013 legacy GET, P41-015 Neon investigation (founder-only), P41-016 overlay/extract/summary/migrations/R2/credentials.
- **Exclude:** Implementing commercial credits; connecting Neon in this plan without new auth.
- **External auth:** Required for Neon, production, R2, any summary reactivation.
- **Paid:** Possible R2/ops later, not now.

### P4.7 — Final quality assessment

- **Objective:** Re-verify P4.2–P4.6 against this register; frozen integrity; no Phase 3 reopen without regression evidence.
- **Exclude:** New features.

## Grouping rationale

Landing + quotes + IA share one copy/IA checkpoint (P4.2). Privacy claims are P4.3 even if they touch landing. Cost/legacy APIs sit with ops (P4.6). Do not fragment each Low issue.

## Explicitly not Phase 4 product work

- New modes, prompt research, extractor/compiler, eligibility thresholds.
- Active text journaling, gamification, AI quote generation, Chapters transcription/face analysis.
- Freemium enforcement, credits, $5/month as a guarantee.
- Automatic P4.2 implementation from this document.
