# P3.3f — Structured Memory Representation

**Verdict: PASS for local development.** Option B JSON keys, typed operations, tombstone/supersede semantics, and gated merge are implemented inside the encrypted living-profile payload. Runtime extraction still uses `mergeExtractedFacts` unless `PARLE_MEMORY_OPS_B=1` in a non-production environment. Production always stays on the version-1 merge path. `p33c-extract-0.1` remains rejected. Zero provider calls. No schema migration. No extractor candidate. No P3.4.

---

## 1. Verdict

Deterministic representation and merge correctness for approved Option B are in place and covered by the twenty mandatory cases plus frozen P3.3c/d fixture replay and synthetic Postgres lifecycle tests.

This is **not** an extraction-quality promotion. Ambiguous naming, role inference, and speculation detection still depend on P3.3g extractor evaluation. Representation abstains or rejects when the incoming JSON does not carry unambiguous evidence.

Privacy and tombstone guarantees hold for the new key space: legacy `person:kendra` user deletions block `person:n:kendra` and unqualified-stem qualifiers. User tombstones are never converted into `supersededKeys`.

---

## 2. Exact representation contract

Stored in encrypted `user_living_profile.payload` JSON (version-1 envelope plus `supersededKeys`).

### Person keys

| Form | Meaning |
| --- | --- |
| `person:n:{name}` | Named person, no qualifier |
| `person:n:{name}\|{qualifier}` | Named person with explicit disambiguator |
| `person:r:{role}` | Unnamed role/relationship (`sister`, `ex`, …) |
| `person:{label}` | Legacy v1 key; readable, not auto-rewritten |

Normalization: trim, lowercase, collapse whitespace, max 60 chars. Each segment is `encodeURIComponent`, with `.` encoded as `%2E` so `jia hui` → `person:n:jia%20hui`.

A **name is not a unique identifier**. Two `Chris` values without qualifiers **abstain**. Two `Chris` values with distinct qualifiers (`class`, `football`) remain distinct keys. Name + associated role on an empty profile writes **one** named fact, not a separate role fact.

### Other keys allowed in typed ops

- `situation:stage`, `situation:timeline`, `direction:arc`
- Existing fact metadata (`confidence`, `count`, `lastSeen`, `text`, `category`) unchanged

### User vs model deletion

- `deletedKeys`: user-controlled tombstones (`{ id: "category::key" }`). Permanent until the user restores via product deletion semantics (not via model ops).
- `supersededKeys`: model/correction invalidation. Not a user tombstone. A later valid `add`/`update` of the same key clears the supersede entry.

### Injection

`factsForInjection` and public items skip both tombstoned identities and `supersededKeys`. Option B also applies alias tombstone blocking (`tombstoneBlocksKey`) so a new-format key cannot inject after a legacy user delete.

### Out of contract

No relationship graph. No new tables. No pattern-key expansion (`pattern:*` compiles to `abstain`).

---

## 3. Typed operation implementation

Module: `lib/parle/livingMemoryOps.js`.

Operations: `add`, `update`, `invalidate`, `retract`, `link`, `abstain`.

Pipeline: `compileExtractToOps` → `validateOperations` → `applyValidatedOps`. Structural JSON validity is **not** treated as factual support.

| Op | Effect |
| --- | --- |
| `add` / `update` | `bumpFact`; clears supersede for that key; rejected if user tombstone blocks the identity |
| `invalidate` / `retract` | `markSuperseded` (drop fact + record key). Does **not** write `deletedKeys` |
| `link` | Requires exactly one existing **role** fact matching `fromKey`, and a **named** `toKey`. Supersedes the role record; writes/updates the named person |
| `abstain` | Never persisted as a fact |

Validation rejects: unknown ops, empty text, unsupported/pattern keys, name-bearing **pattern** keys, missing link targets, ambiguous multi-role links, user-tombstone bypass, speculative flags, and **add+invalidate of the same identity** (both sides rejected). Same-key `update` plus `contradictedKeys` for that exact key is treated as a correction (invalidate skipped).

Compiler (used only when Option B is enabled): maps extract JSON into ops. Homonyms without qualifiers abstain. `uncertainAliases` / `speculative` short-circuit to abstain. `patterns` never emit writes.

---

## 4. Legacy compatibility

- Version-1 payloads without `supersededKeys` deserialize to `supersededKeys: []`.
- Historical facts keep `person:kendra` / `person:my sister` until an explicit validated op supersedes or the user deletes them.
- **No bulk rewrite** of stored keys.
- Role-only records are **not** merged into a named person unless `link` evidence is unambiguous (exactly one matching role fact + named target).
- Dual keys can coexist (`person:jia hui` and `person:n:jia%20hui`) until a later correction. That is an accepted migration limitation, not silent identity fusion.

---

## 5. Tombstone compatibility

`tombstoneBlocksKey`:

- Exact `category::key` match (existing `isDeletedIdentity`).
- Unqualified named tombstone (`person:kendra` or `person:n:kendra`) blocks **all** same-name new-format keys, including qualifiers (`person:n:kendra\|class`). Changing key format or adding a qualifier cannot resurrect the identity.
- Qualified tombstone blocks only that qualifier (class Chris deleted does not block football Chris).
- Role tombstones block the same role in legacy and `person:r:` form.

Save path unions current-row `deletedKeys` and filters facts with `tombstoneBlocksKey`, so concurrent user deletes survive CAS retries.

---

## 6. Correction and identity handling

- Ex → classmate: `invalidate`/`retract` of `person:my ex` records `supersededKeys`; named Jia Hui is added; `situation:stage` may update in place. Mei and other unrelated facts remain.
- Later add of a superseded key restores the fact and drops that supersede entry.
- Uncertain Sam/Samantha (`uncertainAliases`) leaves existing Sam intact and does not merge or invalidate.
- Uncertain aliases never write user tombstones.
- Status change (ex → classmate) does not destroy the named person identity.

---

## 7. Deterministic replay results

Tests: `tests/unit/livingMemoryOps.test.js` (all pass).

| # | Case | Result | Layer |
| --- | --- | --- | --- |
| 1 | Named Mei + sister → one person | PASS | representation |
| 2 | Unnamed sister | PASS | representation |
| 3 | Sister → Mei link supersedes role | PASS | representation |
| 4 | Two Chrises with qualifiers | PASS | representation (needs extract roles/qualifiers) |
| 5 | Unqualified homonyms abstain | PASS | representation |
| 6 | Sam/Samantha do not merge | PASS | representation given `uncertainAliases` |
| 7 | Ex → classmate | PASS | representation given contradicted keys |
| 8 | Later correction replaces superseded | PASS | representation |
| 9 | User deletion durable | PASS | tombstone |
| 10 | Legacy tombstone vs `person:n:` | PASS | tombstone |
| 11 | Conflict add+invalidate rejected | PASS | ops validation |
| 12 | Unrelated intact | PASS | merge |
| 13 | Superseded/deleted excluded from inject | PASS | injection |
| 14 | Malformed ops fail | PASS | validation |
| 15 | v1 payload readable | PASS | compatibility |
| 20 | Speculation / one-off not facts | PASS | compiler; **semantic** speculation still P3.3g |

Frozen `FIXTURES` from `lib/parle/eval/p33d/p33cReplayFixtures.js` replayed through `mergeOptionB` (parent + candidate JSON). **Resolved by representation:** sister-then-named, two-Chris candidate, ambiguous-alias, ex-classmate, explicit-retraction, deleted-cross-category, conflict-incoming-invalidate. **Still extraction-dependent:** `unsupported`, `temp-vs-pattern` (whether the model marks speculation/one-off and emits structured people). Parent EXTRACT_PROMPT string people still cannot supply qualifiers; that is expected and is P3.3g work.

---

## 8. Lifecycle and concurrency regressions

P3.3e synthetic suite `tests/unit/p33eLifecycle.int.test.js` still passes.

P3.3f `tests/unit/p33fMemoryOps.int.test.js` on synthetic Postgres:

- Default session-end still writes v1 `person:kendra` (Option B off).
- Stale destructive save with old `_rowUpdatedAt` → `conflict`; newer named Mei remains.
- User delete of Kendra strips a subsequent `person:n:kendra` write.
- Reset bumps `memory_generation`; stale `expectedGeneration` → `stale_generation`.
- Session summary still writes.
- Cross-account: other user’s `person:n:secret` is not visible on this profile.
- Fingerprint boundary: `lockAndVerifyConversationFingerprint` takes `pg_advisory_xact_lock(conversationId, 'conversation-fp')`, `FOR UPDATE` on the conversation row, `FOR SHARE` on message rows, then hashes ciphertext **in the same transaction as persist**. Concurrent `UPDATE conversation_messages.text_enc` hits lock timeout. Concurrent `lockConversationFingerprintTx` (the lock `insertOwnedMessage` now takes before insert) also times out. This is not “check then later write”; the check holds the lock until commit.

CAS retries in `updateLivingProfileAfterSession` reload the latest profile and **revalidate** ops (`mergeOptionB(profile, extracted)` each attempt). Fingerprint mismatch and generation mismatch do not retry.

---

## 9. Runtime activation status

| Path | Status |
| --- | --- |
| Production (`isProductionEnv`) | Option B **forced off** |
| Default development | Option B **off**; `mergeExtractedFacts` + parent `EXTRACT_PROMPT` |
| `PARLE_MEMORY_OPS_B=1` non-prod | `mergeOptionB` after the **same** `EXTRACT_PROMPT` (no prompt change) |
| `p33c-extract-0.1` | **Not connected** |
| Existing recovery | Default path still readable v1 facts; living-profile HTTP delete unchanged |

Existing runtime extraction behaviour does not silently change.

---

## 10. Remaining extraction-model limitations

Deterministic validation cannot:

- Invent qualifiers the extract JSON omitted.
- Decide Sam vs Samantha without `uncertainAliases` or equivalent structured evidence.
- Know that a one-off is a one-off unless marked (`oneOff`, speculative, or abstain ops).
- Expand emotional pattern tracking (intentionally rejected).
- Prove semantic accuracy of names/roles from prose.

P3.3g must evaluate extraction intelligence against this contract. Do not treat structurally valid JSON as sufficient evidence.

---

## 11. Integrity manifest and hashes

Successor: **`p33f-integrity-1`** (previous **`p33e-integrity-1`**). Historical checks were not rebaselined.

| Surface | Identity |
| --- | --- |
| Historical production combined | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Development overlay | `p22c-0.5` / `bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2` |
| Conversational | `44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9` |
| EXTRACT_PROMPT | `0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a` |
| Session-summary prompt | `b770e74595ae3f63655a321805ca38b8b991b88cff5d448c0717411f2b1919ff` |
| Safety | `2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2` |
| P3.3c memory-processing (historical) | `1cf3839cafa1fca6f8d4269d181700fb8b95725351173f76fc5e8b934278018d` |
| Previous memory-processing (P3.3e) | `1402080fa2f5f0b7a8a9fe8c726cbabbd4cbeb2c0644afb242a933a61f8af8fe` |
| **New memory-processing (P3.3f)** | `3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622` |

Memory bundle now includes `lib/parle/livingMemoryOps.js`. `p33c-extract-0.1` remains rejected. `conversations.js` message-insert lock is lifecycle wiring, not a conversational-prompt change.

---

## 12. Changed files (this checkpoint)

- `lib/parle/livingMemoryOps.js` (new)
- `lib/parle/livingProfileCore.js` (`supersededKeys`, injection/public skip)
- `lib/parle/livingProfile.js` (deserialize, gated merge, save fingerprint + alias tombstone filter)
- `lib/parle/memoryLifecycle.js` (`lockConversationFingerprintTx`, `lockAndVerifyConversationFingerprint`)
- `lib/parle/sessionEndMemory.js` (summary persist uses locked fingerprint verify)
- `lib/parle/conversations.js` (`insertOwnedMessage` takes conversation-fp lock before insert)
- `lib/parle/eval/integrityManifest.js` (`p33f-integrity-1`)
- `tests/unit/livingMemoryOps.test.js`
- `tests/unit/p33fMemoryOps.int.test.js`
- `tests/unit/integrityManifest.test.js`
- `tests/unit/evalP33dMemoryDesign.test.js` (manifest id successor)
- `docs/phase3/p33f/REPORT.md`

---

## 13. Recommended P3.3g evaluation plan

1. Keep Option B **gated off** in default runtime. Evaluate extractors **offline** by compiling their JSON through `compileExtractToOps` + `validateOperations` against frozen transcripts (P3.3c outputs + new holdouts).
2. Score: qualifier emission for homonyms, sister→name linking without duplicate role facts, Sam/Samantha abstain, ex→classmate without user tombstones, no pattern/speculation writes, tombstone non-bypass.
3. Distinguish **representation failures** (engine bugs — should be zero after this checkpoint) from **extractor failures** (wrong/missing ops).
4. Do **not** connect `p33c-extract-0.1` or a new candidate to `mergeOptionB` until a written compatibility contract and eval pass.
5. Zero paid calls until an authorized eval budget. No prompt edit in conversational or EXTRACT_PROMPT unless a later eval-only overlay is explicitly authorized.
6. After a passing candidate: integration review, then consider a non-production `PARLE_MEMORY_OPS_B` soak — still not production promotion.

**Stop.** No extraction candidate was created or promoted.
