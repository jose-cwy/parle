# P4.2-R twelve Playwright failures

| Failure | Classification | Resolution |
| --- | --- | --- |
| P4.1 authed settings/delete confirm | Test-harness defect | Cancel locator scoped to the Settings dialog |
| P1.4 mobile authenticated send/retry | Outdated expectation | Uses current composer helper and Send |
| Release-gate guest New Chat cancellation | Mixed: stale placeholder, then genuine guest restore defect | Composer helper updated; guest hydrate now honours explicit New Chat (`selectedId` null) instead of reopening the last thread |
| Release-gate outcome survey | Outdated expectation | Current composer helper |
| Release-gate crisis persistence | Outdated expectation | Current composer; hotlines asserted without requiring onboarding dismissal |
| Release-gate older-message actions | Outdated expectation plus canvas UI | Older assistant actions asserted on current canvas controls |
| Release-gate authenticated streaming | Mixed: stale placeholder, then obsolete bubble selector | Current composer; uniqueness asserted on `.parle-canvas-user__panel` |
| Settings / conversation-history | Covered by P4.1 settings test and P4.2 settings restore | Desktop and mobile restore verified |

Authenticated conversation rename remains intentionally unsupported for persisted account history. See `RENAME-CONTRACT.md`.
