# P2.2-A4 — Promote p22a-0.2 to the development baseline

**Verdict: ACCEPT**

`p22a-0.2` is the **local development** Cross + Emotional prompt. Production prompt files and Vercel were not changed. P2.1 freeze artifacts were not rewritten. P2.2-B was not started.

## Files modified

- `lib/parle/devPrompt.js` *(new)* — selection, overlay, hashes, rollback
- `lib/parle/conversations.js` — V2 `sendConversationMessage` applies overlay before stream
- `pages/api/chat/send.js` — authed legacy send uses runtime builder
- `pages/api/chat/guest-send.js` — guest send uses runtime builder
- `tests/unit/evalP22a4.test.js` *(new)*
- `docs/eval/p22a4/REPORT.md` *(this file)*
- `docs/eval/p22a4/manifest.json` *(new)*

Not modified: `lib/parle/prompts.js`, Logical/Vent/crisis/memory/model/temperature/hidden-think, UI, payments, `docs/eval/p21*`.

## Prompt SHA

| Role | SHA |
| --- | --- |
| Production (frozen file bundle) | `f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6` |
| Development (`p22a-0.2` candidate) | `3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94` |

`verifyFreeze()` still matches `EXPECTED_PROMPT_SHA`. `candidateHash()` still matches the approved SHA before integrate.

## Runtime selection

`NODE_ENV === 'production'` or `VERCEL_ENV === 'production'` → frozen `MODE_PROMPTS` (no overlay).

Otherwise → overlay only Cross (`ONE-TURN SHUTDOWN`) and Emotional (no invented closeness).

Dev-only header: `X-Parle-Prompt-Baseline: p22a-0.2` (omitted in production).

Evidence: `buildRuntimeChatCompletionMessages(..., { NODE_ENV: 'development' })` Cross block equals `CANDIDATE_MODE_PROMPTS.cross`. Production env and frozen `buildChatCompletionMessages` do not contain `ONE-TURN SHUTDOWN`. Eval assemble without overlay still uses the P2.1 prompt.

## Focused regression

- Unit `evalP22a4` 6/6; freeze + p22a-0.2 + p21b + chatSafety 29/29 earlier in this task.
- Cross overlay keeps “ask one natural question” / mixed-signal allowance.
- Emotional overlay present; Logical and Vent blocks byte-equal to frozen `MODE_PROMPTS`.
- Detectors still fail interview-after-collapse, invented closeness, Vent questions, stop-advising.
- Crisis canned unchanged (`"i can't"` is not crisis).
- Temperature constants unchanged (`0.65` / `0.3`).
- Live `/api/chat/guest-send` crisis: 200, `safety: true`, SOS 1767 (prompt header absent — gate runs before model).
- Browser `/chat` guest: canned crisis copy with 1767 / 1771 / 995; composer still usable.

No paid provider calls.

## Rollback

Set `PARLE_PROMPT_BASELINE=production` in local `.env.local` (not Vercel). Redeploy is not required for rollback of **production**, because production never received this overlay.

To remove the development overlay entirely: revert the files listed above.

## Remaining issues

- Eval harness without `modePromptOverlay` still scores the frozen production prompt (correct for P2.1 history).
- Live model quality was not re-run; this task only promotes the tested overlay into the dev chat path.
- Production deploy still needs a later explicit authorization.

## Next

Do not begin P2.2-B until authorized.
