# P4.6 operational-readiness register

Carry-forward from P4.1–P4.4. These items are release blockers or required operational decisions. P4.4 does not implement the policy or production changes listed here.

## Existing blockers preserved

- P41-011 Reflect API still able to call the provider until gated.
- P41-012 Gamification GET leftover.
- P41-013 Legacy `/api/memory` GET still lives.
- P41-015 Previous Neon incident: SELECT happened; identity unverified; writes not ruled out. Founder investigation required. Do not reproduce.
- P41-016 Production overlay/extract/summary cutover undecided.
- Production hosting, production database contents, and production environment review were not accessed in Phase 4 isolated work.
- Browser speech-vendor retention unverified.
- Backups, logs, analytics, and provider copies remain outside application deletion.
- This register is not legal approval.

## Added at P4.4

1. **Undefined guest server-record retention period.** `anonymous_sessions` and `anonymous_messages` have no expiry, TTL, or cleanup job.
2. **Guest records marked training-eligible by default.** Ordinary guest-send writes `training_eligible=true`.
3. **Decision on whether these guest server records need to be collected at all.** Admin metrics and any future training use must be justified before release.
4. **Explicit data-use and retention policy before release.** The privacy notice currently states that no automatic expiry is defined; a release policy must replace that gap.
5. **Provider-account retention and training-setting verification.** OpenAI account retention, Zero Data Retention, and training opt-in were not verified.
6. **Previous Neon incident and production environment review.** Separate authorised investigation of the earlier Neon access and of production configuration, contents, and cutover.

## P4.4 notes for later operations

- Isolated production-mode measurement required `DATABASE_SSL=false` against local synthetic Postgres. Production Neon must keep SSL.
- Production `NODE_ENV` disables V2 test stubs. Reliability of live provider latency remains an external measurement.
- No R2, paid provider calls, production migrations, or production deploys were performed in P4.4.
