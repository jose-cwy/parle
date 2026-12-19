# R5 verification limitations

These items are unresolved verification limits. They are not passing tests.

## Unavailable historical evaluation evidence

The following tests fail because the saved artifacts are absent from both `C:\Project\project-heart-clean` and `C:\Project\project-heart`. The failure code is `HISTORICAL_EVIDENCE_UNAVAILABLE`.

1. `rescoring frozen p22a-0.2 collapse jsonl does not rewrite it` — `eval-results/p22a2-candidate/results.jsonl`
2. `C10 logical stop-advising replies are lexical false positives under semantic-1` — `eval-results/p22c10/attempts`
3. `historical live correction replies still pass; no genuine ignore in saved artifacts` — `eval-results/p22c5/results.jsonl`, `eval-results/p22c3-candidate/results.jsonl`, `eval-results/p22c-candidate/results.jsonl`, `eval-results/p22b-validation/results.jsonl`
4. `C8 reconciliation distinguishes accounted receipts from unaccounted persist-lost provider call` — `eval-results/p22c8/attempts`
5. `original P3.3g saved verdict remains FAIL 24/30` — `eval-results/p33g/extract-eval.full.json`
6. `adjudicator reproduces documented scoring defects on saved C outputs` — `eval-results/p33g/extract-eval.full.json`
7. `offline replay of saved outputs does not call a provider` — `eval-results/p33g/extract-eval.full.json`

## Authorized rehearsal environment

These tests require the authorized rehearsal branch identity `br-shiny-frost-apd5h6ij`. A synthetic local cluster is not that environment. They are not skipped.

1. isolated synthetic owners fully reconcile while dirty rehearsal stays unready
2. wrap completeness: clean, resume, extras, missing map, ciphertext, readiness
3. legacy write barrier freeze, drain, and rehearsal release
4. 0012 trigger blocks uninstrumented SQL when frozen and admits live writes
5. interrupted assistant persist keeps the user row for wrap-copy
6. rehearsal 0011/0012 stay unfrozen and preserve legacy writes
7. cutover candidate: rollout, guest import, freeze wrap, interrupted send
8. guest import during freeze with V2 off fails closed without chat_memory writes
9. wrap operator refuses without freeze and leaves chat_memory unchanged
10. cutover recovery scenarios A–E keep reads and never unfreeze a partial wrap
11. rehearsal V2 writes need env flag and enabled rollout row

Without `DATABASE_URL`, the no-database unit run fails earlier with a local SCRAM password error. That failure is an unavailable prerequisite, not a demonstrated product defect.

## Historical evaluation execution

`verifyFreeze()` reconstructs the historical P2.1 blob identity `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6`. Evaluation assembly still executes the current working tree, whose ten-file hash is `ec2f013977b1736fc2cd187b87c2a782f495d8396b90572123696166b83b1fba`. Historical execution reproducibility is false.
