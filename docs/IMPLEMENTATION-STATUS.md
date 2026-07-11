# Implementation Status

Last updated: 2026-07-11.

## Stack

| Area | Built |
|------|-------|
| Web app | Next.js 15 |
| Watch agent | Node.js + chokidar |
| Database | PostgreSQL via Prisma (local or Supabase) |
| ORM | Prisma |
| UI | Tailwind + custom components |
| Monorepo | pnpm workspaces |

## Current Workflow

```text
not_started -> in_progress -> need_qc -> qc_in_progress -> completed
                                      \-> need_correction -> in_progress
```

Final QC is additive via `WorkflowItem.hasFinalQc` while `status` stays `completed`. The UI shows **QC Completed + Final QC**.

The active workflow is folder-event based. Local file-open detection, clipboard detection, and Z: access/read detection are not used as primary workflow triggers.

## Feature Checklist

| Feature | Status | Notes |
|---------|--------|-------|
| Register main order + categories | Done | Orders page loads a main folder tree; each category folder becomes a tracked order linked to `MainOrder` |
| Nested Registered Orders UI | Done | Main Order panels with nested category cards, aggregated progress, main-level Ready to Upload |
| Live Workflow | Done | Separate `/shift-incharge/production` page with QC Completed / QC Completed + Final QC labels |
| Registered order management | Done | Separate `/shift-incharge/orders` page |
| Auto-create system folders | Done | `_Need_QC`, `_Need_Correction`, `_QC_Done`, `_CH_<Name>_<ID>_QC` QC folders inside `_Need_QC` |
| Auto-create Final Done folders | Done | `_Final Done/<main order>/Tiff/<category>` per registered category; source parent folders are not mirrored |
| Assign designers | Done | Creates/removes designer folders |
| Assign QC | Done | Creates/removes QC folders inside `_Need_QC` |
| Manual matching QC folder discovery | Done | Valid manually-created QC folders are accepted by folder naming rules |
| Watch order folders | Done | `apps/watch-agent` polls active watches and posts events |
| Designer state | Done | Designer folder entry -> `in_progress` |
| Need QC state | Done | Active anywhere under `_Need_QC` except QC-owned folders |
| QC In Progress state | Done | `_Need_QC/_CH_<Name>_<ID>_QC` entry -> `qc_in_progress`; clears `qc_revert` |
| Need Correction state | Done | Only current `qc_in_progress` files can become `need_correction` |
| QC Completed state | Done | `_QC_Done` full filename match; UI label **QC Completed** |
| Final QC overlay | Done | Reconciliation sets `hasFinalQc: true` from saved `_Final Done/<main order>/Tiff/<category>` path, only when the file sits in the correct client subfolder |
| QC2 Final Delivery panel | Done | `/shift-incharge/qc2` and `/admin/qc2`; per-category Preview (dry run) + Arrange to Final Done; delivery folder tree; pending-arrange badge |
| QC2 arrange engine | Done | `qc2-arrange.ts` moves `_QC_Done` files into `_Final Done` preserving client subfolders; idempotent, cross-volume safe, preflight-gated, logged to `Qc2ArrangeRun` |
| QC2 category `final_qc` status | Done | Category `Order.status` becomes `final_qc` once every item has `hasFinalQc`; main order becomes `final_qc` when all categories are arranged |
| QC2 delivery rename | Done | `qc2-rename.ts` renames delivered files in `_Final Done` in place; updates `finalQcFileName`/`finalQcRelativePath`/`deliveryFileName`, keeps `baseName` so reconcile never clears Final QC; logged to `Qc2RenameLog` |
| Ready to Upload | Done | Manual **main-order** action after all categories reach Final QC; orphan orders without `mainOrderId` can still use category-level PATCH |
| QC progress rules | Done | Progress 0–100% based on QC Completed only; Final QC does not increase progress beyond 100% |
| Main order progress | Done | Weighted average of category QC progress |
| Same-basename extension replacement | Done | Latest supported image filename/extension is displayed without duplicating workflow items |
| Wrong folder secondary status | Done | Invalid destination keeps primary status and adds `wrong_folder` |
| Newly added files | Done | Root additions after registration become `not_started`, get `newly_added`, and increment total count |
| Revert/correction logs | Done | Order cards show Revert Log and Correction Log |
| Reconciliation | Done | Maps disk location to active status |
| Realtime UI | Done | SSE refresh |
| Real employees | Partial | DB-backed at runtime and importable from employee CSV; no Admin management UI yet |
| Client/category target times | Done | Seeded from CSV; production/QC/average per category; CRUD via Clients page |
| Clients page | Done | `/admin/clients` and `/shift-incharge/clients` — registry, category timings, linked orders |
| Shift dashboard | Done | `/shift-incharge/shift-dashboard` and `/admin/shift-dashboard`; Orders + Employees tabs; resizable KPI cards (file status / orders / employees); roster drawer with Shift A/B/C cards and CSV upload; **From last shift** handoff view; pace labels **Active** / Slow / Idle |
| Time tracking / variance | Done | Batch production + QC1 + QC2 vs client targets; three tabs (Order files, Production timing, QC timing); combined main-order tables when all categories selected; category header shows status + designer/QC counts; avg QC time KPI; `/admin/time-tracking` adds client rollup |
| Dashboard shell / nav | Done | Shift Dashboard first in nav; post-login default for shift_incharge is Shift Dashboard; frosted header with backdrop blur |
| Overtime tracking | Done | File-attributed OT after scheduled end; sessions `active` → `ended` → `approved`; hooks on need_qc/completed |
| Overtime payroll export | Missing | Phase 3 — approved sessions CSV only |
| Weekly shift roster | Partial | Week 28_2026 imports into `WeeklyShiftAssignment`; static helper remains as fallback |
| Realtime employee pace | Done | Shift Dashboard pace is derived from live workflow state updated by the watch agent; hourly bucket refresh is disabled |
| Watch-agent tests | Done | Queue, delivery, timeout, path filtering, pairing, reconciliation, resilience, DLQ, and load coverage |
| UI rendering tests | Missing | No Playwright/React tests |
| Main order backfill | Missing | Existing orders without `mainOrderId` appear as orphan pseudo main panels until re-registered |

## Active Status Values

Primary `WorkflowItem.status` values:

```text
not_started
not_started_reverted
in_progress
need_qc
need_correction
error_file_name
qc_in_progress
completed
critical_error
```

`WorkflowItem.status` stays `completed` for delivered files; the Final QC overlay is `hasFinalQc: true`. `final_qc` is an active status at the **category `Order`** and **`MainOrder`** level (set by QC2 arrangement), not a `WorkflowItem` status. Legacy `final_qc` on old `WorkflowItem` rows is still read as QC Completed + Final QC.

Secondary/flag-like values shown in UI include:

```text
wrong_folder
newly_added
missing_target_time
qc_revert
correction x N
hasFinalQc (Final QC overlay on completed items)
```

Main order statuses:

```text
not_started
in_progress
qc_done
final_qc
ready_to_upload
```

## Data Notes

- `MainOrder` groups category orders from one main client folder; `Order.mainOrderId` and `Order.orderCategoryName` link categories.
- `WorkflowItem.hasFinalQc`, `finalQcAt`, `finalQcFileName`, and `finalQcRelativePath` track the Final QC overlay (delivered file name + path in `_Final Done`) without replacing `status: completed`. `deliveryFileName` mirrors the current delivery file name after a QC2 rename.
- `Order.finalDonePath` stores the per-category `_Final Done/<main order>/Tiff/<category>` path used during reconciliation and QC2 arrangement.
- `Order.finalQcArrangedAt` / `finalQcArrangedById` record when a category's QC2 arrangement ran; `Order.deliveryFolderMapJson` snapshots the category's delivery subfolder prefixes at registration.
- `MainOrder.finalDoneRootPath` stores the shared `_Final Done` root entered at registration; `MainOrder.deliveryTreeJson` / `deliveryTreeCapturedAt` snapshot the client's original main-folder tree at registration.
- `Qc2ArrangeRun` logs each arrange execution (moved/skipped/failed counts + JSON detail); `Qc2RenameLog` logs each delivery rename (from/to path + file name).
- Ready to Upload approval is stored on `MainOrder.readyToUploadAt` / `readyToUploadById` for main orders.
- `inProgressAt` is set when a file enters a designer folder and work begins.
- `inQcAt` remains as a legacy/internal timestamp; active QC status uses `qcInProgressAt`.
- Local-open fields remain in `WorkflowItem` but are inactive.
- Employee assignment is DB-backed at runtime; the production employee CSV is stored under Prisma data and static seed data remains as fallback.
- Weekly shift labels in the Orders selector prefer DB-backed `WeeklyShiftAssignment` rows and fall back to `weekly-shift-roster.ts`.
- Client/category target time is backed by `Client` + `ClientCategoryTargetTime` with production minutes, QC minutes, and computed average (`targetMinutesPerImage`).
- Prisma migration history is established and production schema changes use `prisma migrate deploy`.

## Refactor Review

Recent refactors:

- Post-login route targets centralized in `apps/web/src/lib/dashboard-routes.ts`.
- Removed unused `action-btn-stat` CSS and dead `PathWithCopy.inline` prop.

Current refactor opportunities:

1. Extract shared Order UI selector components from `/shift-incharge/orders/page.tsx`.
2. Generalize weekly shift roster import and remove static fallback once enough roster periods are DB-backed.
3. Remove or migrate legacy local-file-open columns after confirming no reports depend on them.
4. Add a one-time backfill script to link existing orphan category orders to `MainOrder` records.
5. Add browser UI smoke tests for the production workflow.

## Verification Commands

```bash
pnpm test
pnpm lint
pnpm build
```

Current test count: 263 web tests plus 62 watch-agent tests across workflow, security, ingest/idempotency, queue/delivery, resilience, reconciliation, timeout handling, and QC2 suites.
