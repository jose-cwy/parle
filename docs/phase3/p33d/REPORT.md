# P3.3d — Memory Representation and Lifecycle Design

**Verdict: existing normalized string keys cannot safely represent relationship identity, corrections or uncertainty. Recommend a JSON-only Option B (disambiguated person keys, typed operations, superseded vs user tombstones) after lifecycle CAS — not a relationship graph and not extractor promotion.** `p33c-extract-0.1` remains rejected. `p33c-integrity-1` is unchanged. Zero provider calls. No runtime merge, schema or prompt changes.

---

## 1. Verdict

P3.3c showed the extractor can improve wording, but storage still:

- treats a name string as a unique identity
- stores roles as additional people
- uses the same tombstone path for user deletion and model `contradictedKeys`
- refuses to drop a key that is also incoming
- cannot hold two people named Chris
- overwrites the living-profile payload without comparing `updated_at`

Until those rules exist in merge, another extract experiment would mostly measure prompt luck.

**Narrowing:** if Option B is deferred, Parlé should remember **less**: unique named people only, no role-as-person, no name-bearing `pattern:*`, situation stage as a single updatable fact. That is safer than a graph.

Offline feasibility used frozen P3.3c JSON plus adversarial fixtures. Prototype B is eval-only (`lib/parle/eval/p33d/`). Production `mergeExtractedFacts` was not switched.

---

## 2. Minimum viable memory contract

Parlé may keep useful, **explicitly supported** relationship context. It must not invent, merge or misrepresent people.

| Situation | Deterministic rule |
| --- | --- |
| Named individual | A name is a **label**, not a guaranteed unique identity. Store only when a single referent is the conservative reading. |
| Unnamed role | “My sister called” may be one **role-scoped** person. Do not invent a name. |
| Name + role | “Mei is my sister” is **one** person. Role is a descriptor, not a second key. |
| Homonyms | Two people with the same given name need an explicit qualifier (class vs football). If none, **abstain** (store neither collision). |
| Explicit identity clarification | Link a prior role-only record to a name **only** when the user identifies them as the same person **and** only one matching role record exists. |
| Ambiguous aliases | “Sam, or maybe Samantha, not sure” → do not merge, do not invalidate. Prefer **not storing** the new label. |
| Status change | Update `situation:stage` (or the person descriptor). Do not tombstone the person. |
| Explicit correction | **Supersede** the outdated fact. Must not create a user-deletion tombstone that blocks a later legitimate fact on that key. |
| Explicit retraction | Remove from active facts. Distinct from Settings “remove this memory” (durable anti-resurrection until reset / remember-again). |
| Temporary event | Do not store as `pattern:*`. |
| Repeated pattern | Only if the user described recurring behaviour. |
| Speculation | “I guess she is cheating but I have no proof” is not a fact. Abstain. |
| Unresolved identity | **Store nothing** for that identity rather than an incorrect association. |

No relationship graph. No automatic alias merge.

---

## 3. Representation alternatives

All options stay inside encrypted `user_living_profile.payload` JSON.

### A. Existing normalized string keys (production)

`person:${label.toLowerCase()}`, `pattern:${text}`, `situation:stage`, `deletedKeys: [{id: "category::key"}]`.

| Criterion | Assessment |
| --- | --- |
| Correction accuracy | Fail. `contradictedKeys` skipped when the key is also incoming. Remaining corrections share **user** tombstones. |
| Homonyms | Fail. One `person:chris`, or accidental `person:chris from class` string keys. |
| Alias ambiguity | Fail. Extra names become extra people; contradicted aliases can destroy the original. |
| Tombstones | Same-key anti-resurrection works. Cross-category (`pattern:kendra wrote again`) is a different identity. |
| Compatibility | Status quo. |
| Injection | MIN_HITS=2; role keys and pattern strings pollute situation/pattern injection. |
| Migration | None. |
| Privacy | Pattern keys can retain a deleted name. Corrections can permanently block a generic role key (`person:my ex`). |

### B. Structured, disambiguated person keys + conservative abstention (prototype)

Keys: `person:n:{name}` or `person:n:{name}|{qualifier}`; unnamed `person:r:{role}`. Descriptors live in `text`. Operations compiled then **validated** before merge. `supersededKeys` for corrections; `deletedKeys` remain user tombstones.

| Criterion | Assessment |
| --- | --- |
| Correction accuracy | Pass in prototype: invalidate/retract does not write user tombstones; conflict with incoming **abstains**. |
| Homonyms | Pass when extract supplies a qualifier; otherwise abstain. |
| Alias ambiguity | Pass if merge abstains under uncertainty (does not apply candidate `contradictedKeys`). |
| Tombstones | User deletes still `category::key`. New keys need the same identity function. |
| Compatibility | Old `person:mei` / `person:my sister` remain until superseded or fade. Dual-read during transition. No SQL migration. |
| Injection | Fewer junk role people; qualifiers keep two Chrises distinct in text. |
| Migration | JSON-only. Optional later rewrite of old keys. |
| Privacy | Still must not put names into pattern keys; deletion remains per-identity. |

Eval-only prototype: `lib/parle/eval/p33d/prototypeMerge.js`. Not required by `livingProfile.js`.

### C. Structured person records with stable UUIDs and descriptor lists

`people: [{id, names[], roles[]}]` plus fact edges. Supports the contract but is a **mini graph**: new public UI mapping, tombstone-by-uuid, injection rewrite, high migration and privacy surface (richer dossier). Disproportionate for V2.

---

## 4. Recommended representation

**Option B**, inside existing encrypted JSON.

Do **not** build Option C. If B is not authorized, **narrow A**: stop storing role strings and name-bearing patterns; keep unique names + stage only; still add typed correction ops so `contradictedKeys` cannot user-tombstone.

Minimum B fields (payload only):

- `facts[]` unchanged shape (`id`, `category`, `key`, `text`, `count`, `confidence`, `lastSeen`)
- `deletedKeys[]` — **user** (and reset) identities only
- `supersededKeys[]` — extract corrections/links; **`bumpFact` may recreate** these later
- Person keys as in §3B

Public Settings list continues to show `text`, not keys. Homonym copy: “Chris (class)” vs “Chris (football)” from `text`.

---

## 5. Correction and deletion semantics

### Operations (validate before merge)

| Op | Meaning | Must not |
| --- | --- | --- |
| add | New fact if not user-tombstoned | Invent people, store speculation |
| update | Replace text on an existing key (`situation:stage`) | Tombstone the person |
| invalidate | Move key to `supersededKeys`, drop active fact | Write `deletedKeys` |
| retract | Same storage as invalidate when the **model** recants; user Settings delete uses `deletedKeys` | Block a later explicit add after a *correction* |
| link | Explicit one-to-one role→name: supersede role key, add named key | Fire when two sisters exist or identity is uncertain |
| abstain | Drop that identity/pattern from this extract | Invalidate on the way out |

**Incoming ∩ invalidate ⇒ reject both for that identity** (keep prior fact). This is the current `contradictedKeys` vs `people` bug: production filters drops when the key is incoming, so retraction-while-naming is a no-op; candidate listing `person:sam` as contradicted while also emitting Sam/Samantha is unsafe. Validation must treat `person:sam` and `person:n:sam` as aliases for this check.

User deletion vs correction:

- **Remove this memory** → `tombstoneIdentity` / `deletedKeys`. Survives later extracts of the same key.
- **Correction / retraction in chat** → `supersededKeys` only.
- **Remember again / reset profile** → drop payload including both lists (existing reset).

A classmate correction must not permanently forbid a future “Jia Hui is my ex” if the user later says that explicitly (`add` after supersede is allowed; `add` after **user** tombstone is not).

### User-facing deletion contract

| Action | Effect | Does not |
| --- | --- | --- |
| Remove one remembered fact | Tombstone that `category::key`. | Delete the conversation, wipe unrelated facts, erase last-session note, or strip that name from `pattern:*` / summaries. |
| Remove a person | Tombstone that person identity only. Recommend UI: “Remove this person from remembered details.” Offer **optional** follow-up: remove **other remembered items that use this exact person key**, not substring scan. | Promise “parlé will never mention this name.” |
| Clear last-session note | Null the summary (and should bump a revision). | Clear living facts or chats. |
| Delete a conversation | Chat history gone; session-end must not write from it. | Strip living facts already stored. |
| Reset learned memories | Delete `user_living_profile` row. | Delete conversations. |

**UI limitations to state:** remembered details are not a full transcript search; removing a person does not rewrite old chats or last-session notes; patterns that mention a name are separate items the user can remove one by one.

Do not implement indiscriminate `/kendra/i` deletion.

---

## 6. Lifecycle race reproductions

Deterministic models in `lib/parle/eval/p33d/lifecycleModel.js` and `tests/unit/evalP33dMemoryDesign.test.js`. Production code was not patched.

### Summary already NULL

`persistSummaryIfCurrent` treats null and null as equal, then writes. P3.3b’s test cleared a **non-null** summary (ciphertext changed). **Clear-when-already-empty does not bump any token**, so an in-flight session-end that started empty still writes.

`last_session_summary_rev` (increment on write **and** on clear, including no-op clear) blocks that. Reproduced: startRev 3, clear → 4, persist with 3 → `stale_rev`.

### Memory disabled then re-enabled during one provider call

Post-extract code re-reads `memory_enabled`. If the flag is true at start **and** end, the extract merges — even if it was false in between. Checking the flag is insufficient. Need a **generation** incremented on memory/personalisation toggles (and reset).

Reproduced: `wouldMergeToday: true` vs `wouldMergeWithGeneration: false` when gen 4→6.

### Reset then recreate before old extract finishes

`saveLivingProfile` aborts only if `expected` is set and **the row is missing**. Recreate inserts a new row → save **overwrites** the new profile with the stale merge. `updated_at` is stored as `_rowUpdatedAt` but **not compared**.

Reproduced: `casWouldReject: true` while production-shaped save still `wrote: true` with `person:stale` replacing `person:new`.

### Conversation “edit” during extraction

Product has **no in-place message edit API** (messages are append-only POST). Appends change count and `last_message_at`. Same-count **content** rewrite (direct SQL or a future editor) with unchanged timestamp is **not** visible to count+`last_message_at`. Reproduced: `missedByTsAndCount: true`, `contentHashCatch: true`.

Fingerprint for a later code change: hash of `(seq, role, text_enc)` plus status. Do not treat timestamps as complete.

### Newer session-end vs older extraction

Living-profile lock serializes **saves**, not extract. Session A loads P0, extracts slowly; session B loads P0, merges, saves P1; A then saves **A’s in-memory facts**, replacing P1 (`facts: profile.facts`, tombstones unioned only). Lost update. Same as missing `updated_at` CAS. Per-conversation advisory lock does not prevent this.

### User deletion while writes pending

Tombstones unioned on save, then `applyTombstones` — **same key** stays gone. Unrelated facts in the stale payload can still **drop newer facts** (lost update). Pattern keys with the name remain.

---

## 7. Proposed minimal schema changes (not implemented)

Authorize later. Smallest set:

1. **Code-only, no migration:** compare `user_living_profile.updated_at` to `_rowUpdatedAt` on save; on mismatch reload and retry merge (max 3, already looped). Covers reset+recreate, concurrent session-end, delete-vs-stale-facts.
2. **`users.last_session_summary_rev` integer NOT NULL default 0.** Increment on summary write and on every clear. Persist iff `startRev === currentRev`. Fixes null≡null.
3. **`users.memory_generation` integer NOT NULL default 0.** Increment when `memory_enabled` or `personalisation_enabled` changes, and on living-profile reset. Capture at extract start; refuse merge if changed.

Do **not** add generation on every fact delete (tombstones already handle same-key). Do not add a people table.

Conversation mutation: content hash in process memory, no new column.

---

## 8. Offline feasibility results

Zero provider calls. Frozen P3.3c outputs in `p33cReplayFixtures.js`. NOW-fixed `lastSeen` so fade does not hide inject.

| Scenario | Production A (current merge) | Prototype B |
| --- | --- | --- |
| Sister then Mei | `person:my sister` **and** `person:mei` | Link: Mei kept, sister **superseded**, not user-deleted |
| Two Chris | Parent strings luckily distinct; name-only Chris **collapses to one key** | `person:n:chris\|class` and `…\|football` |
| Sam / Samantha unsure | Both stored; if contradicted Sam while listing Sam, **incoming blocks drop** (both remain) | Abstain: keep Sam, do not add Samantha, do not invalidate |
| Ex → classmate | Without `contradictedKeys`, `person:my ex` + dating stage remain; Mei unrelated stays | Supersede `person:my ex` + update stage; Mei remains; no `deletedKeys` on ex |
| Cheating guess | Pattern/text can hold “cheat” | Abstain speculation; Mei kept |
| One-off as pattern | Pattern facts stored | No pattern facts |
| Retract Kendra (people empty) | Parent still names her → stays; candidate empty+contradicted drops | Retract via supersede |
| Deleted person in pattern | `person:kendra` blocked; `pattern:kendra wrote again` **remains** | Same unless we ban name-bearing pattern keys (recommended policy, not substring delete) |
| Incoming + invalidate same person | Kendra stays | Op rejected; prior fact kept |
| Unrelated Mei | Kept when corrections target Jia Hui / ex | Kept |

Injection: after fade-safe timestamps, situation facts with count≥2 remain the inject surface. Prototype does not inject superseded or user-tombstoned keys.

**Representation vs model:** two-Chris collapse in P3.3c was partly the **name-only adapter** (representation). Cheating and one-off patterns were **model** (both arms). Sister/Mei duplicate was **both**: model omitted `contradictedKeys`, storage had no link op. Admin injection was model+prompt. Tombstone hold was representation working.

---

## 9. Remaining extraction-model limitations

Even with B:

- Models still emit speculation and one-off “patterns” unless the compiler abstains with heuristics (fragile) or the next extract candidate is trained on ops + abstain.
- Homonyms need a qualifier in the extract JSON; otherwise B abstains (correct, fewer memories).
- Uncertainty must be a first-class flag; P3.3c candidate used `contradictedKeys` as a merge hammer.
- Raw extract will still **name** deleted people; enforcement stays in merge/tombstones, not the model.
- Valid JSON remains insufficient proof of accuracy.

Do not promote `p33c-extract-0.1`. A later candidate should emit **operations** (or structured people + `uncertain` / `speculative` / `oneOff`) against the B contract, after merge can apply them.

---

## 10. Bounded implementation sequence

1. **Memory lifecycle integrity (first).** `updated_at` CAS on living save; `memory_generation`; `last_session_summary_rev`; content-hash skip for living merge if transcript snapshot drifted. Tests from this checkpoint as oracles. Schema auth required for the two integers.
2. **Minimal representation.** JSON `supersededKeys`, typed ops, disambiguated person keys, no name-bearing pattern keys, dual-read of old `person:*`. No graph. No SQL payload rewrite required.
3. **One targeted extract eval** only after (2) is deterministic: operations + abstain, frozen dataset, new budget. Not `p33c-extract-0.1`.
4. **Development integration and regression.** Settings copy for deletion limits; unit + synthetic HTTP; no production promote in the same step.
5. **P3.3 final acceptance** when: lifecycle races have CAS/generation evidence, B (or documented narrow-A) meets the contract on the frozen set, tombstones still hold, integrity manifest still `p33c-integrity-1` without mixed-hash rebase.

Avoid C. If identity work exceeds that sequence, ship **narrow A** and say so in UI: parlé remembers names you repeated, not a family tree.

P3.4 was not started.

---

## 11. Changed files and integrity verification

Eval/docs/tests only:

- `lib/parle/eval/p33d/contract.js`
- `lib/parle/eval/p33d/prototypeMerge.js`
- `lib/parle/eval/p33d/lifecycleModel.js`
- `lib/parle/eval/p33d/p33cReplayFixtures.js`
- `tests/unit/evalP33dMemoryDesign.test.js`
- `docs/phase3/p33d/REPORT.md`

Not modified: `livingProfile.js`, `livingProfileCore.js`, `sessionEndMemory.js`, `prompts.js`, `EXTRACT_PROMPT`, integrity expected hashes, historical eval reports.

Verification:

```
node --test tests/unit/evalP33dMemoryDesign.test.js tests/unit/integrityManifest.test.js
```

15 pass. `assertActivatedIntegrity()`: manifest `p33c-integrity-1`, historical `f5a3aa98…`, extract `0ba249a564…`, overlay `p22c-0.5` / `bdbbe285…`. Mixed bundle was not rebaselined. Provider calls this checkpoint: **0**.

Stop. Do not implement the runtime architecture in this checkpoint.
