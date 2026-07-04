# Implementation Status

Last updated: 2026-07-04.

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

The active workflow is folder-event based. Local file-open detection, clipboard detection, and Z: access/read detection are not used as primary workflow triggers.

## Feature Checklist

| Feature | Status | Notes |
|---------|--------|-------|
| Register order | Done | Orders page contains New Order form |
| Live Workflow | Done | Separate `/shift-incharge/production` page |
| Registered order management | Done | Separate `/shift-incharge/orders` page |
| Auto-create system folders | Done | `_Need_QC`, `_Need_Correction`, `_Done` |
| Assign designers | Done | Creates/removes designer folders |
| Assign QC | Done | Creates/removes QC folders inside `_Need_QC` |
| Manual matching QC folder discovery | Done | Valid manually-created QC folders are accepted by folder naming rules |
| Watch order folders | Done | `apps/watch-agent` polls active watches and posts events |
| Designer state | Done | Designer folder entry -> `in_progress` |
| Need QC state | Done | Basename match, edit duration recorded |
| QC In Progress state | Done | QC folder entry -> `qc_in_progress` |
| Need Correction state | Done | Only current `qc_in_progress` files can become `need_correction` |
| Completed state | Done | _Done full filename match |
| Wrong folder secondary status | Done | Invalid destination keeps primary status and adds `wrong_folder` |
| Newly added files | Done | Root additions after registration become `not_started`, get `newly_added`, and increment total count |
| Revert/correction logs | Done | Order cards show Revert Log and Correction Log |
| Reconciliation | Done | Maps disk location to active status |
| Realtime UI | Done | SSE refresh |
| Real employees | Done | Seeded from `employee-directory.ts` |
| Client/category target times | Done | Seeded from CSV into `client_category_target_times` |
| Hourly performance | Done | 8 rolling 5-minute buckets comparing edit time to target/order average |
| Watch-agent tests | Missing | No dedicated test suite |
| UI rendering tests | Missing | No Playwright/React tests |

## Active Status Values

```text
not_started
in_progress
need_qc
need_correction
error_file_name
qc_in_progress
completed
critical_error
```

Secondary/flag-like values shown in UI include:

```text
wrong_folder
newly_added
missing_target_time
qc_revert
correction x N
```

## Data Notes

- `claimedAt` remains as a legacy/internal timestamp, set with `inProgressAt` during designer-folder entry.
- `inQcAt` remains as a legacy/internal timestamp; active QC status uses `qcInProgressAt`.
- Local-open fields remain in `WorkflowItem` but are inactive.
- Weekly shift labels in the Orders selector are currently backed by `weekly-shift-roster.ts`.
- Client/category target time is backed by `ClientCategoryTargetTime` with unique normalized client/category keys.

## Refactor Review

No implementation-code refactor was performed in the documentation pass dated 2026-07-04 because the explicit instruction was to update Markdown only and not change code. Current refactor opportunities:

1. Extract shared Order UI selector components from `/shift-incharge/orders/page.tsx`.
2. Move weekly shift roster from static frontend helper into a DB-backed import flow.
3. Remove or migrate legacy local-file-open columns after confirming no reports depend on them.
4. Add watch-agent unit tests and UI smoke tests.

## Verification Commands

```bash
pnpm test
pnpm lint
pnpm build
```
