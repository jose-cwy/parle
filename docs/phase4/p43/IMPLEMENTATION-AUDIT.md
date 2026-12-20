# P4.3 implementation audit

Date: 2026-12-20
Isolated origin: `http://127.0.0.1:3220`

## What was inspected

Landing, metadata, Terms, guest consent, chat privacy disclosures, Voice, memory/personalisation Settings, Moments, Chapters, Historical Journal, conversation deletion, account deletion, guest import, encryption helpers, guest training store, OpenAI client, speech recognition, Resend, Google sign-in, and Vercel Analytics.

## Collection and storage

- Guest local history: IndexedDB `parle-guest`, not application-encrypted.
- Guest send: server processing, AI provider, optional encrypted `anonymous_messages` after email/phone scrub.
- Guest usage: hashed IP in `usage_tracking`.
- Signed-in chats: `conversation_messages.text_enc` plus `training_content_enc`.
- Memory: encrypted last-session summary and living profile.
- Signed-in Moments: encrypted.
- Guest Moments: browser `localStorage`, unencrypted by the application.
- Chapters: encrypted files; not sent to conversational AI.
- Historical Journal: encrypted `diary.content`; writes retired.
- Account: email plaintext, password hash, settings.

## External processing

- OpenAI Chat Completions for replies and, when enabled, memory extraction.
- Browser speech recognition for current Voice input.
- Optional server transcription path exists and is disabled by default.
- Resend for account email when configured.
- Google for optional sign-in.
- Vercel Analytics on the site.

## Development versus production

This review used isolated synthetic local infrastructure and stubbed replies. That is not evidence of current production retention, encryption-key handling, Chapters media root, or provider account settings.

Accepted development memory configuration pauses relationship learning and last-session note generate/inject unless flags are enabled. Production configuration still enables those paths. No production cutover was performed.

## Deletion

- Guest clear: local only.
- Guest conversation delete: removes the browser copy; server guest records and provider copies remain.
- Signed-in conversation delete: hide from list; encrypted rows remain until account deletion.
- Moments / Chapters / Journal page delete: remove the active library item. Journal confirmations no longer say the action cannot be undone.
- Account delete: cascade signed-in application records; residual external copies may remain.

## Runtime schema

Guest training schema mutation on ordinary requests was removed. Schema remains repository-managed. No Neon or production migration was run.
