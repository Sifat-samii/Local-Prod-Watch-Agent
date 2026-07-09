# Database Stabilization Roadmap

This roadmap keeps database hardening incremental and reversible where possible. Each phase should ship as a Prisma migration with validation against Supabase before deployment.

## Phase 1: Safe Constraints And Indexes

Status: applied.

Scope:

- Add duplicate-checked unique indexes.
- Add non-destructive read-path indexes for dashboards, workflow, QC2, overtime, events, and agent records.
- Keep Prisma migrations as the source of truth.

Not in scope:

- Dropping unused indexes.
- Adding foreign keys.
- Changing column types.
- Converting text statuses to enums.
- Converting text JSON to JSONB.

## Phase 2: Foreign Keys And Identity Cleanup

Status: applied.

Scope:

- Add missing Prisma relations for orphan-clean FK candidates.
- Decide `onDelete` behavior table by table.
- Prefer preserving audit/history rows over cascading them unless the table is strictly owned by the parent.
- Review nullable relation columns before adding `SetNull` behavior.

Applied migration:

```text
apps/web/prisma/migrations/20260710010000_phase_2_foreign_keys
```

Deferred within Phase 2:

- `overtime_sessions.scheduledShiftId -> Shift.id` until shift code vs shift ID semantics are normalized.
- `User -> Employee` identity link.
- Assignment tables keyed by employee ID instead of folder/name labels.

Remaining identity risks after Phase 2:

- Order deletion now fails when `overtime_activities` rows still reference the order (`RESTRICT`).
- Integration test teardown must delete overtime and QC2 rows before deleting orders. The shared test cleanup helper now does this for order-scoped tests.
- Designer/QC names on workflow rows remain denormalized text, not employee FKs.

## Phase 2 Follow-Up: Test Cleanup And Shift Normalization

Status: cleanup applied (2026-07-10); normalization planned only.

Cleanup changes:

- Added `apps/web/src/lib/__tests__/test-db-cleanup.ts` with FK-safe `deleteTestOrderById` / `deleteTestMainOrderById`
- Updated `workflow.integration.test.ts`, `qc2-arrange.integration.test.ts`, `qc2-rename.integration.test.ts`
- Fixed `ingest-idempotency.test.ts` to use `orderId: null` under Phase 2 `ProcessedAgentEvent` FK
- Increased Vitest timeout to 60s in `vitest.config.ts`
- Removed silent `.catch(() => {})` on order deletes in integration teardown

Test outcome: integration hang resolved; full web suite passed with **212/212 tests** after Phase 3. Runtime remains high against remote Supabase (~23 minutes for the full web suite).

Scheduled shift normalization plan:

- `overtime_sessions.scheduledShiftId` currently mixes roster shift codes (`A`, `B`, `C`) and `Shift.id` values (`morning`, `evening`, `night`).
- One production orphan row uses `B` instead of `evening`.
- Additive column + backfill + FK — see `docs/DATABASE-OPERATIONS.md` Scheduled Shift Normalization.
- Do not apply inside Phase 3 unless explicitly approved as a separate migration.

## Phase 3: AuditEvent Model

Status: applied.

Scope:

- Add append-only audit/event records for user actions and system transitions.
- Separate durable event history from mutable workflow timestamps.
- Keep existing `FileEvent`, `FileFlag`, `FileRevertLog`, `CorrectionLog`, `Qc2ArrangeRun`, and `Qc2RenameLog` intact until read paths are migrated.
- Define event actor fields carefully without weakening auth checks.

Do not remove existing event tables in this phase.

### Phase 3 Implementation Update

Status: applied.

Applied migration:

```text
apps/web/prisma/migrations/20260710120000_phase_3_audit_event
```

Implemented:

- Added append-only `AuditEvent` records for selected user actions and QC2 transitions.
- Added optional `SetNull` relations to `Order`, `MainOrder`, `WorkflowItem`, `User`, and `Employee.employeeId` so audit history survives parent cleanup/deletion without blocking normal flows.
- Added indexes for time, event type, order/main-order/workflow item, actor, and correlation lookups.
- Added `recordAuditEvent` helper with best-effort default behavior: audit insert failures are logged and do not fail the primary workflow.
- Integrated first audit writes for order registration, Ready to Upload, priority override, QC2 arrange execute, and QC2 rename execute.

Remaining gaps:

- Most watch-agent workflow transitions still write only existing event/log tables.
- Reporting still reads mutable `WorkflowItem` timestamps and existing QC/correction/revert logs.
- Audit metadata is stored as text until the JSONB cleanup phase.
- No audit-reader UI/API has been added yet.

## Database v1.0 Audit And Freeze

Status: completed; freeze recommended with non-critical backlog.

Audit document:

```text
docs/DATABASE-V1-AUDIT.md
```

Verified:

- `DATABASE_URL` and `DIRECT_URL` both connect to Supabase PostgreSQL.
- Prisma migration history is clean with 4 migrations applied.
- Prisma diff is empty; no schema drift found.
- Expected tables, Phase 1 indexes, Phase 1 unique constraints, Phase 2 FKs, and Phase 3 `AuditEvent` indexes/FKs exist.
- Read-only integrity checks returned zero issues except the known `overtime_sessions.scheduledShiftId` normalization gap.
- Web runtime and watch-agent runtime both started and communicated through the web API to Supabase.
- Final validation passed: generate, migrate status, migrate diff, typecheck, lint, build, and full web tests (212/212).

Freeze backlog:

- Normalize `overtime_sessions.scheduledShiftId`, then add its FK.
- Remove or hard-restrict production access to `prisma db push`.
- Rotate away from seeded/default credentials in production.
- Expand `AuditEvent` coverage to watch-agent workflow transitions.
- Refactor reporting away from mutable `WorkflowItem` timestamps where historical accuracy matters.
- Convert JSON text and timestamp strategy only in later reviewed phases.
- Review delete-order transactionality and silent cleanup behavior.

## Phase 4: Enums And Status Cleanup

Status: planned.

Scope:

- Inventory all values used for roles, order statuses, workflow statuses, event types, flag types, folder types, modes, and activity types.
- Add compatibility checks for legacy values.
- Convert to Prisma/Postgres enums only after every existing value is mapped.
- Keep API response shapes stable.

This phase can become breaking if rushed. Use a transition plan and avoid changing public response shapes without explicit approval.

## Phase 5: Reporting Refactor

Status: planned.

Scope:

- Move reporting away from mutable `WorkflowItem` timestamps where historical accuracy matters.
- Use append-only audit/event records for production, QC, correction, overtime, and delivery reports.
- Keep dashboard read paths fast with targeted indexes and summary queries.
- Preserve existing report UI contracts during the migration.

## Phase 6: JSONB And Timestamp Cleanup

Status: planned.

Scope:

- Convert text JSON columns to JSONB after validating every row can parse.
- Review timestamp precision and timezone strategy.
- Add generated or functional indexes only where query patterns justify them.
- Backfill or normalize data in explicit, reviewed migrations.

Do not change JSON or timestamp column types until parse checks and compatibility tests pass.

## Release Gate For Each Phase

Before deploying a phase:

- Stop `pnpm dev` and `pnpm dev:agent`.
- Run duplicate checks before unique constraints.
- Run orphan checks before foreign keys.
- Generate a Prisma migration, do not use `db push`.
- Validate `prisma migrate diff` is empty after deploy.
- Run generate, typecheck, lint, build, and tests.
- Update this roadmap and `docs/POSTGRESQL-MIGRATION-PLAN.md`.
