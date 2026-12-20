# P4.2-R Comprehensive Post-Recovery Sanity Check

Date: 2026-12-19
Isolated origin: `http://127.0.0.1:3220`
Classification: **CONTINUE P4.2**

This checkpoint investigated the recovered tree. It did not implement product fixes, rebaseline hashes, commit, push, deploy, or start P4.3.

## 1. Overall verdict

**CONTINUE P4.2**

The recovered application, Phase 3 foundations, and frozen identities are intact enough to resume P4.2. Mandatory P4.2 follow-up is incomplete: Quotes still claim “Parlé originals”, landing page metadata still says chats are shared “safely and anonymously”, `preferred_name_source` is applied by runtime `ALTER TABLE` with no migration, and mobile Settings Escape does not restore focus to the opener.

## 2. Repository and recovery status

- Working directory: `C:\Project\parle`
- Branch: `recovery/phase4-restore`
- HEAD: `b651d17c708fad16139dbbf65a480c1fa4008443` — `Separate historical freeze identity from the current executed evaluation bundle.`
- Parent restore commit: `3458835` onto Phase 3 `3e30cf3f144da50a4d136daf84ae5883d8caf657` (`phase 3 completed`)
- Local `v2/b1-conversations` still points at `3e30cf3`
- Remote: `origin https://github.com/jose-cwy/parle.git`
- `git fsck --full`: healthy; two dangling blobs only
- Working tree vs HEAD: `test-results/.last-run.json` dirtied by Playwright; untracked audit/recovery evidence under `docs/phase4/p42-recovery/`, leftover P4.2 evidence JSON, and `docs/recovery/verification-r3|r4|r5/`
- Tracked env: `.env.example` only. `.env.local` is gitignored and present locally
- Dynamic `[id]` routes exist on disk and in `git ls-files`
- Phase 3 → HEAD: 234 files changed, including P4.1/P4.2 docs, UI, quotes, display-name, and later freeze-identity separation
- `eval-results/` is absent. This matches R5 and is why seven historical unit tests fail closed
- No reset, clean, overwrite, or deletion of recovered product files was performed

## 3. Working product features

Verified on the isolated stub server unless noted.

- Login, bad-login 401, logout, `/api/auth/me`
- Guest chat, guest persistence across reload, New Chat clearing the live guest thread on desktop
- Authenticated conversation create/list/delete, cross-account 404 isolation
- Streaming stub replies persisted; authenticated rows stored as `enc:v1:`
- Four modes accepted by API; Logical mode persisted on the conversation row
- Guest and authenticated crisis bypass: canned reply, no stub, hotlines present
- Guest import consent dialog appears after login when local guest history exists
- Failed-send and duplicate-prevention Playwright coverage in P1.4 guest and desktop authenticated paths
- Memory int tests on synthetic Postgres: session-end, tombstones, lifecycle races, Moments/Chapters isolation
- Voice mocked browser flow: review, no auto-send, permission-denied recovery
- Focus continuity during stub stream
- Moments save/browse and return-to-chat
- Chapters synthetic record/review/save, permission denial, storage-limit copy
- Quotes browse, save, retired favourite id 27
- Historical Journal reachable; mobile delete confirm visible
- Landing Start talking CTA desktop and mobile
- Generic greeting when no chosen name exists
- Explicit Settings name, including a chosen email local-part, is preserved

## 4. Missing or broken functionality

- Quotes UI and dashboard still say “Sourced lines and Parlé originals”
- `pages/index.js` metadata still says “safely and anonymously”
- Authenticated conversation rename control is absent. Phase 3 already set persisted authenticated rows `renamable: false`. Independent rename save was not demonstrated
- Mobile onboarding sheet covers the canned crisis reply until Skip. After Skip, the opening of the reply is visible; later hotline lines can sit below the fold
- Mobile Settings Escape restored focus to page text, not the Account menu / Settings opener
- Release-gate and one mobile P1.4 authenticated test failed because the suite still looks for the old composer placeholder
- Historical evaluation artifacts remain unavailable
- Live registration/email, paid provider calls, physical microphones/cameras, and authorized Neon rehearsal tests were not run

## 5. P4.2 completion status

| Criterion | Result |
| --- | --- |
| Landing presents Cross, Emotional, Logical, Vent | VERIFIED |
| Chapters presented instead of active text journaling | VERIFIED |
| Landing body no longer claims heal / six modes / no-trace guest | VERIFIED |
| Desktop and mobile landing CTA | VERIFIED |
| Generic greeting with no chosen name | VERIFIED |
| Explicitly chosen display names preserved | VERIFIED |
| Chat nav label and Historical Journal hop | VERIFIED |
| Moments reachable without onboarding obstruction | VERIFIED in P4.2 suite |
| Settings keyboard trap, Escape, desktop focus restore | VERIFIED |
| Settings mobile focus restore | FAILED / not demonstrated |
| Mobile Journal deletion confirmation | VERIFIED |
| Previously identified undersized controls ≥24px; measured privacy/quotes 44px | VERIFIED |
| Quotes attribution uses collection/Wilde labels | PARTIAL: cards say PARLÉ COLLECTION / OSCAR WILDE, page copy still says originals |
| Favourite IDs and retired quote 27 | VERIFIED |
| PRODUCT.md / DESIGN.md / `_app` metadata updated | PARTIAL: `_app` updated; `pages/index.js` still anonymous |
| Voice, Focus, Chapters not regressed in mocked browser suites | VERIFIED |
| Follow-up: no verified-authorship/ownership claim without evidence | FAILED: “Parlé originals” remains |
| Follow-up: chosen local-part name not suppressed | VERIFIED |
| Follow-up: keyboard and measured sizes, not CSS-only | PARTIAL: trap and 44px targets measured; mobile restore failed |
| Follow-up: display-name schema change documented/authorized | FAILED: runtime `ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_name_source`; no migration |
| Follow-up: shared journeys via actual browser tests | PARTIAL: P4.2 28/28, P4.1 39/40, additional journeys independently rechecked with current composer |

## 6. Actual test results and evidence

- Unit non-int: 696 tests, 687 pass, 7 fail, 2 skip. Failures are `HISTORICAL_EVIDENCE_UNAVAILABLE`
- Unit int: 42 tests, 19 pass, 11 fail, 12 skip. Failures require authorized rehearsal identity and failed closed without `DATABASE_URL`
- Extra synthetic local: 2 tests, 1 pass, 1 skip
- Focused integrity/display-name/deprecated cleanup: 15/15 pass
- `next build`: compiled successfully
- Supported routes checked: 13/13 HTTP 200
- Playwright P4.2: 28/28 pass
- Playwright P4.1: 39/40 pass; desktop authed settings/delete confirm locator failure
- Playwright product subset: 61/72 pass, 11 fail, mostly stale placeholder plus one mobile authenticated fail-copy miss
- Independent browser/API follow-up evidence is under `docs/phase4/p42-recovery/evidence/` and `screenshots/`

## 7. Frozen integrity and environment safety

All requested identities matched. Historical P2.1 freeze remains `f5a3aa98…`. Current mixed bundle is `ec2f0139…` and was not substituted for the historical identity.

Isolated server used synthetic Postgres on `127.0.0.1`, stub provider, migrations 0017 and 0018 applied. Test isolation rejects Neon and other non-local hosts. Default enforcement is off unless synthetic/test flags are set. `.env.local` still contains database and provider secrets; default `next dev` can load it. Audit traffic used the isolated server only. No paid provider evaluation was run. Guest usage counters on the synthetic cluster were reset only to finish isolated browser checks after earlier audit traffic exhausted the guest window.

## 8. Remaining blockers

P4.2 blockers:

1. Remove or rewrite “Parlé originals” claims.
2. Finish landing metadata in `pages/index.js`.
3. Replace runtime `preferred_name_source` schema mutation with an authorized migration, or document an accepted exception.
4. Restore mobile Settings focus to the opener after Escape.
5. Refresh stale Playwright composer selectors before treating those suites as product failures.

Not P4.2, still open: Neon incident, production memory cutover, physical device matrix, historical eval artifacts.

## 9. Recommended next action

Continue P4.2 on `recovery/phase4-restore`. Do not start P4.3. Keep using isolated synthetic infrastructure. Do not point default `next dev` at `.env.local` for verification.
