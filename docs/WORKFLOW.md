# Workflow & Business Rules

## Physical Workflow

1. A main client order folder contains one or more category folders.
2. Each category folder is registered as a separate tracked order and displayed as `Main Order - Category`.
3. Shift Incharge opens `/shift-incharge/orders`, loads the main folder tree, selects the client, enters the `_Final Done` path, adds an order category, scans it, assigns designers/QC, and pushes it to production.
4. The app creates `_Need_QC`, `_Need_Correction`, and `_QC_Done` inside the tracked category folder.
5. Assigned designer folders use `Name_ID` at the category root and inside `_Need_QC`.
6. Assigned QC folders use `_CH_QC Name_ID_QC` inside `_Need_QC`.
7. Designers move/copy raw images into designer folders: `not_started` -> `in_progress`.
8. Designers submit edited files into `_Need_QC` or `_Need_QC/Designer Name_ID`: `in_progress` -> `need_qc`.
9. QC moves files into `_Need_QC/_CH_QC Name_ID_QC`: `need_qc` -> `qc_in_progress`.
10. QC can reject by moving a QC In Progress file into `_Need_Correction`: `qc_in_progress` -> `need_correction`.
11. Corrected files return to a designer folder: `need_correction` -> `in_progress`.
12. QC can accept by moving a QC In Progress file into `_QC_Done`: `qc_in_progress` -> `completed`.
13. When all category files are `completed`, the category order becomes `qc_done`.
14. Final QC is detected when completed files appear in the saved `_Final Done/<main order>` folder: `completed` -> `final_qc`.
15. Ready to Upload is a manual order action after every file is `final_qc`; it records user and timestamp.

There is no active `claimed` status and no active `in_qc` status.

## Folder Layout

```text
CategoryFolder/
|-- raw images and instruction files
|-- Designer Name_ID/
|-- _Need_QC/
|   |-- Designer Name_ID/
|   `-- _CH_QC Name_ID_QC/
|-- _Need_Correction/
`-- _QC_Done/

_Final Done/
`-- Main Order Name/
```

Folder name matching is case-insensitive and accepts spaces/underscores for system folders:

- Designer: `Name_ID`, for example `Abul Kalam_1474`.
- QC check folder: `_CH_Name_ID_QC`, for example `_CH_Md. Saydul Islam_1060_QC`.
- Legacy QC folder labels like `Name_ID_QC` are still parsed for compatibility.
- Need QC: `_Need_QC` or legacy `Need_QC` / `Need QC`.
- Need Correction: `_Need_Correction` or legacy `Need_Correction` / `Need Correction`.
- QC Done: `_QC_Done`; legacy `_Done` is still parsed but new registrations create `_QC_Done`.
- Final Done: `_Final Done/<main order name>`.

Files anywhere under `_Need_QC` are `need_qc` unless they are inside a QC-owned `_CH_<Name>_<ID>_QC` folder. Designer subfolders under `_Need_QC` are allowed, but if a file enters a designer subfolder that does not match the item's assigned designer, the item stays `need_qc` and receives `wrong_folder`. The wrong-folder state clears when the file is reconciled in the correct designer subfolder or another valid Need QC location.

## State Diagram

```mermaid
stateDiagram-v2
  [*] --> not_started
  not_started --> in_progress: file enters designer folder
  in_progress --> need_qc: edited file enters _Need_QC
  need_qc --> qc_in_progress: file enters _Need_QC/_CH_QC folder
  qc_in_progress --> need_qc: QC revert to _Need_QC with qc_revert flag
  qc_in_progress --> need_correction: file enters _Need_Correction
  need_correction --> in_progress: correction returns to designer folder
  qc_in_progress --> completed: file enters _QC_Done
  completed --> final_qc: file appears in _Final Done
  in_progress --> not_started_reverted: valid revert to order root
```

## Order Statuses

| Scope | Status | Meaning |
|-------|--------|---------|
| Category order | `not_started` | No tracked work has begun |
| Category order | `in_progress` | At least one file is active before category completion |
| Category order | `qc_done` | Every category file is `completed` in `_QC_Done` |
| Main/category display | `final_qc` | Every category file is detected in `_Final Done/<main order>` |
| Main/category display | `ready_to_upload` | Manual approval after Final QC |

## Transition Rules

| Transition | Trigger | Notes |
|------------|---------|-------|
| `not_started` -> `in_progress` | Image appears in a designer folder | Sets `claimedAt` and `inProgressAt` |
| `in_progress` -> `need_qc` | Matching edited file appears in `_Need_QC` or designer submission folder | Basename match allows extension changes |
| `need_qc` -> `qc_in_progress` | File appears in `_Need_QC/_CH_QC Name_ID_QC` | QC timer starts and clears `qc_revert` |
| `qc_in_progress` -> `need_qc` + `qc_revert` | QC file returns to `_Need_QC` or a designer folder under `_Need_QC` | Adds `qc_revert` flag and QC revert log |
| `qc_in_progress` -> `need_correction` | QC file appears in `_Need_Correction` | Adds correction flag/log |
| `need_correction` -> `in_progress` | Corrected file appears in a designer folder | Reclaim fields update the correction log |
| `qc_in_progress` -> `completed` | Final first-QC file appears in `_QC_Done` | Requires filename consistency with the QC file |
| `completed` -> `final_qc` | File appears in `_Final Done/<main order>` | Detected by reconciliation |

Invalid destination moves keep the last correct primary status and add secondary `wrong_folder`.

## Matching Rules

| Stage | Match Type |
|-------|------------|
| Designer folder | Raw basename |
| Need QC | Basename only; extension may change |
| QC folder | Basename; supported image extension may change |
| Need Correction | Full filename against QC file |
| _QC_Done | Basename against QC file; supported image extension may change |
| _Final Done | Basename match against completed workflow item |

## Inventory And Progress

On Push to Production:

1. Recursively scan the tracked order category folder for image files.
2. Exclude files already inside pipeline/system folders, `_Notes`, and `_Dont Touch` folders.
3. Create one `WorkflowItem` per raw basename with `not_started`.
4. Save `orders.total_image_count`.
5. Create system and assignment folders.
6. Create `_Final Done/<main order>` inside the supplied final-done root.

Progress is:

```text
(completed + final_qc) / total_image_count
```

If a later supported image file has the same basename but a different extension, the same workflow item is retained and the displayed filename/extension updates to the latest detected file. This does not create a duplicate item or reset assignment, timing, flags, or history.

## Reconciliation

Disk is authoritative during reconciliation. The category folder is watched live by the agent. The saved `_Final Done/<main order>` folder is currently checked during reconciliation; adding multi-path live watches for final-done folders remains a follow-up task.

| Physical Location | Result |
|-------------------|--------|
| Order root | `not_started` or valid revert |
| Designer folder | `in_progress` only from `not_started` or `need_correction`; otherwise `wrong_folder` |
| Need QC | `need_qc` from `in_progress`; `need_qc` + `qc_revert` from `qc_in_progress` |
| QC folder under Need QC | `qc_in_progress` only from `need_qc`; clears `qc_revert`; otherwise `wrong_folder` |
| Need Correction | `need_correction` only from `qc_in_progress`; otherwise `wrong_folder` |
| _QC_Done | `completed` only from `qc_in_progress`; otherwise `wrong_folder` |
| _Final Done | `final_qc` only from `completed`; otherwise `wrong_folder` |

Opening local files in Photos, Paint, or Photoshop is not part of the active workflow.

