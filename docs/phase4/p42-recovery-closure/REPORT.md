# P4.2-R2 Recovery Corrections and Final P4.2 Acceptance

Date: 2026-12-19
Branch: `recovery/phase4-restore`
Audited HEAD: `b651d17c708fad16139dbbf65a480c1fa4008443`
Isolated origin: `http://127.0.0.1:3220`

No commit, push, merge, deploy, Neon access, production migration, paid evaluation, or P4.3 work was performed.

## 1. Verdict: COMPLETE

P4.2 mandatory local requirements are resolved. Crisis support is reachable without dismissing onboarding. Routine local development fails closed against remote databases and unpaid-local paid-provider keys. Unsupported Quotes and anonymity claims are removed. Runtime `preferred_name_source` schema mutation is gone. Display-name behaviour remains intact. Settings accessibility passed desktop and mobile checks. Previously failed executable browser regressions passed. Frozen identities matched.

## 2. Problems resolved

- Guest first-message crisis no longer opens onboarding. The canned reply and hotlines stay visible. Privacy/safety details remain reachable. Guest consent is unchanged.
- `npm run dev` now starts isolated synthetic Postgres through `scripts/local-dev-serve.js`. Non-production remote database URLs fail closed unless `PARLE_ALLOW_REMOTE_DATABASE=1`. Local paid keys from `.env.local` are refused unless production or `PARLE_ALLOW_PAID_PROVIDER=1`.
- Active Quotes are 16 verified Wilde lines. 39 uncertain-origin lines were retired to `data/quotes-retired.json`. Copy is “Sourced quotations”. Favourite id 27 still resolves as retired.
- Landing, `_app`, and dashboard copy no longer claim anonymous-by-default or Parlé originals.
- `pages/api/auth/preferred-name.js` no longer runs `ALTER TABLE`. Migration `0019_preferred_name_source.sql` is documented and applied only on the isolated synthetic cluster.
- Mobile Settings Escape/close restores focus to Account menu. Desktop restores Settings. Keyboard trap held.
- The 12 P4.2-R Playwright failures were classified and fixed. Authenticated persisted rename remains intentionally unsupported; see `RENAME-CONTRACT.md`.
- Guest New Chat now honours `selectedId` null instead of reopening the last thread.
- Recovered `/api/memory` and `/api/gamification/progress` now export a Next default handler, restoring previously accepted GET reachability.

## 3. Outstanding problems

No mandatory local P4.2 requirement remains unresolved.

Still outside this checkpoint:

- Authorized Neon rehearsal tests
- Privacy-policy review (P4.3)
- Physical microphone/camera hardware matrix
- Git history still does not contain `eval-results/`

## 4. Actual test results

Unit / integration

- Non-int unit: 698 tests, 697 pass, 0 fail, 1 skip. Log: `logs/unit-non-int-final.txt`
- Personalization on isolated local DB: 1/1 pass. Log: `logs/unit-personalization-local.txt`
- Chapters HTTP reject on isolated runtime: 1/1 pass. Log: `logs/unit-skipped-local.txt`
- Focused isolation/display-name/deprecation/OpenAI: 22/22 pass. Log: `logs/unit-focused-final.txt`
- Historical recovered artifacts: 32/32 pass. Log: `logs/unit-historical-recovered.txt`
- Int without remote URL: 42 tests, 19 pass, 14 fail, 9 skip. Failures are authorized-rehearsal identity or synthetic cutover tests that were later executed separately. Log: `logs/unit-int-final.txt`
- Separate synthetic cluster extras: 13 tests, 4 pass, 1 fail, 8 skip. The 3 synthetic cutover tests passed. Remaining skip/fail require rehearsal child identity. Log: `logs/unit-int-local-extra.txt`
- Isolated API suite default: 21 tests, 10 pass, 0 fail, 11 skip. Log: `logs/api-isolated-final.txt`
- Isolated API suite with `RUN_API_TESTS=1`: 21 tests, 20 pass, 1 fail. The failure requires the authorized rehearsal child. Log: `logs/api-isolated-runapi-final.txt`

Browser

- P4.1: 40/40 pass. Log: `logs/playwright-p41.txt`
- P4.2: 30/30 pass. Log: `logs/playwright-p42-final.txt`
- Product + guest persistence + Moments + Chapters + Journal + Voice: 98 tests, 97 pass, 1 skip. Skip is mobile skip of desktop-only Chapters screenshots. Log: `logs/playwright-product-and-journeys.txt`
- Release-gate rerun after New Chat/hydrate fix: 10/10 pass. Log: `logs/playwright-release-gate-rerun.txt`

Build

- Isolated production-mode `next build`: compiled successfully. Evidence: `evidence/next-build.json`

Browser verification vs source inspection

- Actual browser: Cursor IDE browser desktop 1280×800 and mobile 393×727 first-message crisis, safety dialog, guest consent, Settings Escape/close restore. Independent Playwright journeys in `browser-journeys.js` also passed. Screenshots: `browser/`
- Playwright suites above are actual browser automation
- Source inspection: runtime ALTER removal, Quotes inventory, metadata copy, fail-closed helpers, rename contract, historical inventory

## 5. Frozen integrity and environment safety

Frozen integrity `allMatch: true`. Evidence: `evidence/frozen-integrity-recompute.json`

- overlay `p22c-0.5` / `bdbbe285…`
- conversational `44e5a12d…`
- historical P2.1 `f5a3aa98…`
- safety `25769275…`
- extractor `p33g-extract-0.1` / `58fb7a01…`
- compiler `ae9069e6…`
- memory `3d282fa4…`

Isolated DB: host `127.0.0.1`, branch `br-synthetic-local-only`, `preferred_name_source` present. Evidence: `evidence/isolated-db.json`

Fail-closed demo used a fake Neon hostname and did not connect. Development refused the remote URL with `ISOLATED_DB_REMOTE`. Local paid key was present in `.env.local` but resolved missing. Evidence: `evidence/fail-closed-demo.json`

## 6. External and historical evidence limitations

- `eval-results/` is gitignored and absent from Git history. Required historical artifacts were restored locally from an existing sibling copy. They were not fabricated and freeze identities were not rebaselined. Inventory: `evidence/historical-evidence-inventory.json`
- Eleven authorized-rehearsal integration tests were not demonstrated against Neon. Additional DATABASE_URL tests skip or refuse a non-rehearsal branch.
- Physical microphone/camera hardware was not used. Voice/Chapters browser coverage used mocked media.
- Live registration/email delivery was not exercised.
- Comprehensive privacy-policy review remains P4.3. Guest consent copy still mentions anonymised training use.

## 7. Recommended next action

Recommend P4.2 acceptance on `recovery/phase4-restore`. Do not start P4.3 until that acceptance is recorded. Keep routine local work on the isolated synthetic workflow. Authorize Neon rehearsal and production `preferred_name_source` migration only as separate later work.
