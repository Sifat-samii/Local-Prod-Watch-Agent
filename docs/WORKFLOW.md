# Workflow & Business Rules

## Physical workflow (designers do not use the app)

1. Customer Success drops an order folder on the Z: production server (raw images + instructions, any subfolder depth).
2. **Shift Incharge** paste-registers the full folder path and **Push to Production** — tracking starts then.
3. Designers **cut** raw images into `{Name}_{ID}` folders at the **order root** (e.g. `Asif_2312`).
4. Raw files **remain** in the designer folder as backup.
5. Designer **copies** a file out of their designer folder → status `in_progress` (detected when the file is read/copied from the designer folder, or cut out of it).
6. Designer **pastes a new edited file** into `Need QC` → basename match (extension may differ) → `need_qc` → edit duration recorded.
7. QC **cuts** from `Need QC` into `{Name}_{ID}_QC` at **order root** (sibling to Need QC, not inside it).
8. QC copies locally → `qc_in_progress`.
9. QC **pastes final file** into `Ready to Deliver` → full filename match → `completed`.

## Order folder layout

```
FN_Summer_2026/                    ← registered path (order root)
├── (raw images in root/subfolders) ← inventoried at registration only
├── Asif_2312/                      ← designer folder (order root)
├── Need_QC/                        ← system folder (case-insensitive)
├── Zubair_1522_QC/                 ← QC folder (order root)
└── Ready to Deliver/               ← system folder (case-insensitive)
```

```mermaid
stateDiagram-v2
  [*] --> not_started
  not_started --> claimed: cut to designer folder
  claimed --> in_progress: copy to D:/E:/F: work drive
  in_progress --> need_qc: new file pasted in Need QC
  need_qc --> in_qc: cut to QC folder
  in_qc --> qc_in_progress: copy to local
  qc_in_progress --> completed: new file in Ready to Deliver
  need_qc --> error_file_name: basename mismatch
  in_progress --> not_started: reverted to order root
```

## State machine detail

### Designer path

| Transition | Trigger | Notes |
|------------|---------|-------|
| `not_started` → `claimed` | Image cut into `{Name}_{ID}` at order root | Designer tag from folder name |
| `claimed` → `in_progress` | Matching image appears on D:/E:/F: work drive while DB item is already `claimed` | Timer starts |
| `in_progress` → `need_qc` | **New file** pasted in Need QC | Basename match vs raw; designer tag inherited on new file |
| `need_qc` → `error_file_name` | Paste with no basename match | Flag only; **excluded from hourly performance** |

### QC path

| Transition | Trigger | Notes |
|------------|---------|-------|
| `need_qc` → `in_qc` | Cut into `{Name}_{ID}_QC` at order root | QC tag from folder |
| `in_qc` → `qc_in_progress` | Access time change on QC folder file | QC timer starts |
| `qc_in_progress` → `completed` | **New file** in Ready to Deliver | Full name+ext match; both tags inherited |

### Extension rule

Same extension expected through Need QC → QC → Ready to Deliver. Mismatch → `critical_error` flag.

### Reverts

When a file returns to order root (cut from designer/QC), workflow item resets to `not_started` and a `FileRevertLog` entry is created for admin review.

## Matching rules

| Stage | Match type | Example |
|-------|------------|---------|
| Need QC paste | Basename only | `photo.jpg` raw → `photo.png` edited OK |
| Ready to Deliver | Full filename (name + ext) | Must match QC folder file exactly (case-insensitive) |

Folder name patterns (case-insensitive):

- Designer: `Name_ID` — e.g. `Asif_2312`, `asif_2312`
- QC: `Name_ID_QC` — e.g. `Zubair_1522_QC`
- System: `Need QC` / `Need_QC`, `Ready to Deliver`

## Initial inventory (frozen snapshot)

On Push to Production:

1. Recursively scan order path for image files (jpg, jpeg, png, tif, tiff, psd, webp, bmp, gif)
2. Exclude paths inside pipeline/system folders from raw inventory
3. Create `WorkflowItem` per `baseName` with status `not_started`
4. Freeze `orders.total_image_count` — never recalculated

Progress bar: `completed` count / frozen `total_image_count`.

## Designer assignment (dual tracking)

| Source | Table | Purpose |
|--------|-------|---------|
| Manual (shift incharge) | `OrderAssignedDesigner` | Who was told to work the order |
| Auto-discovery | `OrderDiscoveredDesigner` | Folders that appeared on disk |

Flags:

| Situation | Flag type |
|-----------|-------------|
| Activity from designer not in assigned list | `unassigned_worker` |
| Assigned name not `{Name}_{ID}` format | `invalid_assignment_format` |
| Ready to Deliver count ≠ frozen total | `count_mismatch` |
| Unknown folder at order root | `unknown_folder` |

## Hourly performance (55/70 rule)

Per designer, per **clock hour** within shift (e.g. morning: 07:00–08:00 … 14:00–15:00).

Scope: files that entered `need_qc` successfully during that hour (excludes `error_file_name`).

Per file:

- `avg_time` = `order.avgEditMinutes`
- `in_progress_duration` = `editDurationSeconds / 60`

Aggregates: `total_avg`, `total_in_progress`.

| Priority | Condition | Status |
|----------|-----------|--------|
| 1 | `total_avg < 55` | **Slow** |
| 2 | `total_in_progress < 55` | **Slow** |
| 3 | `total_in_progress > 70` | **Pro-active** |
| 4 | else (both ≥ 55) | **Active** |

**Complex Edit**: shift incharge can excuse a slow hour (`complexEditExcused` on `HourlyPerformance`) — API exists; UI pending.

Per-file arrows: faster than order avg → green up; slower → red down.

## Shifts

| Shift | Hours (server local time) |
|-------|---------------------------|
| Morning | 07:00 – 15:00 |
| Evening | 15:00 – 23:00 |
| Night | 23:00 – 07:00 |

All events tagged with `shift_id` from timestamp. Orders can span shifts; new shift incharge adds designer assignments for their shift.

## Reconciliation

Disk is authoritative when agent posts `reconciliation` (every 10s) or when production page loads. `order-reconcile.ts` scans pipeline locations and aligns DB state, including reverts and multi-location conflicts via `file-location.ts` priority.

## Copy-out detection (designer → in_progress)

When a **claimed** file is copied or cut out of a designer folder:

| Trigger | Agent event | Result |
|---------|-------------|--------|
| Copy (file stays in designer folder) | `file_access_changed` with `read` (atime up, mtime stable) | `claimed` → `in_progress` |
| Cut / move out of designer folder | `file_removed_from_designer`, `file_moved` | **No change** — stays `claimed` |

Destination is not tracked — no external drive watchers.

## Access detection (QC)

| `accessKind` | Meaning |
|--------------|---------|
| `read` on QC folder file | Starts `qc_in_progress` |
| `modify` | Saved in place on share — does **not** start work timer |

