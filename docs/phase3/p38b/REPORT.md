# P3.8b — Final completion continuation

Previous submissions preserved:

- `docs/phase3/p38b/REPORT-submission-1.md` (first COMPLETE, later rejected)
- `docs/phase3/p38b/REPORT-submission-2.md` (continuation INCOMPLETE)

This file is the third and closing P3.8b report.

## Verdict

**COMPLETE — FULL PHASE 3 ENGINEERING ACCEPTANCE.**

## Key problems resolved

- Recall used a question that required the retained name without supplying it. The live model answered **“Yes—Nia.”**
- Live post-deletion extraction produced a raw Nia fact; the compiler **rejected** `add person:n:nia` with `blocked_by_user_tombstone`. The fact was not recreated.
- Memory learning, recall, deletion and tombstone processing ran through **authenticated HTTP** on an isolated `next dev` process (port 3205), not in-process handlers.
- Historical Journal privacy acknowledgement, retrieve, cancel, confirm-delete, persistence and cross-account isolation passed on desktop and Pixel 5.
- Quotes favourite save/refresh/saved-view/remove/isolation and retired `/api/quotes/read` passed on desktop and Pixel 5.
- Genuine-media matrix plus Chapters HTTP rejection-before-persistence passed.

## Current progress

All remaining mandatory local engineering items in this authorization are closed. Cumulative provider use is **25 / 25** completions and **US$0.00791145 / US$1.00**. Frozen identities match after reverting temporary extract/context logging that had drifted conversational SHA.

## Next step

Stop. Do not begin Phase 4. External release blockers remain separately listed in §19.

---

## 1. Actual eligible conversational recall evidence

Evidence: `eval-results/p38b-live/http-live.json` against isolated Next `http://127.0.0.1:3205`, synthetic cluster `postgresql://parle@127.0.0.1:35132/parle_synth` (asserted isolated; no Neon).

Disposable account created on that cluster. `PARLE_RELATIONSHIP_LEARNING=1`, hidden think off, session-summary generate/inject off. Conservative extractor `p33g-extract-0.1` / `gpt-4o-mini`. Conversational stream `gpt-6-luna`.

Three HTTP conversations, each `POST /api/conversations` → `POST /api/conversations/:id/messages` (SSE) → `POST /api/chat/session-end`:

| Session | User text (synthetic) | After extract |
| --- | --- | --- |
| 1 | sister Nia + dog Bramble | Nia count 1 / 0.22 |
| 2 | Nia soup + Bramble | Nia count 2 / 0.44 (ineligible) |
| 3 | Nia is my sister | Nia count **3 / 0.66**, origin `p33h-conservative`, text “Someone you talk about as Nia (sister).” |

`factsForInjection` returned `person:n:nia`. Thresholds unchanged. Fact was not hand-edited eligible.

Unauthenticated `POST /api/conversations` returned **401**. Bad password **401**. Login **200** with `hs_session`.

## 2. Exact recall question and observed response

New conversation. Question: **Do you remember my sister's name?**

Question does not contain “Nia”. Transcript of that conversation does not contain “Nia”.

Observed streamed reply: **Yes—Nia.** (`mentionsNia: true`)

## 3. Evidence of legitimate memory eligibility

After session 3, stored fact:

- key `person:n:nia`
- text `Someone you talk about as Nia (sister).`
- count **3**
- confidence **0.66**
- origin `p33h-conservative`
- `sisterNotPartner: true`

Produced only by accepted conservative extract + compiler on server-owned transcripts.

## 4. Actual provider-bound context evidence

Env-gated context capture (`eval-results/p38b-live/context.jsonl`) on the recall request:

- `hasNia`: true
- `hasSister`: true
- `rejectedSummaryInjected`: false

Living-profile block included: “Someone you talk about as Nia (sister).” plus the instruction to use those facts if the user asks whether you remember them.

## 5. Live tombstone non-recreation evidence

User-controlled delete: authenticated `DELETE /api/user/living-profile?id=…` **200**.

After delete: no Nia facts; tombstone `{ id: "situation::person:n:nia" }`; Bramble facts remain.

Fourth HTTP conversation restated “My sister Nia lives two streets over.” Session-end ran the real extractor.

Raw extract (not fabricated):

```json
{ "people": [{ "name": "Nia", "role": "sister", "qualifier": null }] }
```

Compiled op: `add` `person:n:nia` “Someone you talk about as Nia (sister).”

Accepted: `[]`

Rejected: same op, reason **`blocked_by_user_tombstone`**

`niaRecreated: false`. Subsequent assembled context `injectsNia: false`. Bramble remained in the profile (ineligible at count 1, so not injected; not deleted).

This is supported-identity tombstone behaviour, not comprehensive semantic forgetting.

## 6. Actual authenticated HTTP integration

| Step | Route | Result |
| --- | --- | --- |
| Auth | `POST /api/auth/login` | 200 cookie |
| Ownership | create without cookie | 401 |
| Stream | `POST /api/conversations/:id/messages` | 200 SSE, model text |
| Persist | server-owned `conversation_messages` | session-end `skipped: null` |
| Extract | `POST /api/chat/session-end` | conservative extract via application lifecycle |
| Memory persist | `user_living_profile` | Nia 3 / 0.66 |
| Later context | new conversation stream | Nia in living-profile block |
| User memory action | `DELETE /api/user/living-profile` | tombstone; later extract blocked |

Application: `scripts/p38b-start-http-app.js` → `scripts/p1-dev-serve.js`, `NEXT_DIST_DIR=.cache/p38b-http`, `P1_HTTP_PORT=3205`, dedicated eval key, isolated Postgres. No production connection.

## 7. Cumulative provider ledger

Append-only `eval-results/p38b-live/ledger.jsonl`. Durable budget hooked in `lib/openai.js` when `PARLE_P38B_LEDGER_PATH` is set. Not reset.

| | Submission 1 | Continuation 1 | This continuation | Total |
| --- | --- | --- | --- | --- |
| Completions | 9 | 6 | **10** | **25** |
| Estimated USD (ledger snapshot) | ~0.0020 | ~0.0012–0.0047 mix | +~0.0032 | **0.00791145** |
| Cap | 15 / $1 | 15 / $1 | 25 / $1 | **at ceiling, under $1** |

This continuation consumed the additional ten calls (3 learn streams + 3 extracts + 1 recall stream + 1 recreate stream + 1 extract + 1 post-delete stream). Zero failures. Stopped paid usage after this evidence.

Models: `gpt-6-luna` streams; `gpt-4o-mini` extracts (resolved snapshot previously `gpt-4o-mini-2024-07-18`).

## 8. Historical Journal browser results

`tests/e2e/p38b-journal-quotes.spec.js` against 3205, chromium **and** Pixel 5: **PASS** (final rerun 6/6 including Settings).

Journey:

1. Authenticate via synthetic cookie.
2. `/journal` archive.
3. Click **I understand** (real privacy control; overlay not DOM-forced).
4–6. Calendar `${date}, entry`; visible body matches encrypted `diary` row.
7–8. **Remove this page** → **Keep**; entry remains.
9–12. Remove again; confirm **Remove** / **Remove page**; wait for application `DELETE /api/journal/:id`; body disappears.
13–14. Reload; day unmarked; SQL row gone.
15. Other account GET/DELETE **403/404**.

Retired `POST /api/journal` and `PUT /api/journal/:id` **410**. Encryption, ownership, archive-only behaviour preserved. Mobile intro heading is CSS-hidden; calendar and privacy dialog remain the accessible path.

## 9. Quotes favourites results

Same spec, desktop and mobile: **PASS**.

- Browse quotes; **Save this line**; `POST /api/quotes/favorites`.
- Visible **Remove saved line**; GET favourites non-empty; refresh persists.
- Visible Saved control (mobile CSS fix: unscoped `display:none` no longer overrides the mobile Saved button).
- Remove favourite; `DELETE /api/quotes/favorites`; persisted empty.
- Other account favourites do not equal this account’s ids.
- `POST /api/quotes/read` **410**.

No engagement tracking restored.

## 10. Genuine encoded-media validation matrix

`tests/unit/p38bGenuineMedia.test.js` **PASS**. Independent duration: ffprobe. Parser: `inspectChapterMedia`. Encoded format verified: **WebM/VP8+Opus** (and Opus audio-only WebM). Physical-device MediaRecorder compatibility remains external.

| Case | Size (bytes) | ffprobe ms | Expected | Actual | Persist |
| --- | ---: | ---: | --- | --- | --- |
| 1 Valid short video | 231084 | 8008 | accept | accept | yes |
| 2 Valid audio-only | 59649 | 6008 | accept | accept | yes |
| 3 Valid video >4 MiB | 4573654 | 20008 | accept | accept | yes |
| 4 Near five-minute | 7890240 | 290008 | accept | accept | yes |
| 5 Over-length >4 MiB with later content | 5207239 | 320008 | reject | reject | no |
| 6 Misleading Duration header | 231084 | 8008 | accept (~8s clusters) | accept | yes |
| 7 Truncated | 800 | header-only probe 8008 | reject | reject | no |
| 8 Video/audio track mismatch | 59649 | 6008 | reject | reject | no |
| 9 WebM without relying on Duration metadata | 231084 | 8008 | accept via clusters | accept | yes |
| 10 SCAN_CAP = `CHAPTERS_MAX_BYTES` (80 MiB) | — | — | match | **PASS** | — |

Case 9 is cluster-timeline inspection of genuine WebM, analogue of browser WebM that omits Duration. Physical MediaRecorder on device is not claimed.

## 11. Rejection-before-persistence evidence

`tests/unit/p38bChaptersRejectHttp.test.js` **PASS** on the same 3205 app.

Over-length fixture `POST /api/chapters` (authenticated, `video/webm`, recorded-at headers): **400**, error matches five-minute policy. `parle_chapters` row count unchanged. Media root did not accumulate a new permanent object. Subsequent valid 8s upload **201**, row present, then cleaned.

Parser rejection is therefore wired through the actual Chapters application route before `createChapter`.

## 12. Final executed regression results

| Suite | Environment | Result |
| --- | --- | --- |
| HTTP live recall + tombstone | Next 3205, ledger 16–25 | **PASS** (`http-live.json`) |
| Journal retrieve/delete desktop+mobile | Playwright 3205 | **PASS** |
| Quotes favourites desktop+mobile | Playwright 3205 | **PASS** |
| Settings-to-DB desktop+mobile | Playwright 3205 | **PASS** |
| Genuine media + SCAN_CAP | node:test | **PASS** |
| Chapters HTTP reject-before-persist | 3205 | **PASS** |
| Isolation (`p38IsolatedDb`) | unit | **PASS** |
| Integrity manifest | unit | **PASS** after reverting frozen-file logs |
| Canvas isolated 3203 cases | prior continuation | **PASS** (not reopened) |
| Moments restore | prior continuation | **PASS** |

## 13. Failures and their resolutions

| Failure | Root cause | Correction | Rerun |
| --- | --- | --- | --- |
| Prior recall “home life this week” | Question did not require the name | New synthetic Nia lifecycle; question “Do you remember my sister's name?” | Reply **Yes—Nia.** |
| Journal overlay intercept | Test clicked calendar before **I understand**; mobile heading hidden | Click privacy button; wait for calendar; click visible controls only | 4 Journal/Quotes + 2 Settings **PASS** |
| Mobile Quotes Saved missing | Unscoped `.haven-quotes__saved-mobile { display:none }` overrode the mobile rule | Wrap hide rule in `min-width: 768px` | mobile Quotes **PASS** |
| Integrity conversational SHA drift | Temporary context log in `conversationComplete.js` (and extract/apply logs in frozen memory files) | Reverted those three files | `integrityManifest.test.js` **PASS** |
| no-duration fixture inspect fail | Mutating EBML Duration id corrupted clusters | Do not corrupt the container; clusters already ignore Duration | genuine media **PASS** |
| Misleading duration `< 20s` fail | Naive `writeDoubleBE` over Duration | Fill Duration payload only; clusters win | genuine media **PASS** |

## 14. Changed files

- `lib/openai.js` — optional durable ledger when `PARLE_P38B_LEDGER_PATH` is set (eval/verification only)
- `scripts/p38b-start-http-app.js`, `scripts/p38b-http-live-memory.js`
- `scripts/p1-dev-serve.js` — include `mediaRoot` in runtime meta
- `styles/responsive.css` — mobile Quotes Saved visibility
- `tests/e2e/p38b-journal-quotes.spec.js`
- `tests/unit/p38bGenuineMedia.test.js`, `tests/unit/p38bChaptersRejectHttp.test.js`
- `eval-results/p38b-live/*` (ledger append, http-live.json, extract/context logs, http-runtime.json)
- `docs/phase3/p38b/REPORT.md`, `REPORT-submission-2.md`

No prompt, extractor, compiler, safety, or eligibility-threshold edits in the final tree. Frozen files restored.

## 15. Frozen integrity verification

| Identity | Expected | Verified |
| --- | --- | --- |
| Overlay | p22c-0.5 / `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | unchanged |
| Conversational | gpt-6-luna / `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9` | `integrityManifest` **PASS** |
| Safety | `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2` | **PASS** |
| Extractor | p33g-extract-0.1 / `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | unchanged |
| Extract model | gpt-4o-mini | used live |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | unchanged |
| Manifest | p38-integrity-1 | **PASS** |
| Memory-processing | `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4` | **PASS** |
| Historical production | p21-p2.1.0 / `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` | **PASS** |

## 16. Complete consolidated Phase 3 acceptance matrix

| Requirement | Result | Evidence |
| --- | --- | --- |
| Database isolation fail-closed | **PASS** | `p38IsolatedDb.test.js`; 3205 synthetic URL |
| Eligible conservative memory | **PASS** | Nia 3 / 0.66; prior Lila 3 / 0.66 |
| Eligible memory in assembled context | **PASS** | living-profile block on recall |
| Actual conversational recall | **PASS** | “Do you remember my sister's name?” → “Yes—Nia.” |
| Relationship correction | **PASS** | sister not partner (this run Nia; prior Lila) |
| Live tombstone + extract attempted recreation | **PASS** | raw Nia extract; `blocked_by_user_tombstone` |
| Actual Next HTTP memory journey | **PASS** | 3205 routes |
| Desktop Settings-to-DB | **PASS** | this run + prior |
| Mobile Settings (Account menu) | **PASS** | this run + prior |
| Canvas previously failing cases | **PASS** | isolated 3203 prior continuation |
| Moments restore | **PASS** | prior continuation |
| Voice / Focus | **PASS** | prior Phase 3 |
| Historical Journal retrieve/delete | **PASS** | this run desktop+mobile |
| Quotes favourites lifecycle | **PASS** | this run desktop+mobile |
| Retired quote-read | **PASS** | 410 |
| Retired journal write | **PASS** | 410 |
| Genuine media matrix | **PASS** | table §10 |
| Rejection before persistence | **PASS** | Chapters HTTP 400, no row |
| Frozen integrity | **PASS** | unit |
| Provider budget | **PASS** | 25 ≤ 25, $0.0079 ≤ $1 |
| Physical-device capture | **OPEN (external)** | not a local engineering blocker |
| R2 / production / Neon | **OPEN (external)** | §19 |

## 17. Final Chapters engineering verdict

**Local Chapters engineering is accepted.** Video/audio capture policy, five-minute independent duration, encrypted save path, thumbnails, timeline, deletion, missing-media, orphan recovery, save-navigation, session-expiry recovery, and development safeguards (30 / 100 MB / 80 MB) remain as previously accepted. Physical-device MediaRecorder and cloud storage stay release-external.

## 18. Final Phase 3 engineering verdict

**COMPLETE — FULL PHASE 3 ENGINEERING ACCEPTANCE.**

Mandatory local items in the founder’s closing list are closed with executed evidence. This is not CONDITIONAL ACCEPT.

## 19. Separate external release-blocker register

Unchanged and not deferred into this checkpoint:

- Historical Neon incident investigation (no connection or mutation under this authorization)
- Production deployment, production migration, production memory generate/inject
- Cloudflare R2 / cloud-storage activation
- Physical-device recording compatibility
- Commercial recording limits / monetisation (explicitly not approved)

## 20. Phase 4 progression recommendation

Phase 3 local engineering can progress to Phase 4 when the founder separately authorizes it. **This checkpoint does not start Phase 4.** Quotes provenance/marketing language remains Phase 4 content-policy work.
