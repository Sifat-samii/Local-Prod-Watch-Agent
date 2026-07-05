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
  DB[(SQLite / Prisma)]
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
| Live Workflow | `/shift-incharge/production` | File-level live workflow table, filters, flags, logs |
| Orders | `/shift-incharge/orders` | New Order form and Registered Orders assignment management |
| Shift Dashboard | `/shift-incharge/shift` | Shift-level operational view |
| Performance Report | `/shift-incharge/hourly` | Rolling 5-minute employee performance buckets |
| Admin Orders | `/admin/orders` | Admin order analysis |
| Admin Employees | `/admin/employees` | Employee performance |
| Admin Shifts | `/admin/shifts` | Shift overview |

## Active State Flow

```text
not_started -> in_progress -> need_qc -> qc_in_progress -> completed -> final_qc
                                      \-> need_correction -> in_progress
```

`claimed` and `in_qc` are legacy concepts only. `WorkflowItem.status` does not actively use them.

## Core Modules

| Module | Responsibility |
|--------|----------------|
| `state-engine.ts` | Owns workflow transitions, flags, audit events, durations |
| `event-router.ts` | Routes agent events and chooses realtime refresh tier |
| `order-reconcile.ts` | Scans disk and aligns DB state with authoritative file locations |
| `workflow-reset.ts` | Resets items and recalculates order status |
| `folder-utils.ts` | Parses designer/QC/system folders, basenames, extensions |
| `designer-folders.ts` | Creates system, designer, and QC folders |
| `client-target-times.ts` | Parses/seeds/matches client-category target editing times |
| `employee-directory.ts` | Employee assignment eligibility and formatting |
| `weekly-shift-assignments.ts` | Looks up current/upcoming DB-backed weekly shift labels for employee selectors |
| `weekly-shift-roster.ts` | Static fallback helper for weekly shift labels in employee selectors |
| `performance.ts` | Per-file pace and rolling report bucket calculations |
| `analytics.ts` | Shift and hourly analytics queries |
| `realtime.ts` | SSE publish helper |

## Database Notes

Important tables:

| Table | Purpose |
|-------|---------|
| `Employee` | Real employee name, ID, designation |
| `User` | Login users; seeded from managers/incharges plus compatibility accounts |
| `Order` | Registered category order, selected client/category, average time, total count, final-done path, upload approval fields |
| `ClientCategoryTargetTime` | Master target editing time per client/category |
| `WeeklyShiftAssignment` | Imported weekly roster rows per employee and concrete shift window |
| `WorkflowItem` | Logical file through the workflow, keyed by order + basename |
| `FileInstance` | Physical file instances detected in folders |
| `FileFlag` | Persistent flags such as `newly_added`, `wrong_folder`, `missing_target_time` |
| `FileRevertLog` | Designer and QC revert records |
| `CorrectionLog` | Correction cycle records |
| `HourlyPerformance` | Rolling employee performance report rows |
| `AgentWatch` | Active folders watched by the agent |

`WorkflowItem` still has legacy columns for the abandoned local-file-open strategy (`localWorkPath`, `openedByProcess`, `workstationName`, `windowsUsername`). They are not part of the active state flow.

Current master-data sources:

- Employees are DB-backed at runtime and can be imported from `apps/web/prisma/data/production-department-employees.csv`; `EMPLOYEE_SEED_DATA` remains as fallback seed data.
- Client/category target times are imported from `apps/web/prisma/data/client-category-target-times.csv` during seed.
- Week 28_2026 shift roster data is imported from `apps/web/prisma/data/shift-details-week-28-2026.csv` into `WeeklyShiftAssignment`.
- Static weekly shift labels remain in `weekly-shift-roster.ts` as a fallback until the roster import flow is generalized.

## Transition Ownership

| Physical Event | Function | Result |
|----------------|----------|--------|
| File enters designer folder | `processFileInDesignerFolder` | `in_progress` |
| File enters Need QC root/designer subfolder | `processNeedQcPaste` | `need_qc`, plus `wrong_folder` if the designer subfolder is not the assigned designer |
| File enters `_Need_QC/_CH_<Name>_<ID>_QC` | `processQcFolderPaste` | `qc_in_progress`, clears `qc_revert` |
| File enters Need Correction | `processNeedCorrectionPaste` | `need_correction` |
| File enters `_QC_Done` | `processReadyToDeliverPaste` | `completed` |
| File appears in saved `_Final Done/<main order>` | `reconcileOrderFromDisk` | `final_qc` |
| Disk sync runs | `reconcileOrderFromDisk` | Aligns DB with disk |

## API Surface

| Route | Purpose |
|-------|---------|
| `POST /api/events/ingest` | Agent event ingest |
| `GET /api/events/ingest` | Agent active-watch polling |
| `GET/POST /api/orders` | List, create, and assign orders |
| `POST /api/orders/scan` | Preview order folder scan |
| `POST /api/orders/reconcile` | Reconcile one/all orders from disk |
| `DELETE /api/orders/[id]` | Delete order |
| `PATCH /api/orders/[id]` | Mark an all-Final-QC order Ready to Upload |
| `DELETE /api/orders/[id]/assignments` | Remove designer/QC assignment |
| `GET /api/employees` | Employee selector data |
| `GET /api/client-target-times` | Client/category target-time options |
| `GET /api/performance/hourly` | Performance report data |
| `GET /api/sse` | Realtime UI stream |

## Realtime

The ingest and reconciliation paths publish SSE events. UI pages subscribe through `useRealtime`. The current pages refresh from server state rather than mutating local workflow state optimistically.

## Tests

| File | Scope |
|------|-------|
| `src/lib/__tests__/core.test.ts` | Folder parsing, performance math, location priority, refresh tiers |
| `src/lib/__tests__/workflow.integration.test.ts` | End-to-end transitions, reconciliation, target-time assignment |

Known gap: `apps/watch-agent` has no dedicated unit tests.
