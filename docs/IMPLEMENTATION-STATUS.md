# Implementation Status

Last updated: 2026-07-14.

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

Final QC arrangement adds `WorkflowItem.hasFinalQc` while the item initially stays `completed`. The separate Complete QC2 action records `finalQcCompletedAt` and changes eligible item/category status to `final_qc_completed`.

The active workflow is folder-event based. Local file-open detection, clipboard detection, and Z: access/read detection are not used as primary workflow triggers.

## Feature Checklist

| Feature | Status | Notes |
|---------|--------|-------|
| Register main order + categories | Done | Orders page loads a main folder tree; each category folder becomes a tracked order linked to `MainOrder` |
| Nested Registered Orders UI | Done | Main Order panels with nested category cards, aggregated progress, main-level Ready to Upload |
| Live Workflow | Done | Separate `/shift-incharge/production` page with QC Completed / QC Completed + Final QC labels; Mark reference for non-production inventory files |
| Reference files | Done | `WorkflowItem.isReference`; excluded from progress/`totalImageCount`, time tracking, and state transitions; Live Workflow Mark reference UI |
| Registered order management | Done | Separate `/shift-incharge/orders` page |
| Auto-create system folders | Done | `_Need_QC`, `_Need_Correction`, `_QC_Done`, `_CH_<Name>_<ID>_QC` QC folders inside `_Need_QC` |
| Auto-create Final Done folders | Done | `_Final Done/<main order>/Tiff/<category>` per registered category; source parent folders are not mirrored |
| Assign designers | Done | Creates/removes designer folders |
| Assign QC | Done | Creates/removes QC folders inside `_Need_QC` |
| Manual matching QC folder discovery | Done | Valid manually-created QC folders are accepted by folder naming rules |
| Watch order folders | Done | `apps/watch-agent` polls active watches and posts events |
| Durable watch-agent queue | Done | Local SQLite WAL queue with retry, FIFO-prefix delivery, DLQ, replay, and purge in `apps/watch-agent/src/queue.ts` |
| Designer state | Done | Designer folder entry -> `in_progress` |
| Need QC state | Done | Active anywhere under `_Need_QC` except QC-owned folders |
| QC In Progress state | Done | `_Need_QC/_CH_<Name>_<ID>_QC` entry -> `qc_in_progress`; clears `qc_revert` |
| Need Correction state | Done | Only current `qc_in_progress` files can become `need_correction` |
| QC Completed state | Done | `_QC_Done` full filename match; UI label **QC Completed** |
| Final QC overlay | Done | Reconciliation sets `hasFinalQc: true` from saved `_Final Done/<main order>/Tiff/<category>` path, only when the file sits in the correct client subfolder |
| QC2 Final Delivery panel | Done | `/shift-incharge/qc2` and `/admin/qc2`; per-category Preview (dry run) + Arrange to Final Done; delivery folder tree; pending-arrange badge |
| QC2 arrange engine | Done | `qc2-arrange.ts` moves `_QC_Done` files into `_Final Done` preserving client subfolders; idempotent, cross-volume safe, preflight-gated, logged to `Qc2ArrangeRun` |
| QC2 category `final_qc` status | Done | Category `Order.status` becomes `final_qc` once every item has `hasFinalQc`; main order becomes `final_qc` when all categories are arranged |
| QC2 `final_qc_completed` status | Done | Separate Complete QC2 action stamps eligible workflow items/category orders; main-order status aggregates when all categories complete |
| QC2 delivery rename | Done | `qc2-rename.ts` renames delivered files in `_Final Done` in place; updates `finalQcFileName`/`finalQcRelativePath`/`deliveryFileName`, keeps `baseName` so reconcile never clears Final QC; logged to `Qc2RenameLog` |
| Ready to Upload | Done | Manual **main-order** action after all categories complete QC2; orphan orders without `mainOrderId` can still use category-level PATCH |
| QC progress rules | Done | Progress 0–100% based on QC Completed only; Final QC does not increase progress beyond 100% |
| Main order progress | Done | Weighted average of category QC progress |
| Same-basename extension replacement | Done | Latest supported image filename/extension is displayed without duplicating workflow items |
| Wrong folder secondary status | Done | Invalid destination keeps primary status and adds `wrong_folder` |
| Newly added files | Done | Root additions after registration become `not_started`, get `newly_added`, and increment total count |
| Revert/correction logs | Done | Order cards show Revert Log and Correction Log |
| Reconciliation | Done | Maps disk location to active status |
| Append-only transition facts | Done | Verified status updates dual-write idempotent `WorkflowTransitionEvent` rows; current `WorkflowItem` remains authoritative |
| Explicit quality attempts | Done | Proven QC1 rejection/revert/approval and explicit QC2 completion only; inferred history is marked |
| Issue lifecycle | Done | `IssueOccurrence` adapts flags and supports open/acknowledged/resolved/ignored with required resolution reasons |
| Reconciliation history | Done | Manual and agent runs store source/scope/reason/counts and item before/after results |
| Sensitive command audit | Done | Transactional audit boundary covers client/target, roster, OT, issue review, reconciliation, QC2, Ready, assignment removal, and deletion paths |
| Realtime UI | Done | SSE refresh |
| Real employees | Partial | DB-backed at runtime and importable from employee CSV; no Admin management UI yet |
| Client/category target times | Done | Seeded from CSV; production/QC/average per category; CRUD via Clients page |
| Clients page | Done | `/admin/clients` and `/shift-incharge/clients` — registry, category timings, linked orders |
| Shift dashboard | Done | `/shift-incharge/shift-dashboard` and `/admin/shift-dashboard`; Orders + Employees tabs; resizable KPI cards (file status / orders / employees); roster drawer with Shift A/B/C cards and CSV upload; **From last shift** handoff view; pace labels **Active** / Slow / Idle |
| Time tracking / variance | Done | Batch production + QC1 + QC2 vs client targets; three tabs (Order files, Production timing, QC timing); combined main-order tables when all categories selected; category header shows status + designer/QC counts; avg QC time KPI; `/admin/time-tracking` adds client rollup |
| Admin Phase 0 shell / nav | Done | Typed current-route manifest, grouped desktop sidebar/rail, accessible mobile drawer, aliases, and lightweight server composition; no future routes exposed |
| Shift Incharge shell / nav | Done | Existing flat route list and behavior preserved; Shift Dashboard remains the post-login default |
| Analytics request context v1 | Done | Overview/Performance resolve user, shifts, normalized filters, current shift, timezone metadata, and half-open work window once per request |
| Analytics repository/service boundary | Partial | Overview and Performance Prisma access is isolated in `analytics/repositories`; legacy Shift Dashboard, issues, clients, roster/overtime, and time-tracking repositories remain Phase 1B migration work |
| Canonical metric contracts v1 | Done | Versioned snapshot/window/cohort definitions, distributions, target achievement, earned standard minutes, and elapsed efficiency; unsupported metrics remain unavailable |
| Performance summary/detail boundary | Done | Additive `view=summary` suppresses embedded employee file rows; default detailed API remains backward compatible |
| Read-only time-tracking GET | Done | Missing QC duration is derived from stored timestamps without backfill writes |
| Read-only Shift Dashboard GET | Deferred | Current read service still refreshes live OT markers; moving it to a job/command would otherwise change Shift Incharge behavior in Phase 1A |
| Admin Command Center | Done | Overview-only enterprise dashboard with executive KPIs, workflow distribution, canonical performance statistics, attention, workforce, and delivery summaries from one Phase 1A request |
| Command Center drill-downs | Done | Validated Workflow status URLs plus existing Orders, Issues, QC2, Staff, Roster, Overtime, and Performance destinations; no dead/future routes |
| Command Center portfolio filters | Deferred | Phase 1A supports work date + shift only; client/priority/order/category need a canonical repository/contract extension rather than UI-only controls |
| Admin Intelligence Copilot (docs + live tools + analyze) | Partial | Phases 1–3: docs RAG, read-only analytics tools, code-only anomalies + contract caveats + deep links; `ASSISTANT_ENABLED` default off; see `docs/ADMIN-ASSISTANT.md` |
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
final_qc_completed
critical_error
```

Arrangement initially keeps `WorkflowItem.status: completed` and sets the Final QC overlay `hasFinalQc: true`. `final_qc` is the arranged category/main-order milestone. Complete QC2 then writes `WorkflowItem.status: final_qc_completed` plus `finalQcCompletedAt` for eligible files and promotes the category/main order. Legacy `final_qc` workflow-item rows remain readable for compatibility.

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
final_qc_completed
ready_to_upload
```

## Data Notes

- `MainOrder` groups category orders from one main client folder; `Order.mainOrderId` and `Order.orderCategoryName` link categories.
- `WorkflowItem.hasFinalQc`, `finalQcAt`, `finalQcFileName`, and `finalQcRelativePath` track arrangement in `_Final Done`; `finalQcCompletedAt` records the later Complete QC2 milestone. `deliveryFileName` mirrors the current delivery file name after a QC2 rename.
- `Order.finalDonePath` stores the per-category `_Final Done/<main order>/Tiff/<category>` path used during reconciliation and QC2 arrangement.
- `Order.finalQcArrangedAt` / `finalQcArrangedById` record when a category's QC2 arrangement ran; `Order.deliveryFolderMapJson` snapshots the category's delivery subfolder prefixes at registration.
- `MainOrder.finalDoneRootPath` stores the shared `_Final Done` root entered at registration; `MainOrder.deliveryTreeJson` / `deliveryTreeCapturedAt` snapshot the client's original main-folder tree at registration.
- `Qc2ArrangeRun` logs each arrange execution (moved/skipped/failed counts + JSON detail); `Qc2RenameLog` logs each delivery rename (from/to path + file name).
- Category QC2 completion is stored on `Order.finalQcCompletedAt` / `finalQcCompletedById`; Ready to Upload approval is stored on `MainOrder.readyToUploadAt` / `readyToUploadById`.
- `inProgressAt` is set when a file enters a designer folder and work begins.
- `inQcAt` remains as a legacy/internal timestamp; active QC status uses `qcInProgressAt`.
- Local-open fields remain in `WorkflowItem` but are inactive.
- Employee assignment is DB-backed at runtime; the production employee CSV is stored under Prisma data and static seed data remains as fallback.
- Weekly shift labels in the Orders selector prefer DB-backed `WeeklyShiftAssignment` rows and fall back to `weekly-shift-roster.ts`.
- Client/category target time is backed by `Client` + `ClientCategoryTargetTime` with production minutes, QC minutes, and computed average (`targetMinutesPerImage`).
- Prisma migration history is established and production schema changes use `prisma migrate deploy`.
- Phase 2 migration `20260713120000_phase_2_append_only_facts` is additive and locally verified. Production deployment and backfill require an approved maintenance window.
- Phase 2 fact backfill defaults to dry-run, is resumable/idempotent, and inserted zero rows on its second local verification run.

## Refactor Review

Recent refactors:

- Replaced the legacy Admin Overview composition with reusable Phase 1B Command Center widgets and summary-only data consumption.
- Added validated URL initialization for Workflow status drill-downs while preserving its default behavior.
- Added Phase 1A analytics request context, repository, pure metric, and versioned DTO layers for Overview and Performance.
- Removed reporting-time QC duration backfills from time-tracking reads.
- Added the Admin-only grouped responsive shell and typed current-route manifest while preserving the Shift Incharge shell.
- Added reusable `AdminPageShell`, `AdminDataFreshness`, and `AdminMetricDefinition` primitives, proven on Admin Overview and Orders.
- Post-login route targets centralized in `apps/web/src/lib/dashboard-routes.ts`.
- Removed unused `action-btn-stat` CSS and dead `PathWithCopy.inline` prop.

Current refactor opportunities:

1. Extract shared Order UI selector components from `/shift-incharge/orders/page.tsx`.
2. Generalize weekly shift roster import and remove static fallback once enough roster periods are DB-backed.
3. Remove or migrate legacy local-file-open columns after confirming no reports depend on them.
4. Add a one-time backfill script to link existing orphan category orders to `MainOrder` records.
5. Add browser UI smoke tests for the production workflow.

## Phase 3 Admin Operations Workspace (implemented)

- `/admin/shift-dashboard` now consumes the Phase 1A summary contract as an Admin-only Shift Control Room; the Shift Incharge dashboard remains unchanged.
- `/admin/workflow` uses flat server-side filtering, search, sorting, keyset pagination, and a lazy Phase 2 file trace.
- `/admin/orders` uses flat main-order/orphan summaries and lazy bounded tabs for files, issues, attempts, corrections, delivery, timeline, and audit data.
- `/admin/issues` now presents persisted Phase 2 issue occurrences with lifecycle status, severity, owner, age, shift-window filters, and audited acknowledge/resolve/ignore actions.
- Shared `OperationsWorkspace` supplies the responsive table, URL filter controls, pagination, accessible detail panel, loading/empty/error states, and coalesced realtime refresh.
- No Prisma schema, migration, dependencies, workflow behavior, analytics formula, navigation, or Shift Incharge page was changed for Phase 3.

Same-dataset service measurements (three direct calls; first call includes connection/warm-up):

| Workspace | Before bytes | After bytes | Before ms | After ms |
|---|---:|---:|---|---|
| Workflow | 544,715 | 20,616 | 26.02 / 15.42 / 15.30 | 194.65 / 26.71 / 24.00 |
| Orders | 264,453 | 6,527 | 35.21 / 18.15 / 17.50 | 28.12 / 17.77 / 5.40 |
| Issues | 1,322 legacy event summary | 15,674 lifecycle rows | 13.42 / 7.16 / 3.51 | 49.23 / 5.18 / 4.66 |

Workflow payload fell 96.2% and Orders 97.5%. The Issues response is intentionally larger because it now contains actionable persisted lifecycle records, ownership, status summaries, and filter options rather than the previous small legacy aggregation. All list payloads are bounded to 25 rows by default (100 maximum); details are lazy.

## Verification Commands

```bash
pnpm test
pnpm lint
pnpm build
```

Current test count: 305 web tests plus 62 watch-agent tests across workflow, append-only facts, audit atomicity/failure, issue lifecycle rules, Command Center presentation/drill-downs, operations contracts, analytics contracts/context/DTO compatibility, security, navigation contracts, ingest/idempotency, queue/delivery, resilience, reconciliation, timeout handling, and QC2 suites.
