# P4.3 Privacy, Transparency and User Trust

Date: 2026-12-20
Branch: `recovery/phase4-restore`
HEAD: `004e35e start phase p4.3`
This is a technical privacy review. It is not professional legal approval and not a production-readiness verdict.

## 1. Verdict — COMPLETE

Material user-facing privacy claims now match verified local behaviour. Unsupported anonymity, training, confidentiality, and complete-erasure claims were removed. Remaining uncertainties are documented below.

## 2. Key privacy problems identified

- Guest consent said “Anonymised chats may be used to improve our AI. We never sell your data.” Guest messages are processed on Parlé’s servers and an AI provider. `scrubPII` only replaces emails and phones. No in-repo training consumer was found, and “never sell” was not independently verified.
- Guest privacy copy implied chats stay on the device and are not uploaded unless imported.
- Conversation deletion said records were permanently deleted. Signed-in delete is a soft hide; guest delete only removes the browser copy.
- Moments delete choice said “Permanently remove both.”
- Historical Journal said pages could be “permanently” removed and that deletion “cannot be undone.”
- Landing/auth reassurance overstated confidentiality or commercial non-sale.
- There was no dedicated privacy notice covering processors, memory limits, Chapters storage, and residual retention.

## 3. Changes implemented

- Replaced guest consent with local-history plus server/AI processing and incomplete local-clear wording. Added Privacy and Terms links.
- Added `/privacy` and aligned Terms (`heartstrings-safety-v5-2026-12`).
- Distinguished guest local history, server guest records, provider processing, unencrypted guest Moments, and consent-based import.
- Memory Settings keep frozen copy and add the tombstone limitation plus a Privacy notice link. Turning a setting off is described as a pause.
- Chapters copy now states camera/mic start only after tap, unsaved-recording loss, and no R2/cloud claim.
- Deletion confirmations now distinguish guest browser removal, signed-in soft delete, Journal library removal, and account-deletion limits.
- Ordinary guest requests no longer CREATE/ALTER anonymous tables.

Before → after examples:
- Guest consent: “Anonymised chats may be used to improve our AI.” → “Guest chats stay in this browser, and messages are also sent to Parlé and an AI provider to generate replies. Clearing chats here does not remove every server record.”
- Signed-in conversation delete: “permanently deleted” → “removed from your chat list. Encrypted message records can remain… until the account is deleted.”
- Guest conversation delete: signed-in wording → “removed from this browser. Server-side guest records and copies already processed by the AI provider are not deleted.”
- Journal delete: “This cannot be undone.” → “Remove this page from your Historical Journal? Backups or host copies, if any, are outside that deletion.”

## 4. Actual verification results

Isolated origin: `http://127.0.0.1:3220`. Database host `127.0.0.1`, branch `br-synthetic-local-only`.

- Non-int unit: 702 tests, 701 pass, 0 fail, 1 skip (`personalization schema…` because `DATABASE_URL` is unset in that command). Log: `docs/phase4/p43/logs/unit-non-int.txt`
- Isolated personalization: 1/1 pass. `docs/phase4/p43/logs/unit-personalization-local.txt`
- Isolated Chapters HTTP reject: 1/1 pass. `docs/phase4/p43/logs/unit-chapters-http-local.txt`
- P4.3 privacy copy unit: 4/4 pass.
- Full Playwright regression: 158 tests, 152 pass, 0 fail, 6 skip. Log: `docs/phase4/p43/logs/playwright-full-868292.txt`
- Earlier focused reruns: p33+p43+canvas-view 35 pass / 5 skip; journal+p42-interface+p43 30/30; p42-interface 16/16.
- Isolated production build: compiled true, dist `.cache/p43-build`, contactedNeon false. `docs/phase4/p43/evidence/next-build.json`
- Frozen integrity: allMatch true. `docs/phase4/p43/evidence/frozen-integrity-recompute.json`
- Live desktop and mobile browser journeys covered guest consent, first-message crisis, privacy popover, guest delete, import consent, four memory combinations, Settings, Chapters, Journal, and Moments. Evidence: `docs/phase4/p43/evidence/browser-journeys.json` and `docs/phase4/p43/browser/`
- Account deletion of a disposable synthetic user passed in Playwright (`p37c5b`, desktop and mobile). Cross-user isolation sanity passed in `p41-complete-audit`.

Skipped Playwright tests are the gated P3.3b living-profile cases and one desktop-only Chapters screenshot case.

## 5. Remaining privacy and release limitations

- OpenAI account-specific retention, Zero Data Retention, and training opt-in were not verified. Published API defaults are documented; never-trained / never-retained is not claimed.
- Browser speech recognition is not guaranteed on-device. Vendor retention is unverified.
- Production hosting, encryption-key handling, Chapters media root, and provider DPAs were not re-verified.
- Development memory still pauses relationship learning and last-session generate/inject unless flags are on. Production still differs. No production cutover was performed.
- Guest users have no self-serve server-record deletion UI.
- Backups, logs, analytics, and provider copies are outside application deletion.
- Historical Neon incident, production migrations, hardware compatibility, and human product validation remain separately tracked.
- This review is not legal advice.

## 6. Frozen integrity and environment safety

- Frozen conversational, safety, extractor, compiler, and memory hashes unchanged, including `lib/parle/memorySettingsCopy.js`.
- No Neon or production access. No paid provider calls. No production migrations. No R2 activation. No commits, pushes, merges, or deploys.
- Verification used isolated synthetic infrastructure and stubbed replies.

## 7. Recommended next action

Founder review of the P4.3 privacy notice and claim register. Do not start P4.4 until that review. Keep production memory cutover, provider-account verification, and legal review as separate tracked work.
