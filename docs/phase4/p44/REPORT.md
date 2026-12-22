# P4.4 — Performance and Reliability

Date: 2026-12-20
Branch: `recovery/phase4-restore`
Isolated production-mode origin: `http://127.0.0.1:3222` (`next build` + `next start`, dist `.cache/p44-after`)
Isolated stub origin for chat reliability: `http://127.0.0.1:3220` (`next dev`, `PARLE_V2_TEST_STUB=1`)
No paid provider calls, Neon, production access, commits, or P4.5 work.

## 1. Verdict — COMPLETE

Primary navigation now shows branded loading feedback instead of blank protected routes. Failed sends keep the user text, retries do not duplicate, conversation switching stays isolated, and Chapters delayed-save leave/save passed on the production-mode build. Remaining items are measurement limits, live-provider latency, and existing release blockers.

## 2. Key performance and reliability problems

Investigated on the isolated production-mode build, not only Next.js development mode.

- `RequireAuth` returned `null` while revalidating, which blanked protected routes.
- `/chat` waited on `/api/chat/v2-status` and could first-paint an empty canvas.
- Quotes and Historical Journal returned `null` while loading.
- Route progress was delayed (~80–180ms), so in-app hops often had no visible feedback inside 200ms.
- Guest failed sends restored poorly; authenticated fail copy claimed the message was saved.
- Session expiry fell through to guest chrome.
- Quotes favourite UI could update even when the API failed.
- Guest crisis replies were blocked by the daily cap and burst limiter.
- Local `next start` forced Postgres SSL and could not talk to isolated synthetic Postgres until `DATABASE_SSL=false` on a local host.

Interactive times were already ~230–400ms locally. The measured problem was blank/late feedback, not a large CPU bottleneck.

## 3. Changes implemented

- Branded `ParleRouteShell` for auth, quotes, and journal loading.
- Chat mounts immediately; progress delay set to 0; `data-parle-nav-feedback` on the route bar.
- Session-ended banner; guest chrome hidden until auth resolves and after expiry.
- Failed sends keep or restore the draft; copy says the message is still here.
- Quote save/delete updates UI only after a successful API response.
- Memory-delete failure copy states the fact is still saved.
- Crisis replies skip guest daily cap, guest burst, and authenticated burst/daily gates.
- Local isolated production start can disable SSL only for a local host with `DATABASE_SSL=false`.

No conversation caching, plaintext persistence, R2, prompt, extractor, compiler, or memory-eligibility changes.

## 4. Before-and-after performance measurements

Equivalent isolated `next start` conditions, Playwright Edge, desktop 1280×720 and Pixel 5. Times exclude Next compile and paid-provider latency.

| Measure | Before | After |
|---|---|---|
| Nav samples | 32 | 32 |
| Blank at 200ms | 0 | 0 |
| Unbranded at 200ms | 0 | 0 |
| Loading marker at 200ms | 8 | 21 |
| Interactive min / median / max | 230 / 264 / 516ms | 227 / 256 / 406ms |
| Mobile cold `/chat` at 200ms | empty text, branded canvas | “How are you doing?” |
| Desktop quotes/journal at 100ms | empty or unbranded content | “Opening quotes…” / “Opening past writing…” |

Cold full-document loads can still be empty at 100ms while HTML is arriving; at 200ms every sampled route was branded. Client hops after the change showed Opening chat / Opening quotes or already-rendered destination content. Settings, Moments, conversation switch, and Chat/Focus journeys stayed branded. Focus wait ~3.3s is the empty-chat header remaining hidden until a turn exists, not a hang.

Do not treat stubbed reply times as production provider latency. No large speedup is claimed.

Evidence: `docs/phase4/p44/before/`, `docs/phase4/p44/after/`, `docs/phase4/p44/evidence/measurement-summary.json`

## 5. Actual regression and failure-recovery test results

Source inspection, automated Playwright, and isolated scripts. No real-device run.

- P4.4 Playwright on 3222: 12/12. `docs/phase4/p44/logs/playwright-p44.txt`
- P4.3 privacy on 3220: 10/10. `docs/phase4/p44/logs/playwright-p43.txt`
- P4.2 corrective + interface on 3220: first run 29/30; desktop journal delete hit `/api/journal` `rate_limited` after the long suite. After the 60s window, journal rerun 2/2. Combined intended coverage 30/30. Logs: `playwright-p42.txt`, `playwright-p42-journal-rerun.txt`
- Non-int unit: 708 tests, 707 pass, 0 fail, 1 skip (`personalization schema…` because `DATABASE_URL` unset). `docs/phase4/p44/logs/unit-non-int.txt`
- Relevant isolated int: 5/5. `docs/phase4/p44/logs/unit-int.txt`
- Extra local int helper: 13 tests, 4 pass, 1 fail, 8 skip. The fail is `conversationsArchive.int.test.js` expecting rehearsal branch `br-shiny-frost-apd5h6ij` on isolated `br-synthetic-local-only`. Not a P4.4 product regression.
- Stub chat reliability desktop+mobile: slow reply kept the user text and showed “Generating a reply”; fail+Retry kept one user message and recovered; rapid second send stayed in the composer; refresh during drip kept the user text and composer; offline send kept the text with feedback and reconnect recovered without duplicate; crisis 1767 visible. `docs/phase4/p44/evidence/chat-reliability-stub.json`
- Production intercepts: failed guest send kept draft + Retry; session expiry did not mix guest chat; conversation switch did not leak; account-delete failure kept the session; cross-account conversation GET 404.
- Supporting failures desktop+mobile: quotes favourite, journal delete, and memory remove all kept the data and showed honest errors. `docs/phase4/p44/evidence/supporting-failures.json`
- Chapters delayed save on 3222: desktop and mobile stayed, saved, Next overlay 0. `docs/phase4/p44/evidence/chapters-delayed-save.json`
- Production build compiled, `contactedNeon: false`.
- Browser click-through on 3222: dashboard, chat, quotes, chapters, journal, settings, moments; desktop and mobile viewport.

## 6. Remaining blockers and limitations

- Cold HTML can still be empty at 100ms; 200ms samples were branded.
- Mobile landing/journal `interactiveMs` is null because the measure script waits for `Start talking` / `h1`; those surfaces use different visible copy. Content was present.
- Chat/Focus header is hidden on an empty chat, so that journey’s ~3.3s wait is a measurement limit.
- Production `NODE_ENV` disables V2 stubs. Live provider latency, interruption, and vendor speech retention were not measured.
- Guest burst is 10/min for ordinary messages. Crisis is exempt; ordinary rapid sends still receive “too many messages.”
- `/api/journal` uses the default 60/min IP/user tier. A long local suite can 429; the UI then shows `rate_limited` and does not invent pages.
- Refresh during generation keeps the user text; an unfinished assistant stream is not reconstructed.
- Hardware, production hosting, and real-device performance remain unmeasured.
- Carry-forward release blockers remain, including P4.6 guest-retention and Neon/production review items. `docs/phase4/p46/OPERATIONAL-READINESS-REGISTER.md`

## 7. Frozen integrity and environment safety

Frozen recompute `allMatch: true`:

- conversational `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9`
- safety `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2`
- extractor `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d`
- compiler `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545`
- memory `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`

Evidence: `docs/phase4/p44/evidence/frozen-integrity-recompute.json`

Isolated synthetic DB only. No paid provider calls, Neon, production migrations, R2, monetisation, commits, pushes, or deploys.

## 8. Recommended next action

Stop after P4.4. Do not start P4.5 until this checkpoint is accepted. Keep the P4.6 operational-readiness register as the release-blocker list.
