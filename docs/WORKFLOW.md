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
12. QC can accept by moving a QC In Progress file into `_QC_Done`: `qc_in_progress` -> `completed` (displayed as **QC Completed**).
13. When all category files are `completed`, the category order becomes `qc_done`.
14. Final QC is detected when completed files appear in the saved `_Final Done/<main order>/<category>` folder. The workflow item keeps `status: completed` and sets `hasFinalQc: true` (displayed as **QC Completed + Final QC**).
15. Ready to Upload is a manual **main-order** action after every file in every category has Final QC; only the main order status becomes `ready_to_upload`.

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
    `-- Category Name/
```

Folder name matching is case-insensitive and accepts spaces/underscores for system folders:

- Designer: `Name_ID`, for example `Abul Kalam_1474`.
- QC check folder: `_CH_Name_ID_QC`, for example `_CH_Md. Saydul Islam_1060_QC`.
- Legacy QC folder labels like `Name_ID_QC` are still parsed for compatibility.
- Need QC: `_Need_QC` or legacy `Need_QC` / `Need QC`.
- Need Correction: `_Need_Correction` or legacy `Need_Correction` / `Need Correction`.
- QC Done: `_QC_Done`; legacy `_Done` is still parsed but new registrations create `_QC_Done`.
- Final Done: `_Final Done/<main order name>/<category name>` (per category order).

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
  note right of completed
    Final QC is additive via hasFinalQc
    while status stays completed
  end note
  in_progress --> not_started_reverted: valid revert to order root
```

## Order Statuses

| Scope | Status | Meaning |
|-------|--------|---------|
| Main order | `not_started` | No tracked work has begun in any category |
| Main order | `in_progress` | At least one category has active QC progress |
| Main order | `qc_done` | Every category file has reached QC Completed |
| Main order | `final_qc` | Every category file has Final QC (`hasFinalQc`) |
| Main order | `ready_to_upload` | Manual approval after all categories reach Final QC |
| Category order | `not_started` | No tracked work has begun |
| Category order | `in_progress` | At least one file is active before category QC completion |
| Category order | `qc_done` | Every category file is `completed` in `_QC_Done` |
| Category order | `ready_to_upload` | Legacy orphan-only path; main-order categories use main-level Ready to Upload |

## File Display Statuses

| DB `WorkflowItem.status` | `hasFinalQc` | UI label |
|--------------------------|--------------|----------|
| `completed` | `false` | QC Completed |
| `completed` | `true` | QC Completed + Final QC |
| legacy `final_qc` | — | QC Completed + Final QC (migrated on reconcile/read) |

## Transition Rules

| Transition | Trigger | Notes |
|------------|---------|-------|
| `not_started` -> `in_progress` | Image appears in a designer folder | Sets `claimedAt` and `inProgressAt` |
| `in_progress` -> `need_qc` | Matching edited file appears in `_Need_QC` or designer submission folder | Basename match allows extension changes |
| `need_qc` -> `qc_in_progress` | File appears in `_Need_QC/_CH_QC Name_ID_QC` | QC timer starts and clears `qc_revert` |
| `qc_in_progress` -> `need_qc` + `qc_revert` | QC file returns to `_Need_QC` or a designer folder under `_Need_QC` | Adds `qc_revert` flag and QC revert log |
| `qc_in_progress` -> `need_correction` | QC file appears in `_Need_Correction` | Adds correction flag/log |
| `need_correction` -> `in_progress` | Corrected file appears in a designer folder | Reclaim fields update the correction log |
| `qc_in_progress` -> `completed` | Final first-QC file appears in `_QC_Done` | Requires filename consistency with the QC file; UI shows **QC Completed** |
| `completed` + `hasFinalQc: true` | File appears in `_Final Done/<main order>/<category>` | Detected by reconciliation; status stays `completed` |

Invalid destination moves keep the last correct primary status and add secondary `wrong_folder`.

## Matching Rules

| Stage | Match Type |
|-------|------------|
| Designer folder | Raw basename |
| Need QC | Basename only; extension may change |
| QC folder | Basename; supported image extension may change |
| Need Correction | Full filename against QC file |
| _QC_Done | Basename against QC file; supported image extension may change |
| _Final Done | Basename match against completed workflow item; sets `hasFinalQc: true` |

## Inventory And Progress

On Push to Production:

1. Recursively scan the tracked order category folder for image files.
2. Exclude files already inside pipeline/system folders, `_Notes`, and `_Dont Touch` folders.
3. Create one `WorkflowItem` per raw basename with `not_started`.
4. Save `orders.total_image_count`.
5. Create system and assignment folders.
6. Create `_Final Done/<main order>/<category>` inside the supplied final-done root.

Progress is based on **QC Completed** only:

```text
qc_completed_count / total_image_count
```

A file counts toward QC progress when `status` is `completed`, legacy `final_qc`, or `hasFinalQc` is true. Final QC does not increase progress beyond 100% once all files reach QC Completed.

Main order progress is the weighted average of category QC progress across nested category orders.

If a later supported image file has the same basename but a different extension, the same workflow item is retained and the displayed filename/extension updates to the latest detected file. This does not create a duplicate item or reset assignment, timing, flags, or history.

## Reconciliation

Disk is authoritative during reconciliation. The category folder is watched live by the agent. The saved `_Final Done/<main order>/<category>` folder is currently checked during reconciliation; adding multi-path live watches for final-done folders remains a follow-up task.

| Physical Location | Result |
|-------------------|--------|
| Order root | `not_started` or valid revert |
| Designer folder | `in_progress` only from `not_started` or `need_correction`; otherwise `wrong_folder` |
| Need QC | `need_qc` from `in_progress`; `need_qc` + `qc_revert` from `qc_in_progress` |
| QC folder under Need QC | `qc_in_progress` only from `need_qc`; clears `qc_revert`; otherwise `wrong_folder` |
| Need Correction | `need_correction` only from `qc_in_progress`; otherwise `wrong_folder` |
| _QC_Done | `completed` only from `qc_in_progress`; otherwise `wrong_folder` |
| _Final Done | Sets `hasFinalQc: true` only from `completed`; otherwise `wrong_folder` |

Opening local files in Photos, Paint, or Photoshop is not part of the active workflow.

