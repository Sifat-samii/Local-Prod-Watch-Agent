---
name: Production Tracker MVP
overview: "On-prem production tracker for image-editing teams. Node watch-agent monitors registered category folders, tracks files through not_started->in_progress->need_qc->qc_in_progress->completed with additive Final QC (hasFinalQc), handles corrections/reverts/wrong-folder flags, groups categories under MainOrder, applies client/category target edit times, and serves Shift Incharge + Admin dashboards."
status: mostly_complete
last_updated: 2026-07-07
isProject: true
---

# Production Workflow Tracker MVP Plan

## Confirmed Decisions

| Topic | Decision |
|-------|----------|
| Order path | Shift Incharge paste-registers main folder + category folders on the Orders page |
| Main order grouping | `MainOrder` record links multiple category `Order` rows from one client folder |
| Final Done layout | `_Final Done/<main order>/<category>` per registered category |
| Scan depth | Recursive, unlimited depth |
| Order folder layout | Designer folders at order root; QC folders inside `_Need_QC` |
| Designer assignment | Manual assignment from real employee data plus folder validation |
| QC assignment | Manual assignment from real employee data; QC folders created under `_Need_QC` |
| Initial inventory | Captured at registration; newly added root images are supported and counted |
| Designer start | File enters `{Name}_{ID}` designer folder -> `in_progress` |
| QC start | File enters `_Need_QC/_CH_{Name}_{ID}` -> `qc_in_progress` |
| QC done | File enters `_QC_Done` -> `completed` (UI: QC Completed); category order becomes `qc_done` when all files complete |
| Final QC | Reconciliation sets `hasFinalQc: true` from `_Final Done/<main order>/<category>`; status stays `completed` (UI: QC Completed + Final QC) |
| Ready to Upload | Manual **main-order** action after all categories have every file at Final QC |
| Progress | Category QC progress 0–100%; main order progress aggregates category QC progress |
| Target edit time | Client/category master data supplies target minutes per image |
| Performance rule | Realtime pace compares active workflow state against target/order average edit time |
| Auth | Real employee-backed admin and shift-incharge users plus compatibility logins |

## Implementation Deviations From Original Plan

| Planned | Built |
|---------|-------|
| .NET 8 Windows Service | Node.js + chokidar watch agent |
| PostgreSQL | SQLite via Prisma |
| AccessTimePoller/local open detection as primary work detector | Folder events and reconciliation drive the active workflow |
| Agent offline SQLite queue | Direct HTTP to API |
| shadcn/ui | Custom Tailwind components |
| Single Production Control page | Separate Live Workflow, Orders, and Shift Dashboard pages; Shift Dashboard is the default shift_incharge landing page |

## File State Machine

```text
not_started -> in_progress -> need_qc -> qc_in_progress -> completed
                                      \-> need_correction -> in_progress
```

Final QC is additive via `WorkflowItem.hasFinalQc` while `status` stays `completed`.

Removed/renamed active states:

- `claimed` is now `in_progress`.
- `in_qc` is now `qc_in_progress`.

## MVP Exit Test

1. Register a main order with at least one category from `/shift-incharge/orders`.
2. Login as shift_incharge and confirm default landing is `/shift-incharge/shift-dashboard`.
3. Select client/category and confirm target average time.
3. Assign designers and QC.
4. Move files into designer folders and verify `in_progress`.
5. Paste edited files into Need QC and verify `need_qc`.
6. Move files into QC folders under Need QC and verify `qc_in_progress`.
7. Put a QC In Progress file into Need Correction and verify `need_correction`.
8. Move a correction back to designer folder and verify `in_progress`.
9. Paste first-QC final files into `_QC_Done` and verify `completed` (UI: QC Completed).
10. Complete all category files and verify order status `qc_done` and progress 100%.
11. Move/copy completed files into `_Final Done/<main order>/<category>`, reconcile, and verify `hasFinalQc: true` (UI: QC Completed + Final QC).
12. Mark Ready to Upload on the main order panel and verify main order status `ready_to_upload`.
13. Verify wrong-folder flags, newly-added flags, target-time flags, nested Registered Orders UI, logs, performance reporting, shift dashboard KPIs, time tracking tabs, and live SSE refresh.

## Remaining Work

1. Watch-agent unit tests.
2. React/UI smoke tests.
3. Admin-managed employee CSV upload, preview, and active/inactive handling.
4. Generalized weekly/monthly shift roster import; Week 28_2026 is DB-backed, but static fallback data remains.
5. Optional UI/API for uploading target-time CSV beyond seed-time import.
6. Prisma migration baseline before more schema changes.
7. Production deployment hardening.
8. Optional PostgreSQL migration if production scale requires it.
9. Add live multi-path watch support for `_Final Done` folders; today this path is detected during reconciliation.
10. One-time backfill script for existing orphan category orders without `mainOrderId`.
11. Cleanup/migration plan for legacy local-file-open columns.

## Related Docs

- [WORKFLOW.md](../WORKFLOW.md)
- [ARCHITECTURE.md](../ARCHITECTURE.md)
- [AUDIT-GUIDE.md](../AUDIT-GUIDE.md)
- [IMPLEMENTATION-STATUS.md](../IMPLEMENTATION-STATUS.md)
