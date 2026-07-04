# Workflow & Business Rules

## Physical Workflow

1. Customer Success or production staff prepares an order folder on the production drive.
2. Shift Incharge opens **Orders** (`/shift-incharge/orders`), registers the folder, selects client/category target time, assigns designers/QC, and pushes the order to production.
3. The app creates `_Need_QC`, `_Need_Correction`, and `_Done`.
4. Assigned designer folders use `Name_ID`.
5. Assigned QC folders use `Name_ID_QC` and are created inside `_Need_QC`.
6. Designers move/copy raw images into designer folders. This starts work: `not_started` -> `in_progress`.
7. Designers submit edited files into `_Need_QC`: `in_progress` -> `need_qc`.
8. QC moves files into a QC folder under `_Need_QC`: `need_qc` -> `qc_in_progress`.
9. QC can reject by moving a QC In Progress file into `_Need_Correction`: `qc_in_progress` -> `need_correction`.
10. Corrected files return to a designer folder: `need_correction` -> `in_progress`.
11. QC can accept by moving a QC In Progress file into `_Done`: `qc_in_progress` -> `completed`.
12. When all workflow items are `completed`, the order becomes `ready_to_deliver`.

There is no active `claimed` status and no active `in_qc` status.

## Folder Layout

```text
OrderFolder/
├── raw images and instruction files
├── Abul Kalam_1474/
├── _Need_QC/
│   └── Md. Saydul Islam_1060_QC/
├── _Need_Correction/
└── _Done/
```

Folder name matching is case-insensitive and accepts spaces/underscores for system folders:

- Designer: `Name_ID`, for example `Abul Kalam_1474`
- QC: `Name_ID_QC`, for example `Md. Saydul Islam_1060_QC`
- Need QC: `_Need_QC` or legacy `Need_QC` / `Need QC`
- Need Correction: `_Need_Correction` or legacy `Need_Correction` / `Need Correction`
- Done folder: `_Done` or legacy `Ready_to_Deliver` / `Ready to Deliver`

## State Diagram

```mermaid
stateDiagram-v2
  [*] --> not_started
  not_started --> in_progress: file enters designer folder
  in_progress --> need_qc: edited file enters _Need_QC
  need_qc --> qc_in_progress: file enters _Need_QC/QC folder
  qc_in_progress --> need_qc: QC revert to _Need_QC
  qc_in_progress --> need_correction: file enters _Need_Correction
  need_correction --> in_progress: correction returns to designer folder
  qc_in_progress --> completed: file enters _Done
  in_progress --> not_started: valid revert to order root
```

## Transition Rules

| Transition | Trigger | Notes |
|------------|---------|-------|
| `not_started` -> `in_progress` | Image appears in a designer folder | Sets `claimedAt` and `inProgressAt`; designer comes from folder name |
| `in_progress` -> `need_qc` | Matching edited file appears in `_Need_QC` | Basename match is allowed across extension changes; edit duration is recorded |
| `need_qc` -> `qc_in_progress` | File appears in `_Need_QC/{Name}_{ID}_QC` | QC comes from folder name; QC timer starts |
| `qc_in_progress` -> `need_qc` | QC file returns to `_Need_QC` | Adds `qc_revert` flag and QC revert log |
| `qc_in_progress` -> `need_correction` | QC file appears in `_Need_Correction` | Only valid from `qc_in_progress`; adds correction flag/log |
| `need_correction` -> `in_progress` | Corrected file appears in a designer folder | Reclaim fields are updated in correction log |
| `qc_in_progress` -> `completed` | Final file appears in `_Done` | Requires filename consistency with the QC file |

Invalid destination moves keep the last correct primary status and add secondary `wrong_folder`. The secondary status clears when the file returns to the correct folder for the current primary status or moves to a valid next-state folder.

## Matching Rules

| Stage | Match Type |
|-------|------------|
| Designer folder | Raw basename |
| Need QC | Basename only; extension may change |
| QC folder | Basename plus extension consistency with Need QC |
| Need Correction | Full filename against QC file |
| _Done | Full filename, case-insensitive, against QC file |

Unknown or mismatched files create flags such as `error_file_name` or `critical_error`.

## Target Editing Time

Target time is selected during order registration from `client_category_target_times`.

```text
Client Name + Image Category -> target_minutes_per_image
```

Rules:

- Matching is case-insensitive through normalized keys.
- The selected category is saved on the order.
- Workflow items save `targetEditMinutes` when the target rule exists.
- Root-level files use the order's selected category.
- If no target rule exists, the item receives `missing_target_time`; the system does not guess a value.

## Inventory

On Push to Production:

1. Recursively scan the order folder for image files.
2. Exclude files already inside pipeline/system folders.
3. Create one `WorkflowItem` per raw basename with `not_started`.
4. Save `orders.total_image_count`.
5. Create system and assignment folders.

After registration, if a new image is manually added to the order root:

- It becomes a new `not_started` workflow item.
- It gets a persistent `newly_added` flag.
- It increments `total_image_count`.

Progress is always:

```text
completed / total_image_count
```

## Reverts and Logs

- Designer/root reverts create `FileRevertLog`.
- QC reverts create a QC revert log and `qc_revert` flag.
- Need Correction creates `CorrectionLog`.
- Revert and Correction logs are visible from the Registered Orders card on the Orders page.

## Reconciliation

Disk is authoritative during reconciliation. Reconciliation maps physical location to allowed status transitions:

| Physical Location | Result |
|-------------------|--------|
| Order root | `not_started` or valid revert |
| Designer folder | `in_progress` only from `not_started` or `need_correction`; otherwise `wrong_folder` |
| Need QC | `need_qc` only from `in_progress`; `qc_in_progress` can revert here |
| QC folder under Need QC | `qc_in_progress` only from `need_qc`; otherwise `wrong_folder` |
| Need Correction | `need_correction` only from `qc_in_progress`; otherwise `wrong_folder` |
| _Done | `completed` only from `qc_in_progress`; otherwise `wrong_folder` |

## Agent Events

The active workflow depends on order-folder filesystem events:

| Event | Result |
|-------|--------|
| File created/moved into designer folder | `not_started` -> `in_progress` |
| File created/moved into Need QC | `in_progress` -> `need_qc` |
| File created/moved into QC folder | `need_qc` -> `qc_in_progress` |
| File created/moved into Need Correction | `qc_in_progress` -> `need_correction` |
| File created/moved into _Done | `qc_in_progress` -> `completed` |
| Reconciliation | Aligns DB with disk location priority |

Opening local files in Photos, Paint, or Photoshop is not part of the active workflow.
