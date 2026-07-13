# Database Operations

Production Tracker uses **PostgreSQL through Prisma**. Supported deployments are **local PostgreSQL** (recommended for on-prem production servers) and **hosted Supabase PostgreSQL**. Prisma migrations are the source of truth for database shape changes in both modes.

## Local PostgreSQL (on-prem)

Local PostgreSQL on the same production server as Next.js and the watch-agent is the recommended on-prem setup. It keeps agent ingest and dashboard queries low latency compared with a remote hosted database, and production DB access does not depend on internet connectivity.

Operator-run setup summary:

1. Install PostgreSQL 15+ on the production server.
2. Create the `production_tracker` database and a dedicated runtime app user. Do not use a superuser for normal app runtime.
3. Set `apps/web/.env.local` with both `DATABASE_URL` and `DIRECT_URL` pointing at the same local PostgreSQL connection on port 5432. No PgBouncer is required locally.
4. From the repo root, run:

```bash
pnpm db:migrate:status
pnpm db:migrate:deploy
pnpm db:generate
pnpm db:seed
```

5. Optional migration from hosted Supabase can be done with `pg_dump` and `pg_restore`; follow the official PostgreSQL backup/restore documentation and test the restore before production use.
6. The watch-agent still uses `API_URL` and `AGENT_API_KEY` only. It keeps its own local SQLite queue (`agent-queue.db`) and does not connect to PostgreSQL.

Connection rules for local PostgreSQL:

- Both `DATABASE_URL` and `DIRECT_URL` are required by the Prisma datasource because `directUrl` is defined in `apps/web/prisma/schema.prisma`; set both even when they are identical.
- All `pnpm db:*` scripts load `apps/web/.env.local`.
- Local backup, restore, service monitoring, and disk retention are the operator's responsibility.

## Hosted Supabase PostgreSQL

Supabase remains supported for hosted, staging, development, and remote deployments. The Supabase production rules below apply when using hosted Supabase. Local PostgreSQL uses the same Prisma migrations, but local backup and restore responsibility belongs to the operator.

## Runtime Safety

Stop long-running app processes before migration work:

```bash
pnpm dev
pnpm dev:agent
```

Do not keep either command running while applying migrations. The watch agent can write file events and heartbeats, and the web app can hold Prisma engine files open during `prisma generate`.

## Environment Files

Use `apps/web/.env.local` for PostgreSQL connection strings. Do not commit secrets. `apps/web/.env.example` should keep placeholder values only.

Required variables:

```text
DATABASE_URL
DIRECT_URL
SESSION_SECRET
AGENT_API_KEY
NEXT_PUBLIC_APP_URL
```

Not used (do not add unless adopting Supabase client + RLS):

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
```

For local PostgreSQL, `DATABASE_URL` and `DIRECT_URL` can be the same port 5432 connection string. For hosted Supabase, use the transaction-mode pooler through `DATABASE_URL` and the session-mode pooler through `DIRECT_URL` for migration operations. Both variables must be set in every environment, including Vercel Production.

## Allowed Migration Flow

Use Prisma Migrate only. Do not run `prisma db push` against production.

From the repository root:

```bash
pnpm db:migrate:status
pnpm db:migrate:deploy
pnpm db:generate
```

From `apps/web` (loads `apps/web/.env.local`):

```bash
pnpm db:migrate:status
pnpm db:migrate:deploy
pnpm db:generate
```

Optional diff check:

```bash
cd apps/web
pnpm exec -- dotenv -e .env.local -- prisma migrate diff --from-schema-datasource=prisma/schema.prisma --to-schema-datamodel=prisma/schema.prisma --script
```

Migrations are **not** run automatically during Vercel builds. Apply them manually before or after deploy when schema changes are intentional.

Before adding a unique constraint to live data, run a duplicate-check SQL query first and record the result in the migration notes or related documentation.

Before adding a foreign key to live data, run an orphan-check SQL query first. Only add the FK when invalid references are zero, unless a reviewed backfill migration is planned first.

## Existing Database Baseline

The Supabase database was created before Prisma migration history existed. A baseline migration was generated from the existing live schema and marked as applied:

```text
apps/web/prisma/migrations/20260709181000_baseline_existing_supabase
```

This baseline is migration bookkeeping for Prisma. It was not executed against application tables because the tables already existed.

## Database v1.0 Freeze Status

Final audit document:

```text
docs/DATABASE-V1-AUDIT.md
```

Database v1.0 audit result: freeze recommended with non-critical backlog. The audit verified both Prisma connection paths, migration status, live schema objects, Phase 1 indexes/unique constraints, Phase 2 foreign keys, Phase 3 `AuditEvent` objects, read-only integrity checks, and web/watch-agent runtime connectivity.

Connection snapshot from the audit:

- Supabase PostgreSQL 17.6
- `DATABASE_URL`: runtime Prisma Client connection, verified
- `DIRECT_URL`: Prisma Migrate/direct connection, verified
- Supabase MCP: unavailable in this Codex session, so live catalog checks were run through Prisma
- Watch-agent SQLite queue: separate and intentional; not used by the web app database

Runtime smoke result:

- `pnpm dev` started Next.js and served `/login`.
- `pnpm dev:agent` started the watch agent, fetched active watches, and posted heartbeats through the web API.
- Supabase contains the non-destructive audit heartbeat row `AgentHeartbeat.agentId = 'db-v1-freeze-audit'`.

No migration was created during the v1.0 freeze audit.

## Phase 1 Hardening Migration

The first applied hardening migration is:

```text
apps/web/prisma/migrations/20260709181500_phase_1_db_hardening
```

It adds only indexes and unique indexes. It does not drop tables, delete data, rename columns, convert enums, convert JSON text, or change timestamp types.

## Phase 2 Foreign Key Migration

The second applied hardening migration is:

```text
apps/web/prisma/migrations/20260710010000_phase_2_foreign_keys
```

It adds Prisma relations and PostgreSQL foreign keys only. It does not drop tables, delete data, rename columns, convert enums, convert JSON text, or change timestamp types.

Run orphan checks before each FK. See `docs/POSTGRESQL-MIGRATION-PLAN.md` for the Phase 2 `onDelete` matrix and skipped candidates.

## Phase 3 AuditEvent Migration

The third applied hardening migration is:

```text
apps/web/prisma/migrations/20260710120000_phase_3_audit_event
```

It adds a central append-only `AuditEvent` table with text domain fields, optional entity/actor references, and lookup indexes. It does not remove or replace existing `FileEvent`, `FileFlag`, `FileRevertLog`, `CorrectionLog`, `Qc2ArrangeRun`, or `Qc2RenameLog` tables.

Audit relation rules:

- `orderId`, `mainOrderId`, `workflowItemId`, `actorUserId`, and `actorEmployeeId` are nullable.
- All audit FKs use `ON DELETE SET NULL` so audit rows preserve history and do not block normal cleanup/deletion paths.
- `actorEmployeeId` references `Employee.employeeId`, matching the current employee identity key.
- `metadata` remains text until the JSONB cleanup phase.

Application writes use `recordAuditEvent`. Phase 2 changed audit failure from best-effort to strict: failures are counted, logged, and thrown. Sensitive database-only commands use `executeAuditedCommand` so the primary mutation and required audit commit or roll back together.

Initial audited actions:

- Order registration
- Category/main Ready to Upload
- Priority override
- QC2 arrange execute
- QC2 rename execute

## Admin Phase 2 Append-Only Facts Migration

The additive migration is:

```text
apps/web/prisma/migrations/20260713120000_phase_2_append_only_facts
```

It adds `WorkflowTransitionEvent`, `QualityReviewAttempt`, `IssueOccurrence`, `ReconciliationRun`, `ReconciliationRunItem`, and `HistoricalFactCoverage`; it also adds typed JSON state, request/reason/result, and idempotency fields to `AuditEvent`. It does not drop or rewrite operational columns. All new foreign keys have leading indexes. History cursor indexes follow verified item/order/time access patterns; no partial or speculative workload index was added.

The new internal tables have RLS enabled with no Data API policies. Production Tracker continues to access them only through the server-side Prisma database owner. Append-only triggers block history updates/deletes while allowing only FK `SET NULL` cleanup. Issue occurrences and reconciliation run summaries remain mutable because they have explicit lifecycles.

### Production deployment and backfill

The backfill defaults to dry-run and reports expected source-derived row counts without requiring the Phase 2 tables:

```powershell
pnpm db:phase2-backfill
```

Production procedure:

1. Stop web and watch-agent writers and confirm backup/PITR.
2. Run the dry run and record expected transition, attempt, and legacy-issue counts.
3. Review migration status and obtain explicit production approval.
4. Run `pnpm db:migrate:deploy` and `pnpm db:generate`.
5. Run `pnpm db:phase2-backfill -- --apply --batch-size=250`.
6. Run the apply command a second time; all inserted counts must be zero.
7. Run `pnpm db:audit`, tests, lint, and build before restarting writers.

The backfill reconstructs only milestone transitions supported by persisted timestamps, correction-log rejections, completed QC1 outcomes, explicit QC2 completions, and legacy flags. Every reconstructed row is marked inferred or legacy/unknown. It does not claim historical first-pass completeness.

### Rollback and forward-fix

This additive history migration has no destructive down migration. If dual-writing causes an application regression, deploy a code rollback that stops Phase 2 writes; leave the new tables unused and preserve collected facts. Schema or trigger defects require a reviewed forward-fix migration. The idempotent backfill can resume safely after correction. Do not delete or rewrite append-only production facts to simulate rollback.

## Integration Test Teardown

Integration tests that create database orders must use the FK-aware cleanup helper in `apps/web/src/lib/__tests__/test-db-cleanup.ts`.

The helper deletes order-scoped rows before parent rows, including:

- `overtimeActivity` (required before `order` because of Phase 2 `RESTRICT`)
- `auditEvent`
- `qc2RenameLog`, `qc2ArrangeRun`, `hourlyPerformance`, `processedAgentEvent`
- `correctionLog`, `fileRevertLog`, `fileInstance`, `fileEvent`, `fileFlag`
- `workflowItem`, `workflowFolder`
- `orderAssignedDesigner`, `orderAssignedQc`, `orderDiscoveredDesigner`
- `agentWatch`, then `order` (and empty `mainOrder` when it was the last category)

Order deletes throw on failure instead of using silent `.catch(() => {})`, so FK violations surface during teardown.

Do not weaken production FK constraints to make tests pass.

### Test results (2026-07-10)

After cleanup fixes:

- Full web suite after Phase 3: **212/212 passed** in ~23 minutes.
- Full web suite during Database v1.0 freeze audit: **212/212 passed** in ~21 minutes.
- Workflow integration: **41/41 passed**; the workflow file alone took ~18 minutes when run inside the full suite.
- QC2 integration: **14/14 passed** across arrange and rename suites.

Remote Supabase latency is still a runtime factor. A single integration case can take 10–40 seconds.

### Recommended test commands

Unit/API gate:

```bash
pnpm exec -- dotenv -e .env.local -- vitest run \
  src/lib/__tests__/core.test.ts \
  src/lib/__tests__/qc2-paths.test.ts \
  src/lib/__tests__/security.test.ts \
  src/lib/__tests__/shift-dashboard-orders.test.ts \
  src/lib/__tests__/shift-employee-pace.test.ts \
  src/lib/__tests__/shift-employee-rows.test.ts \
  src/lib/__tests__/workflow-transitions.test.ts \
  src/lib/__tests__/qc2-delivery.test.ts \
  src/lib/__tests__/qc2-rename.test.ts \
  src/app/api/events/ingest/__tests__/ingest-idempotency.test.ts \
  src/app/api/events/agent-heartbeat/__tests__/heartbeat.test.ts
```

Integration gate (~20 minutes):

```bash
pnpm exec -- dotenv -e .env.local -- vitest run \
  src/lib/__tests__/workflow.integration.test.ts \
  src/lib/__tests__/qc2-arrange.integration.test.ts \
  src/lib/__tests__/qc2-rename.integration.test.ts
```

## Scheduled Shift Normalization

`overtime_sessions.scheduledShiftId` now stores canonical `Shift.id` values and has an indexed
foreign key to `Shift.id` with `ON DELETE SET NULL`.

- Roster codes `A`, `B`, and `C` map to `morning`, `evening`, and `night`.
- New roster-backed and fallback overtime sessions both store canonical `Shift.id` values.
- Reports retain read compatibility with legacy codes during staged deployments.

Normalization implemented by migration `20260711100000_overtime_shift_relation`:

| Shift.id | Shift.name | Roster code |
|----------|------------|-------------|
| `morning` | Morning | A |
| `evening` | Evening | B |
| `night` | Night | C |

The migration backfilled `A` to `morning`, `B` to `evening`, and `C` to `night`, then
added the relation. `resolveScheduledEndForEmployee` now writes canonical IDs. The admin
report keeps compatibility with legacy codes during staged deployments.

Legacy `A`/`B`/`C` values were normalized during migration, and runtime writes now use canonical IDs.
Run `pnpm db:audit` after deployment to verify all foreign keys remain validated and indexed.

## Validation Checklist

For database hardening changes, run:

```bash
pnpm db:migrate:status
pnpm db:migrate:deploy
pnpm db:generate
pnpm exec tsc --noEmit
pnpm lint
pnpm build
pnpm test
```

For remote Supabase integration work, use the split unit/integration commands in the Integration Test Teardown section above.

The diff command should print an empty migration after deployment.

## Production Change Control

Database v1.0 is frozen after the final audit unless a reviewed migration is approved.

Rules:

- Prisma migrations are the source of truth.
- Do not use `prisma db push` against Supabase production.
- Do not run `prisma migrate reset` against Supabase production.
- Do not manually edit Supabase schema outside a reviewed Prisma migration.
- Do not drop tables, truncate tables, delete production data, rename columns, or change column types without explicit approval.
- Do not enable RLS or Supabase Auth as part of Database v1.0 maintenance.
- Keep `pnpm dev` and `pnpm dev:agent` stopped during migration work.
- Run duplicate checks before unique constraints.
- Run orphan checks before foreign keys.
- Confirm backups or point-in-time recovery before production migration windows.
- Update `docs/POSTGRESQL-MIGRATION-PLAN.md`, `docs/DATABASE-STABILIZATION-ROADMAP.md`, and `docs/DATABASE-V1-AUDIT.md` when the database contract changes.

## Backup And Restore Expectations

Before a production migration:

1. Confirm Supabase automated backup or point-in-time recovery coverage.
2. Record `prisma migrate status`.
3. Run `prisma migrate diff` and confirm the expected migration shape.
4. Export a manual backup for any migration that includes a backfill, constraint, or type change.
5. Test non-trivial migrations on staging or a restored copy first.

Restore practice:

- Prefer Supabase point-in-time recovery when available.
- Restore into staging first for validation whenever the incident allows it.
- Do not run destructive rollback SQL directly on production without review.

## Prohibited Operations

Do not run these against Supabase production unless explicitly approved for a destructive maintenance window:

```bash
prisma migrate reset
prisma db push
DROP TABLE
TRUNCATE
DELETE without a reviewed WHERE clause
ALTER TABLE ... DROP COLUMN
ALTER TABLE ... RENAME COLUMN
```
