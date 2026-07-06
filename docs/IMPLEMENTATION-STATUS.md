# Implementation Status

Last updated: 2026-07-06.

## Stack

| Area | Built |
|------|-------|
| Web app | Next.js 15 |
| Watch agent | Node.js + chokidar |
| Database | SQLite via Prisma |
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
| Auto-create system folders | Done | `_Need_QC`, `_Need_Correction`, `_QC_Done`, designer submission folders under `_Need_QC`, `_CH_<Name>_<ID>_QC` QC folders |
| Auto-create Final Done folders | Done | `_Final Done/<main order>/<category>` per registered category |
| Assign designers | Done | Creates/removes designer folders |
| Assign QC | Done | Creates/removes QC folders inside `_Need_QC` |
| Manual matching QC folder discovery | Done | Valid manually-created QC folders are accepted by folder naming rules |
| Watch order folders | Done | `apps/watch-agent` polls active watches and posts events |
| Designer state | Done | Designer folder entry -> `in_progress` |
| Need QC state | Done | Active anywhere under `_Need_QC` except QC-owned folders; validates wrong designer subfolders |
| QC In Progress state | Done | `_Need_QC/_CH_<Name>_<ID>_QC` entry -> `qc_in_progress`; clears `qc_revert` |
| Need Correction state | Done | Only current `qc_in_progress` files can become `need_correction` |
| QC Completed state | Done | `_QC_Done` full filename match; UI label **QC Completed** |
| Final QC overlay | Done | Reconciliation sets `hasFinalQc: true` from saved `_Final Done/<main order>/<category>` path |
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
| Time tracking / variance | Done | Batch production + QC1 + QC2 vs client targets; `/admin/time-tracking` |
| Shift dashboard | Done | Category-order centric; **From last shift** tab with prior-shift vs handoff scenarios; grouped KPIs |
| Overtime tracking | Done | File-attributed OT after scheduled end; sessions `active` → `ended` → `approved`; hooks on need_qc/completed |
| Overtime payroll export | Missing | Phase 3 — approved sessions CSV only |
| Weekly shift roster | Partial | Week 28_2026 imports into `WeeklyShiftAssignment`; static helper remains as fallback |
| Hourly performance | Done | 8 rolling 5-minute buckets comparing edit time to target/order average |
| Watch-agent tests | Missing | No dedicated test suite |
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

Legacy `final_qc` may still exist on old rows; reconcile/read paths treat it as QC Completed + Final QC.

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
- `WorkflowItem.hasFinalQc`, `finalQcAt`, and `finalQcFileName` track the Final QC overlay without replacing `status: completed`.
- `Order.finalDonePath` stores the per-category `_Final Done/<main order>/<category>` path used during reconciliation.
- `MainOrder.finalDoneRootPath` stores the shared `_Final Done` root entered at registration.
- Ready to Upload approval is stored on `MainOrder.readyToUploadAt` / `readyToUploadById` for main orders.
- `claimedAt` remains as a legacy/internal timestamp, set with `inProgressAt` during designer-folder entry.
- `inQcAt` remains as a legacy/internal timestamp; active QC status uses `qcInProgressAt`.
- Local-open fields remain in `WorkflowItem` but are inactive.
- Employee assignment is DB-backed at runtime; the production employee CSV is stored under Prisma data and static seed data remains as fallback.
- Weekly shift labels in the Orders selector prefer DB-backed `WeeklyShiftAssignment` rows and fall back to `weekly-shift-roster.ts`.
- Client/category target time is backed by `Client` + `ClientCategoryTargetTime` with production minutes, QC minutes, and computed average (`targetMinutesPerImage`).
- There is still no Prisma migration baseline; current schema changes have been applied with `db push`.

## Refactor Review

Current refactor opportunities:

1. Extract shared Order UI selector components from `/shift-incharge/orders/page.tsx`.
2. Generalize weekly shift roster import and remove static fallback once enough roster periods are DB-backed.
3. Remove or migrate legacy local-file-open columns after confirming no reports depend on them.
4. Add a one-time backfill script to link existing orphan category orders to `MainOrder` records.
5. Add watch-agent unit tests and UI smoke tests.

## Verification Commands

```bash
pnpm test
pnpm lint
pnpm build
```

Current test count: 68 tests across core, security, and workflow integration suites.
