# P3.6 — Moments: Product Value and Experience

**Verdict: PASS** for this bounded product-experience checkpoint. Moments is a private, user-curated collection of kept lines, not an administrative bookmark list. Guest storage remains **plaintext on-device**. No schema migration, prompt change, memory integration, or P3.7 work was done. Frozen identities are unchanged. P3.7 was not started.

---

## 1. Verdict

| Claim | Status |
| --- | --- |
| Save from Chat and Focus | Yes (Playwright guest, provider stubs) |
| Saved vs unsaved state | Filled bookmark, `aria-pressed`, “Kept in Moments” |
| Duplicate saves | Guest store + `createMoment` return existing row |
| Streaming incomplete save lock | Save disabled on last assistant while `thinking` |
| Revisit, expand, remove, empty | Yes |
| Guest persist after refresh | Yes (`localStorage`) |
| Authenticated encrypt-at-rest | Yes (synthetic cluster; `text_enc` ≠ plaintext) |
| Cross-account isolation | Yes (`deleteMoment` other user = false) |
| Consent import + repeat dedupe | Yes (`consent_required`; second import 0) |
| Keep / remove Moments on conversation delete | Yes (guest UI + store) |
| Guest Moments encrypted | **No** — plaintext `parle.moments.guest.v1` |
| Personal notes / titles | **Deferred** — needs schema |
| AI titles / categories / Journal | Not implemented (P3.7) |
| Integrity `p33h-integrity-1` | Unchanged |

---

## 2. Existing Moments functionality and usability findings

Inspected before changing: `momentsStore.js`, `momentsDb.js`, `/api/moments`, `CanvasAssistantActions`, HavenChatV2 bubbles, Focus actions, `ParleMomentsCanvas`, `DeleteConversationDialog`, guest import, conversation delete keep/remove.

What already worked (not treated as broken):

- Authenticated Moments encrypt via `enc:v1:` AES-GCM; list/create/delete scoped to `guard.payload.id`.
- Guest Moments persist in `localStorage` key `parle.moments.guest.v1`.
- Import requires `consent: true`; `guest_source_key` unique per account.
- Conversation delete already offered Keep vs Delete Moments.
- Conversation FK is `ON DELETE SET NULL`; account delete is `ON DELETE CASCADE`.
- Chat and Focus already shared `CanvasAssistantActions`.

Usability problems with evidence:

| Finding | Evidence |
| --- | --- |
| Empty state was generic (“No Moments yet.” / “Words worth keeping.”) | Before screenshots |
| Full response dumped with no short/long distinction | Before collection copy; no Read all |
| Locale timestamps only | Cards used raw `toLocaleString` feel |
| Save was icon-only; confirmation was brief “Saved to Moments” | Chat before |
| Duplicate saves possible for same reply | No server-side plaintext match before P3.6 |
| Remove had no confirm | One-click trash |
| Guest privacy (plaintext, device-only) was not stated on the page | Before empty |
| Streaming save could theoretically keep a partial last bubble | Save was not locked to `incomplete` |
| Before desktop collection screenshot | **Unreliable** (blank/raced after reload); empty and chat before shots are genuine |

Excerpt selection: worth a **lightweight** path (contained selection ≥ 24 characters). No custom mobile highlighter.

---

## 3. Implemented improvements

1. Collection copy and empty state: private-collection language; “Nothing is saved automatically.”
2. Day groups (`Today` / `Yesterday` / weekday) and relative “Today · time”.
3. Long lines (>280 characters) preview with **Read all** / **Show less**.
4. Filled bookmark, `aria-pressed`, status “Kept in Moments” / “Kept this passage”.
5. Duplicate: guest `sameMoment`; server `createMoment` returns existing decrypted match.
6. Streaming: `incomplete` disables save on the in-flight last assistant reply (Chat and Focus).
7. Retry on save/remove failure.
8. Optional excerpt if the current selection is a long substring of the reply; otherwise the full reply.
9. Remove confirm: “Remove this Moment?” / Remove / Keep.
10. Missing conversation: “Kept without the original conversation”; no broken return link.
11. Guest privacy line: device-only, **not encrypted in the cloud**.
12. Guest `/chat?c=` return when a conversation id still exists.

Not implemented: user titles/notes (would need a column), folders, tags, AI summaries, injecting Moments into the model.

---

## 4. User value of each improvement

| Change | Why it matters |
| --- | --- |
| Collection language | Feels like kept insight, not a CMS |
| Day groups + readable time | Easy to find what they kept recently |
| Preview vs Read all | A short reassurance and a long explanation are different objects |
| Filled bookmark + “Kept in Moments” | Confidence the line is actually kept |
| Dedupe | Same reply is not clutter |
| Incomplete lock | Does not keep a half-streamed sentence |
| Excerpt (optional) | Keep one sentence without a mobile selection UI |
| Remove confirm | Accidental loss is costly emotionally |
| Orphan label | Delete-conversation keep still makes sense |
| Guest plaintext disclosure | Honest privacy boundary |

---

## 5. Save and revisit experience

**Save:** Bookmark on the assistant reply in Chat and Focus. Unsaved = outline icon, `Save to Moments`. Saved = filled icon, `Remove from Moments`. Status “Kept in Moments” (~2.2s). Duplicate POST/save returns the same id; the control stays saved.

**Streaming:** Last assistant while `thinking` cannot save (`Wait until the reply finishes`).

**Excerpt:** Native selection only; short or non-contained selection saves the full reply. No drag-to-highlight overlay.

**Revisit:** `/moments` in the Canvas shell. Chronological day sections. Short cards in full. Long cards truncated until Read all. Copy, return (if live), remove with confirm.

**Empty:** “Nothing kept yet.” plus how to keep a line.

Focus save confirmation in the after screenshot is the filled bookmark (status toast had already cleared after the Chat save). Control state is the durable signal.

---

## 6. Privacy and storage verification

| Surface | Actual |
| --- | --- |
| Authenticated `parle_moments.text_enc` | Ciphertext, `enc:v1:` AES-256-GCM (`lib/security/encryption.js`). Int test: stored ≠ plaintext, contains `:` |
| Ownership | `listMoments` / `deleteMoment` filter `user_id`. User B cannot list or delete A’s row |
| Dedupe | Decrypt-and-compare (no unique index on ciphertext; GCM IV would make one useless) |
| Render | React text nodes; XSS fixture did not set `window.__p36xss` |
| Guest | **Plaintext JSON in `localStorage`**. Anyone with the device/browser profile can read it. Not synced. Not claimed as encrypted |
| Account deletion | Schema `REFERENCES users(id) ON DELETE CASCADE`. Not re-run as a live HTTP account-delete in this checkpoint |
| `/api/memory` | Not reconnected |

No new encryption architecture and no migration.

---

## 7. Guest and authenticated continuity

- Guest rows survive page reload (Playwright).
- `persistGuestConversationsImport` without `consent: true` throws `consent_required` (400).
- Consent import of one Moment → `importedMoments === 1`; repeat payload → `0`; one plaintext row on the account.
- Import writes under the authenticated `user_id` only, with `guest_source_key`.
- Declined import does not persist (consent gate).
- Removed guest rows are absent from a later payload if the client no longer sends them; server does not resurrect by conversation text.
- Guest conversations/drafts were not redesigned.

Authenticated browser login→refresh of Moments was **not** driven in Playwright this checkpoint. Persistence for accounts is covered by encrypted DB create + list on the synthetic cluster.

---

## 8. Conversation deletion behaviour

Existing dialog kept:

- **Delete conversation and Moments** (default).
- **Keep my Moments** (detach; conversation gone, line remains).

Guest:

- Keep → Moment still listed with “Kept without the original conversation”; no Return link.
- Remove with conversation → empty collection.

Authenticated detach/delete helpers (`detachMomentsFromConversation` / `deleteMomentsForConversation`) were left as-is; conversation code still calls them. Conversation FK `ON DELETE SET NULL` still applies if a conversation row disappears underneath.

---

## 9. Actual regression test results

Environment: `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3188` (local p1-dev-serve, synthetic, **not** production). Provider stubs / mocked guest-send SSE. Zero paid provider calls.

**Unit / integration (24/24 in this batch):** `momentsGuest.test.js`, `privacyMoments.test.js`, `guestImport.test.js`, `guestConversationsImport.test.js`, `integrityManifest.test.js`, `p36Moments.int.test.js`.

**Playwright `p36-moments.spec.js`: 8/8** (chromium + Pixel 5).

| # | Case | Result |
| --- | --- | --- |
| 1 | Save from Chat | Pass |
| 2 | Save from Focus | Pass |
| 3 | Duplicate prevention | Pass (unit + int + UI stays Remove) |
| 4 | Saved-state feedback | Pass |
| 5 | Revisit collection | Pass |
| 6 | Read long response | Pass (Read all) |
| 7 | Remove | Pass (confirm) |
| 8 | Empty collection | Pass |
| 9 | Authed persist after refresh | Int list after insert; **no cookie browser refresh** |
| 10 | Guest persist after refresh | Pass |
| 11 | Keep Moments on delete | Pass |
| 12 | Remove Moments on delete | Pass |
| 13 | Retained Moment without conversation | Pass |
| 14 | Import with consent | Pass (int) |
| 15 | Repeat import dedupe | Pass (int) |
| 16 | Cross-account reject | Pass (int) |
| 17 | Encrypted authed persistence | Pass (int) |
| 18 | Safe render of untrusted text | Pass (e2e) |
| 19 | Mobile save / view / remove | Pass |
| 20 | Chat / Focus intact | `canvas-view` Moments/Focus cases pass after copy updates. Full `voice-flow` 32/32 **not re-run** (P3.5b). Save control `aria-label` still `Save to Moments` |

Excerpt unit: short/unrelated selection is not an excerpt.

`p33MemoryControl.int.test.js` was **not** re-run or fixed (carry-forward).

---

## 10. Desktop and mobile screenshots

All under `docs/phase3/p36/screenshots/`. Synthetic copy only.

### Before

![Desktop empty before](screenshots/before-desktop-empty.png)

![Mobile empty before](screenshots/before-mobile-empty.png)

`before-desktop-collection.png` was a failed/raced capture (blank after reload). Do not treat it as product evidence. `before-desktop-chat.png` and `before-mobile-collection.png` remain on disk as captured.

### After

![Desktop empty](screenshots/desktop-empty.png)

![Desktop collection](screenshots/desktop-collection.png)

![Desktop expanded](screenshots/desktop-expanded.png)

![Desktop save from Chat](screenshots/desktop-save-chat.png)

![Desktop Focus saved state](screenshots/desktop-save-focus.png)

![Mobile empty](screenshots/mobile-empty.png)

![Mobile collection](screenshots/mobile-collection.png)

![Mobile expanded](screenshots/mobile-expanded.png)

![Mobile remove confirm](screenshots/mobile-remove.png)

---

## 11. Changed files

Product:

- `lib/parle/momentsStore.js` — excerpt resolve, dates, guest dedupe, delete helpers
- `lib/parle/momentsDb.js` — create returns existing duplicate
- `components/haven/canvas/CanvasAssistantActions.js` — saved state, excerpt, retry, incomplete
- `components/haven/HavenChatV2.js` — `incomplete` on last streaming assistant (Chat + Focus)
- `components/haven/canvas/ParleMomentsCanvas.js` — collection UX
- `styles/parle-canvas.css` — privacy, day label, expand, confirm, saved icon

Tests / evidence:

- `tests/e2e/p36-moments.spec.js`
- `tests/e2e/p36-before-shots.spec.js`
- `tests/unit/p36Moments.int.test.js`
- `tests/unit/momentsGuest.test.js`
- `tests/unit/privacyMoments.test.js`
- `tests/e2e/canvas-view.spec.js` — copy, confirm, mobile sidebar attach
- `tests/e2e/p35b-voice-closure.spec.js` — Kept/Saved status regex
- `docs/phase3/p36/REPORT.md`
- `docs/phase3/p36/screenshots/*`

No prompt, extractor, compiler, summary CAS, memory-lifecycle, or schema files.

---

## 12. Integrity verification

| Identity | Expected | Verified |
| --- | --- | --- |
| Manifest | `p33h-integrity-1` | Yes (`integrityManifest.test.js`) |
| Overlay `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` | Yes |
| Memory-processing | `0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28` | Yes |
| Candidate `p33g-extract-0.1` | `58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d` | Yes |
| Compiler | `ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545` | Yes |

Historical evaluation results were not rewritten.

---

## 13. Remaining limitations

- Guest Moments are plaintext in the browser profile; clearing site data deletes them.
- No unique DB constraint on moment body (ciphertext uniqueness is not meaningful).
- No user-authored title/note without a migration.
- Excerpt depends on native selection; easy on desktop, awkward on many phones (by design).
- Authenticated Moments UI was not cookie-refreshed in Playwright this checkpoint.
- Full voice-flow suite not re-executed here.
- Safari / real microphone still unverified (P3.5b).
- Deduping is same text + same conversation id; identical text in two chats can be kept twice.

---

## 14. Outstanding release blockers

Carry into P3.8 or an authorized release-readiness checkpoint. **Not fixed in P3.6:**

- Production v1 relationship extractor
- Unsafe production session summaries
- Unapplied production migration `0017_memory_lifecycle.sql`
- Summary revision capture race in `runSessionEnd`
- Failing `p33MemoryControl.int.test.js` regression
- Outstanding P3.3h live HTTP conversation-generation verification
- Outstanding integrated browser memory deletion verification
- Development-only conservative extraction
- Real microphone and Safari/iOS verification limitations
- No comprehensive semantic forgetting

---

## 15. Recommendation for P3.7

Accept P3.6 as the Moments experience checkpoint.

P3.7 should own **Journal, Quotes, and reflection** as separate, opt-in writing — not automatic Moments-to-memory and not AI-titled Moments.

If titles or personal notes on Moments are wanted, authorize a schema change first.

Do not start P3.7 from this report.

Stop.
