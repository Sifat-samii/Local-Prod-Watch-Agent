# Database v1.0 Audit And Freeze

Date: 2026-07-10

Recommendation: freeze Database v1.0 with the non-critical backlog below. No destructive changes were required during this audit.

## Scope

This audit verified the Production Tracker database after:

- Supabase PostgreSQL migration
- Prisma migration baseline
- Phase 1 indexes and safe unique constraints
- Phase 2 foreign keys
- Phase 2.5 integration test cleanup
- Phase 3 central `AuditEvent` model

The audit did not enable RLS, switch to Supabase Auth, run `db push`, reset the database, delete data, or apply new migrations.

## Platform And Connections

Database platform:

- Supabase PostgreSQL 17.6
- Prisma datasource provider: `postgresql`
- Runtime connection variable: `DATABASE_URL`
- Migration/direct connection variable: `DIRECT_URL`

Connection verification:

| Check | Result |
|-------|--------|
| `DATABASE_URL` Prisma query | Passed |
| `DIRECT_URL` Prisma query | Passed |
| Prisma database name | `postgres` |
| Prisma schema | `public` |
| Supabase MCP inspection | Tool unavailable in this Codex session |
| Live catalog inspection through Prisma | Passed |
| Web app SQLite dependency | None found |
| Watch-agent SQLite queue | Present and intentional |

Read-only connection sample:

| Table/model | Count |
|-------------|-------|
| `User` | 24 |
| `Order` | 1 |
| `AuditEvent` | 0 |

Runtime smoke:

- `pnpm dev` started Next.js on `http://localhost:3000`.
- `/login` returned HTTP 200.
- `pnpm dev:agent` started with `AGENT_ID=db-v1-freeze-audit`.
- The watch agent posted `/api/events/agent-heartbeat` successfully.
- The watch agent fetched watches through `/api/events/ingest`.
- Supabase contains the heartbeat row for `db-v1-freeze-audit`.

The smoke test created or updated a non-destructive `AgentHeartbeat` row. It was intentionally left in place because this freeze phase forbids deleting production data.

## Migration Status

Prisma migration status:

- 4 migrations found.
- Database schema is up to date.
- Migration history is clean.

Applied migrations:

```text
20260709181000_baseline_existing_supabase
20260709181500_phase_1_db_hardening
20260710010000_phase_2_foreign_keys
20260710120000_phase_3_audit_event
```

Prisma diff result:

```text
-- This is an empty migration.
```

Schema drift status: none found.

Production workflow dependency on `prisma db push`: none found in runtime code. The `db:push` script still exists for legacy/local development and is a change-control risk unless clearly restricted.

## Schema Verification

Expected tables were present in the live schema:

- `_prisma_migrations`
- `User`
- `Employee`
- `Shift`
- `weekly_shift_assignments`
- `shift_roster_config`
- `MainOrder`
- `Order`
- `Client`
- `client_category_target_times`
- `OrderAssignedDesigner`
- `OrderAssignedQc`
- `OrderDiscoveredDesigner`
- `WorkflowItem`
- `FileInstance`
- `WorkflowFolder`
- `FileEvent`
- `FileFlag`
- `FileRevertLog`
- `CorrectionLog`
- `HourlyPerformance`
- `overtime_sessions`
- `overtime_activities`
- `Qc2ArrangeRun`
- `Qc2RenameLog`
- `AgentWatch`
- `ProcessedAgentEvent`
- `AgentHeartbeat`
- `AuditEvent`

Catalog verification results:

| Object group | Result |
|--------------|--------|
| Expected tables | 0 missing |
| Phase 1 indexes | 0 missing |
| Phase 1 unique constraints/indexes | 0 missing |
| Phase 2 foreign keys | 0 missing |
| `AuditEvent` indexes | 0 missing |
| `AuditEvent` foreign keys | 0 missing |

`AuditEvent` foreign keys all use `ON DELETE SET NULL`, preserving audit history without blocking ordinary cleanup paths.

## Data Integrity Checks

All read-only integrity checks returned zero problem rows except the known scheduled-shift normalization issue.

| Check | Result |
|-------|--------|
| Duplicate users | 0 |
| Duplicate employees | 0 |
| Duplicate clients | 0 |
| Duplicate order paths | 0 |
| Duplicate workflow inventory paths per order | 0 |
| Orphan orders | 0 |
| Orphan workflow items | 0 |
| Orphan file events | 0 |
| Orphan correction logs | 0 |
| Orphan revert logs | 0 |
| Orphan QC2 arrange/rename logs | 0 |
| Orphan overtime sessions/activities | 0 |
| Invalid shift references covered by current FKs | 0 |
| Invalid user actor references | 0 |
| Invalid audit actor/entity references | 0 |
| `overtime_sessions.scheduledShiftId` values that are not `Shift.id` | 1 |

Known exception:

- One `overtime_sessions.scheduledShiftId` value stores roster code `B` instead of canonical `Shift.id` `evening`.
- This is already documented as a Phase 2 deferred normalization.
- Do not add the scheduled-shift FK until the approved additive normalization migration is complete.

## DB Usage Audit

Findings:

- Web app Prisma datasource uses PostgreSQL.
- No direct web app dependency on SQLite was found.
- Watch-agent local queue uses `node:sqlite`; this is separate from the web app database and intentional for offline queueing.
- No hardcoded database URLs were found.
- Runtime code does not use `$executeRawUnsafe`.
- Two maintenance scripts use `$executeRawUnsafe` and require manual review before use:
  - `apps/web/scripts/cleanup-missing-target-time-flags.mjs`
  - `apps/web/scripts/backfill-inventory-path.mjs`
- `prisma db push` remains in `apps/web/package.json` and older docs. Production change control must prohibit using it against Supabase.
- Seed/import paths still contain default password logic for seeded users. Production users must not keep seeded/default credentials.
- `apps/web/src/lib/delete-order.ts` is not fully transactional and still contains a silent `mainOrder.delete(...).catch(() => {})`. This is not a freeze blocker, but it should be tightened before expanding delete workflows.

## Workflow Smoke Coverage

The previous full web suite after Phase 3 passed 212/212 tests. It covers the main database-backed flows used for this freeze decision:

- Order registration
- Main order/category creation
- Designer/QC assignment persistence
- Workflow item creation and transitions
- File event creation
- File flag creation
- Correction log creation
- File revert log creation
- Ready to Upload mark flow
- QC2 arrange and rename logging
- AuditEvent helper and selected audited actions
- Dashboard/report read paths

Current runtime smoke additionally verified:

- Next.js can boot against Supabase.
- Watch-agent can boot, communicate with the web API, fetch watches, and write a heartbeat through the web app into Supabase.

Ready to Upload unmark was requested in the audit list, but the current product flow is a mark/finalization path; no production unmark feature was identified in this audit.

## Performance Sanity

The current live database is small. The largest inspected relations are still in the hundreds of rows, not millions:

- `weekly_shift_assignments`: 620 rows
- `ProcessedAgentEvent`: 577 rows
- `client_category_target_times`: 246 rows
- `FileEvent`: 73 rows
- `WorkflowItem`: 30 rows
- `Order`: 1 row

No critical missing index was found after Phase 1 and Phase 3. Many indexes show zero scans because the database is small and several indexes are newly added. That is expected and not a reason to drop indexes before production traffic stabilizes.

Performance risks to monitor after v1.0:

- Remote Supabase integration tests are slow; one full web test run takes about 20-25 minutes.
- Dashboard/report code should be watched for N+1 patterns as order volume grows.
- `ProcessedAgentEvent`, `FileEvent`, `AuditEvent`, and overtime tables will need retention and reporting strategies after real production volume accumulates.

## Critical Issues

No critical blocker was found.

No Prisma migration was created during this final audit.

## Final Validation

Validation commands completed:

| Check | Result |
|-------|--------|
| `prisma generate` | Passed |
| `prisma migrate status` | Passed; database schema is up to date |
| `prisma migrate diff` | Passed; empty migration |
| `tsc --noEmit` | Passed |
| `pnpm lint` | Passed |
| `pnpm build` | Passed |
| `pnpm test` | Passed; 212/212 tests |

Note: an initial standalone typecheck was accidentally run in parallel with `next build`, which caused transient missing `.next/types` files. It passed when rerun after the build completed.

## Non-Critical Risks

- `overtime_sessions.scheduledShiftId` needs normalization before its FK can be added.
- `db:push` remains available as a script and should be restricted or removed from production runbooks.
- Seed/default password paths must be treated as development-only and rotated out of production.
- AuditEvent coverage is intentionally partial; many watch-agent workflow transitions still rely on existing event/log tables.
- Reporting still depends partly on mutable `WorkflowItem` timestamps.
- JSON text fields and timestamp strategy are deferred to later hardening phases.
- Supabase RLS is not enabled by design for this release; the app uses server-side Prisma access and custom auth.

## Freeze Decision

Database v1.0 is ready to freeze if the team accepts the non-critical backlog above.

Freeze rules:

- Prisma migrations are the only source of truth for schema changes.
- Never use `prisma db push` against Supabase production.
- Never use `migrate reset` against Supabase production.
- Run duplicate checks before unique constraints.
- Run orphan checks before foreign keys.
- Take a backup or confirm point-in-time recovery before every production migration window.
- Keep `pnpm dev` and `pnpm dev:agent` stopped while applying migrations.
- Document every migration in `docs/POSTGRESQL-MIGRATION-PLAN.md` and this audit trail.
