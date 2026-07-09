# Admin Metrics Dictionary

Single source of truth for admin analytics across `/admin/*` pages. All shift-scoped metrics use **`shift-window.ts`** and **`performance-report.ts`** patterns — activity is measured by timestamp overlap with the shift window, not by `order.shiftId` alone.

## Shift window

| Field | Definition |
|-------|------------|
| `workDate` | Calendar date of shift start (`YYYY-MM-DD`), from `ShiftWindow.workDate` |
| `shiftId` | `morning`, `evening`, or `night` |
| `windowStart` / `windowEnd` | Half-open interval `[start, end)` for the shift |

## Throughput

| Metric | Definition |
|--------|------------|
| Edits started | `inProgressAt` falls within shift window |
| Submitted to QC | `needQcAt` falls within shift window |
| QC in progress | Current `status === "qc_in_progress"` (live count) |
| QC completed | `completedAt` in window and `isQcCompletedItem(item)` |
| Final QC | `finalQcAt` in window |
| Active file | `status` is `in_progress` or `qc_in_progress` |

## Timing

| Metric | Definition |
|--------|------------|
| Edit minutes | `editDurationSeconds / 60` |
| QC minutes | `qcDurationSeconds / 60` |
| Production gap | `editMinutes - targetProductionMinutes` (positive = slower than target) |
| Target production | From `client_category_target_times`, else `targetEditMinutes`, else order `avgEditMinutes` |
| Slow file | Production gap > 0.5 minutes at submission |

## Roster & activity

| Metric | Definition |
|--------|------------|
| On duty | Employees with `weekly_shift_assignment` overlapping the shift window |
| Employees with activity | Distinct employees with submissions, QC completions, or active files in window |

## Issues

| Metric | Definition |
|--------|------------|
| Revert | `file_revert_log` row with `occurredAt` in window |
| Correction | `correction_log` row with `occurredAt` in window |
| Wrong folder | `workflow_item.hasWrongFolderStatus === true` (in-window items) |
| Missing target | In-window item with client + category but no matching target row |
| Open issue (attention) | Unreviewed revert, open `file_flag`, or `hasWrongFolderStatus` on active work |

## Orders (floor inventory)

| Metric | Definition |
|--------|------------|
| Active main order | `main_order.status` not in `ready_to_upload`, `uploaded` |
| Active category order | `order.status` not in `ready_to_upload`, `uploaded`, `qc_done`, `final_qc` |
| Priority order | `order.isPriority === true` among active category orders |
| Registered shift | Earliest category `order.shiftId` for a main order (display only) |

## Overtime

| Metric | Definition |
|--------|------------|
| Active OT session | `overtime_session.status === "active"` for `workDate` |
| OT seconds | Sum of `totalOvertimeSeconds` for sessions on `workDate` |

## Pace status (designer)

Derived from `evaluateEditingPaceStatus` in `performance.ts`:

| Status | Meaning |
|--------|---------|
| `idle` | No active files |
| `active` | On pace vs target |
| `slow` | Behind target pace |
| `pro_active` | Ahead of target pace (UI label: **Active** when shown on Shift Dashboard) |

## API contracts

- `GET /api/admin/overview?workDate&shiftId` — executive KPIs, charts, attention queue
- `GET /api/performance/report?workDate&shiftId` — full shift performance (shared lib)

Future pages (`/admin/performance`, `/admin/issues`, etc.) must reuse these definitions.
