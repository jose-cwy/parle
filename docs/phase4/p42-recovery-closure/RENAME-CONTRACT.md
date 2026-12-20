# Authenticated conversation rename contract

Investigated against the previously accepted Phase 3 product contract and the recovered HEAD.

## Finding

Persisted authenticated conversation rows are intentionally **not** renamable.

Evidence:

- Phase 3 `3e30cf3f144da50a4d136daf84ae5883d8caf657` `components/haven/HavenChatV2.js` sets persisted authenticated rows `renamable: false`.
- Recovered HEAD `b651d17c708fad16139dbbf65a480c1fa4008443` keeps the same `renamable: false` mapping.
- Guest conversations and the live unpersisted session remain `renamable: true`.
- P4.2-R browser check recorded `renameVisible: false` on desktop and mobile (`docs/phase4/p42-recovery/evidence/rename-check.json`).
- P4.1 audit test `authed chat history, rename, delete, settings memory` treats rename as optional (`if visible`).

## Classification

This is previously accepted product behaviour, not a lost P4.2 regression. No rename control was restored.
