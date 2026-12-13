# P3.1 — Product Feature and Value Audit

**Status:** complete (read-only). No application, prompt, schema, or production change. No P3.2 implementation.

**Inspection method:** source, unit/e2e tests, and synthetic fixtures only. No production database, no real user memories, no paid provider calls.

**Baselines (verified this audit):**

| Role | Identifier | SHA-256 |
| --- | --- | --- |
| Development prompt overlay | `p22c-0.5` | `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` |
| Production prompt-file combined hash (`PROMPT_HASH_FILES`) | `p21-p2.1.0` | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |

Computed locally via `lib/parle/devPrompt.js` (`developmentPromptSha` / `APPROVED_CANDIDATE_SHA`) and `hashPromptFiles()`. Both match the authorized constants. Runtime V2 still applies `applyRuntimeDevPrompt` after assembly (`lib/parle/conversations.js` around line 874). Production file contents of `lib/parle/prompts.js` and related hash files were not rewritten.

---

## 1. Executive summary

The live conversation product is **HavenChatV2 on `/chat`**. There is **no HavenChat fallback**. Authenticated turns persist in encrypted `conversation_messages`. Guests persist conversations in IndexedDB. That cutover is real.

**Relationship memory is assembled on the V2 read path but not updated from V2 writes.** Session-end still reads legacy `chat_memory` (global, no `conversation_id`) and **ignores the client `transcript` that V2 already sends**. V2 does not insert into `chat_memory`. For users who only chat on Canvas:

- `last_session_summary` is not refreshed from the conversation they just had.
- Living-profile extraction does not see that conversation.
- If leftover `chat_memory` rows exist from the old `/api/chat/send` path, session-end can summarize **the wrong thread**, then inject it as “previous session.”

That is the highest product-integrity finding. Settings still offer “remember” and “What parlé remembers.” The UI can look complete while continuity is stale, empty, or contaminated.

**Moments work as encrypted saved excerpts** (account) or **plaintext localStorage** (guest), with keep-on-delete and guest import. They are bookmarks, not a second product layer. No edit API.

**Voice is a composer feature** (browser SpeechRecognition plus optional server transcription behind flags). **Focus is a layout pager**, not a separate memory or voice product.

**Journal, quotes, and gamification** still exist as app routes and APIs. They are not wired into V2 memory. Gamification is already marked deprecated but V2 still POSTs counters.

**Priority challenge:** voice-first polish would be more *visible*, but advertising memory while the write path is disconnected is a **trust defect**. Phase 3 should reconnect V2 session-end to `conversation_messages` (and user control of what is stored) **before** new memory features, Moments productization, or reflection dashboards.

---

## 2. Current feature inventory

Status: **Implemented** = reachable on the live V2 path with persistence that matches the UI. **Partial** = code exists but a required path is disconnected, gated, or leftover. **Unused / leftover** = API or table not used by Canvas. **Broken for V2** = live UI depends on it, but the data source does not match V2 storage.

| Feature | Status | Guest | Authenticated | Product value today |
| --- | --- | --- | --- | --- |
| Canvas chat (HavenChatV2) | Implemented | IDB conversations | Encrypted `conversations` / `conversation_messages` | Core product |
| Six modes (selectable subset in UI) | Implemented | Yes | Yes | Distinct conversation styles |
| Crisis / safety replies | Implemented | Yes | Yes | Mandatory safety |
| Development overlay `p22c-0.5` | Implemented (non-production env) | n/a | n/a | Response quality (eval-accepted) |
| Living profile (facts JSON) | Partial / V2 write broken | No | Encrypted `user_living_profile`; inject on V2; extract from `chat_memory` | Continuity **claimed**, often **not updated** |
| Preference knobs | Partial | No | Unencrypted `user_preference_profile`; session-end updates signals from client stats | Soft reply style, not relationship memory |
| Last-session summary | Partial / V2 write broken | No | Encrypted `users.last_session_summary`; inject if `memory_enabled` | Same write-path gap |
| Returning opening | Partial | No | Extra LLM call from stale/empty summary | Continuity theatre if summary is wrong |
| Hidden think | Implemented, default **off** | n/a | Extra provider call if `PARLE_HIDDEN_THINK=on`; V2 stream sets `skipThink` when `streamFn` present | Latency/cost; not on by default |
| Legacy `chat_memory` | Leftover write (`/api/chat/send`); still **read** by session-end | No | Encrypted global buffer | Contamination risk |
| `/api/memory` + `user_memory` | Leftover | No | Unencrypted JSONB | Not V2 memory |
| Moments | Implemented | `parle.moments.guest.v1` localStorage | Encrypted `parle_moments` | Saved lines, not insights |
| Guest → account import | Implemented (tested) | Copies IDB + moments | Deduped by `guest_source_key` | Continuity of artifacts, not learned memory |
| Voice (browser STT) | Implemented | Yes | Yes | Voice-first input |
| Voice (server transcribe) | Partial / flagged | Off unless `PARLE_VOICE_TRANSCRIBE_GUESTS` | Off unless `PARLE_VOICE_TRANSCRIBE` | Fallback quality, paid |
| Focus view | Implemented | Same chat | Same chat | Reading layout only |
| Journal (`diary`) | Implemented, separate | No (auth required) | Encrypted; AppShell route, rail hidden on Canvas | Daily diary, not chat reflection |
| Quotes book | Implemented, separate | Auth-protected route | Static/content + counters | Low coupling to Parlé chat |
| Gamification | Leftover (deprecated API, still called) | No | `gamification` table | Engagement counters; not emotional progress |
| Memory settings + fact delete | Implemented UI | n/a | Toggles + per-fact remove + reset | Agency **if** facts are actually written |

---

## 3. Memory architecture and limitations

### 3.1 What exists (traced)

```
V2 send (authed)
  pages/api/conversations/[id]/messages.js
    → lib/parle/conversations.js persist conversation_messages
    → buildV2CompletionMessages (conversationComplete.js)
        memory_enabled → last_session_summary via resolveCrossSessionSummary
        personalisation_enabled → living profile + PRIVATE ATTENTION
        memory off → PRIVACY block; living stripped of situation/pattern/direction
    → applyRuntimeDevPrompt (p22c-0.5)

V2 session end (authed)
  HavenChatV2.sendSessionEnd → POST /api/chat/session-end
    body includes transcript  (UNUSED)
    getRecentChatMessages()   (chat_memory, NOT conversation_messages)
    → living extract (if personalisation) + last_session_summary (if memory_enabled)

Guest send
  /api/chat/guest-send → memoryEnabled: false always
  no session-end
```

**Living profile** (`lib/parle/livingProfile.js`, `livingProfileCore.js`)

- Encrypted JSON in `user_living_profile`.
- Extracted by a dedicated LLM JSON call (`EXTRACT_PROMPT`) on session-end, plus behavioural knobs from session signals and thumbs feedback.
- Categories: communication, whatWorks, situation (including `person:${label}`), pattern, rhythm, direction.
- Inject: `MIN_HITS=2`, `MIN_INJECT_CONFIDENCE=0.45`, `MAX_FACTS=24`, `MAX_INJECT_FACTS=12`, fade 45 days.
- Sensitive strings matching `SENSITIVE_RE` are dropped at sanitize (diagnoses, self-harm terms, sexual/medical, etc.).
- Settings lists facts via GET `/api/user/living-profile`; DELETE removes by id. No PATCH/edit of text.
- Public list uses a looser gate than inject (shows if count **or** confidence meets threshold). Users can see facts that are not yet injected.

**Preference profile** (`lib/parle/preferences.js`)

- Unencrypted knobs: length, tone, questions, validation, averages.
- Injected as `[USER PREFERENCE PROFILE]`.
- Updated on session-end when `personalisation_enabled`, using **client-reported** session stats (does not need `chat_memory`).

**Cross-session summary** (`crossSessionMemory.js`, `prompts.js`)

- `resolveCrossSessionSummary` returns stored `last_session_summary` only if `memory_enabled`. Client summary is explicitly ignored (`void clientSummary`).
- Injected as `[PREVIOUS SESSION]`. Memory off injects `[PRIVACY]`.

**Conversation summaries:** a **single** encrypted slot on `users`, overwritten each successful session-end. Not per conversation. Not a searchable memory store.

**Named individuals:** labels only (`person:jia hui`, `person:my ex`). No graph, no aliases, no “same person” resolution. Two labels for one person stay two facts; one label for two people stays one fact.

**Prompt assembly:** `buildChatCompletionMessages` concatenates security + mode + preference + living + previous session or privacy + reply-quality + hidden think. V2 and legacy send share that assembler; V2 adds `applyRuntimeDevPrompt`.

**Encryption / isolation**

| Store | Encrypted | Scoped |
| --- | --- | --- |
| `conversation_messages.text_enc` | Yes | `user_id` + `conversation_id` |
| `user_living_profile.payload` | Yes | `user_id` PK |
| `users.last_session_summary` | Yes | `user_id` |
| `chat_memory` | Yes | `user_id` only (no conversation) |
| `parle_moments.text_enc` | Yes | `user_id` |
| `user_preference_profile` | **No** | `user_id` |
| `user_memory.memory` JSONB | **No** | leftover API |
| `session_signals` | No content transcript | behavioural metrics |
| Guest conversations | Browser IDB | device |
| Guest moments | **Plaintext localStorage** | device |

**User control:** `memory_enabled` and `personalisation_enabled` in settings; living fact remove; reset learned preferences (clears living + knobs — confirm copy in `ParleSettings.js`). Guests cannot enable account memory.

**Edit/delete of chat:** V2 truncates **conversation_messages**. `applyChatMemoryEditTruncate` is **hard-disabled** (`disabled_no_conversation_ids`) because `chat_memory` has no conversation id.

### 3.2 Audit questions (answered from code, not production data)

| Question | Finding |
| --- | --- |
| What is remembered? | Preference knobs; living facts (people labels, stage, timeline, direction, patterns, writing habits); one last-session summary; in-thread `conversation_messages`. Not: journal, moments (except as user-saved text), emotional diagnoses (prompt + regex try to avoid). |
| When created/updated? | Intended: session-end. **Actual V2:** knobs/signals can update; **transcript-backed living + summary do not**, unless `chat_memory` still has rows. Naming a pattern can `saveLivingProfile` during a V2 turn (`pickPatternToName`). |
| Retrieval / priority? | Current thread first (history). Then living (capped, faded, confidence). Then one previous-session summary. No ranking across people. |
| Can outdated info override corrections? | **Yes, structurally.** Contradictions only apply if extract JSON includes `contradictedKeys`. User saying “that’s wrong” in chat is not a structured edit. Stale `chat_memory` can overwrite summary after a V2 session. Injected living says “if today contradicts, follow today,” which is prompt-only, not storage. |
| Can people be confused? | **Yes.** String keys, no identity. “Jia” vs “Jia Hui” vs “my girlfriend” are distinct; two partners called “ex” collide. |
| Sensitive retention? | Regex + extract prompt reduce clinical/sexual content. Remaining: relationship stage, names, “how things have been going,” behavioural patterns. Session signals store mode/length, not prose. Preference table is plaintext knobs. |
| Can deleted facts reappear? | **Yes.** Delete is by UUID. Next extract `bumpFact` on the same `person:label` creates a **new** id. Reset is the only hard wipe of the blob. |
| Latency / tokens? | Inject: up to 12 facts + summary + preference block every turn. Session-end: extract LLM + summary LLM. Returning-opening: another LLM. Hidden think: extra call, default off; V2 streaming often `skipThink: true`. |
| Can the user understand and control it? | Partially. Copy is honest (“encrypted… remove anything”). Listed facts can differ from injected facts. No view of last-session summary text. No per-person memory. Guest: nothing learned. Toggle off still allows personalisation knobs unless that is also off. |

### 3.3 Implemented vs unused vs broken

- **Implemented:** inject plumbing on V2; encryption of living + summary; settings toggles; fact delete; guest isolation; preference overlay; memory-off privacy block.
- **Partial:** extraction, summary, returning-opening, pattern naming, public fact list.
- **Unused by V2 UI:** `/api/memory`, `user_memory`, `/api/chat/send` (still a write path if called), HavenChat.js.
- **Broken for advertised V2 memory:** session-end **source** (`getRecentChatMessages` vs `conversation_messages`; unused `transcript`).

Evidence: `pages/api/chat/session-end.js` lines 110–114 (history from `chat_memory`) and 140–152 (summary update); `HavenChatV2.js` `sendSessionEnd` builds `transcript` into the body; handler never reads `req.body.transcript`. `pages/chat.js` renders only `HavenChatV2`.

---

## 4. Moments assessment

**What they are:** saved assistant excerpts (`source` `response` | `excerpt`), not generated insights.

**Authenticated:** `parle_moments` encrypted; list/create `pages/api/moments/index.js`; delete `pages/api/moments/[id].js` (DELETE only — **no edit**); count for delete-conversation dialog.

**Guest:** `lib/parle/momentsStore.js`, key `parle.moments.guest.v1`, localStorage, plaintext.

**Linked vs detached:** `conversation_id` optional. Delete conversation with `keepMoments` nulls the FK (`detachMomentsFromConversation`); otherwise deletes moments for that conversation. Guest store mirrors keep/drop. UI: `DeleteConversationDialog`.

**Import:** `guestImport.js` encrypts on insert, maps guest conversation ids, dedupes `guest_source_key`. Covered by unit/e2e (p13/p16/momentsGuest).

**UI:** `ParleMomentsCanvas.js` — list, copy, delete, open conversation if still linked. Canvas assistant action “Save to Moments” / unsave. `/moments` is a Canvas route (AppShell rail hidden).

**Standalone value:** **bookmarks of lines that landed**, useful for reread and emotional relief. Not a journal, not search, not dated reflection, not relationship timeline. If the source conversation is deleted and moments kept, they become **orphaned quotes**. That is still meaningful; it is not a product layer beyond saved messages.

**Classification:** **Keep** as save/recall. **Improve** later (edit, search, empty states) only after memory write-path integrity. Do not rebuild into a second diary.

---

## 5. Voice and Focus assessment

### Voice

- Shared session: `useVoiceSession.js` + `lib/parle/voiceSession.js` + `VoiceListenSession.js` + `ChatInputBar.js`.
- Primary path: **browser SpeechRecognition** (interim + final), draft in the composer, user can edit before send (`editTranscript`).
- Permission / errors mapped (`not-allowed`, `audio-capture`, `network`, `no-speech`).
- Optional **server** path: MediaRecorder blobs → POST `/api/voice/transcribe` (OpenAI `gpt-transcribe` default) if `PARLE_VOICE_TRANSCRIBE` is on; guests need `PARLE_VOICE_TRANSCRIBE_GUESTS`; optional email allowlist. Caps: 6MB, 15 min clip, 10 min/day, 20 req/day, 6/min (`voiceTranscribeConfig.js`). Fail closed to browser STT.
- Tests: `voiceSession.test.js`, `voiceComposer.test.js`, `voiceTranscribe.test.js`, `tests/e2e/voice-flow.spec.js` (synthetic; this audit did not re-run them or call the provider).
- Mobile: Web Speech API quality and Safari/iOS support are the real UX limit; server transcribe is the intended fallback but **off by default** (cost). Same composer on Chat and Focus.

**Incomplete / complexity:** two transcription stacks; flag matrix; usage ledger. Necessary if paid STT is optional; unnecessary if browser STT is “good enough” and flags stay off.

**Guest vs auth:** browser STT both; server STT auth-gated by default.

### Focus

- `CanvasFocus.js`: exchange pager (prev/next), short vs long layout via `shouldUseLongFocus`. Same messages, same send, same voice, same Moments.
- **No** separate persistence, memory, or mode.

**Classification:** Voice **Keep** (browser) / **Defer** paid transcribe expansion. Focus **Keep** as reading chrome — do not productize as a second app.

---

## 6. Reflection feature assessment

| Surface | Reality | Value vs criteria |
| --- | --- | --- |
| Journal `/journal` + `diary` | Working encrypted daily pages, auth-only, past days locked. **Not** fed from chat. Canvas hides AppShell rail, so journal is a **side app**. | Agency and long-term usefulness **if** users leave chat to write. Does not create continuity inside Parlé. |
| Quotes `/quotes` | Separate protected route + read counters. | Weak coupling to emotional support. |
| Gamification | Deprecated GET/POST `/api/gamification/progress`; HavenChatV2 still increments chat interactions. | Engagement mechanic; **does not** equal progress. Do not grow this. |
| Conversation insights | **None** as a product. Session summary is one hidden LLM paragraph for the model. | — |
| Relationship summaries | **None.** People facts are one-line labels. | — |
| Emotional pattern tracking | Living `pattern:` facts + optional “name this pattern” injection. Not a dashboard. Prompt forbids diagnoses. | Continuity if extract actually runs; risk of over-interpretation if expanded. |
| Personal progress | No working feature. Counters are leftover. | Do not add streaks/dependency loops. |

**Historical / placeholder:** HavenChat.js still contains parallel memory/gamification client code but is not mounted on `/chat`. `/api/memory` is marked `deprecated`. Do not treat those as product.

**Do not recommend:** diagnostic profiles, mood graphs that claim clinical meaning, or engagement that rewards staying in chat.

---

## 7. Technical and privacy risks

Complexity: **S** small, **M** medium, **L** large (engineering, not calendar).

### 7.1 V2 memory write disconnect (critical)

- **Files:** `pages/api/chat/session-end.js`, `lib/chatMemoryDb.js`, `lib/parle/sessionTranscript.js`, `components/haven/HavenChatV2.js`, `lib/parle/conversations.js`.
- **Runtime:** V2 persist ≠ session-end read.
- **Privacy:** summarizing the wrong buffer is a confidentiality/integrity issue (User A’s old global buffer mixed with new thread **for the same user**, not cross-account).
- **Guest:** session-end requires auth — guests unaffected.
- **Deletion:** deleting a V2 conversation does not clear `chat_memory`; session-end can still summarize leftover rows.
- **Tests:** `sessionPersist.test.js`, `crossSessionMemory.test.js`, `livingProfile.test.js` exercise **units**, not V2 end-to-end extract. `chatMemoryEdit.test.js` documents truncate disabled.
- **Failure modes:** empty summary forever; stale summary; extract of old names into living profile; returning-opening based on the wrong night.
- **Complexity to fix:** M (source swap to `conversation_messages` for the conversation that ended, or server-side last-N of that id; keep ignoring untrusted client transcript).

### 7.2 Living profile quality and control

- **Files:** `livingProfile.js`, `livingProfileCore.js`, `pages/api/user/living-profile.js`, `ParleSettings.js`.
- **Risks:** person-key collision; deleted facts re-extracted; list vs inject mismatch; LLM extract drift; extra session-end spend.
- **Tests:** `tests/unit/livingProfile.test.js`.
- **Complexity:** M for contradiction + tombstones; L for a real relationship model (defer).

### 7.3 Leftover unencrypted / deprecated stores

- `user_memory` JSONB via `/api/memory` — account-scoped but **not encrypted**; still writable.
- `user_preference_profile` plaintext knobs (low sensitivity).
- **Risk:** forgotten API, backup/export exposure.
- **Complexity:** S to disable writes / 410 the route. Confirm no client still uses it (Canvas settings do not).

### 7.4 Moments

- **Files:** `momentsDb.js`, `momentsStore.js`, `guestImport.js`, moments APIs, `ParleMomentsCanvas.js`.
- **Guest plaintext** on shared browsers.
- **No edit;** delete is real.
- **Tests:** `privacyMoments.test.js`, `momentsGuest.test.js`, p13/p16 e2e.
- **Complexity:** S–M polish.

### 7.5 Voice

- **Files:** `useVoiceSession.js`, `voiceSession.js`, `pages/api/voice/transcribe.js`, `voiceTranscribeConfig.js`.
- **Risks:** paid STT if flags on; audio in memory; browser permission UX; Safari STT gaps.
- **Complexity:** S for copy/errors; L for first-class mobile STT.

### 7.6 Journal / quotes / gamification

- Journal encrypted, isolated — **Keep**, do not merge into living profile without an explicit product decision.
- Gamification: stop calling deprecated API (S); do not build “progress.”

### 7.7 Prompt / eval freeze

- Overlay SHA and production combined hash **unchanged** this audit.
- Hidden think default off; V2 stream skipThink when test/stream wrapper present.

---

## 8. Prioritized Phase 3 roadmap

Memory quality and control remain first **because the product currently claims memory while V2 does not feed it.** Voice polish is second for a voice-first company only after users cannot be told a false “I remember.” No new reflection product until that is true.

| Item | Class | Sequence |
| --- | --- | --- |
| V2 session-end → `conversation_messages` (ignore client transcript; never `chat_memory` for V2) | **Improve** | **P3.2 (first)** |
| Stop summarizing leftover `chat_memory` for Canvas users; optional one-time ignore/clear policy (no prod mutation in this audit) | **Improve** | with P3.2 |
| Living fact tombstones so deleted keys cannot bump back | **Improve** | after P3.2 |
| Show last-session summary in settings (read + delete) | **Improve** | after P3.2 |
| Disable `/api/memory` writes | **Remove** | anytime S |
| Stop V2 gamification POSTs | **Remove** | anytime S |
| Moments as bookmarks | **Keep** | — |
| Browser voice + Focus layout | **Keep** | — |
| Voice error/permission/mobile copy | **Improve** | after memory integrity |
| Server transcription expansion | **Defer** | cost |
| Relationship graph / insights / mood tracking | **Defer** | — |
| Journal↔chat merge | **Defer** | — |
| New journaling inside chat | **Defer** | — |
| People identity resolution | **Defer** (or small Improve: don’t inject two weak person keys) | after tombstones |
| Rebuild living profile from scratch | **Rebuild** — **not recommended** | — |
| HavenChat.js dual UI | **Remove** from product thinking; file leftover | do not restore fallback |

### Work packages

**WP-A — V2 memory write path (first)**

- **User problem:** Turning memory on does not remember the Canvas conversation; it may remember an old global buffer.
- **Value:** Meaningful continuity, honesty, privacy integrity.
- **Status:** Inject exists; extract/summary source wrong.
- **Changes:** Session-end loads last N messages for the **active conversation id** (new required field) from `conversation_messages`. Keep ignoring client `transcript`. Do not write `chat_memory`. If `message_count` is 0 or conversation missing, do not overwrite summary. No prompt change required.
- **Dependencies:** conversation id on session-end; auth; encryption already on messages.
- **Risks:** extra decrypt on session-end; paid extract/summary calls start **working** (cost appears); must not run in this audit.
- **Acceptance:** See §10.

**WP-B — Memory control honesty**

- **User problem:** Cannot see or kill the previous-session paragraph; deleted people return.
- **Value:** Agency.
- **Status:** Fact delete exists; summary hidden; no tombstones.
- **Changes:** Settings: show/clear summary; persist deleted keys; align list vs inject thresholds in copy.
- **Dependencies:** WP-A so the list is from real V2 chats.
- **Risks:** exposing summary text (user-owned, encrypted at rest).
- **Acceptance:** deleted fact does not reappear after a new extract on a synthetic fixture; summary visible and clearable.

**WP-C — Leftover surface removal**

- **User problem:** Dead APIs and counters imply a progress product.
- **Value:** Less confusion, less unencrypted JSONB.
- **Status:** deprecated flags already on memory + gamification APIs.
- **Changes:** 410 `/api/memory` mutating methods; stop client POSTs to gamification.
- **Dependencies:** none.
- **Risks:** unknown external caller (low; internal UI).
- **Acceptance:** V2 does not call gamification; memory API does not upsert.

**WP-D — Voice UX (not a new product)**

- **User problem:** Mic permission failures and weak mobile STT.
- **Value:** Voice-first input.
- **Status:** Browser path implemented.
- **Changes:** clearer permission empty states; do not enable paid transcribe by default.
- **Dependencies:** none.
- **Risks:** spend if flags flipped.
- **Acceptance:** permission-denied copy visible without provider calls.

**WP-E — Moments (later)**

- **User problem:** Saved lines are hard to rediscover.
- **Value:** Relief via reread.
- **Status:** CRUD minus edit.
- **Changes:** optional edit; linked/detached label. Not a journal.
- **Dependencies:** none.
- **Defer** until WP-A/B.

**Explicitly not in Phase 3 unless separately authorized:** prompt/model changes, psychological profiling, streaks, production promotion, billing.

---

## 9. Recommended first implementation task

**P3.2 — Reconnect authenticated session-end to V2 `conversation_messages`.**

Do not implement in this task. Do not change prompts. Do not expand what is stored. Make the **existing** living extract + last-session summary operate on the conversation the user actually just had, with the same `memory_enabled` / `personalisation_enabled` gates.

This challenges “ship voice polish first”: a voice-first product that **lies about memory** fails continuity and trust before it fails microphone UX.

---

## 10. Acceptance criteria

For **this audit (P3.1):**

- [x] Report written at `docs/phase3/p31/REPORT.md`
- [x] No app/prompt/schema/prod changes
- [x] No paid provider calls, no production data
- [x] Development SHA `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` (`p22c-0.5`)
- [x] Production combined prompt-file SHA `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`
- [x] Stop after reporting

For **recommended P3.2** (future, not done):

- Session-end with `memory_enabled` on a synthetic V2 conversation updates `last_session_summary` from **that** conversation’s `conversation_messages`, not `chat_memory`.
- Empty or missing V2 history does not overwrite a prior summary using leftover `chat_memory`.
- Client `transcript` remains unused (untrusted).
- Living extract, when `personalisation_enabled`, uses the same V2 transcript source.
- Guests still have no server living profile / summary.
- Unit tests with synthetic encrypted fixtures; no production rows; no prompt edits.
- Development and production prompt hashes unchanged.

---

## 11. Evidence limitations

- **Code inspection**, not a live session-end against a running V2 server in this audit.
- **Did not** re-run the unit/e2e suites listed; they are cited as existing coverage, not as re-verified today.
- **Did not** read production or any real user memories, moments, journal, or `chat_memory`.
- **Did not** enable voice transcribe or hidden think; flag defaults read from source (`PARLE_HIDDEN_THINK` default `off`; `PARLE_VOICE_TRANSCRIBE` default off).
- Prompt hashes verified by local SHA-256 of files / candidate overlay text. This is **not** a git commit hash of the whole repo.
- Product claims about “works in production for real users” remain subject to **Phase 5 independent human validation**.
- Assumptions called out: leftover `chat_memory` **may** exist for users who used `/api/chat/send`; this audit cannot measure how many.

---

## 12. Confirmation of unchanged hashes

Local computation on this workspace:

```
development overlay p22c-0.5
  APPROVED_CANDIDATE_SHA = bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2
  developmentPromptSha()  = bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2
  match = true

production PROMPT_HASH_FILES combined
  PRODUCTION_PROMPT_SHA   = f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6
  hashPromptFiles().combined = f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6
  match = true
```

No prompt files, runtime overlay, or application code were modified to produce this report.

**Phase 1 and Phase 2 guarantees are preserved. P3.2 was not started.**
