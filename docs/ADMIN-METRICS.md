# Admin Metrics Dictionary

## Phase 2 historical-fact gate

Phase 2 collects `WorkflowTransitionEvent`, `QualityReviewAttempt`, `IssueOccurrence`, and reconciliation history for future analytics. Existing production metric contracts remain unchanged. No first-pass approval, QC escape, rejection-rate, or reviewer-quality metric is published yet.

Future attempt metrics must filter cohorts to the relevant `HistoricalFactCoverage` cutover and disclose inferred/legacy counts. `isInferred=true` rows may support evidence drill-downs but cannot be included silently in completeness-sensitive rates. QC2 arrangement is not an approval attempt; only explicit Complete QC2 is currently a proven QC2 approval.

Single source of truth for admin analytics across `/admin/*` pages. All shift-scoped metrics use **`shift-window.ts`** and **`performance-report.ts`** patterns — activity is measured by timestamp overlap with the shift window, not by `order.shiftId` alone.

## Phase 0 presentation contract

Phase 0 does not change formulas, API responses, database queries, or metric calculations. `AdminMetricDefinition` exposes concise population/time-basis caveats beside existing KPI cards, and `AdminDataFreshness` exposes the API's existing `generatedAt` plus whether the selected filter is the live or a historical window. These are presentation primitives, not new metric semantics.

Current-state cards must be described as snapshots; timestamp-filtered cards must name their selected shift window. A freshness timestamp means “response generated at,” not durable realtime history or an SLA guarantee.

## Contract version 1.0.0 (Phase 1A)

Canonical contracts are defined in `src/lib/analytics/contracts.ts`; pure distribution and target calculations live in `src/lib/analytics/statistics.ts`. API metadata declares `contractVersion`, `generatedAt`, timezone, freshness, time basis, applied half-open window, and warnings. Existing response fields remain compatible.

Every supported metric uses the following contract fields: name, type, population, entity grain, timestamp basis, inclusion/exclusion rules, null handling, zero handling, caveats, and source.

| Metric | Type | Population / grain | Timestamp basis | Inclusion / exclusion | Null / zero | Caveats / source |
|--------|------|--------------------|-----------------|-----------------------|-------------|------------------|
| Active orders | Snapshot | Registered category orders / category order | Current `Order.status` | Include statuses before `qc_done`; exclude `qc_done`, `final_qc`, `final_qc_completed`, `ready_to_upload`, `uploaded` | Null N/A; zero means no qualifying current orders | Current state cannot reconstruct a historical snapshot; `Order.status` |
| Active files | Snapshot | Workflow items touching the selected window / workflow item | Current `WorkflowItem.status` at response generation | Include `in_progress`, `qc_in_progress`; exclude all other statuses | Null N/A; zero means no qualifying files | Current state inside a window-derived population; status + workflow timestamps |
| Need QC | Snapshot | Window-touching workflow items / workflow item | Current status | Include `need_qc` only | Null N/A; zero is a valid empty queue | Not a count of submissions; `WorkflowItem.status` |
| Need Correction | Snapshot | Window-touching workflow items / workflow item | Current status | Include `need_correction` only | Null N/A; zero is valid | Does not count historical correction attempts; `WorkflowItem.status` |
| QC In Progress | Snapshot | Window-touching workflow items / workflow item | Current status | Include `qc_in_progress` only | Null N/A; zero is valid | Current queue, not starts; `WorkflowItem.status` |
| QC Completed | Window | Files with QC1 completion / workflow item | `completedAt` | Include `[windowStart, windowEnd)` | Missing timestamp excluded; zero means no completions | Latest persisted completion milestone; `WorkflowItem.completedAt` |
| QC2 Completed | Window | Files with explicit Complete QC2 / workflow item | `finalQcCompletedAt` | Include `[windowStart, windowEnd)` | Missing timestamp excluded; zero means no completions | Arrangement (`finalQcAt`) is a separate milestone; `WorkflowItem.finalQcCompletedAt` |
| Delivery backlog | Snapshot | Category orders awaiting delivery closure / category order | Current status | Include `qc_done` and `final_qc`; exclude `final_qc_completed`, Ready, Uploaded | Null N/A; zero is valid | Mixes awaiting arrange and awaiting Complete QC2; `Order.status` |
| Ready to Upload | Snapshot | Main orders / main order | Current status | Include `ready_to_upload` | Null N/A; zero is valid | Does not mean uploaded; `MainOrder.status` |
| Files started | Window | Files with production start / workflow item | `inProgressAt` | Include `[windowStart, windowEnd)` | Missing timestamp excluded; zero is valid | Latest-cycle field, not attempt history |
| Files submitted | Window | Files submitted to QC / workflow item | `needQcAt` | Include `[windowStart, windowEnd)` | Missing timestamp excluded; zero is valid | Repeated submissions are not reconstructable from the latest-cycle field |
| Average / median / P75 / P90 edit time | Window | Submitted files with stored elapsed edit duration / workflow item | `needQcAt` | Include finite non-negative `editDurationSeconds`; exclude missing duration | All values null when `n = 0`; recorded zero is eligible | Elapsed, not productive, time; percentile uses linear interpolation |
| Average / median / P75 / P90 QC1 time | Window | QC-completed files with stored/derivable elapsed QC duration / workflow item | `completedAt` | Include finite non-negative QC duration; exclude missing duration | All values null when `n = 0`; recorded zero is eligible | Read paths derive missing duration from timestamps without persisting repairs |
| Target achievement | Window | Submitted files with elapsed edit time and resolved production target / workflow item | `needQcAt` | Achieved when actual elapsed minutes ≤ target; exclude missing target/duration | Null rate when eligible `n = 0`; 0% when eligible files exist and none achieve | No complexity adjustment; saved/order target fallback |
| Earned standard minutes | Window | Same eligible target cohort / aggregate of workflow items | `needQcAt` | Sum resolved production target minutes | Zero when no eligible rows; eligibility count must accompany it | A planning standard, not worked minutes |
| Elapsed efficiency | Window | Same eligible target cohort / aggregate of workflow items | `needQcAt` | Earned standard minutes ÷ actual elapsed edit minutes × 100 | Null with no eligible positive denominator; zero only with positive elapsed and zero earned | May exceed 100%; explicitly not productive-time efficiency |

Distribution and target metrics expose their eligible sample size. Snapshot and window metrics must not be combined into an unlabeled total.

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
| Active category order | `order.status` not in `ready_to_upload`, `uploaded`, `qc_done`, `final_qc`, `final_qc_completed` |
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

- `GET /api/admin/overview?workDate&shiftId` — legacy-compatible Overview DTO plus versioned `meta`; internally consumes the performance summary dataset once.
- `GET /api/performance/report?workDate&shiftId` — legacy-compatible detailed report plus canonical metrics and versioned `meta`.
- `GET /api/performance/report?workDate&shiftId&view=summary` — same summary/employee aggregates with `files: []` and `detailsIncluded: false`; no embedded employee file detail.

Current and future Admin analytics must reuse these definitions. Phase 1A adds contracts and DTO metadata while preserving existing calculations and legacy response fields.

## Employee performance table

Used by `/admin/performance` and `/shift-incharge/performance` via `GET /api/performance/employees`.

| Column | Formula |
|--------|---------|
| Orders assigned | Distinct `orderId` from `OrderAssignedDesigner` / `OrderAssignedQc` with `assignedAt` in `[windowStart, windowEnd)` |
| Assigned files | Designer: `inProgressAt` in window; QC: `qcInProgressAt` (fallback `inQcAt`) in window; dual-role employees sum both |
| Files completed | Designer: `needQcAt` in window; QC: `completedAt` in window and `isQcCompletedItem`; dual-role employees sum both |
| Working time | Σ `editDurationSeconds` (designer completions) + Σ `qcDurationSeconds` (QC completions) |
| Standard target | Σ target seconds for those same completions when a target exists (production target for designer, QC target for QC); missing targets contribute 0 |
| Total gap | Σ `(actualSeconds − targetSeconds)` when a target exists; missing targets contribute 0 |

Population: every active `Employee`. Elapsed durations are not attended productive time.

## Unsupported metrics

The following remain unavailable and must not be estimated or displayed as zero: first-pass approval, QC1 escape, productive/attended time, SLA compliance, capacity requirement, quality-adjusted output, and agent uptime history. They require append-only attempts, attended-time facts, contractual due dates, governed staffing inputs, defect taxonomy, or durable health history that does not currently exist.

## Command Center presentation mapping (Phase 1B)

The Command Center does not define new metric formulas. Its additive presentation DTO reuses contract v1.0.0 distributions, target achievement, workflow snapshot counts, workforce activity, issue counts, and QC1/QC2 milestones. Delivery backlog is clearly scoped to QC-completed/arranged files in the selected-window population. Ready-to-Upload portfolio count is shown as unavailable because it is not part of the Phase 1A Overview summary; the card links to Orders instead of estimating a value.

Global analytic filtering remains work date + shift. Client, priority, order, and category controls must not be added until those dimensions are normalized in the request context and applied consistently by the summary repository.
