# P3.7b — Reflection Reliability and Privacy Closure

**Verdict: PASS.** Journal today-write is no longer blocked by a historical row created today. Users can delete current and past pages with confirmation. Privacy copy matches verified storage behaviour. Quotes no longer increment gamification read counters. `/api/chat/reflect` remains unused and was **not** retired. No schema migration, prompts, or P3.8 work.

---

## 1. Verdict

| Claim | Status |
| --- | --- |
| Authoritative journal date is `entry_date` | Yes |
| Historical row with `created_at` today does not block today | Yes (int + browser) |
| Today create / edit | Yes |
| Delete today and historical, with confirm / Keep | Yes |
| Cross-account delete rejected | Yes (DB) |
| Encrypted at rest | Yes `enc:v1:` |
| Privacy copy accurate | Yes |
| Unsaved vs saved | Yes |
| Quotes UI does not POST `/api/quotes/read` | Yes |
| POST `/api/quotes/read` is 410 | Yes (auth) |
| Favourites + Home saved line | Yes |
| Reflect API unused, not wired to Journal | Yes |
| Integrity `p33h-integrity-1` | Unchanged |

---

## 2. Journal date bug root cause and fix

**Root cause**

`findEntryForDate` treated **either** `entry_date` **or** the local calendar day of `created_at` as identity. A page saved for an earlier `entry_date` whose `created_at` was today matched “today,” so POST returned 409 with that id. `isRowEditableOnClient` then used `entry_date` (and a one-day drift rewrite toward `created_at`), so PUT returned 403. The user could not write today’s page. `calendarDateKeyFromEntry` also rewrote a one-day `entry_date`/`created_at` split onto `created_at`, mixing audit time into the calendar key.

Postgres `DATE` values are now selected with `to_char(entry_date, 'YYYY-MM-DD')` so a driver `Date` object cannot shift the key by UTC offset.

**Fix (no migration)**

- Identity = `entry_date` only.
- `created_at` is audit-only.
- `findEntryForDate` → `WHERE user_id AND entry_date = $2::date`.
- Edit allowed only when `entry_date ===` resolved today.
- PUT updates content only; it does not rewrite `entry_date`.
- Unique `(user_id, entry_date)` still upserts concurrent saves of the **same** day.

**Client date**

`X-Client-Date` is used as today only if it is a real `YYYY-MM-DD` and within **±1 calendar day** of the server’s **local** today (timezone / midnight). Malformed or far-away values fall back to server today and are not stored as a forged day.

Timezone: the human’s local “today” can differ from the server by one date. That is accepted. Forging `2020-01-01` is not. Historical pages are not rewritten.

---

## 3. Journal deletion behaviour

DELETE is authorized **before** the past-edit lock. Owner only. Returns 404 if the id is missing or not owned.

UI: **Remove this page** → **Remove this page? / Remove / Keep**. Keep cancels. Failed DELETE leaves the row and shows an error. No bulk delete, no recycle bin. Account delete still `ON DELETE CASCADE` on `diary.user_id`.

---

## 4. Privacy copy changes

Removed: “Nothing you write here is shared, scored, or sent anywhere.”

Now (modal, page, mobile hint):

> Your journal is saved privately to your account and encrypted at rest. Your entries are not automatically sent to the AI or used as conversational memory.

Not claimed: E2E encryption, on-device-only storage, absolute confidentiality.

Unsaved vs saved: **Unsaved** / **Unsaved changes** / **Saved to your account**. No `localStorage` drafts.

Journal is still absent from `livingMemoryOps` and `sessionEndMemory`.

---

## 5. Quotes tracking cleanup

Callers of `POST /api/quotes/read`: only `HavenQuotes` (removed) and tests (updated). No scripts.

The endpoint now returns **410** `DEPRECATED_QUOTES_READ` after auth (same pattern as gamification progress POST). It does not increment `quotes_read`. Historical counters and `quote_favorites` are untouched. Collection and Home ribbon remain.

**Content cleanup (recommend later, not done):** duplicate Wilde “Some cause happiness…” (Heartbreak + Letting Go); Healing “choice of his enemies”; Heartbreak infatuation sleeplessness line; Moving On temptation; “you'll love again” / “that's not a promise. it's just true.” Do not import a new collection.

---

## 6. Reflection API dependency findings

`/api/chat/reflect` is **not** referenced from `components/haven`, Canvas, Journal, Quotes, or scripts. It would call `openaiChatComplete` on a **chat transcript**, not journal.

**Retirement requirements (not executed):** confirm no production client; then 410; keep the file until a deprecation window; never attach it to Journal. Risk of 410 now: unknown old clients. Left callable; unused in supported UI. Zero paid calls this checkpoint.

---

## 7. Actual regression results

`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3188`, synthetic, zero paid calls.

**Unit:** `p37bJournalDates.test.js` 3/3; `p34DeprecatedCleanup`; `p37ReflectionInventory`; `integrityManifest` 3/3.

**Int:** `p37bJournal.int.test.js` PASS (mismatch fixture, two days, concurrent same-day upsert, encrypt, steal-delete false, owner delete).

**Playwright `p37b-journal.spec.js`:** 4/4 (chromium + Pixel 5).

| # | Case | Result |
| --- | --- | --- |
| 1 | Today create/edit | Pass |
| 2 | Date mismatch closure | Pass (int + today save beside yesterday) |
| 3 | Historical accessible | Pass |
| 4 | Delete today | Pass |
| 5 | Delete historical | Pass |
| 6 | Cross-account delete | Pass (int) |
| 7 | Delete Keep | Pass |
| 8 | Absent after refresh | Pass |
| 9 | Encrypted storage | Pass (int) |
| 10 | Privacy copy | Pass |
| 11 | Unsaved / saved | Pass |
| 12 | Mobile compose + delete | Pass |
| 13 | Quotes navigation | Pass |
| 14 | Favourites | Pass (Save this line) |
| 15 | Home saved line | Pass (“A line you kept close”) |
| 16 | No quote-read POST | Pass + 410 |
| 17 | Guest login wall | Pass |
| 18 | No Journal-to-memory | Source + inventory |
| 19 | Chat + Moments | Pass |
| 20 | Frozen identities | Pass |

---

## 8. Desktop and mobile screenshots

`docs/phase3/p37b/screenshots/`. Synthetic only.

![Privacy copy](screenshots/desktop-journal-privacy.png)

![Unsaved](screenshots/desktop-journal-unsaved.png)

![Saved](screenshots/desktop-journal-saved.png)

![Historical locked + remove](screenshots/desktop-journal-historical.png)

![Mobile delete confirm](screenshots/mobile-journal-delete.png)

![Quotes after tracking removal](screenshots/desktop-quotes.png)

Also on disk: `desktop-journal-delete-confirm.png` (confirm row clipped in that capture; mobile confirm is the clear evidence), `mobile-journal-compose.png`, `mobile-quotes.png`.

---

## 9. Changed files

- `lib/journal.js` — `entry_date` identity; today-only edit
- `lib/journalDb.js` — date query/serialize; find by `entry_date`; PUT does not rewrite dates; delete returns boolean
- `lib/journalClientDate.js` — validate ±1 day
- `pages/api/journal/index.js`, `pages/api/journal/[id].js` — resolved today; DELETE before edit lock
- `components/haven/HavenJournal.js`, `LockedEntryPanel.js` — privacy, unsaved, delete confirm
- `components/haven/HavenQuotes.js` — no read POST
- `pages/api/quotes/read.js` — 410
- Tests: `p37bJournalDates.test.js`, `p37bJournal.int.test.js`, `p37b-journal.spec.js`, inventory/p34/p37 e2e updates
- `docs/phase3/p37b/REPORT.md`, `docs/phase3/p37b/screenshots/*`

No prompt, extractor, compiler, schema, or memory-lifecycle files.

---

## 10. Integrity verification

| Identity | Expected | Verified |
| --- | --- | --- |
| Manifest | `p33h-integrity-1` | Yes |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Yes |
| Memory-processing | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` | Yes |
| Candidate `p33g-extract-0.1` | `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Yes |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Yes |

---

## 11. Remaining limitations

- ±1 client date still allows creating “yesterday” if the client sends yesterday (timezone window).
- No deleted-page recovery.
- Quotes content not edited.
- `/api/chat/reflect` still live if someone POSTs it.
- Journal/Quotes stay secondary; not in Canvas nav.

Carry-forward P3.8 blockers unchanged (v1 extractor, unsafe summaries, unapplied `0017`, `runSessionEnd` summary-rev race, `p33MemoryControl.int.test.js`, live HTTP generation, browser memory deletion, Moments auth refresh, concurrent Moments save, guest Moments plaintext, Voice rerun, Safari/mic, no semantic forgetting).

---

## 12. Recommendation for final P3.7 closure

**Close P3.7 / P3.7b.** Journal and Quotes remain secondary. Reliability, deletion, privacy wording, and quote-read tracking are closed. Do not start P3.8 from this report.

Stop.
