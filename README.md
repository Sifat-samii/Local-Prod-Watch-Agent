# Production Tracker

On-prem image-editing production workflow tracker. The system watches order folders on local or network storage, tracks every image through the designer -> Need QC -> QC In Progress -> _Done flow, and gives Shift Incharge/Admin users live dashboards, flags, logs, and performance reports.

**For AI agents / Codex:** start with [AGENTS.md](AGENTS.md), then read the documents in [docs/](docs/).

## Stack

| Package | Tech | Role |
|---------|------|------|
| `apps/web` | Next.js 15 + Prisma + SQLite | Dashboards, API routes, auth, state engine |
| `apps/watch-agent` | Node.js + chokidar | Order-folder filesystem watcher and reconciliation trigger |
| `packages/shared-types` | TypeScript | Shared workflow/event types |

The original plan mentioned a .NET watch service and PostgreSQL. The current MVP uses a Node watch-agent and SQLite.

## Main Routes

| Role | Route | Purpose |
|------|-------|---------|
| Shift Incharge | `/shift-incharge/production` | Live Workflow only |
| Shift Incharge | `/shift-incharge/orders` | New Order and Registered Orders management |
| Shift Incharge | `/shift-incharge/shift` | Shift dashboard |
| Shift Incharge | `/shift-incharge/hourly` | Rolling employee performance report |
| Admin | `/admin/orders` | Order analysis |
| Admin | `/admin/employees` | Employee performance |
| Admin | `/admin/shifts` | Shift overview |

## Quick Start

```bash
pnpm install
pnpm db:push
pnpm db:seed
pnpm dev
```

Run the watch agent in a second terminal:

```bash
pnpm dev:agent
```

Open http://localhost:3000.

## Seeded Data

`pnpm db:seed` creates:

- Real employee records from `apps/web/src/lib/employee-directory.ts`
- Admin users for Shift Operation Managers
- Shift Incharge users for Shift Incharge employees
- Compatibility users: `Admin 1`, `Admin 2`, `Shift Incharge 1` through `Shift Incharge 6`
- Password for all seeded users: `password`
- Client/category target-time rows from `apps/web/prisma/data/client-category-target-times.csv`

Example login:

| Username | Role |
|----------|------|
| `Sakil Khan_1003` | admin |
| `Raju Ahmed_1028` | admin |
| `Md. Mizanur Rahman Riyad_1032` | shift_incharge |
| `Admin 1` | admin |
| `Shift Incharge 1` | shift_incharge |

## Order Registration Workflow

1. Open **Shift Incharge -> Orders**.
2. Enter the order folder name/path and preview scan.
3. Select client and order category from the target-time master data.
4. The order average edit time is filled from the matching client/category target time and can be adjusted.
5. Assign designers and QC from searchable employee selectors.
6. Push to Production.

On registration, the app creates:

```text
OrderFolder/
├── raw images
├── Designer Name_ID/
├── _Need_QC/
│   └── QC Name_ID_QC/
├── _Need_Correction/
└── _Done/
```

QC folders are created inside `_Need_QC`, not directly in the order root.

## File Workflow

```text
not_started
  -> in_progress
  -> need_qc
  -> qc_in_progress
  -> completed

qc_in_progress -> need_correction -> in_progress
qc_in_progress -> need_qc + qc_revert
```

Key rules:

- Files start as `not_started` in the main order folder.
- Moving/copying an image into a designer folder changes it to `in_progress`.
- Moving a matching edited file into `_Need_QC` changes it to `need_qc`.
- Moving a Need QC file into a QC folder under `_Need_QC` changes it to `qc_in_progress`.
- Moving a QC In Progress file into `_Need_Correction` changes it to `need_correction`.
- Moving a Need Correction file back to a designer folder changes it to `in_progress`.
- Moving a QC In Progress file into `_Done` changes it to `completed`.
- Invalid folder moves keep the last correct primary status and add secondary `wrong_folder`.

There is no active `claimed` status and no active `in_qc` status.

## Target Editing Time

Target edit time is stored in `client_category_target_times`.

Matching rule:

```text
client_name + image_category -> target_minutes_per_image
```

Matching is case-insensitive through normalized keys. If no target row exists, the workflow item gets a `missing_target_time` flag and the system does not guess a value.

## Inventory and Progress

- Initial image inventory is captured at registration.
- `orders.total_image_count` is set from the initial scan.
- If a new image is later added to the order root, it becomes `not_started`, gets `newly_added`, and increments `total_image_count`.
- Progress is `completed / total_image_count`.

## Hourly Performance

For development, the Performance Report page uses 8 rolling buckets of 5 minutes each. Production can widen this to hourly buckets later.

- Active edit time starts at `in_progress_at`.
- Completed edit time ends at `need_qc_at`.
- Each file is compared to its own target/order average edit time.
- Statuses: `slow`, `active`, `pro_active`.

## Validation

```bash
pnpm test
pnpm lint
pnpm build
```

Integration tests require a seeded database.
