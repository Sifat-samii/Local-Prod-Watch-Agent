# Architecture

## High-Level Data Flow

```mermaid
flowchart LR
  Explorer[Windows Explorer]
  Agent[watch-agent: chokidar]
  API["POST /api/events/ingest"]
  Router[event-router.ts]
  Engine[state-engine.ts]
  Reconcile[order-reconcile.ts]
  DB[(PostgreSQL: local or Supabase / Prisma)]
  SSE[SSE /api/sse]
  UI[Next.js dashboards]

  Explorer --> Agent
  Agent --> API
  API --> Router
  Router --> Engine
  Router --> Reconcile
  Engine --> DB
  Reconcile --> DB
  DB --> UI
  Engine --> SSE
  Reconcile --> SSE
  SSE --> UI
```

## Components

| Component | Location | Responsibility |
|-----------|----------|----------------|
| Web app | `apps/web` | Next.js pages, API routes, auth, state engine, Prisma |
| Watch agent | `apps/watch-agent` | Polls active `AgentWatch` records, watches folders, posts events |
| Shared types | `packages/shared-types` | Workflow status, order status, folder type, event payload types |

## Current Pages

| Page | Route | Purpose |
|------|-------|---------|
| Shift Dashboard | `/shift-incharge/shift-dashboard`, `/admin/shift-dashboard` | Shift KPIs (file status / orders / employees), roster drawer, order filters including **From last shift**, employee pace view; default post-login page for shift_incharge |
| Live Workflow | `/shift-incharge/production`, `/admin/workflow` | File-level live workflow table, filters, flags, logs |
| Orders | `/shift-incharge/orders`, `/admin/orders` | Main-order registration, nested Registered Orders panels, category assignment management |
| QC2 Final Delivery | `/shift-incharge/qc2`, `/admin/qc2` | Per-category Preview/Arrange into `_Final Done`, delivery folder tree with inline rename, pending-arrange badge, last-run info |
| Time Tracking | `/shift-incharge/time-tracking`, `/admin/time-tracking` | Three-tab variance report (Order files, Production timing, QC timing); admin view adds client rollup |
| Clients | `/shift-incharge/clients`, `/admin/clients` | Client registry, category timings, linked orders |
| Performance Report | `/shift-incharge/performance`, `/admin/performance` | Employee table: assignments, completions, elapsed working time, gap vs target |
| Admin Overview | `/admin/overview` | Executive KPIs, charts, attention queue; default post-login page for admin |
| Admin Issues | `/admin/issues` | Shift issues, reverts, correction activity, and review queue |
| Admin Employees | `/admin/employees`, `/admin/employees/[employeeId]` | Employee performance list and detail |
| Admin Roster | `/admin/roster` | Weekly roster import and comparison |
| Admin Overtime | `/admin/overtime` | Overtime session management, approval, and export |

Legacy redirects: `/shift-incharge/shift` → `/shift-incharge/shift-dashboard`; `/admin/shifts` → `/admin/performance`.

## Dashboard Shells and Navigation

`apps/web/src/components/dashboard-shell.tsx` remains a server component and selects a role-specific composition. Shift Incharge continues to use the existing flat `DashboardNav` and unchanged route list. Admin uses `AdminDashboardShell` with a grouped desktop sidebar, compact rail, and accessible mobile drawer; the interactive navigation is isolated in `AdminNavigation` and does not fetch page data.

`apps/web/src/lib/navigation.ts` is the typed source of truth for current Admin groups, routes, aliases, active-match rules, permission vocabulary, and visibility. Permission keys are architectural metadata in Phase 0; existing middleware, layouts, handlers, and server checks remain the authorization boundary. Future routes are not included until their pages and contracts exist.

## Analytics Foundation (Phase 1A)

Admin Overview and Performance Report use this dependency direction:

```text
API route
  -> AnalyticsRequestContext (session + filters + shifts + window + timezone)
  -> AnalyticsRepository (Prisma only)
  -> performance/admin service (business composition)
  -> pure statistics and metric contracts
  -> versioned DTO metadata
  -> existing UI adapter fields
```

| Layer | Current modules | Responsibility |
|-------|-----------------|----------------|
| Request context | `analytics/request-context.ts` | Resolve authenticated user, normalized filters, shift list, current shift, half-open work window, live/historical state, and `Asia/Dhaka` metadata once per request |
| Repository | `analytics/repositories/analytics-repository.ts` | Own Prisma projections for Overview/Performance summary data and operational attention snapshots |
| Services | `performance-report.ts`, `admin-analytics.ts` | Compose business reporting without direct Prisma access; preserve legacy response fields |
| Pure metrics | `analytics/statistics.ts`, `analytics/contracts.ts` | Percentiles, distributions, target achievement, earned standards, elapsed efficiency, definitions, and availability |
| DTO | `analytics/dto.ts` | Additive contract version, generated time, freshness, applied window, timezone, and warnings |
| API | `/api/admin/overview`, `/api/performance/report` | Authorization, context creation, service invocation, backward-compatible serialization |

`/api/performance/report` defaults to the existing detailed DTO. `view=summary` returns identical aggregate/employee fields with empty employee `files` arrays and `detailsIncluded: false`, establishing a summary/detail boundary without breaking current Admin or Shift Incharge clients. Overview reuses one loaded performance dataset and never serializes file detail.

Legacy analytics modules (`shift-dashboard.ts`, `issues-analytics.ts`, `client-analytics.ts`, `time-tracking-report.ts`, roster/overtime/employee detail) still contain direct Prisma access and should migrate incrementally behind repositories in Phase 1B. UI components do not import Prisma models or the Prisma client.

### Reporting GET write audit

- Admin Overview, Performance, Issues, Roster, Overtime reports, employee analytics/detail, client analytics, and the refactored time-tracking reads do not intentionally write.
- Time tracking previously backfilled missing QC duration during GET. Phase 1A now derives missing duration from existing timestamps in memory and leaves persistence to explicit maintenance/write paths.
- Shift Dashboard still starts the throttled `refreshLiveOvertimeMarkers` monitor from its read service. That helper can create/update live overtime markers. Moving it requires a scheduled/command boundary and was deferred because removing it in Phase 1A would change Shift Incharge behavior.
- `/api/analytics/shift` still owns Prisma queries directly but is read-only. It is a legacy repository-boundary migration, not a write defect.

## Admin Command Center (Phase 1B)

`/admin/overview` is the management Command Center and consumes one Phase 1A Overview summary request. The UI performs no Prisma access and no page-local business calculations; `admin-analytics.ts` exposes an additive `commandCenter` presentation DTO derived from the already-loaded performance dataset.

```text
AdminOverviewContent
├── Executive snapshot (AdminKpiCard)
├── Live workflow distribution (AdminWorkflowOverview)
├── Production performance (ThroughputLineChart + AdminMetricCard)
├── Attention center (AdminAttentionCenter)
├── Workforce snapshot (AdminMetricCard)
└── Delivery status (AdminMetricCard)
```

Reusable composition lives in `components/admin/admin-command-*`, `admin-metric-card.tsx`, `admin-workflow-overview.tsx`, and `admin-attention-center.tsx`. KPI cards now support freshness, loading, empty/unavailable states, definitions, and explicit actions without making nested interactive elements invalid.

Workflow drill-downs use `/admin/workflow?status=...`; the shared Workflow page reads a validated initial status from the URL but retains identical default behavior for Admin and Shift Incharge. Other actions target existing Orders, Issues, QC2, Staff, Roster, Overtime, and Performance routes.

Work date and shift are the only canonical Overview filters in Phase 1A and remain the global Command Center filters. Client, priority, order, and category scoping is not presented as a working dashboard filter because implementing it would require a reviewed analytics repository/contract change. Those dimensions remain available in existing investigation pages.

## Active State Flow

```text
not_started -> in_progress -> need_qc -> qc_in_progress -> completed
                                      \-> need_correction -> in_progress
```

Final QC arrangement is additive: `hasFinalQc: true` is set when a completed file is detected in `_Final Done/<main order>/Tiff/<category>`, and the UI shows **QC Completed + Final QC**. The later manual **Complete QC2** action records `finalQcCompletedAt` and changes eligible item/category status to `final_qc_completed`.

Designer folder entry writes `in_progress`. `in_qc` is a legacy concept only; active QC status uses `qc_in_progress`.

## Core Modules

| Module | Responsibility |
|--------|----------------|
| `order-progress.ts` | QC progress, display status labels, main-order aggregation |
| `main-order.ts` | Main order create/link, status recalc, enrichment, Ready to Upload gate |
| `state-engine.ts` | Owns workflow transitions, flags, audit events, durations |
| `event-router.ts` | Routes agent events and chooses realtime refresh tier |
| `order-reconcile.ts` | Scans disk and aligns DB state with authoritative file locations; path-aware `hasFinalQc` from `_Final Done` |
| `qc2-delivery.ts` | Pure QC2 helpers: delivery path resolution, `_QC_Done`↔item matching, arrange preflight |
| `qc2-arrange.ts` | Moves `_QC_Done` files into `_Final Done` (idempotent, cross-volume safe), logs `Qc2ArrangeRun` |
| `qc2-complete.ts` | Completes QC2 for a fully arranged category and records `final_qc_completed` timestamps |
| `qc2-rename.ts` | Validates and renames delivered files in place, logs `Qc2RenameLog`, preserves `baseName` |
| `qc2-summary.ts` | Builds QC2 panel summaries for all main orders or a single main order |
| `workflow-reset.ts` | Resets items and recalculates order status (`final_qc` for fully-arranged categories) |
| `folder-utils.ts` | Parses designer/QC/system folders, basenames, extensions |
| `designer-folders.ts` | Creates system, designer, and QC folders |
| `client-target-times.ts` | Parses/seeds/matches client-category target editing times |
| `time-tracking.ts` | Batch production/QC1 averages, QC2 allocation, client target variance |
| `time-tracking-report.ts` | Loads orders and builds time-tracking reports from workflow timestamps |
| `employee-directory.ts` | Employee assignment eligibility and formatting |
| `weekly-shift-assignments.ts` | Looks up current/upcoming DB-backed weekly shift labels for employee selectors |
| `weekly-shift-roster.ts` | Static fallback helper for weekly shift labels in employee selectors |
| `performance.ts` | Live pace and shift-window helpers |
| `analytics.ts` | Shift and employee analytics queries |
| `realtime.ts` | SSE publish helper |

## Database Notes

Important tables:

| Table | Purpose |
|-------|---------|
| `MainOrder` | Registered main client folder, client name, final-done root, aggregated status, Ready to Upload approval |
| `Employee` | Real employee name, ID, designation |
| `User` | Login users; seeded from managers/incharges plus compatibility accounts |
| `Order` | Registered category order linked to a `MainOrder`, selected client/category, average time, total count, per-category final-done path |
| `Client` | Client registry (name, code, contact, status) |
| `ClientCategoryTargetTime` | Master target editing time per client/category with production and QC minutes |
| `WeeklyShiftAssignment` | Imported weekly roster rows per employee and concrete shift window |
| `WorkflowItem` | Logical file through the workflow, keyed by order + basename; `hasFinalQc` tracks Final QC overlay |
| `WorkflowTransitionEvent` | Immutable transition facts; `WorkflowItem` remains the authoritative current-state projection |
| `QualityReviewAttempt` | Immutable, proven QC1/QC2 outcomes with explicit attempt numbers and completeness markers |
| `IssueOccurrence` | Durable open/acknowledged/resolved/ignored lifecycle adapted from current `FileFlag` markers |
| `ReconciliationRun` / `ReconciliationRunItem` | Reconciliation command, result counts, and item-level before/after evidence |
| `HistoricalFactCoverage` | Phase 2 cutover timestamps separating complete collection from inferred history |
| `FileInstance` | Physical file instances detected in folders |
| `FileFlag` | Persistent flags such as `newly_added`, `wrong_folder`, `missing_target_time` |
| `FileRevertLog` | Designer and QC revert records |
| `CorrectionLog` | Correction cycle records |
| `HourlyPerformance` | Legacy dormant table; hourly bucket refresh is disabled |
| `Qc2ArrangeRun` | One row per QC2 arrange execution (mode, status, moved/skipped/failed counts, JSON detail) |
| `Qc2RenameLog` | One row per QC2 delivery rename (from/to relative path and file name) |
| `AgentWatch` | Active folders watched by the agent |

`WorkflowItem` still has legacy columns for the abandoned local-file-open strategy (`localWorkPath`, `openedByProcess`, `workstationName`, `windowsUsername`). They are not part of the active state flow.

### Current state and append-only facts

`WorkflowItem` remains the sole operational projection used by workflow and UI code. Phase 2 dual-writes a `WorkflowTransitionEvent` in the same database transaction as verified status updates. Agent event IDs, request/correlation IDs, reconciliation run IDs, and unique idempotency keys suppress retry duplicates; conditional status updates protect concurrent stale writers.

`QualityReviewAttempt` is written only when current logic proves an outcome:

- QC1 `qc_in_progress -> need_correction`: rejected; the correction number is the attempt number.
- QC1 `qc_in_progress -> need_qc`: reverted.
- QC1 `qc_in_progress -> completed`: approved.
- QC2 explicit completion: approved.

No QC2 rejection, first-pass rate, escape rate, or defect classification is fabricated. Backfill rows are marked `isInferred`; coverage checkpoints define when live collection becomes complete.

History relations use `ON DELETE SET NULL` plus immutable snapshot keys. Database triggers reject edits/deletes of transition, attempt, reconciliation-item, and audit facts while permitting referential nulling.

### Sensitive command boundary

`executeAuditedCommand` commits supported database mutations and their required `AuditEvent` together. Realtime is published only after commit. Cross-filesystem operations such as QC2 arrange/rename and assignment-folder removal cannot be atomic with PostgreSQL; their database state/log writes are grouped transactionally where possible and audit failures are surfaced.

Current master-data sources:

- Employees are DB-backed at runtime and can be imported from `apps/web/prisma/data/production-department-employees.csv`; `EMPLOYEE_SEED_DATA` remains as fallback seed data.
- Client/category target times are imported from `apps/web/prisma/data/client-category-target-times.csv` during seed.
- Week 28_2026 shift roster data is imported from `apps/web/prisma/data/shift-details-week-28-2026.csv` into `WeeklyShiftAssignment`.
- Static weekly shift labels remain in `weekly-shift-roster.ts` as a fallback until the roster import flow is generalized.

## Transition Ownership

| Physical Event | Function | Result |
|----------------|----------|--------|
| File enters designer folder | `processFileInDesignerFolder` | `in_progress` |
| File enters Need QC root or nested subfolder (except QC folders) | `processNeedQcPaste` | `need_qc` |
| File enters `_Need_QC/_CH_<Name>_<ID>_QC` | `processQcFolderPaste` | `qc_in_progress`, clears `qc_revert` |
| File enters Need Correction | `processNeedCorrectionPaste` | `need_correction` |
| File enters `_QC_Done` | `processReadyToDeliverPaste` | `completed` |
| File appears in the correct `_Final Done/<main order>/Tiff/<category>` subfolder | `reconcileFinalDoneFromDisk` | `hasFinalQc: true` (status stays `completed`) |
| QC2 **Arrange** pressed for a QC-Completed category | `arrangeOrderToFinalDone` | Moves `_QC_Done` files into `_Final Done`; sets `hasFinalQc`; category → `final_qc` |
| QC2 **Complete QC2** pressed for a fully arranged category | `completeOrderFinalQc` | Records item/category completion timestamps; category → `final_qc_completed`; recalculates main order |
| QC2 **Rename** on a delivered file | `renameFinalDoneFiles` | Renames in place; updates delivery fields; keeps `baseName` and `hasFinalQc` |
| Disk sync runs | `reconcileOrderFromDisk` | Aligns DB with disk; recalculates category and main order status |

## API Surface

| Route | Purpose |
|-------|---------|
| `POST /api/events/ingest` | Agent event ingest |
| `GET /api/events/ingest` | Agent active-watch polling |
| `GET/POST /api/orders` | List main orders + category orders, create/link categories to a main order |
| `GET/PATCH /api/main-orders/[id]` | Main order detail and main-level Ready to Upload |
| `GET /api/main-orders/[id]/qc2` | Single main-order QC2 summary |
| `GET /api/qc2/orders` | QC2 panel list: main orders at/after QC Completed with per-category delivery readiness |
| `GET /api/orders/[id]/qc2/preflight` | QC2 arrange preflight report for a category |
| `POST /api/orders/[id]/qc2/arrange` | Arrange a category's `_QC_Done` files into `_Final Done` (`dry_run` / `execute`) |
| `POST /api/orders/[id]/qc2/complete` | Record Complete QC2 for a fully arranged category |
| `POST /api/orders/[id]/qc2/rename` | Rename delivered files in a category's `_Final Done` (`dry_run` / `execute`) |
| `GET /api/orders/[id]/qc2/runs` | QC2 arrange run history for a category |
| `POST /api/orders/tree` | Read a folder tree (used for the QC2 delivery tree) |
| `POST /api/orders/scan` | Preview order folder scan |
| `POST /api/orders/reconcile` | Reconcile one/all orders from disk |
| `DELETE /api/orders/[id]` | Delete category order; recalculates or removes parent main order |
| `PATCH /api/orders/[id]` | Ready to Upload for orphan category orders only (no `mainOrderId`) |
| `DELETE /api/orders/[id]/assignments` | Remove designer/QC assignment |
| `GET /api/employees` | Employee selector data |
| `GET /api/client-target-times` | Client/category target-time options |
| `GET/POST /api/clients` | Client list, summary, create |
| `GET/PATCH /api/clients/[id]` | Client detail, metadata update |
| `POST /api/clients/[id]/categories` | Add category timing for a client |
| `GET /api/analytics/time-tracking` | Main-order or category time variance report |
| `GET/PATCH /api/performance/hourly` | Legacy hourly tracker endpoint; returns 410 while realtime pace is active |
| `GET /api/sse` | Realtime UI stream |

## Realtime

The ingest and reconciliation paths publish SSE events. UI pages subscribe through `useRealtime`. The current pages refresh from server state rather than mutating local workflow state optimistically. QC2 arrange and rename publish `qc2_arranged` / `qc2_renamed`, which the QC2 panel listens for.

### Admin operations read model (Phase 3)

Admin operational pages use a separate, read-only query boundary under `lib/operations`. Workflow and Orders return flat, bounded summary rows with opaque keyset cursors; Issues returns bounded lifecycle rows. Filter state is URL-backed and validated at the API boundary. Row traces and order tabs are fetched only after selection and capped at 100 records per history collection.

| Admin route | Summary API | Lazy detail |
|---|---|---|
| `/admin/workflow` | `/api/admin/operations/workflow` | `/api/admin/operations/workflow/[id]` |
| `/admin/orders` | `/api/admin/operations/orders` | `/api/admin/operations/orders/[id]?tab=...` |
| `/admin/issues` | `/api/admin/operations/issues` | lifecycle mutation at `/api/admin/operations/issues/[id]` |

These endpoints are Admin-only and do not replace shared Shift Incharge APIs. Issue resolve/ignore commands use the Phase 2 audited lifecycle service and require a reason. No UI code accesses Prisma directly.

## Tests

| File | Scope |
|------|-------|
| `src/lib/__tests__/core.test.ts` | Folder parsing, performance math, location priority, refresh tiers, order progress, time tracking |
| `src/lib/__tests__/workflow.integration.test.ts` | End-to-end transitions, reconciliation, target-time assignment |
| `src/lib/__tests__/shift-employee-rows.test.ts` | Shift dashboard employee row grouping |
| `src/lib/__tests__/security.test.ts` | Session and request-security helpers |
| `src/app/api/events/ingest/__tests__/ingest-idempotency.test.ts` | Agent ingest idempotency |
| `src/lib/__tests__/delete-order.integration.test.ts` | Order deletion with restricted overtime activities |
| `src/app/api/events/agent-heartbeat/__tests__/heartbeat.test.ts` | Agent heartbeat API |
| `src/lib/__tests__/qc2-delivery.test.ts` | QC2 pure helpers: path resolution, matching, preflight |
| `src/lib/__tests__/qc2-arrange.integration.test.ts` | QC2 arrange end-to-end: moves, idempotency, path-aware Final QC, main-order promotion |
| `src/lib/__tests__/qc2-rename.test.ts` | QC2 rename validation and target building |
| `src/lib/__tests__/qc2-rename.integration.test.ts` | QC2 rename end-to-end: disk rename, delivery-field updates, reconcile safety, conflicts |
| `src/lib/__tests__/navigation.test.ts` | Admin route uniqueness, visibility, permission metadata, aliases, active matching, and unchanged Shift Incharge routes |
| `src/lib/__tests__/operations-contracts.test.ts` | Operations filter validation, cursor safety, URL pagination reset, and lifecycle defaults |

Current total: 305 web tests and 62 watch-agent tests.

The watch-agent queue, delivery, path filtering, move pairing, reconciliation scheduling, resilience, dead-letter behavior, and load behavior have dedicated unit tests. Browser rendering remains the primary automated-test gap.
