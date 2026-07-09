# PostgreSQL Migration Plan

This plan tracks the Production Tracker transition from a SQLite-shaped Prisma schema to a production-ready Supabase PostgreSQL schema.

## Current Inspection

Inspected sources:

- `apps/web/prisma/schema.prisma`
- Supabase catalog metadata for public columns, indexes, primary keys, unique indexes, and foreign keys
- Supabase performance advisors
- Duplicate checks for proposed unique constraints
- Orphan checks for candidate foreign keys

The database is PostgreSQL-backed, but many domain fields are still plain text. This is intentional for the current phase because enum conversion, JSONB conversion, and timestamp strategy changes are not safe first-step changes.

## Confirmed Existing Constraints

Primary keys exist for all Prisma models. Existing unique identities include:

- `User.username`
- `Employee.employeeId`
- `MainOrder.mainFolderPath`
- `Order.folderPath`
- `Client.nameKey`
- `ClientCategoryTargetTime(clientNameKey, imageCategoryKey)`
- `OrderDiscoveredDesigner(orderId, folderName)`
- `WorkflowItem(orderId, inventoryRelativePath)`
- `WorkflowFolder(orderId, relativePath)`
- `HourlyPerformance(shiftId, designerName, hourStart)`
- `AgentWatch.orderId`
- `ProcessedAgentEvent.eventId`
- `WeeklyShiftAssignment(weekLabel, shiftStartAt, employeeId)`

## Phase 1 Duplicate Checks

The following duplicate checks returned zero duplicate groups before adding unique indexes:

- `Shift.name`
- `OrderAssignedDesigner(orderId, designerName)`
- `OrderAssignedQc(orderId, qcName)`
- `CorrectionLog(workflowItemId, correctionNumber)`
- `overtime_activities(overtimeSessionId, workflowItemId, activityType, isLive)` for non-null workflow items

## Phase 1 Applied Changes

Migration:

```text
apps/web/prisma/migrations/20260709181500_phase_1_db_hardening
```

Added safe unique indexes:

- `Shift.name`
- `OrderAssignedDesigner(orderId, designerName)`
- `OrderAssignedQc(orderId, qcName)`
- `CorrectionLog(workflowItemId, correctionNumber)`
- `overtime_activities(overtimeSessionId, workflowItemId, activityType, isLive)`

Added performance indexes for dashboard, workflow, event, flag, QC2, overtime, and agent read paths:

- `MainOrder(status, registeredAt)`
- `Order(mainOrderId, registeredAt)`
- `Order(shiftId, registeredAt)`
- `Order(status, registeredAt)`
- `Order(isPriority, status)`
- `WorkflowItem(status)`
- `WorkflowItem(status, designerName)`
- `WorkflowItem(status, qcName)`
- `WorkflowItem(inProgressAt)`
- `WorkflowItem(needQcAt)`
- `WorkflowItem(qcInProgressAt)`
- `WorkflowItem(completedAt)`
- `FileInstance(workflowItemId, folderType)`
- `FileEvent(eventType, occurredAt)`
- `FileFlag(orderId, flagType)`
- `FileFlag(flagType, createdAt)`
- `FileRevertLog(workflowItemId, revertType)`
- `FileRevertLog(revertType, occurredAt)`
- `OvertimeSession(workDate, status)`
- `Qc2ArrangeRun(mainOrderId, startedAt)`
- `Qc2RenameLog(mainOrderId, createdAt)`
- `Qc2RenameLog(workflowItemId)`
- `AgentWatch(active)`
- `ProcessedAgentEvent(orderId)`

## Candidate Foreign Keys

Phase 1 deferred these candidates to Phase 2. Phase 2 applied the clean subset below.

## Phase 2 Orphan Checks

All listed candidates were checked before migration. Results:

| Candidate | Violations | Applied |
|-----------|------------|---------|
| `MainOrder.registeredById -> User.id` | 0 | Yes |
| `MainOrder.readyToUploadById -> User.id` | 0 | Yes |
| `Order.registeredById -> User.id` | 0 | Yes |
| `Order.readyToUploadById -> User.id` | 0 | Yes |
| `Order.finalQcArrangedById -> User.id` | 0 | Yes |
| `OrderAssignedDesigner.shiftId -> Shift.id` | 0 | Yes |
| `OrderAssignedQc.shiftId -> Shift.id` | 0 | Yes |
| `FileEvent.shiftId -> Shift.id` | 0 | Yes |
| `HourlyPerformance.shiftId -> Shift.id` | 0 | Yes |
| `AgentWatch.orderId -> Order.id` | 0 | Yes |
| `ProcessedAgentEvent.orderId -> Order.id` | 0 | Yes |
| `overtime_sessions.employeeId -> Employee.employeeId` | 0 | Yes |
| `overtime_sessions.approvedById -> User.id` | 0 | Yes |
| `overtime_sessions.scheduledShiftId -> Shift.id` | 1 | No |
| `overtime_activities.orderId -> Order.id` | 0 | Yes |
| `overtime_activities.mainOrderId -> MainOrder.id` | 0 | Yes |
| `overtime_activities.workflowItemId -> WorkflowItem.id` | 0 | Yes |
| `Qc2ArrangeRun.mainOrderId -> MainOrder.id` | 0 | Yes |
| `Qc2ArrangeRun.triggeredById -> User.id` | 0 | Yes |
| `Qc2RenameLog.mainOrderId -> MainOrder.id` | 0 | Yes |
| `Qc2RenameLog.workflowItemId -> WorkflowItem.id` | 0 | Yes |
| `Qc2RenameLog.triggeredById -> User.id` | 0 | Yes |
| `weekly_shift_assignments.employeeId -> Employee.employeeId` | 0 | Yes |

Skipped orphan example:

- `overtime_sessions.scheduledShiftId = 'B'` stores a roster shift code, not `Shift.id`. Normalization is required before an FK can be added.

## Phase 2 Applied Changes

Migration:

```text
apps/web/prisma/migrations/20260710010000_phase_2_foreign_keys
```

### onDelete Matrix

| Relation | onDelete | Reason |
|----------|----------|--------|
| User actor refs on `MainOrder`, `Order`, `Qc2*`, `OvertimeSession.approvedById` | `SetNull` | Optional actor audit fields; preserve business rows if a login user is removed |
| `weekly_shift_assignments.employeeId -> Employee.employeeId` | `Restrict` | Roster history should block employee deletion |
| `overtime_sessions.employeeId -> Employee.employeeId` | `Restrict` | Payroll sessions should block employee deletion |
| `OrderAssignedDesigner.shiftId`, `OrderAssignedQc.shiftId` | `Restrict` | Assignment rows are operational history; block shift deletion while referenced |
| `FileEvent.shiftId`, `HourlyPerformance.shiftId` | `Restrict` | Event and performance history must survive shift master-data changes |
| `AgentWatch.orderId -> Order.id` | `Cascade` | Watch rows are owned by the order and are already deleted in `delete-order.ts` |
| `ProcessedAgentEvent.orderId -> Order.id` | `SetNull` | Preserve idempotency keys even if the order row is removed |
| `overtime_activities.orderId -> Order.id` | `Restrict` | Payroll attribution must not disappear silently when an order is deleted |
| `overtime_activities.mainOrderId`, `workflowItemId` | `SetNull` | Optional denormalized pointers; preserve activity rows if parent is removed |
| `Qc2ArrangeRun.mainOrderId`, `Qc2RenameLog.mainOrderId`, `workflowItemId` | `SetNull` | QC2 audit logs remain even if linked aggregate rows are removed |

## Phase 2 Deferred Identity Work

Not applied in Phase 2:

- `User -> Employee` link: login users and floor employees are separate concepts today; no shared column exists.
- Assignment tables using `employeeId` instead of folder/name strings: designer and QC assignment labels are folder names, not employee IDs.
- `overtime_sessions.scheduledShiftId -> Shift.id`: mixed semantics (`shiftCode` vs `Shift.id`) require a normalization migration first.

Before Phase 3, decide `onDelete` behavior for any new relations added to audit tables. Historical event tables should usually preserve records with `SetNull` where the column can be nullable; ownership tables can use `Cascade` only when deleting the parent should delete the dependent record.

## Phase 3 Applied Changes

Migration:

```text
apps/web/prisma/migrations/20260710120000_phase_3_audit_event
```

Added `AuditEvent` as a central append-only operational history table. This phase is additive only: existing event/log tables remain in place and reporting read paths are unchanged.

### AuditEvent Columns

- Identity and classification: `id`, `eventType`, `entityType`, `entityId`
- Optional entity links: `orderId`, `mainOrderId`, `workflowItemId`
- Optional actor links: `actorUserId`, `actorEmployeeId`, `actorName`
- Event details: `source`, `previousStatus`, `newStatus`, `fromPath`, `toPath`, `fileName`, `correlationId`, `metadata`
- Timestamps: `occurredAt`, `createdAt`

### AuditEvent onDelete Matrix

| Relation | onDelete | Reason |
|----------|----------|--------|
| `AuditEvent.orderId -> Order.id` | `SetNull` | Preserve audit history without blocking order cleanup/deletion |
| `AuditEvent.mainOrderId -> MainOrder.id` | `SetNull` | Preserve main-order audit rows if aggregate records are removed |
| `AuditEvent.workflowItemId -> WorkflowItem.id` | `SetNull` | Preserve file-level history after workflow item cleanup |
| `AuditEvent.actorUserId -> User.id` | `SetNull` | Preserve history if login users are removed |
| `AuditEvent.actorEmployeeId -> Employee.employeeId` | `SetNull` | Preserve history if employee master data changes |

### AuditEvent Indexes

- `occurredAt`
- `eventType, occurredAt`
- `orderId, occurredAt`
- `mainOrderId, occurredAt`
- `workflowItemId, occurredAt`
- `actorUserId, occurredAt`
- `actorEmployeeId, occurredAt`
- `correlationId`

### First Audited Actions

- `order.registered`
- `order.ready_to_upload_marked`
- `main_order.ready_to_upload_marked`
- `order.priority_updated`
- `qc2.arrange_executed`
- `qc2.rename_executed`

Audit writes are best-effort in application code: failures are logged and do not fail the primary action.

## Deferred Constraint Risks

Do not add these without more analysis:

- `WorkflowItem(orderId, baseName)` because duplicate basenames can exist in different inventory subfolders.
- `FileInstance(workflowItemId, relativePath, folderType)` because repeated physical detection needs a reconciliation-specific review.
- Event-log uniqueness on `FileEvent` because external event idempotency is handled by `ProcessedAgentEvent`, not `FileEvent`.
- Status check constraints while status values remain text and legacy values may still be read.

## Validation Result

After Phase 1 deploy, Prisma reported:

```text
Database schema is up to date!
-- This is an empty migration.
```

After Phase 2 deploy, Prisma reported the same empty diff and migration status remained clean.

After Phase 3 deploy, Prisma reported the same empty diff and migration status remained clean. Validation passed:

- `prisma migrate status`
- `prisma migrate diff`
- `prisma generate`
- `tsc --noEmit`
- `pnpm lint`
- `pnpm build`
- Focused audit/QC2 tests
- Full web test suite: 212 passed

## Integration Test Cleanup (2026-07-10)

Test-only changes (no production workflow or FK changes):

- `apps/web/src/lib/__tests__/test-db-cleanup.ts`
- Integration test teardown updates and `ingest-idempotency.test.ts` FK fix
- `apps/web/vitest.config.ts` timeout 60s

Result: integration suite completes (~20 min remote); unit suite ~15s. One workflow test may flake on Windows file races.
