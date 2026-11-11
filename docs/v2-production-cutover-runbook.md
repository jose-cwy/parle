# Parlé V2 — production cutover runbook

Status: **prepared, not authorized**. Do not freeze, wrap, enable V2, create a backup, or change Vercel env until a separate founder authorization names this SHA and this window.

Current production (as of the V2-disabled deploy): SHA `a94850bc306a26f3edf81d14327d0344c95fe235`, Vercel `josz/parle` / `prj_TnZVoBXbTa6hm1am5XihcSenMhbz`, Neon `little-truth-88273418` / `br-morning-sun-apghun9g` / `neondb`, ledger 0003–0013, writes=false, ui=false, barrier unfrozen epoch 0. HavenChat remains live.

`PRIMARY_CUTOVER_EXECUTE_ENABLED` is **false**. The deployed application has no HTTP freeze/enable endpoint. Operators are CLI-only.

Preserve existing recovery branch `br-muddy-base-apwgztl8` (`parle-pre-0013-20261110`). Do not restore, rename, or delete it.

---

## Founder authorization boundaries

Each production step needs its **own** explicit authorization. Preparing this runbook does not authorize any of them.

| Step | Mutation | Separate authorization required |
| --- | --- | --- |
| Fresh pre-freeze backup | Neon child branch of primary | Yes |
| Legacy freeze | `parle_legacy_write_barrier.frozen=true` | Yes |
| Owner wrap / full reconcile | V2 wrap rows + `user_chat_migration` | Yes |
| V2 database writes | `parle_v2_rollout.writes=true` | Yes |
| `PARLE_V2_WRITES=1` | Vercel Production env only | Yes |
| V2 UI | `parle_v2_rollout.ui=true` | Yes |
| Emergency V2 disable | writes+ui false; freeze stays | Yes |
| Unfreeze | Only if **no** migrated wraps and **no** V2 live rows | Separate, exceptional |
| Neon restore / history delete | Forbidden | Never in this runbook |

Do not combine steps in one command. Do not retry a timed-out command until a read-only snapshot proves the prior mutation did not land.

---

## Operator CLI

Use process `DATABASE_URL` only. Never `--database-url=`, `--retry-failed`, or `--allow-destructive`.

Identity flags (must match **live** `neon.project_id`, `neon.branch_id`, and `current_database()`):

```text
--require-project=little-truth-88273418
--require-branch=br-morning-sun-apghun9g
--require-database=neondb
```

Primary mutations also require `--enable-primary-execute=<op>` on **this CLI invocation only**, and `<op>` must equal `--op=`. The `PRIMARY_CUTOVER_EXECUTE_ENABLED` constant in `scripts/rehearsalEnv.js` stays **false**. `PRIMARY_CUTOVER_EXECUTE_ENABLED=true` in the environment, including Vercel, never authorizes a mutation. Do not add that variable to the Next.js deployment.

### A. Freeze

```text
node scripts/primary-cutover-operator.js --op=freeze --enable-primary-execute=freeze
  --authorize-primary-freeze --execute-primary-freeze --confirm-legacy-send-downtime
  --require-project=little-truth-88273418
  --require-branch=br-morning-sun-apghun9g
  --require-database=neondb
  --require-backup-branch=<fresh-backup-branch-id>
  --backup-parent=br-morning-sun-apghun9g
  --backup-min-created-at=<ISO-8601>
  --backup-max-age-minutes=120
  --backup-attest=<attest.json>
```

Preconditions: ledger 0003–0013, trigger enabled, V2 bits off, barrier **unfrozen**, attest matches live identity, backup parent is primary, backup is a different branch, snapshot unfrozen with V2 off, LSN present, created inside the window.

Mutation: `UPDATE parle_legacy_write_barrier SET frozen=true, epoch=epoch+1`.

Expected: `frozen=true`, new epoch, authenticated `POST /api/chat/send` → 503 `history_save_in_progress`. Guest Send unchanged. History GET still works. Composer drafts stay local.

If already frozen: **fail** `already_frozen` (no epoch bump). Inspect before any retry.

Verify:

```sql
SELECT frozen, epoch, reason, updated_at FROM parle_legacy_write_barrier WHERE key = 'chat_memory';
SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_chat_memory_legacy_write_barrier';
```

### B. Owner wrap

```text
node scripts/primary-cutover-operator.js --op=wrap --enable-primary-execute=wrap
  --authorize-primary-wrap --execute-primary-wrap
  --require-project=little-truth-88273418
  --require-branch=br-morning-sun-apghun9g
  --require-database=neondb
  --user-id=<uuid>
```

Preconditions: barrier frozen, V2 off. Copies ciphertext and timestamps into one `legacy_timeline` wrap. Does not delete `chat_memory`. Marks `migrated` only if reconciliation is complete.

### C. Reconcile all eligible owners

```text
node scripts/primary-cutover-operator.js --op=reconcile --enable-primary-execute=reconcile
  --authorize-primary-reconcile --execute-primary-reconcile
  --require-project=little-truth-88273418
  --require-branch=br-morning-sun-apghun9g
  --require-database=neondb
```

Processes every distinct `chat_memory.user_id`. Stops on the first incomplete owner and reports `owner <sha25612>` only. Does not print emails or plaintext.

Global `legacyHistoryReadyForUi` must be true before writes/UI.

### D. V2 database writes

```text
node scripts/primary-cutover-operator.js --op=writesOn --enable-primary-execute=writesOn
  --authorize-primary-v2-writes --execute-primary-v2-writes-on
  --require-project=little-truth-88273418
  --require-branch=br-morning-sun-apghun9g
  --require-database=neondb
```

Preconditions: frozen, `historyReady=true`, generation available, app SHA still barrier-aware.

This only sets the **database** bit. Runtime `PARLE_V2_WRITES` is a separate Vercel change.

### E. V2 UI

```text
node scripts/primary-cutover-operator.js --op=uiOn --enable-primary-execute=uiOn
  --authorize-primary-v2-ui --execute-primary-v2-ui-on
  --require-project=little-truth-88273418
  --require-branch=br-morning-sun-apghun9g
  --require-database=neondb
```

Preconditions: DB writes already true, `historyReady=true`, runtime `PARLE_V2_WRITES=1` already verified.

Expected `/api/chat/v2-status`: `ui=true`, `writes=true`, `writesFlag=true`, `historyReady=true`, `frozen=true`, `writableLegacy=false`.

### F. Emergency V2 disable

```text
node scripts/primary-cutover-operator.js --op=emergencyDisable --enable-primary-execute=emergencyDisable
  --authorize-primary-v2-emergency-disable --execute-primary-v2-emergency-disable
  --require-project=little-truth-88273418
  --require-branch=br-morning-sun-apghun9g
  --require-database=neondb
```

Sets writes and UI **false**. Leaves freeze **on**. Does not restore Neon. Does not delete V2 or legacy rows. Then unset Production `PARLE_V2_WRITES` if it was set (env change is still a separate authorization).

---

## Fresh pre-freeze backup (do not run now)

Suggested name if executed on 2026-11-10: `parle-pre-v2-freeze-20261110`. If the calendar day has changed, use `parle-pre-v2-freeze-YYYYMMDD`.

Required: Neon project `little-truth-88273418`, parent `br-morning-sun-apghun9g`, full parent data, **no expiration**, database `neondb`.

Read-only capture into `attest.json` (no secrets):

- `projectId`, `parentBranchId`, `backupBranchId`, `database`
- `createdAt` (ISO), `lsn`
- `ledger` 0003–0013 applied
- trigger enabled
- `frozen=false`, `writes=false`, `ui=false`
- aggregate `chat_memory` count and distinct owners (no plaintext)

Create the snapshot **immediately** before the authorized freeze window. Verify identity before freeze. Do not restore `br-muddy-base-apwgztl8`. Do not delete old backups.

---

## Freeze and drain

1. Verify fresh backup attest vs live primary.
2. Confirm production SHA is barrier-aware (`a94850b` or a later authorized SHA with 0011/0012).
3. Confirm `GET /api/chat/write-status` `writable=true` and a canary Send is **not** required against genuine users.
4. Run freeze operator once.
5. Record epoch and `updated_at`.
6. Confirm Send 503 and Guest Send still 200-capable.
7. Drain: wrap/reconcile copies already-admitted rows; in-flight Send that was not committed is not stored — client must not resend if the user-saved notice applied; otherwise retry **after** V2 writes, not into frozen legacy.
8. Compare pre-freeze `chat_memory` counts to post-freeze counts (only legitimate concurrent admits before freeze may differ).
9. History GET remains on.

Old tabs: `pages/chat.js` polls `/api/chat/v2-status` every 8s. After UI activation they switch to HavenChatV2. During freeze they stay on HavenChat with Send failing 503. Unsent composer text is component state / local draft — do not clear storage.

**Authenticated-send downtime** starts at freeze and ends only when V2 writes **and** `PARLE_V2_WRITES=1` are both on (or an exceptional unfreeze that this runbook forbids after wrap). Guest Send is not frozen.

---

## Vercel `PARLE_V2_WRITES`

Approved method after DB writes are on: add **Production-only** `PARLE_V2_WRITES=1`. Do not change `DATABASE_URL`, `DATA_ENCRYPTION_KEY`, JWT, Google, or OpenAI secrets.

Because this is not a `NEXT_PUBLIC_` flag, a full rebuild is **not** required for the server gate; a Production env change plus a **redeploy of the same SHA** (or restart of lambdas) is the conservative way to guarantee every instance sees the flag. Do not deploy a different SHA in that step.

Confirm `writesFlag=true` on `/api/chat/v2-status` before UI on. Never set `NEXT_PUBLIC_PARLE_V2_SURFACE` as a write authorization.

---

## Recovery decision tree

Inspect barrier, rollout, wrap states, and V2 live row counts **before** any retry.

```text
Freeze on, wrap incomplete, V2 off
  → Keep freeze. Repair/retry wrap. Do not unfreeze. Do not enable V2.

One owner incomplete / extra destination rows
  → Keep freeze. Report owner sha25612. Repair mapping. Do not UI.

historyReady false
  → Refuse writes and UI.

V2 writes cannot enable (gate fail)
  → Leave freeze. Leave writes off. Authenticated Send remains 503.

V2 UI fails after writes on, no/yes live V2 rows
  → Keep writes as-is unless disabling generation surface; live V2 conversations remain readable.
  → Emergency disable turns UI+writes off, freeze stays. Live V2 rows remain.

Ambiguous operator timeout
  → Read-only snapshot. If mutation applied, do not replay freeze (already_frozen). If not applied, replay only that one op.

Need authenticated Send again
  → Preferred: finish wrap + writes + PARLE_V2_WRITES=1.
  → Unfreeze only if zero migrated owners AND zero V2 live conversations/messages. After wrap or V2 live writes, never unfreeze.
  → Never Neon restore to recover sending.
```

Generation `read_only` is independent and is not a substitute for rollout bits.

---

## Synthetic proof

Operators execute on the throwaway local cluster (`PARLE_SYNTHETIC_LOCAL=1`, branch `br-synthetic-local-only`, database `parle_synth`) only. Wrong project/branch/database, missing flags, missing/stale backup, unfrozen wrap, incomplete UI, duplicate freeze, wrap failure, extra destination rows, and emergency disable were exercised there. Primary remains refused unless `--enable-primary-execute=<op>` matches `--op=` on `scripts/primary-cutover-operator.js`. The source constant stays false.
