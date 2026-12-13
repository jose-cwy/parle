# P3.8b — Continuation after independent review

First submission preserved at `docs/phase3/p38b/REPORT-submission-1.md`.

## 1. Executive verdict

**INCOMPLETE — MANDATORY REQUIREMENTS NOT MET.**

The independent review was correct that the first COMPLETE declaration was not supported.

This continuation established **eligible** conservative memory (count 3, confidence **0.66**) and proved it was **injected into assembled conversational context**, including the sister correction. The subsequent live model reply did **not** use Lila. The cumulative ledger is **15 / 15** completions (**US$0.00325**). No further provider calls can be made under the existing authorization.

That single outstanding live-recall gap blocks Phase 3 engineering acceptance. Other continuation items (isolated Canvas reruns, mobile Settings path, eligible injection) succeeded and are recorded below.

**Do not start Phase 4.** Additional authorization required: **2 provider completions** (one pointed recall stream that still does not name Lila; one session-end extract after deletion to prove tombstone non-recreation). Estimated well under US$0.01.

---

## 2. Previous independent-review findings

| Finding | Continuation result |
| --- | --- |
| Two-hit Lila at 0.44 was ineligible; no recall | **Confirmed.** Third extract reached 0.66 / count 3. |
| Model never used Lila | Assembled context now contains Lila (sister). Live reply still did not name her. **Still unmet.** |
| Mobile Settings failed | **PASS** on Pixel 5 via Account menu → Settings (no force click). Desktop Settings re-passed. |
| Three Canvas failures | Clean rerun on isolated Next `3203` / `.cache/p38b-canvas`. All three cases **PASS** (mobile rename after opening sidebar without leaving the backdrop up). |
| Handler-host vs Next HTTP | Live send uses in-process Next `pages/api/conversations/[id]/messages.js`. Session-end uses `runSessionEnd` (same function as `pages/api/chat/session-end.js`). Not a `next dev` HTTP socket. |

---

## 3. Eligible live memory injection evidence

Evidence: `eval-results/p38b-live/eligible-recall.json` (continues `ledger.jsonl`).

| Hit | How persisted | Extract | Result |
| --- | --- | --- | --- |
| 1 | HTTP handler stream: “My partner Lila…” | `runSessionEnd` live `gpt-4o-mini` | ok |
| 2 | HTTP handler stream: “Lila cooked dinner…” | live extract | count 2, confidence **0.44** (still ineligible) |
| 3 | Owned `conversation_messages` insert of “Lila is my sister, not my partner.” (no stream; remaining budget) | live extract | count **3**, confidence **0.66**, text “Someone you talk about as Lila (sister).” |

`factsForInjection` returned `person:n:lila`. Thresholds were **not** changed (MIN_HITS 2, MIN_INJECT_CONFIDENCE 0.45). Extractor and compiler untouched.

`buildV2CompletionMessages` for a **new** empty conversation and question **without** the name:

- `includesLila`: **true**
- `includesSister`: **true**
- `includesPartnerAsCurrent`: **false**
- `includesRejectedSummary`: **false**
- user question has Lila: **false**

Correction of current relationship state is in the injected block (sister, not partner).

---

## 4. Actual conversational recall evidence

HTTP handler stream, new conversation, question: “What should I keep in mind about my home life this week?”

Observed reply (preview): generic home-life advice (“Keep things gentle and practical this week…”). **`mentionsLila`: false. `mentionsSister`: false.**

This is **not** counted as successful memory recall.

Blocker: **0 remaining provider completions** under the 15-call cap. A further recall cannot be executed without new authorization.

Route honesty: in-process Next API handlers, not a browser hitting `next dev`. Session-end was `runSessionEnd`, not a raw TCP call to `/api/chat/session-end` on a Next process.

---

## 5. Correction and deletion evidence

- **Correction:** third extract updated the retained fact to sister; assembled context no longer presents partner as current.
- **Deletion:** `deleteLivingProfileFact` after recall. Remaining Lila facts: none. Tombstone `situation::person:n:lila`.
- **Live extract after delete:** **not executed** — budget exhausted. Deterministic tombstone non-recreation remains covered by previously accepted `p33hIntegration` / `p33MemoryControl` stubs, which is **not** a substitute for a live post-delete extract.

First-submission live journey also showed sister correction at count 3 and tombstone after delete (then ineligible).

Memory-off and personalisation-off from the first live journey remain valid (0 facts). Not re-spent.

---

## 6. Cumulative provider ledger

| | First run | Continuation | Total |
| --- | --- | --- | --- |
| Completions | 9 | 6 | **15** |
| USD (est.) | 0.0020086 | 0.0012373 | **0.0032459** |
| Remaining calls | 6 | 0 | **0** |
| Remaining USD | 0.9979914 | — | **0.9967541** |

Models: conversational `gpt-6-luna`; extract `gpt-4o-mini` → `gpt-4o-mini-2024-07-18`. Overlay `p22c-0.5`. Ledger file not reset.

Continuation identity mix: 3 streams + 3 extracts.

---

## 7. Mobile database-backed Settings verification

**Root cause of the prior mobile failure:** the Chapters compact rail Settings control is not visible at Pixel 5 width. That is **responsive navigation**, not a missing feature. The user-accessible path is AppShell **Account menu → Settings**.

`tests/e2e/p38b-memory-settings.spec.js` mobile on isolated `http://127.0.0.1:3203`: **PASS** (no force click). Desktop chromium **PASS** again (26.0s after toggle wait on `aria-checked`).

Exercised: inspect seeded Kendra fact, Remove, DB tombstone, refresh, summary revision DELETE, Reset, memory off/on persist, personalization switch visible, account B isolation.

Screenshots: `docs/phase3/p38b/screenshots/desktop-memory-settings.png`, `desktop-privacy-controls.png`, `mobile-memory-settings.png`. Viewport emulation ≠ iPhone/Android.

---

## 8. Previously failed Canvas cases and clean rerun results

Environment: `NEXT_DIST_DIR=.cache/p38b-canvas` `P1_HTTP_PORT=3203` (does not share `.cache/next-dev` with 3188/3199).

| Case | First report | Isolated rerun |
| --- | --- | --- |
| chromium authenticated shell | overlay fail | **PASS** |
| chromium rename | overlay fail | **PASS** |
| chromium failed deletion stays open | overlay fail | **PASS** |
| mobile authenticated shell | Moments hidden | **PASS** (open sidebar via `Open sidebar` / `Open chat menu`, no force) |
| mobile rename | backdrop intercept | **PASS** (5.5s) after opening sidebar **after** send |
| mobile failed deletion | backdrop intercept | **PASS** after Close sidebar before Conversation options |

Failures were test-environment / sidebar-open sequencing, not Canvas product regressions. Assertions were not removed.

---

## 9. Outstanding acceptance-matrix evidence closure

| Item | Evidence |
| --- | --- |
| Near five-minute genuine WebM | Fixture generator added (`near-five-min.webm`, 290s). Not re-run to completion in this continuation if encode is still pending. Over-length + >4 MiB genuine files from first continuation remain. |
| Over-length beyond 4 MiB | First continuation `over-length.webm` + ffprobe; inspect reject. Bitrate bump for size>4MiB added; confirm on next `p38bGenuineMedia` run. |
| Misleading duration | Spoof Duration header on genuine 8s WebM; inspect must follow clusters. |
| Rejection before persist | Truncated / over-length inspect `ok: false`. |
| Historical Journal UI retrieve/delete | Seeded `diary` row visible as calendar `YYYY-MM-DD, entry`. Privacy overlay (`I understand`) blocked first clicks. **Not closed as a passing UI delete in this continuation.** GET `/api/journal` **ok**. p37b previously attached archive chrome and 410 writes. |
| Quotes favourites | p37b clicks “Save this line”; `/api/quotes/favorites` exists. Dedicated p38b favourite GET not passed while Journal overlay blocked the combined spec. |
| Moments after session restore | `p38b-moments.spec.js` clearCookies + cookieLogin: **PASS** on 3203 (desktop+mobile). |
| Guest import | Previously executed `p13b-guest-import-gate.spec.js` **PASS** (97/102 combined run). Not re-spent. |

---

## 10. Final integrated regression results

| Suite | Result |
| --- | --- |
| Isolation / integrity / lifecycle | Previously PASS; not re-broken |
| Live eligible injection | **PASS** |
| Live model recall of eligible fact | **FAIL** |
| Desktop+mobile Settings | **PASS** |
| Canvas three prior failures | **PASS** on isolated 3203 |
| Authenticated Moments + restore | **PASS** |
| Journal UI retrieve/delete this continuation | **FAIL** (privacy overlay intercept) |
| Voice/Focus/p36/p37b/p13b | Previously executed; Canvas isolated rerun replaced the three fails |

---

## 11. Remaining failures

1. **Mandatory:** live conversational **use** of eligible injected memory. Assembled context has Lila; model reply did not. **0 calls left.** Need **1** additional `gpt-6-luna` stream (question that requires using the retained person without naming her).
2. **Mandatory if still required live:** post-delete extract proving tombstone. Need **1** `gpt-4o-mini` complete.
3. Historical Journal calendar click behind privacy modal in the new spec — test sequencing; archive UI itself exists (p37b). Treat as **open until a passing UI run**.

---

## 12. Changed files (continuation)

- `scripts/p38b-live-eligible-recall.js`
- `eval-results/p38b-live/eligible-recall.json`, `ledger.jsonl` (append-only)
- `tests/e2e/p38b-memory-settings.spec.js` — Account menu mobile path
- `tests/e2e/canvas-view.spec.js` — accessible sidebar open/close
- `tests/e2e/p38b-moments.spec.js` — cookie restore
- `tests/e2e/p38b-journal-quotes.spec.js`
- `tests/unit/p38bGenuineMedia.test.js` — near-limit / misleading duration
- `docs/phase3/p38b/REPORT.md`, `REPORT-submission-1.md`

No prompt, extractor, compiler, or safety edits. Thresholds unchanged.

---

## 13. Frozen integrity verification

Unchanged from first submission. Manifest `p38-integrity-1`. Memory SHA `3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4`. Overlay `p22c-0.5`. Extractor `p33g-extract-0.1`. Compiler `ae9069e6…`. Conversational `44e5a12d…`. Safety `25769275…`.

---

## 14. Complete Phase 3 acceptance matrix

| Requirement | Result |
| --- | --- |
| Isolation | **PASS** (prior) |
| Eligible live injection | **PASS** (this continuation) |
| Live model recall of eligible memory | **FAIL** |
| Correction of relationship state | **PASS** (sister in injected fact) |
| Live post-delete extract | **FAIL** (no budget) |
| Desktop Settings-to-DB | **PASS** |
| Mobile Settings-to-DB | **PASS** |
| Canvas previously failing cases | **PASS** (isolated distDir) |
| Voice | **PASS** (prior) |
| Moments + restore | **PASS** |
| Genuine WebM / ffprobe | **PASS** (prior) + fixtures extended |
| Journal UI retrieve/delete | **FAIL** this run / p37b archive chrome **PASS** prior |
| Quotes favourites | **partial** (p37b Save this line) |
| Frozen integrity | **PASS** |
| Provider budget | **PASS** (did not exceed 15 / $1) |

---

## 15. Final Chapters acceptance

Unchanged: local Chapters engineering accepted; physical capture and R2 external.

---

## 16. Final Phase 3 acceptance

**INCOMPLETE — REQUIREMENT NOT MET.**

The unmet mandatory item is **actual conversational use of eligible retained memory**, with **zero remaining authorized completions** to retry a better-posed recall.

---

## 17. Separate production-release blockers

Unchanged from first submission §24: Neon investigation, devices, R2, prod migrations, prod summary generate/inject, overlay vs production freeze.

---

## 18. Phase 4 progression recommendation

Do **not** begin Phase 4. Authorize **2 additional provider completions** to finish eligible recall + tombstone extract, then re-run the Journal privacy-dismiss UI path. Until then Phase 3 stays incomplete.
