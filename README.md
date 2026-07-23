# Production Tracker

On-prem image-editing production workflow tracker. The system watches order folders on local or network storage, tracks every image through designer -> Need QC -> QC In Progress -> QC Completed -> Final QC, and gives Shift Incharge/Admin users live dashboards, flags, logs, and performance reports.

Each main client order can contain multiple category orders. Progress is measured at the QC Completed checkpoint; Final QC is an additive overlay before main-level Ready to Upload.

**For AI agents / Codex:** start with [AGENTS.md](AGENTS.md), then read the documents in [docs/](docs/).

## Stack

| Package | Tech | Role |
|---------|------|------|
| `apps/web` | Next.js 15 + Prisma + PostgreSQL (local on-prem or Supabase hosted) | Dashboards, API routes, auth, state engine |
| `apps/watch-agent` | Node.js + chokidar | Order-folder filesystem watcher and reconciliation trigger |
| `packages/shared-types` | TypeScript | Shared workflow/event types |

The original plan mentioned a .NET watch service. The current MVP uses a Node watch-agent and PostgreSQL through Prisma.

## Main Routes

Post-login defaults: **Shift Incharge** / **Accounts** → `/shift-incharge/shift-dashboard`; **Admin** → `/admin/overview`.

| Role | Route | Purpose |
|------|-------|---------|
| Shift Incharge | `/shift-incharge/shift-dashboard` | Shift-level KPIs, roster, order/employee views (default landing page) |
| Shift Incharge | `/shift-incharge/production` | Live Workflow — file-level table, filters, flags, logs |
| Shift Incharge | `/shift-incharge/orders` | Main-order registration and nested Registered Orders management |
| Shift Incharge | `/shift-incharge/qc2` | QC2 Final Delivery — arrange QC-Completed files into `_Final Done`, delivery tree, inline rename |
| Shift Incharge | `/shift-incharge/time-tracking` | Batch-adjusted production/QC variance vs client targets |
| Shift Incharge | `/shift-incharge/clients` | Client registry and category target times |
| Shift Incharge | `/shift-incharge/performance` | Employee performance table (assignments, completions, working time, gap) |
| Accounts | `/shift-incharge/shift-dashboard` | Same SI dashboard (default landing; no SI Orders/QC2) |
| Accounts | `/shift-incharge/production` | Live Workflow (full write) |
| Accounts | `/admin/orders` | Admin Orders workspace (view-only) |
| Accounts | `/shift-incharge/clients` | Client registry and category target times |
| Accounts | `/shift-incharge/time-tracking` | Time tracking |
| Accounts | `/shift-incharge/performance` | Employee performance table |
| Admin | `/admin/overview` | Executive KPIs and attention queue |
| Admin | `/admin/shift-dashboard` | Same shift dashboard as shift_incharge |
| Admin | `/admin/workflow` | Read-only Live Workflow investigation |
| Admin | `/admin/orders` | Order analysis |
| Admin | `/admin/issues` | Shift issues, reverts, and review queue |
| Admin | `/admin/qc2` | QC2 Final Delivery — same panel as shift_incharge |
| Admin | `/admin/performance` | Employee performance table (assignments, completions, working time, gap) |
| Admin | `/admin/employees` | Employee performance |
| Admin | `/admin/roster` | Weekly roster import and comparison |
| Admin | `/admin/overtime` | Overtime sessions, approval, and export |
| Admin | `/admin/clients` | Client registry |
| Admin | `/admin/time-tracking` | Time tracking with client rollup |

Legacy redirects: `/shift-incharge/shift` → `/shift-incharge/shift-dashboard`; `/shift-incharge/hourly` → `/shift-incharge/performance`; `/admin/shifts` → `/admin/performance`.

## Quick Start

```bash
pnpm install
pnpm db:migrate:deploy
pnpm db:audit
pnpm db:seed
pnpm dev
```

Copy `apps/web/.env.example` to `apps/web/.env.local` and set PostgreSQL connection strings before running migrations. For local Postgres, see [docs/DATABASE-OPERATIONS.md#local-postgresql-on-prem](docs/DATABASE-OPERATIONS.md#local-postgresql-on-prem). For Supabase, see [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md).

Run the watch agent in a second terminal:

```bash
pnpm dev:agent
```

Open http://localhost:3000.

## Seeded Data

`pnpm db:seed` creates:

- Real employee records from `apps/web/prisma/data/production-department-employees.csv`, with `apps/web/src/lib/employee-directory.ts` as fallback seed data
- Admin users for Assistant Production Managers and Shift Operation Managers
- Shift Incharge users for Shift Incharge employees
- Accounts users for Deputy Manager designation (e.g. Abu Sayem / `2057`)
- Compatibility users: `Admin 1`, `Admin 2`, `Shift Incharge 1` through `Shift Incharge 6`
- Password for all seeded users: `password`
- Client/category target-time rows from `apps/web/prisma/data/client-category-target-times.csv`

Login uses Employee ID, then auto-fills name and designation from the employee table. Designer designations are not allowed to sign in.

| Employee ID | Name | Role |
|-------------|------|------|
| `1074` | Fathul Ahmed Rakib | admin |
| `1003` | Sakil Khan | admin |
| `1028` | Raju Ahmed | admin |
| `1032` | Md. Mizanur Rahman Riyad | shift_incharge |
| `2057` | Abu Sayem | accounts (Deputy Manager) |

## Order Registration Workflow

1. Open **Shift Incharge -> Orders**.
2. Paste the main client order folder path and load its tree.
3. Select the client.
4. Select **Add Order Category**.
5. Enter the `_Final Done` folder path for the main order.
6. Paste the category folder path from the tree. This category folder becomes the tracked production order.
7. Scan the category folder to count tracked image files.
8. Select the order category from the client/category target-time master data.
9. Production time, QC time, and client average time are filled from the selected category and can be adjusted.
10. Assign designers and QC from searchable employee selectors.
11. Push to Production, then add the next category from the same main folder if needed.

Each category is linked to a `MainOrder` record. The app creates per-category Final Done folders at `_Final Done/<main order name>/Tiff/<category name>`.

On registration, the app creates:

```text
OrderFolder/
├── raw images
├── Designer Name_ID/
├── _Need_QC/
│   └── _CH_QC Name_ID_QC/
├── _Need_Correction/
└── _QC_Done/
```

QC folders are created inside `_Need_QC`, not directly in the order root.

## File Workflow

```text
not_started
  -> in_progress
  -> need_qc
  -> qc_in_progress
  -> completed (QC Completed)

QC2 Final Delivery (manual arrange): _QC_Done files move into _Final Done,
Final QC overlay hasFinalQc = true (QC Completed + Final QC),
category/main order status -> final_qc,
then Complete QC2 -> final_qc_completed

qc_in_progress -> need_correction -> in_progress
qc_in_progress -> need_qc + qc_revert
```

Key rules:

- Files start as `not_started` inside the tracked order category folder.
- Moving/copying an image into a designer folder changes it to `in_progress`.
- Moving a matching edited file into `_Need_QC` (any subfolder except QC folders) changes it to `need_qc`.
- Files inside `_Need_QC/_CH_<QC Name>_<ID>_QC` are `qc_in_progress`.
- Moving a QC In Progress file into `_Need_Correction` changes it to `need_correction`.
- Moving a Need Correction file back to a designer folder changes it to `in_progress`.
- Moving a QC In Progress file into `_QC_Done` changes it to `completed` (displayed as **QC Completed**); the category order becomes `qc_done` when all files are complete.
- QC2 (Final Delivery): from the **QC2** page, pressing **Arrange to Final Done** on a QC-Completed category moves its `_QC_Done` files into `_Final Done/<main order>/Tiff/<category>/...`, recreating the client's original subfolder structure. Each arranged file gets `hasFinalQc: true` (displayed as **QC Completed + Final QC**) while initially remaining `completed`; the category becomes `final_qc`, and the main order becomes `final_qc` once all categories are arranged. Delivered files can be renamed in place from the delivery tree.
- **Complete QC2** is a separate per-category action after every file has Final QC. It records `finalQcCompletedAt` and changes eligible workflow items and the category to `final_qc_completed`.
- Ready to Upload is a manual **main-order** action on the Registered Orders page after every category has completed QC2.
- Invalid folder moves keep the last correct primary status and add secondary `wrong_folder`.
- Same-basename supported image replacements update the displayed filename/extension without creating a duplicate workflow item.

There is no active `claimed` status and no active `in_qc` status.

## Target Editing Time

Target edit time is stored in `client_category_target_times`.

Matching rule:

```text
client_name + image_category -> target_minutes_per_image
```

Matching is case-insensitive through normalized keys. If no target row exists, the workflow item gets a `missing_target_time` flag and the system does not guess a value.

## Inventory and Progress

- Initial image inventory is captured at registration per category order.
- `orders.total_image_count` is set from the initial scan.
- `_Notes` and `_Dont Touch` folders are ignored by inventory/tracking.
- If a new image is later added to the tracked order category root, it becomes `not_started`, gets `newly_added`, and increments `total_image_count`.
- Category progress is `qc_completed_count / total_image_count` and caps at 100% at QC Completed.
- Final QC does not increase progress beyond 100%.
- Main order progress is the weighted average of category QC progress.

## Realtime Performance

The Shift Dashboard derives live pace from workflow state updated by the watch agent; it does not refresh or persist hourly performance buckets.

- Active edit time starts at `in_progress_at`.
- Completed edit time ends at `need_qc_at`.
- Active production/QC files are compared to their target/order average time.
- Visible statuses: `slow`, `active`, `pro_active`.

## Validation

```bash
pnpm test
pnpm lint
pnpm build
```

Integration tests require a seeded database.
