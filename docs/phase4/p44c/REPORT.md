# P4.4c — Final Reliability Closure

Date: 2026-12-20
Branch: `recovery/phase4-restore`
Isolated stub origin: `http://127.0.0.1:3220`
Isolated production-mode origin: `http://127.0.0.1:3222` (`next start`, dist `.cache/p44c-after`)
No paid provider calls, Neon, production access, commits, or P4.5 work.

## 1. Verdict — COMPLETE

Repeated identical crisis requests still return the frozen canned reply immediately, including after ordinary usage limits, and they no longer create uncontrolled extra database rows. The P3.3b desktop living-profile removal test now reseeds an independent fixture and passed twice.

## 2. Crisis persistence safeguards and actual database results

The first crisis exchange still persists for continuity. An identical repeat, including concurrent repeats, returns the canned reply and skips extra writes. A later distinct crisis message still persists. Ordinary messages remain capped. Crisis replies matched the frozen canned text, included 1767, and were not stub or provider generations.

Stub origin, isolated synthetic database:

- Guest: 8 identical repeats wrote 2 `anonymous_messages` rows and `message_count=2`. Six concurrent identical requests also wrote 2 rows. A later distinct crisis wrote 4 rows. After the guest daily cap, ordinary send returned `429 daily_limit_reached`; three crisis repeats still returned `200` and wrote 2 rows.
- Authenticated V2: after one ordinary stub turn, 6 identical crisis repeats added one user/assistant pair (conversation messages 2 → 4) and one completed request. Five concurrent identical repeats added no extra messages. A later distinct crisis added one pair. Burst limiting then returned `429 rate_limited` for ordinary sends; crisis still returned the canned reply.
- Legacy `/api/chat/send`: 6 identical repeats wrote 2 `chat_memory` rows. Five concurrent identical repeats stayed at 2 rows. A later distinct crisis wrote 4 rows. After the authenticated daily cap, ordinary send returned `429`; crisis still returned the canned reply and did not add rows.

Production-mode origin:

- Guest 5 identical repeats wrote 2 rows. Daily-capped ordinary send `429`; crisis `200` canned and 2 rows.
- Authenticated V2 first crisis wrote 2 conversation messages; 4 repeats stayed at 2. Daily-capped ordinary send `429`; crisis `200` canned with no extra messages.
- Legacy 5 identical repeats wrote 2 rows. Daily-capped ordinary send `429`; crisis `200` canned and still 2 rows.

Desktop and mobile guest composers stayed usable and showed the canned hotline after repeated crisis sends.

Evidence: `docs/phase4/p44c/evidence/crisis-persist.json`, `crisis-persist-prod.json`, `docs/phase4/p44c/browser/desktop-repeated-crisis.png`, `mobile-repeated-crisis.png`.

Guest retention and training-eligibility remain on the P4.6 register. This checkpoint did not change that policy.

## 3. Living-profile regression results

Independent fixture user: `testuser_p33b@parle.test`. Each desktop run reseeds Kendra and Mei, so the test does not depend on a previously consumed profile.

- The remembered Kendra and Mei facts appeared in Settings before deletion.
- Removal succeeded through the actual Settings interface. Kendra disappeared, Mei remained, and reopen plus `/api/user/living-profile` matched that result.
- The stored profile no longer contained Kendra, kept Mei, and recorded tombstone `situation::person:n:kendra`.
- A resurrection attempt through `mergeExtractedFacts` plus `saveLivingProfile` did not restore Kendra.
- The desktop deletion test passed, then passed again after reseed. Mobile Settings still reached Remove.

Evidence: `docs/phase4/p44c/evidence/p33b-seed.json`, `p33b-after-deletion.json`, `docs/phase4/p44c/logs/p33b-desktop-run1.txt`, `p33b-desktop-run2.txt`, `p33b-mobile.txt`.

## 4. Exact test counts

- Focused unit (`p44cCrisisPersist` + `p44Reliability`): 11 tests, 11 pass, 0 fail, 0 skip.
- Non-integration unit: 713 tests, 712 pass, 0 fail, 1 skip.
- Playwright desktop P3.3 / P3.3b: 3 passed, 1 skipped.
- Playwright P3.3b desktop rerun: 1 passed, 0 failed.
- Playwright mobile P3.3 / P3.3b: 2 passed, 2 skipped.
- Isolated production build: compiled successfully.

## 5. Frozen integrity verification

Frozen recompute `allMatch: true`:

- conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
- safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
- extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

Evidence: `docs/phase4/p44c/evidence/frozen-integrity-recompute.json`

## 6. Remaining release blockers

No new P4.4c release blocker. Carry-forward items remain in `docs/phase4/p46/OPERATIONAL-READINESS-REGISTER.md`, including guest retention, default guest training eligibility, and whether guest server records should be collected at all.

Stop after P4.4c. Do not start P4.5.
