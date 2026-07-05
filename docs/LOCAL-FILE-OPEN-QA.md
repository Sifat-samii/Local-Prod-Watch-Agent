# Designer In Progress QA

This file intentionally replaces the old local-file-open QA checklist. The active system no longer depends on detecting Photos, Paint, Photoshop, clipboard activity, local paste, or network-share access time for `in_progress`.

## Current Rule

```text
Image appears in a designer folder -> in_progress
```

## Manual QA

1. Start `pnpm dev`.
2. Start `pnpm dev:agent`.
3. Open **Orders**.
4. Register an order with raw images.
5. Select a client and category with a target editing time.
6. Assign designer `Abul Kalam_1474`.
7. Assign QC `Md. Saydul Islam_1060_QC`.
8. Push to Production.
9. Confirm system folders exist:
   - `_Need_QC`
   - `_Need_QC/Md. Saydul Islam_1060_QC`
   - `_Need_Correction`
   - `_QC_Done`
10. Move/copy `photo.jpg` or `photo.psd` into `Abul Kalam_1474`.
11. Confirm Live Workflow shows `in_progress`.
12. Confirm `inProgressAt` is populated in the database.
13. Paste a matching edited file into `_Need_QC`.
14. Confirm status changes to `need_qc`.
15. Move the Need QC file into `_Need_QC/Md. Saydul Islam_1060_QC`.
16. Confirm status changes to `qc_in_progress`.
17. Move the QC file into `_Need_Correction`.
18. Confirm status changes to `need_correction`.

## Negative Checks

| Case | Expected |
|------|----------|
| Non-image file in designer folder | Ignored |
| Image with unknown basename | `error_file_name` or no valid transition |
| Local Photos/Paint/Photoshop open | No status change required |
| File goes to an invalid folder | Primary status remains and `wrong_folder` appears |
| Missing client/category target time | `missing_target_time` appears |

## Notes

The Prisma schema still contains legacy local-open fields, but the active workflow does not use them. Do not reintroduce local file-open detection as the primary In Progress trigger without updating `WORKFLOW.md`, `ARCHITECTURE.md`, tests, and audit steps.
