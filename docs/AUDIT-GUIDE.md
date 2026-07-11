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
pnpm db:audit
```

Expected result: web tests pass (263), watch-agent tests pass (62), lint and build pass,
and the database audit reports zero failed integrity checks.

## Performance Checks

Use production mode for LCP checks; `next dev` compile time can hide the real bottleneck.

```bash
pnpm build
pnpm --filter @production-tracker/web start
```

For bundle analysis, set `ANALYZE=true` before building the web app. In PowerShell:

```powershell
$env:ANALYZE="true"; pnpm --filter @production-tracker/web build
```

Record the LCP element and dashboard API timing for `/shift-incharge/shift-dashboard`.
See [Performance Notes](PERFORMANCE.md) for the latest shift-dashboard findings.

## Manual Smoke Test

1. Start web: `pnpm dev`.
2. Start agent: `pnpm dev:agent`.
3. Login as `Md. Mizanur Rahman Riyad_1032` / `password` or `Shift Incharge 1` / `password`.
4. Confirm landing page is **Shift Dashboard** (`/shift-incharge/shift-dashboard`).
5. Open roster drawer; confirm on-duty counts and Shift A/B/C cards load.
6. Switch Orders / Employees tabs and KPI sub-tabs (file status, orders, employees).
7. Open **Orders**.
5. Paste a main client order folder path, load its tree, select the client, and enter the `_Final Done` root path.
6. Add an order category from the tree, scan it, select client/category target time, and assign designers/QC.
7. Push to Production and confirm system folders plus `_Final Done/<main order>/Tiff/<category>`.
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
25. Open **QC2 Final Delivery**; confirm the QC-Completed category appears with a pending-arrange count.
26. Press **Preview** and confirm the planned moves list the correct `_Final Done` subfolder targets without touching disk.
27. Press **Arrange to Final Done**; confirm files move from `_QC_Done` into the correct `_Final Done/<main order>/Tiff/<category>/...` subfolders, files show **QC Completed + Final QC**, `hasFinalQc` is true, and the category becomes `final_qc`.
28. Expand the delivery folder tree, hover a file, and rename it; confirm the file is renamed on disk, `finalQcFileName`/`finalQcRelativePath`/`deliveryFileName` update, and Final QC is preserved after a reconcile.
29. Repeat arrange for all categories under the main order and confirm the main order becomes `final_qc`, then use **Ready to Upload** on the main order panel.
30. Confirm main order status becomes `ready_to_upload`.
31. Open **Time Tracking**; confirm three tabs load and main-order combined view works when all categories are selected.

## Business Rules To Verify

| Rule | Expected |
|------|----------|
| Designer folder entry | `not_started` -> `in_progress` |
| Need QC paste | `in_progress` -> `need_qc` |
| QC folder entry | `need_qc` -> `qc_in_progress` |
| Need Correction paste | Only `qc_in_progress` -> `need_correction` |
| Need Correction reclaim | Only `need_correction` -> `in_progress` through designer folder |
| _QC_Done paste | Only `qc_in_progress` -> `completed` (UI: QC Completed) |
| _Final Done detection | Only `completed` in the correct client subfolder -> `hasFinalQc: true` (UI: QC Completed + Final QC); status stays `completed` |
| QC2 Arrange | QC-Completed category: `_QC_Done` files move into `_Final Done` (client subfolders preserved); category -> `final_qc`; idempotent on re-run |
| QC2 Arrange preflight | Blocks on missing `_Final Done` path, incomplete QC, missing source, or ambiguous duplicate basenames |
| QC2 Rename | Delivered file renamed in place; delivery fields updated; `baseName` and `hasFinalQc` preserved; conflicts/invalid names rejected |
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
| QC2 delivery helpers | `apps/web/src/lib/qc2-delivery.ts` |
| QC2 arrange engine | `apps/web/src/lib/qc2-arrange.ts` |
| QC2 rename engine | `apps/web/src/lib/qc2-rename.ts` |
| QC2 panel summaries | `apps/web/src/lib/qc2-summary.ts` |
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
2. Does designer flow match `docs/WORKFLOW.md` (`not_started` at order root -> `in_progress` in designer folder -> `need_qc`)?
3. Does reconciliation map designer folders to `in_progress` and QC folders to `qc_in_progress`?
4. Are QC folders created/accepted inside `_Need_QC`?
5. Does `_QC_Done` require a matching QC file?
6. Does target time come from client/category master data?
7. Does realtime employee pace compare active production/QC work against the correct target/order average?
8. Does Live Workflow refresh after each transition?
9. Does the Orders page show nested main-order panels with category cards and main-level Ready to Upload?
10. Are CSV-backed target times seeded and visible from `/api/client-target-times`?
11. Are imported weekly shift assignments present for the expected roster period, and does the Orders employee selector fall back safely when no DB roster row exists?
12. Does Final QC remain additive (`hasFinalQc`) rather than replacing `status: completed`?
13. Does QC2 Arrange preserve the client's original subfolder structure and only mark Final QC when files land in the correct subfolder?
14. Is QC2 Arrange idempotent and safe to re-run, with each run recorded in `Qc2ArrangeRun`?
15. Does QC2 Rename keep `baseName` unchanged so reconciliation never clears Final QC, and is each rename recorded in `Qc2RenameLog`?

## Known Gaps

- Browser rendering has no automated smoke-test suite.
- API route handlers are mostly covered through integration behavior, not isolated HTTP tests.
- React dashboard rendering is not covered by automated tests.
- Employee master data has a stored CSV import path, although Admin upload/active-status management is still missing.
- Weekly shift roster import exists for Week 28_2026, but the generic upload/import workflow is not complete and static fallback data remains.
- Browser rendering still needs an automated Playwright smoke suite.

## CSV/Data Verification

1. Confirm `apps/web/prisma/data/client-category-target-times.csv` parses with `pnpm test`.
2. Run `pnpm db:seed` in a disposable or backed-up database and confirm `ClientCategoryTargetTime` rows exist.
3. For Week 28_2026 roster data, run `pnpm db:import-shifts` only after confirming the CSV file and target database.
4. Confirm `WeeklyShiftAssignment` rows store Shift C overnight windows with the next-day end time.
5. Check the Orders employee selector for DB-backed shift labels, then confirm static fallback labels still appear for employees without imported roster rows.

