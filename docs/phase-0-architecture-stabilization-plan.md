# Phase 0 Architecture Stabilization Plan

Last updated: 2026-07-07. Several Phase 0 security items are partially addressed in code (session `exp` validation in middleware, same-origin guard for unsafe API methods); SSE protection and transactional workflow writes remain open.

## Goal

Stabilize the existing Production Tracker MVP before adding new features. Phase 0 should reduce architectural and security risk without changing workflow behavior, statuses, or user-facing production rules.

## Current Confirmed State

- `apps/web/prisma/schema.prisma` uses SQLite through `DATABASE_URL` and has no `prisma/migrations` directory.
- Workflow statuses, roles, folder types, event types, and flag types are persisted as strings.
- `apps/web/src/lib/state-engine.ts` owns most workflow transitions and performs direct Prisma writes.
- `apps/web/src/lib/order-reconcile.ts` scans disk and mutates workflow state directly.
- No `$transaction` usage is currently present in application code.
- `apps/web/src/lib/auth.ts` signs the session payload, but the signed payload currently contains only user fields and no internal expiry.
- `apps/web/src/middleware.ts` currently treats `/api/sse` as public.
- `apps/web/src/app/api/sse/route.ts` does not call `getSession` or `requireSession`.
- `apps/web/src/app/api/auth/login/route.ts` has no rate limiting.
- Mutation API routes parse request bodies directly and do not share origin/CSRF checks.
- `apps/web/src/app/api/events/ingest/route.ts` is authenticated with `x-agent-key` and should remain usable by the watch agent without browser CSRF requirements.
- `apps/watch-agent/src/index.ts` posts events directly and logs failed posts; it does not persist an offline queue.
- Current tests cover core workflow modules and integration transitions, but there are no dedicated watch-agent tests or auth/security tests.

## Primary Risks

| Risk | Current impact | Long-term impact | Phase 0 response |
|---|---|---|---|
| No migration baseline | Schema changes rely on `db push` | Drift and unsafe production upgrades | Document baseline procedure before applying |
| Multi-write workflow transitions without transactions | Partial failure can leave item/log/flag inconsistency | Audit and reporting confidence degrades | Design transactional boundary; defer large refactor |
| Public SSE endpoint | Activity stream is reachable without session | Information leakage in deployed network | Protect immediately |
| Session payload lacks internal expiry | Cookie expiry is client/browser-bound | Stolen or replayed signed cookie has weaker server-side validation | Add signed `exp` validation |
| No login rate limiting | Credential guessing has no app-level throttle | Account brute force risk | Add in-memory MVP limiter |
| No CSRF/origin guard for mutations | Cross-origin POSTs rely mainly on SameSite behavior | Broader attack surface as deployment grows | Add shared helper and apply in middleware |
| Watch agent has no durable queue | Network/API outage can lose event intent | Operational gaps during outages | Design queue; defer implementation |
| SQLite-only architecture | Good for MVP | Write concurrency and reporting limits | Prepare PostgreSQL strategy; defer migration |

## Recommended Implementation Order

1. **Security quick wins**
   - Protect `/api/sse` with authenticated session.
   - Add `exp` inside signed session payload and reject missing/expired sessions.
   - Add basic login rate limiting.
   - Add same-origin/CSRF helper for unsafe browser mutation routes.

2. **Migration baseline planning**
   - Do not run Prisma migration commands until the team confirms whether the current `dev.db` is disposable or represents shared state.
   - Establish a baseline migration from the current schema in a clean database.
   - Mark the baseline as applied for existing databases only after backup.

3. **Focused reliability hardening**
   - Identify workflow transition clusters that must be atomic.
   - Add small transaction boundaries around one transition at a time, starting with transitions that update `WorkflowItem`, `FileInstance`, `FileEvent`, and logs together.

4. **Watch-agent reliability**
   - Add tests for path parsing and event pairing first.
   - Design durable queue format and ack protocol.
   - Implement queue after tests and protocol are settled.

5. **PostgreSQL preparation**
   - Keep Prisma schema provider unchanged in Phase 0 unless a dedicated migration branch is created.
   - Add environment and migration documentation first.

6. **Logging/error handling**
   - Add a small structured logger helper after security changes.
   - Avoid changing workflow behavior while improving logs.

## Files Expected to Change in Safe P0 Work

- `docs/phase-0-architecture-stabilization-plan.md`
- `apps/web/src/lib/auth.ts`
- `apps/web/src/middleware.ts`
- `apps/web/src/app/api/sse/route.ts`
- `apps/web/src/app/api/auth/login/route.ts`
- New security helper under `apps/web/src/lib/`
- New focused tests under `apps/web/src/lib/__tests__/`

Files intentionally not changed in this first safe pass:

- `apps/web/src/lib/state-engine.ts`
- `apps/web/src/lib/order-reconcile.ts`
- `apps/watch-agent/src/index.ts`
- `apps/watch-agent/src/paths.ts`
- `apps/web/prisma/schema.prisma`

## Database Migration Impact

No schema behavior should change in the safe P0 security pass.

Recommended baseline procedure:

1. Back up `apps/web/prisma/dev.db` and any production-like SQLite database.
2. Create a clean database from the current `schema.prisma`.
3. Generate an initial migration from the current schema without modifying models.
4. Verify the generated SQL only creates the existing schema.
5. For existing databases, use `prisma migrate resolve --applied <baseline_name>` after backup and validation.
6. For new environments, use `prisma migrate deploy`.

Do not run this baseline automatically in a shared environment until backup ownership and migration naming are confirmed.

Exact command sequence for the eventual baseline:

```powershell
cd "E:\Cursor projects\Production_Tracker\apps\web"
Copy-Item -LiteralPath "prisma\dev.db" -Destination "prisma\dev.db.phase0-backup"
New-Item -ItemType Directory -Force -Path "prisma\migrations\00000000000000_baseline"
pnpm exec prisma migrate diff --from-empty --to-schema-datamodel prisma\schema.prisma --script |
  Out-File -Encoding utf8 "prisma\migrations\00000000000000_baseline\migration.sql"
pnpm exec prisma migrate resolve --applied 00000000000000_baseline
pnpm exec prisma migrate status
```

For a fresh environment after the baseline is committed:

```powershell
cd "E:\Cursor projects\Production_Tracker\apps\web"
pnpm exec prisma migrate deploy
pnpm db:seed
```

## Security Impact

Expected improvements:

- SSE becomes session-protected.
- Signed sessions become self-expiring.
- Login attempts receive a basic per-client/per-username throttle.
- Unsafe browser mutations reject cross-origin requests.

Expected compatibility impact:

- Existing session cookies without `exp` will be rejected and users will need to sign in again.
- Non-browser scripts calling cookie-authenticated mutation APIs may need same-origin `Origin` or `Referer` headers.
- The watch agent ingest route remains exempt from browser CSRF checks and continues to use `x-agent-key`.

## Testing Strategy

Immediate tests:

- Unit tests for session encode/decode expiry behavior through exported test-safe helpers.
- Unit tests for origin/CSRF helper.
- Unit tests for login rate limiter state transitions.
- Existing workflow integration tests must remain passing.

Later tests:

- API route tests for login success, lockout, and reset.
- SSE unauthorized/authorized tests.
- Watch-agent tests for path parsing, move pairing, failed post behavior, and reconciliation emission.

Validation commands:

```bash
pnpm lint
pnpm test
pnpm build
```

## Rollback Strategy

- Revert only the security helper/session/rate-limit changes if login or realtime access fails.
- Since no schema changes are part of the safe pass, rollback does not require DB restore.
- If users are unexpectedly logged out, the immediate mitigation is to sign in again.
- If same-origin checks block an approved integration, add a narrowly scoped exemption instead of disabling the helper globally.
- Migration baseline rollback requires restoring the backed-up database and removing the generated migration only if it has not been applied to shared environments.

## Acceptance Criteria

Safe P0 security pass is complete when:

- `/api/sse` is not listed as public in middleware and rejects unauthenticated access.
- `GET /api/sse` also validates session inside the route before opening the stream.
- Signed session payloads include an expiry timestamp and expired/missing-exp sessions are rejected.
- Login has a basic rate limiter that blocks repeated failures and resets on success.
- Unsafe cookie-authenticated mutation requests are protected by a same-origin check.
- Agent ingest remains authenticated by `x-agent-key` and is not subject to browser CSRF checks.
- No workflow business logic or statuses are changed.
- `pnpm lint`, `pnpm test`, and `pnpm build` pass.

## Deferred Phase 0 Items

- Durable watch-agent queue implementation.
- PostgreSQL migration.
- Prisma enum conversion.
- Large workflow-engine refactor.
- Large transaction refactor.
- Major API restructuring.
