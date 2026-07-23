# Workflow & Business Rules

## Physical Workflow

1. A main client order folder contains one or more category folders.
2. Each category folder is registered as a separate tracked order and displayed as `Main Order - Category`.
3. Shift Incharge opens `/shift-incharge/orders`, loads the main folder tree, selects the client, enters the `_Final Done` path, adds an order category, scans it, assigns designers/QC, and pushes it to production.
4. The app creates `_Need_QC`, `_Need_Correction`, and `_QC_Done` inside the tracked category folder.
5. Assigned designer folders use `Name_ID` at the category root.
6. Assigned QC folders use `_CH_QC Name_ID_QC` inside `_Need_QC`.
7. The same employee may be assigned as both designer and QC on one order. Folders stay distinct (`Name_ID` vs `_Need_QC/_CH_Name_ID_QC`); status still follows the normal path (designer work → Need QC → that person's QC folder → QC Done). There is no “cannot QC own work” rule.
8. Designers move/copy raw images into designer folders: `not_started` -> `in_progress`.
9. Designers copy files to their local drive for editing; status stays `in_progress` while the server copy remains in the designer folder.
10. Designers submit edited files into `_Need_QC`: `in_progress` -> `need_qc` (basename match; extension may change and updates the displayed filename).
11. QC moves files into `_Need_QC/_CH_QC Name_ID_QC`: `need_qc` -> `qc_in_progress`.
12. QC can reject by moving a QC In Progress file into `_Need_Correction`: `qc_in_progress` -> `need_correction`.
13. Corrected files return to any designer folder: `need_correction` -> `in_progress` (fresh edit timer).
14. Designers submit corrected files to `_Need_QC` using the normal In Progress rule: `in_progress` -> `need_qc` (basename match; extension may change).
15. QC can accept by moving a QC In Progress file into `_QC_Done`: `qc_in_progress` -> `completed` (displayed as **QC Completed**).
16. When all category files are `completed`, the category order becomes `qc_done` (**QC Completed**) — the green flag for QC2.
17. QC2 (Final Delivery) begins from the QC2 panel (`/shift-incharge/qc2`, `/admin/qc2`). For each QC-Completed category, QC presses **Arrange to Final Done**, which moves every `_QC_Done` file into `_Final Done/<main order>/Tiff/<category>/...`, recreating the client's original subfolder structure (matched by basename; extension may differ). Preview (dry run) shows the planned moves first. The operation is preflight-gated, idempotent, and logged to `Qc2ArrangeRun`.
18. Each arranged file initially keeps `WorkflowItem.status: completed` and gains `hasFinalQc: true` with `finalQcRelativePath` recorded. When every file in a category has Final QC, the category `Order.status` becomes `final_qc`. When every category is arranged, the `MainOrder.status` becomes `final_qc`. Progress stays at 100% and never changes after this point.
19. Optional renaming: from the QC2 delivery tree, QC can rename delivered files in place (`_Final Done`). Renaming preserves the workflow `baseName` (so reconciliation never clears Final QC), updates `finalQcFileName`/`finalQcRelativePath`/`deliveryFileName`, and is logged to `Qc2RenameLog`.
20. After every file in an arranged category has Final QC, QC presses **Complete QC2**. This records `finalQcCompletedAt` and changes eligible workflow items and the category order to `final_qc_completed`; the main order aggregates that state when all categories are complete.
21. Ready to Upload is a manual **main-order** action after every category has completed QC2; only the main order status becomes `ready_to_upload`.

### Reference files

After registration, Shift Incharge / Admin can open Live Workflow and use **Mark reference** to flag inventory images that must not go through production (reference / guide files that stay in designer folders).

- Marked items set `WorkflowItem.isReference = true` and are removed from `Order.totalImageCount` (the production denominator).
- Progress bars, QC completeness gates, QC2 readiness, and time-tracking reports exclude reference files.
- State transitions are not applied to reference files; when they sit in a designer folder, only the designer name is recorded for display.
- Reference rows in Live Workflow show a **Reference** badge and the designer name only (no QC / age / target tracking).

There is no active `in_qc` status.

Agent watches deactivate when an order reaches a closed lifecycle state such as Ready to Upload or `uploaded`. The `AgentWatch.active` flag is the switch: rows are preserved for history, the watch-agent polls only active rows, and re-registration sets `active: true` again.

## Folder Layout

```text
CategoryFolder/
|-- raw images and instruction files
|-- Designer Name_ID/
|-- _Need_QC/
|   `-- _CH_QC Name_ID_QC/
|-- _Need_Correction/
`-- _QC_Done/

_Final Done/
`-- Main Order Name/
    `-- Tiff/
        `-- Category Name/
```

Folder name matching is case-insensitive and accepts spaces/underscores for system folders:

- Designer: `Name_ID`, for example `Abul Kalam_1474`.
- QC check folder: `_CH_Name_ID_QC`, for example `_CH_Md. Saydul Islam_1060_QC`.
- Legacy QC folder labels like `Name_ID_QC` are still parsed for compatibility.
- Need QC: `_Need_QC` or legacy `Need_QC` / `Need QC`.
- Need Correction: `_Need_Correction` or legacy `Need_Correction` / `Need Correction`.
- QC Done: `_QC_Done`; legacy `_Done` is still parsed but new registrations create `_QC_Done`.
- Final Done: `_Final Done/<main order name>/Tiff/<category name>` (per category order). Only the main-order folder name is placed directly under `_Final Done`; source parent folders are not mirrored.

Files anywhere under `_Need_QC` are `need_qc` unless they are inside a QC-owned `_CH_<Name>_<ID>_QC` folder. Designers may organize submissions in any subfolder under `_Need_QC`; only QC folders are excluded from Need QC status.

## State Diagram

```mermaid
stateDiagram-v2
  [*] --> not_started
  not_started --> in_progress: file enters designer folder
  in_progress --> need_qc: edited file enters _Need_QC
  need_qc --> qc_in_progress: file enters _Need_QC/_CH_QC folder
  qc_in_progress --> need_qc: QC revert to _Need_QC with qc_revert flag
  qc_in_progress --> need_correction: file enters _Need_Correction
  need_correction --> in_progress: correction picked up in designer folder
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
| Main order | `final_qc_completed` | Every category has completed the manual QC2 completion step |
| Main order | `ready_to_upload` | Manual approval after all categories complete QC2 |
| Category order | `not_started` | No tracked work has begun |
| Category order | `in_progress` | At least one file is active before category QC completion |
| Category order | `qc_done` | Every category file is `completed` in `_QC_Done` (QC Completed; ready for QC2 arrange) |
| Category order | `final_qc` | Every category file has Final QC (`hasFinalQc`) after QC2 arrangement into `_Final Done` |
| Category order | `final_qc_completed` | Manual Complete QC2 recorded after all files have Final QC |
| Category order | `ready_to_upload` | Legacy orphan-only path; main-order categories use main-level Ready to Upload |

## File Display Statuses

| DB `WorkflowItem.status` | `hasFinalQc` | UI label |
|--------------------------|--------------|----------|
| `completed` | `false` | QC Completed |
| `completed` | `true` | QC Completed + Final QC |
| `final_qc_completed` | `true` | Final QC Completed |
| legacy `final_qc` | — | QC Completed + Final QC (migrated on reconcile/read) |

## Transition Rules

| Transition | Trigger | Notes |
|------------|---------|-------|
| `not_started` -> `in_progress` | Image appears in designer folder root | Sets `inProgressAt` and `designerName` |
| `need_correction` -> `in_progress` | Corrected file appears in any designer folder | Correction log records pickup designer and start time; fresh `inProgressAt` |
| `in_progress` -> `need_qc` | Matching edited file appears anywhere under `_Need_QC` (except QC folders) | Basename match allows extension changes; closes correction duration when applicable |
| `need_qc` -> `qc_in_progress` | File appears in `_Need_QC/_CH_QC Name_ID_QC` | QC timer starts and clears `qc_revert` |
| `qc_in_progress` -> `need_qc` + `qc_revert` | QC file returns anywhere under `_Need_QC` (except QC folders) | Adds `qc_revert` flag and QC revert log |
| `qc_in_progress` -> `need_correction` | QC file appears in `_Need_Correction` | Adds correction flag/log |
| `qc_in_progress` -> `completed` | Final first-QC file appears in `_QC_Done` | Requires filename consistency with the QC file; UI shows **QC Completed** |
| `completed` + `hasFinalQc: true` | QC2 **Arrange** moves the file into the correct `_Final Done/<main order>/Tiff/<category>` subfolder (or reconciliation detects it there) | Status stays `completed`; only set when the file is in the correct client subfolder |
| `completed` + `hasFinalQc: true` -> `final_qc_completed` | **Complete QC2** is pressed for a fully arranged category | Records `finalQcCompletedAt`; category and main-order status are recalculated |

Invalid destination moves keep the last correct primary status and add secondary `wrong_folder`.

While wrong-folder is active, moving the file to **either** the previous valid folder **or** the correct forward folder clears the flag and resumes normal progression. Example: a `need_qc` file mistakenly placed in `_QC_Done` can recover by returning to `_Need_QC` (previous) or entering a QC folder (forward to `qc_in_progress`).

## Matching Rules

| Stage | Match Type |
|-------|------------|
| Designer folder | Raw basename |
| Need QC | Basename only; extension may change |
| QC folder | Basename; supported image extension may change |
| Need Correction | Full filename against QC file |
| _QC_Done | Basename against QC file; supported image extension may change |
| _Final Done | Basename match against a completed workflow item **plus** correct client subfolder (inventory-path aware); sets `hasFinalQc: true` |

## Inventory And Progress

On Push to Production:

1. Recursively scan the tracked order category folder for image files.
2. Exclude files already inside pipeline/system folders, `_Notes`, and `_Dont Touch` folders.
3. Create one `WorkflowItem` per raw basename with `not_started`.
4. Save `orders.total_image_count`.
5. Create system and assignment folders.
6. Create `_Final Done/<main order>/Tiff/<category>` inside the supplied final-done root, and pre-create the client's delivery subfolders from the captured `deliveryFolderMapJson` prefixes.

Progress is based on **QC Completed** only:

```text
qc_completed_count / total_image_count
```

A file counts toward QC progress when `status` is `completed`, legacy `final_qc`, or `hasFinalQc` is true. Final QC does not increase progress beyond 100% once all files reach QC Completed.

Main order progress is the weighted average of category QC progress across nested category orders.

If a later supported image file has the same basename but a different extension, the same workflow item is retained and the displayed filename/extension updates to the latest detected file. This does not create a duplicate item or reset assignment, timing, flags, or history.

## Reconciliation

Every tracked reconciliation creates a `ReconciliationRun` with source, scope, correlation ID, actor when available, reason, timestamps, counts, and item-level before/after snapshots. Manual runs always store a reason; legacy clients that do not yet send one receive the explicit server reason “Manual reconciliation requested through existing API.” Agent runs use `source=agent`; transitions they cause use `source=reconciliation` and link to the run.

Reconciliation behavior and valid transitions are unchanged. It still repairs the mutable `WorkflowItem` projection from disk; Phase 2 only records what changed.

Disk is authoritative during reconciliation. The category folder and its saved `_Final Done/<main order>/Tiff/<category>` folder are watched live by the agent. Final Done bursts are coalesced into a scoped reconciliation.

| Physical Location | Result |
|-------------------|--------|
| Order root | `not_started` or valid revert |
| Designer folder | `in_progress` from `not_started` or `need_correction`; otherwise `wrong_folder` |
| Need QC | `need_qc` from `in_progress`; `need_qc` + `qc_revert` from `qc_in_progress` |
| QC folder under Need QC | `qc_in_progress` only from `need_qc`; clears `qc_revert`; otherwise `wrong_folder` |
| Need Correction | `need_correction` only from `qc_in_progress`; otherwise `wrong_folder` |
| _QC_Done | `completed` only from `qc_in_progress`; otherwise `wrong_folder` |
| _Final Done | Sets `hasFinalQc: true` only from `completed` **and** only when the file is in the correct client subfolder (compared against the item's inventory path); a completed file in the wrong subfolder is not promoted; a non-completed file is flagged `wrong_folder` |

Opening local files in Photos, Paint, or Photoshop is not part of the active workflow.

## Historical transition and quality facts

`WorkflowTransitionEvent` is append-only evidence beside the current `WorkflowItem`; it never drives a transition. QC1 rejection attempt numbers use `CorrectionLog.correctionNumber`, and a later approval uses the next number. QC reverts close a proven review attempt as `reverted`. QC2 records an approved attempt only at explicit Complete QC2.

Backfilled milestones and attempts use `isInferred=true`; legacy issues use `historicalCompleteness=legacy_unknown`. They must not be presented as complete first-pass or escape cohorts.

## QC2 Final Delivery

QC2 turns QC-Completed categories into a client-ready delivery under `_Final Done`.

- **Capture at registration.** Each category stores its delivery subfolder prefixes in `Order.deliveryFolderMapJson`, the matching subfolders are pre-created under `_Final Done/<main order>/Tiff/<category>`, and the main folder's original tree is snapshotted once into `MainOrder.deliveryTreeJson`.
- **Arrange (`qc2-arrange.ts`).** For a QC-Completed category, `_QC_Done` files are moved into `_Final Done`, recreating the client's subfolder structure. Files are matched to workflow items by basename and disambiguated by inventory subfolder when basenames repeat. Preflight blocks arrangement on missing `_Final Done` path, incomplete QC, missing source files, or ambiguous duplicate basenames. Moves are idempotent (skip if the target already exists / source already moved) and cross-volume safe (rename with copy+unlink fallback). Every run is recorded in `Qc2ArrangeRun`.
- **Arrangement status.** After arrange, each item is `completed` + `hasFinalQc: true`; the category becomes `final_qc`, and the main order becomes `final_qc` once all categories are arranged.
- **Complete QC2 (`qc2-complete.ts`).** After all category files have Final QC, the explicit completion action stamps `finalQcCompletedAt`, changes eligible items and the category to `final_qc_completed`, and recalculates the main order. Arrangement and completion are separate milestones.
- **Rename (`qc2-rename.ts`).** Delivered files can be renamed in place from the QC2 delivery tree. Renames stay within the file's current subfolder, validate the new name (no separators, illegal or reserved names), preserve the original extension when none is given, and reject conflicts. The workflow `baseName` is never changed, so reconciliation continues to recognize the file and never clears Final QC. Each rename is recorded in `Qc2RenameLog`.

QC2 endpoints: `GET /api/qc2/orders`, `GET /api/main-orders/[id]/qc2`, `GET /api/orders/[id]/qc2/preflight`, `POST /api/orders/[id]/qc2/arrange`, `POST /api/orders/[id]/qc2/complete`, `POST /api/orders/[id]/qc2/rename`, `GET /api/orders/[id]/qc2/runs`. The panel refreshes on QC2 SSE events.

