# Audit Guide

Use this when onboarding or reviewing the system.

## Prerequisites

```bash
cd "e:\Cursor projects\Production_Tracker"
pnpm install
pnpm db:push
pnpm db:seed
```

## Automated Checks

```bash
pnpm test
pnpm lint
pnpm build
```

Expected result: tests pass, lint passes, build succeeds.

## Manual Smoke Test

1. Start web: `pnpm dev`.
2. Start agent: `pnpm dev:agent`.
3. Login as `Md. Mizanur Rahman Riyad_1032` / `password` or `Shift Incharge 1` / `password`.
4. Open **Orders**.
5. Paste a main client order folder path, load its tree, select the client, and enter the `_Final Done` root path.
6. Add an order category from the tree, scan it, select client/category target time, and assign designers/QC.
7. Push to Production and confirm system folders plus `_Final Done/<main order>/<category>`.
8. Optionally register a second category under the same main folder and confirm the nested Registered Orders panel shows both categories under one main order.
9. Open **Live Workflow**.
10. Move/copy a raw image into `Abul Kalam_1474`.
11. Confirm status becomes `in_progress`.
12. Paste a matching edited file into `_Need_QC`.
13. Confirm status becomes `need_qc`.
14. Move the Need QC file into `_Need_QC/_CH_Md. Saydul Islam_1060_QC`.
15. Confirm status becomes `qc_in_progress`.
16. Optional rejection: move the QC file into `_Need_Correction`.
17. Confirm status becomes `need_correction` with a correction flag/log.
18. Move the correction file back into a designer folder and confirm it becomes `in_progress`.
19. Move a `not_started` file into `_Need_QC` and confirm the primary status remains `not_started` with secondary `wrong_folder`.
20. Add a new image to the order root and confirm it becomes `not_started` with `newly_added` and increments total count.
21. For accepted first-QC work, move the QC file into `_QC_Done`.
22. Confirm status becomes `completed` and the UI shows **QC Completed**.
23. Open Revert Log and Correction Log from the category card on **Orders**.
24. Complete all files and confirm category status becomes `qc_done`; progress bar should reach 100%.
25. Move/copy completed files into `_Final Done/<main order>/<category>` and run reconciliation.
26. Confirm files keep `status: completed`, show **QC Completed + Final QC**, and `hasFinalQc` is true.
27. Repeat for all categories under the main order, then use **Ready to Upload** on the main order panel.
28. Confirm main order status becomes `ready_to_upload`.

## Business Rules To Verify

| Rule | Expected |
|------|----------|
| Designer folder entry | `not_started` -> `in_progress` |
| Need QC paste | `in_progress` -> `need_qc` |
| Need QC wrong designer subfolder | Stays `need_qc` and shows secondary `wrong_folder`; clears when moved to the correct designer folder |
| QC folder entry | `need_qc` -> `qc_in_progress` |
| Need Correction paste | Only `qc_in_progress` -> `need_correction` |
| Need Correction reclaim | Only `need_correction` -> `in_progress` through designer folder |
| _QC_Done paste | Only `qc_in_progress` -> `completed` (UI: QC Completed) |
| _Final Done detection | Only `completed` -> `hasFinalQc: true` (UI: QC Completed + Final QC); status stays `completed` |
| Category progress | Reaches 100% when all files are QC Completed; Final QC does not increase progress |
| Main order progress | Weighted average of category QC progress |
| Ready to Upload | Main-order panel only; requires all categories to have every file at Final QC |
| Invalid folder move | Primary status stays unchanged and secondary `wrong_folder` appears |
| Newly added root file | New item stays `not_started`, gets `newly_added`, and increments order total |
| QC revert | `qc_in_progress` -> `need_qc` with `qc_revert` flag and QC revert log |
| Unknown Need QC basename | `error_file_name` flag |
| Unknown QC/RTD file | `critical_error` flag |
| Target time missing | `missing_target_time` flag |
| Revert to order root | Reset to `not_started` when revert rules match |
| Same-basename extension replacement | Updates displayed filename/extension and does not create a duplicate item |

## Code Audit Paths

| Concern | File |
|---------|------|
| State transitions | `apps/web/src/lib/state-engine.ts` |
| Agent event routing | `apps/web/src/lib/event-router.ts` |
| Disk reconciliation | `apps/web/src/lib/order-reconcile.ts` |
| Folder parsing | `apps/web/src/lib/folder-utils.ts` |
| Order progress + labels | `apps/web/src/lib/order-progress.ts` |
| Main order grouping | `apps/web/src/lib/main-order.ts` |
| Folder creation | `apps/web/src/lib/designer-folders.ts` |
| Target time matching | `apps/web/src/lib/client-target-times.ts` |
| Employee assignment | `apps/web/src/lib/employee-directory.ts` |
| Weekly shift assignment lookup | `apps/web/src/lib/weekly-shift-assignments.ts` |
| Weekly shift static fallback | `apps/web/src/lib/weekly-shift-roster.ts` |
| Reverts | `apps/web/src/lib/workflow-reset.ts`, `apps/web/src/lib/revert-log.ts` |
| Agent watcher | `apps/watch-agent/src/index.ts` |
| Shared statuses | `packages/shared-types/src/index.ts` |

## Audit Questions

1. Does code match `docs/WORKFLOW.md`?
2. Are there any remaining active `claimed` or `in_qc` statuses?
3. Does reconciliation map designer folders to `in_progress` and QC folders to `qc_in_progress`?
4. Are QC folders created/accepted inside `_Need_QC`?
5. Does `_QC_Done` require a matching QC file?
6. Does target time come from client/category master data?
7. Does hourly performance compare against the correct target/order average?
8. Does Live Workflow refresh after each transition?
9. Does the Orders page show nested main-order panels with category cards and main-level Ready to Upload?
10. Are CSV-backed target times seeded and visible from `/api/client-target-times`?
11. Are imported weekly shift assignments present for the expected roster period, and does the Orders employee selector fall back safely when no DB roster row exists?
12. Does Final QC remain additive (`hasFinalQc`) rather than replacing `status: completed`?

## Known Gaps

- Watch-agent runtime behavior has no dedicated unit tests.
- API route handlers are mostly covered through integration behavior, not isolated HTTP tests.
- React dashboard rendering is not covered by automated tests.
- Employee master data has a stored CSV import path, although Admin upload/active-status management is still missing.
- Weekly shift roster import exists for Week 28_2026, but the generic upload/import workflow is not complete and static fallback data remains.
- There is no Prisma migration baseline yet.

## CSV/Data Verification

1. Confirm `apps/web/prisma/data/client-category-target-times.csv` parses with `pnpm test`.
2. Run `pnpm db:seed` in a disposable or backed-up database and confirm `ClientCategoryTargetTime` rows exist.
3. For Week 28_2026 roster data, run `pnpm db:import-shifts` only after confirming the CSV file and target database.
4. Confirm `WeeklyShiftAssignment` rows store Shift C overnight windows with the next-day end time.
5. Check the Orders employee selector for DB-backed shift labels, then confirm static fallback labels still appear for employees without imported roster rows.

