# P2.1 — AI behaviour baseline (methodology)

Frozen production behaviour. No prompt, mode, model, or UI changes in this package.

**Methodology:** accepted. **Live pilot:** [PILOT.md](./PILOT.md) (frozen `p2.1-rubric-1` scores — do not overwrite). **Integrity:** [../p21b/REPORT.md](../p21b/REPORT.md) (`p2.1-rubric-2`). P2.2 not started.

## Deliverables

1. [manifest.json](./manifest.json) — baseline identifiers (model, hashes, params, memory/safety).
2. [dataset.json](./dataset.json) — synthetic cells (all four modes).
3. [rubric.json](./rubric.json) — nine criteria with 1/3/5 anchors.
4. [METHOD.md](./METHOD.md) — multi-turn plan, comparative protocol, repeated-run method.
5. [taxonomy.json](./taxonomy.json) — failure codes and next implementation priorities.

Regenerate hashes (no API): `node scripts/eval-p21-freeze.js`

Dry-run assembly (no paid calls): `node scripts/eval-run.js --dataset=p21 --pilot --label=p21-pilot`

Live scoring uses dedicated `eval.local.json` only (not `.env.local`). Do not start P2.2 until authorized.
