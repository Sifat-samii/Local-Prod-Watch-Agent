# Agent Onboarding - Production Tracker

Read this file first when auditing or extending this codebase.

## What This System Is

Production Tracker is an on-prem filesystem workflow tracker for an image-editing production floor. Designers and QC users do not operate the app during normal production; they work in Windows Explorer by moving/copying files between order folders. A Node watch-agent observes registered order folders and posts events to the web API. Shift Incharge and Admin users monitor orders, workflow state, flags, logs, and performance from dashboards.

## Monorepo Layout

```text
apps/web/              Next.js 15 app: API, dashboards, state engine, Prisma/PostgreSQL
apps/watch-agent/      Node.js chokidar agent: folder/file events and reconciliation
packages/shared-types/ Shared enums and AgentEventPayload
```

## Start Here

1. [README.md](README.md) - quick start, routes, current workflow
2. [docs/WORKFLOW.md](docs/WORKFLOW.md) - business rules and state machine
3. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - components, data flow, key modules
4. [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md) - done / partial / missing
5. [docs/AUDIT-GUIDE.md](docs/AUDIT-GUIDE.md) - manual and automated verification
6. [docs/plans/production-tracker-mvp.md](docs/plans/production-tracker-mvp.md) - MVP plan and deviations

## Critical Code Paths

| Concern | Primary files |
|---------|---------------|
| State machine | `apps/web/src/lib/state-engine.ts` |
| Wrong-folder recovery | `apps/web/src/lib/wrong-folder-recovery.ts` |
| Correction pickup/submit | `apps/web/src/lib/correction-workflow.ts` |
| Agent event routing | `apps/web/src/lib/event-router.ts` |
| Disk <-> DB sync | `apps/web/src/lib/order-reconcile.ts` |
| Folder/name rules | `apps/web/src/lib/folder-utils.ts` |
| Order progress + display labels | `apps/web/src/lib/order-progress.ts` |
| Main order grouping + status | `apps/web/src/lib/main-order.ts` |
| QC2 delivery helpers (pure) | `apps/web/src/lib/qc2-delivery.ts` |
| QC2 arrange engine | `apps/web/src/lib/qc2-arrange.ts` |
| QC2 rename engine | `apps/web/src/lib/qc2-rename.ts` |
| QC2 panel summaries | `apps/web/src/lib/qc2-summary.ts` |
| QC2 API | `apps/web/src/app/api/qc2/orders/route.ts`, `apps/web/src/app/api/orders/[id]/qc2/*`, `apps/web/src/app/api/main-orders/[id]/qc2/route.ts` |
| QC2 panel UI | `apps/web/src/components/qc2/qc2-page.tsx`, `apps/web/src/components/qc2/qc2-category-card.tsx` |
| Folder creation/removal | `apps/web/src/lib/designer-folders.ts`, `apps/web/src/lib/remove-designer-from-order.ts` |
| Target editing time | `apps/web/src/lib/client-target-times.ts`, `apps/web/src/lib/clients.ts` |
| Employee assignment rules | `apps/web/src/lib/employee-directory.ts` |
| Weekly shift selector labels | `apps/web/src/lib/weekly-shift-roster.ts` |
| Hourly performance | `apps/web/src/lib/performance.ts`, `apps/web/src/lib/analytics.ts` |
| Shift dashboard | `apps/web/src/lib/shift-dashboard.ts`, `apps/web/src/app/api/shift-dashboard/route.ts` |
| Overtime tracking | `apps/web/src/lib/overtime-tracking.ts`, `apps/web/src/lib/shift-window.ts` |
| Watch agent | `apps/watch-agent/src/index.ts` |
| Event ingest API | `apps/web/src/app/api/events/ingest/route.ts` |
| Orders API | `apps/web/src/app/api/orders/route.ts` |
| Main orders API | `apps/web/src/app/api/main-orders/[id]/route.ts` |
| Schema | `apps/web/prisma/schema.prisma` |
| Shared types | `packages/shared-types/src/index.ts` |

## Routes

| Role | Routes |
|------|--------|
| shift_incharge | `/shift-incharge/shift-dashboard` (default), `/shift-incharge/production`, `/shift-incharge/orders`, `/shift-incharge/qc2`, `/shift-incharge/clients`, `/shift-incharge/time-tracking`, `/shift-incharge/performance` |
| accounts | `/shift-incharge/shift-dashboard` (default), `/shift-incharge/production`, `/admin/orders` (view-only), `/shift-incharge/clients`, `/shift-incharge/time-tracking`, `/shift-incharge/performance` — no SI Orders, no QC2 |
| admin | `/admin/overview` (default), `/admin/shift-dashboard`, `/admin/workflow`, `/admin/orders`, `/admin/issues`, `/admin/qc2`, `/admin/performance`, `/admin/employees`, `/admin/roster`, `/admin/overtime`, `/admin/clients`, `/admin/time-tracking` |

Post-login redirect: shift_incharge / accounts → `/shift-incharge/shift-dashboard`; admin → `/admin/overview`. Route constants live in `apps/web/src/lib/dashboard-routes.ts`.

`/shift-incharge/production` is Live Workflow only. Order creation and registered-order assignment live in `/shift-incharge/orders`. Legacy `/shift-incharge/shift` redirects to Shift Dashboard. Legacy `/admin/shifts` redirects to `/admin/performance`.

## Dev Commands

```bash
pnpm install
pnpm db:migrate:deploy
pnpm db:seed
pnpm dev
pnpm dev:agent
pnpm test
pnpm lint
pnpm build
```

Seeded password is `password`.

## Database

- Web app: PostgreSQL via Prisma (`DATABASE_URL` + `DIRECT_URL` in `apps/web/.env.local`)
- Recommended on-prem: local PostgreSQL on the production server
- Watch-agent: local SQLite queue (`agent-queue.db`), HTTP to `/api/events/ingest` only

## Plan vs Implementation

The original plan specified a .NET 8 Windows Service and PostgreSQL. The MVP currently uses:

- Node.js + chokidar watch-agent
- PostgreSQL via Prisma (local on-prem or hosted Supabase)
- Next.js API routes for ingest, orders, analytics, auth, and SSE
- Custom Tailwind UI components

Do not assume .NET or shadcn/ui exists in this repo. The Node watch-agent has a durable offline SQLite WAL queue in `apps/watch-agent/src/queue.ts`.

## Current Workflow Conventions

- Designer folder entry writes `in_progress`. The raw file stays in the designer folder while the designer edits locally.
- `in_qc` is not an active status. QC-folder entry writes `qc_in_progress`.
- Workflow items are keyed by `baseName` per order.
- File instances track physical files at detected folder locations.
- Initial inventory is captured at registration. New root images after registration are supported as `newly_added` and increment `total_image_count`.
- Disk reconciliation is authoritative when the agent or UI triggers reconciliation.
- Invalid moves preserve the last correct primary status and set secondary `wrong_folder`.
- `_QC_Done` is the active first-QC completion folder; `_Done` is legacy compatibility only.
- QC check folders are created as `_Need_QC/_CH_<QC_Name>_<ID>`.
- Each main client folder registers as a `MainOrder` with one or more linked category `Order` rows.
- `completed` is displayed as **QC Completed**. Arrangement adds `WorkflowItem.hasFinalQc` (displayed as **QC Completed + Final QC**) while the item initially remains `completed`.
- `final_qc` marks arranged category and main orders. The separate **Complete QC2** action writes `final_qc_completed` and `finalQcCompletedAt` for eligible workflow items/category orders; main-order status aggregates the completed categories.
- QC2 (Final Delivery) is a manual per-category action on `/…/qc2`: **Arrange** moves `_QC_Done` files into `_Final Done/<main order>/Tiff/<category>/...` (client subfolders preserved), sets `hasFinalQc`, and moves the category to `final_qc`. It is preflight-gated, idempotent, cross-volume safe, and logged to `Qc2ArrangeRun`.
- Final QC on a file is only set when it sits in the correct client subfolder under `_Final Done` (inventory-path aware), whether placed by QC2 Arrange or detected by reconciliation.
- QC2 **Rename** edits delivered file names in place; it keeps `baseName` (so reconcile never clears Final QC), updates `finalQcFileName`/`finalQcRelativePath`/`deliveryFileName`, and logs to `Qc2RenameLog`.
- Ready to Upload is a manual **main-order** action after every category has completed QC2.
- Category progress is QC Completed only (0–100%). Main order progress aggregates category QC progress.
- Client/category target times come from `client_category_target_times`; missing matches create `missing_target_time`.

## Known Gaps

- Browser rendering still has no automated smoke-test suite.
- UI rendering has no automated browser tests.
- Weekly shift roster weeks run Monday–Sunday (Asia/Dhaka). Week 29_2026 is the default DB import; the frontend helper remains as fallback.
- The watch-agent watches each saved per-category Final Done path and coalesces disk bursts into a scoped Final Done reconciliation.
- Existing orders without `mainOrderId` appear as orphan pseudo main panels until re-registered or backfilled.
- Legacy columns for abandoned local-file-open detection remain in the Prisma model but are not part of the active state flow.

## Safe Audit Checklist

1. Read `docs/AUDIT-GUIDE.md`.
2. Run `pnpm test` after `pnpm db:seed`.
3. Trace one event: watch-agent `file_created`/`file_moved` -> `/api/events/ingest` -> `event-router.ts` -> `state-engine.ts` -> Prisma.
4. Compare folder rules in `folder-utils.ts` and `order-reconcile.ts` against `docs/WORKFLOW.md`.
5. Check `docs/IMPLEMENTATION-STATUS.md` before building features already marked done or missing.
