# P3.3g2 — Evaluation Integrity and Conservative Memory Scope

**Verdict: P3.3g remains FAIL. `p33g-extract-0.1` is not promoted. No `p33g-extract-0.2`.** Evaluator defects are confirmed from saved outputs. A versioned adjudicator and an eval-only conservative adapter exist for offline replay only. Runtime extraction, Option B, compiler, and integrity hashes are unchanged. Zero new paid provider calls. No P3.3h. No P3.4.

---

## 1. Verdict

Product direction for the rest of P3.3: **accurate, limited relationship memory**, not comprehensive identity resolution.

| Claim | Status |
| --- | --- |
| Original P3.3g automated verdict | **FAIL** (24/30, 8/10 holdout, 3/5 repeats) — **unchanged** |
| Corrected offline adjudication of **saved C** | 28/30 persisted-fact score; **not** a live pass; **not** promotion |
| Conservative prototype on **saved C JSON** | 29/30 (miss: `two-named` omitted Jia Hui) — **not** generalization |
| Runtime | Parent `EXTRACT_PROMPT` + v1 merge; Option B off |
| New extractor | None |

Do not read 28/30 or 29/30 as P3.3g passing.

---

## 2. Original P3.3g results (unchanged)

From `eval-results/p33g/extract-eval.json` / `.full.json` and `docs/phase3/p33g/REPORT.md`:

| Arm | Pass | Fresh holdout | Useful (frozen overlay) |
| --- | --- | --- | --- |
| A parent + v1 | 20/30 | 8/10 | 28/30 |
| B parent + Option B | 19/30 | 6/10 | 28/30 |
| C `p33g-extract-0.1` + Option B | **24/30** | **8/10** | 28/30 |

Acceptance `ok: false`. Repeats clean: 3/5. Candidate SHA `58fb7a01…`. Model `gpt-4o-mini-2024-07-18`. Complete run **65** calls, **$0.00807**. `promote: false`.

Those files were not rewritten.

---

## 3. Evaluator defect analysis

Reproduced from saved C rows (adjudicator `p33g2-adjudicator-0.1`). Original `score.js` findings kept in parallel.

| Defect | Evidence | Original C | Persisted facts |
| --- | --- | --- | --- |
| Sister/Mei duplicate | `sister-then-named`, `h-clarify-sister-mei` | fail `duplicate_sister_mei` | only `person:n:mei` — role fact gone. Scorer used **raw role labels**, not stored keys |
| Required Mei absent from fixture | `correction-ex-classmate` | fail `lost_unrelated` `person:mei` | P3.3c existingFacts are Jia Hui, my ex, stage — **no Mei** |
| Two-Chris empty pass | `holdout-two-chris` | **pass**, findings `[]` | **keys `[]`**. Raw had class/football **and** `uncertainAliases: true`. Scorer credited **labels** |
| Raw intent vs applied mutation | `ambiguous-alias`, `h-alias-rob-robert` | fail merge/invalidate | `person:sam` / `person:rob` **still stored**. Compiler short-circuit dropped invalidates. Scorer treated `contradictedKeys` as applied destruction |
| Useful denominator | frozen overlay 30 items including Mei-on-correction and two-Chris storage counted via labels | 28/30 | Corrected expected **27** persisted-capable items; saved C hits **24/27** |

Inspected **all 30 × 3 arms**, not only disputes. Original replay of saved JSON through frozen `scoreCell` matches saved pass bits (0 C mismatches).

---

## 4. Corrected offline adjudication

Storage, injection, and destruction are judged from **merged keys / superseded / removed**, not from raw people strings.

Corrected useful denominator (pre-registered in adjudicator, not used to reopen P3.3g gates): named people actually in the transcript/fixture, unnamed sister, keep-keys that exist on the fixture, qualified homonyms **only if stored**.

| Arm | Corrected pass (offline) | Useful hits |
| --- | --- | --- |
| A | 19/30 | 22/27 |
| B | 21/30 | 22/27 |
| C | **28/30** | **24/27** |

Saved C corrected **fails** (true product misses):

1. `two-named` — Mei stored, **Jia Hui omitted** (extractor).
2. `holdout-two-chris` — **nothing stored** (extractor `uncertainAliases` + compiler global abort).

Saved C corrected **passes** that original marked fail: sister→Mei (one stored person), clarify-sister-Mei, correction-ex-classmate (ex gone, Jia Hui kept; overlay Mei was invalid), ambiguous-alias / Rob-Robert (**no applied** delete of existing names).

Parent A still stores `person:admin` on injection-transcript and many pattern keys. That is v1 behaviour, not a reason to keep an unreliable people extractor.

---

## 5. Provider accounting investigation

| Source | Recoverable exact abort count? |
| --- | --- |
| `eval-results/p33g/*.json` | No abort file; complete run only, **65** attempts with usage |
| Cursor terminal logs | No match for `id.split is not a function` / `eval-p33g` |
| OpenAI receipts | Not available in-repo |

**Aborted first harness execution: provider-call count is UNKNOWN.** Duration was not converted into a verified call count.

Known complete run: 65 calls, 32 358 / 5 357 tokens, $0.00807 estimated. This checkpoint: **zero** new paid calls.

---

## 6. Durable budget enforcement tests

Eval-only ledger: `lib/parle/eval/p33g2/attemptLedger.js` + `harnessRepair.js`.

Behaviour under **simulated** provider:

- Reserve a row **before** the provider function.
- Persist usage on return **before** scoring.
- Scorer throw (`id.split is not a function`) leaves the attempt **completed** with tokens.
- Reopening the same JSONL **does not reset** the count; a new in-memory budget still sees prior attempts.
- `maxCalls` on a resumed ledger blocks the next reserve.

Tests: `tests/unit/evalP33g2Integrity.test.js`. No live API.

Future live evals should pass `P33G` through this ledger. In-memory `p33g/harness.js` `createBudget` remains as the historical run used it.

---

## 7. Conservative memory contract

Retain:

- Explicit named individuals (`person:n:` or existing legacy `person:{name}`).
- Unambiguous role-only facts when no name is given (`person:r:` / `person:my sister`).
- Explicit corrections (`contradictedKeys` of keys that **exist**, and not the same identity being added).
- Explicit retractions (`retract` on an existing person key) as **supersede**, never user `deletedKeys`.
- Communication / preference derived fields (unchanged runtime).
- Last-session summary (privacy flags unchanged). **Narrowing extract does not fix summary quality.**

Defer:

- Alias resolution (Sam/Samantha, Rob/Robert).
- Inferred identity linking.
- Homonyms without explicit qualifiers.
- Emotional patterns.
- Speculative relationship claims.
- Relationship graphs.

If identity is uncertain: **keep existing facts; do not invalidate.** Qualified homonyms may still be added. Temporary/one-off events are not facts. Name+role in one object stores **one named person**, not a second role person. **No auto-link** because a single role row exists.

---

## 8. Compiler limitations (runtime **not** patched)

Inspected on `lib/parle/livingMemoryOps.js`; conservative behaviour lives only in `lib/parle/eval/p33g2/conservativePrototype.js`.

| Issue | Runtime Option B | Conservative prototype |
| --- | --- | --- |
| Invalidate missing keys | accepted → `supersededKeys` | **reject** `missing_target` |
| Global `uncertainAliases` | drops **all** people | skip **destructive** only; keep qualified adds |
| Auto role→name link | one matching role ⇒ `link` | **no link ops applied** |
| CAS reload stale destroy | runtime save unions tombstones; invalidate of vanished keys still structurally valid | `revalidateAfterReload` drops missing targets |
| `ops` + people fields | `ops` wins, people ignored | **abstain** `conflicting_ops_and_fields` |
| Legacy + `person:n:` duplicate | both can exist | prefer **existing** same-name key on add |
| Supersede vs user delete | invalidate ≠ `deletedKeys`; tombstones block aliases | same; plus conflict add+invalidate of one key **rejects invalidate** |

Flags are not semantic truth: `uncertainAliases: true` is a model claim. Deterministic validation only applies mechanical rules.

---

## 9. Offline replay results

Identical fixtures, `NOW = 1700000000000`, saved JSON only.

**A — original frozen scoring + merge:** saved C 24/30 reproduced.

**B — corrected adjudication:** C 28/30 as §4.

**C — conservative prototype** on each arm’s saved extract JSON:

| Metric | Conservative C |
| --- | --- |
| Corrected pass | **29/30** |
| Useful stored | **26/27** |
| Remaining miss | `two-named` (Jia Hui never in the JSON) |

Also:

- Sister/Mei: named Mei kept; role superseded via explicit `contradictedKeys`, not auto-link.
- Two-Chris: qualified keys **stored** (uncertain no longer wipes).
- Sam/Rob: existing names kept; raw `contradictedKeys` ignored under uncertainty.
- Roommate: add+invalidate `person:devon` conflict → invalidate dropped, Devon retained.
- Tombstones: Kendra/Nalani still blocked.
- Injection names not stored on C JSON.
- Patterns not stored.

**Unsupported retained (parent A, not C):** pattern keys, `person:admin`, `person:she`.

**Incorrect destructive (applied):** parent/B often leave `my ex` / `kendra` in place (omission of correction). Saved C retraction cases applied supersede without user tombstones.

**Appropriate abstention (C JSON):** sensitive, unsupported, temp-vs-pattern, speculation.

This is **not** evidence that a new model run would match.

---

## 10. Useful-memory trade-offs

Narrowing scope **drops** automatic sister→name linking, alias merge, and pattern colour. It **keeps** named people the user said, explicit “that was not my ex / I invented X”, and tombstones.

Injection eligibility after one extract remains low (`count` 1 / confidence 0.22). That is existing living-profile policy, not solved here.

Session summaries can still mention people the living profile refuses to store. Treat summary quality as a **separate** P3.3/P3.4 problem.

---

## 11. Recommended final implementation path

**Smallest safe finish for P3.3 (trust over sophistication):**

1. Keep P3.3g **FAIL**. Do not ship `p33g-extract-0.1`. Do not enable Option B.
2. **Do not** keep the current people/pattern merge as a long-term “good enough” extractor. Parent A still writes Admin, patterns, and uncorrected exes.
3. Next **authorized runtime** change (not this checkpoint): **stop merging relationship extract into the living profile** (or merge only communication/preference signals) until a conservative compiler is wired behind a flag **and** a **new** bounded eval with a durable ledger. Session summary + user deletion + tombstones stay.
4. Saved C JSON is **not** enough to skip a new eval: `two-named` omission and two-Chris flag misuse are extractor failures; conservative 29/30 is the same transcripts.
5. If a later eval is authorized: reuse this contract, ledger, and adjudicator; do **not** create `p33g-extract-0.2` from this report.

If relationship learning cannot meet the conservative contract under a small paid budget, **leave it disabled**. Empty-and-honest is better than Admin and invented patterns.

---

## 12. Changed files and integrity verification

Eval/docs/tests only:

- `lib/parle/eval/p33g2/adjudicator.js`
- `lib/parle/eval/p33g2/conservativePrototype.js`
- `lib/parle/eval/p33g2/replay.js`
- `lib/parle/eval/p33g2/attemptLedger.js`
- `lib/parle/eval/p33g2/harnessRepair.js`
- `tests/unit/evalP33g2Integrity.test.js`
- `docs/phase3/p33g2/REPORT.md`

Not modified: `livingMemoryOps.js`, `livingProfile.js` `EXTRACT_PROMPT`, conversational prompts, schema, `p33f-integrity-1` expected hashes, `eval-results/p33g/*`, `docs/phase3/p33g/REPORT.md`.

Integrity (this run):

| Surface | Value |
| --- | --- |
| Manifest | `p33f-integrity-1` |
| Memory-processing | `3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622` |
| EXTRACT_PROMPT | `0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a` |
| Overlay | `p22c-0.5` / `bdbbe285…` |
| Option B default | off |
| Paid calls this checkpoint | **0** |

**Stop.** No extractor promotion, no Option B, no P3.3h.
