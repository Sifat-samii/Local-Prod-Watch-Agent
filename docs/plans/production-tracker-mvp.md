---
name: Production Tracker MVP
overview: "On-prem production tracker for image-editing teams. Node watch-agent monitors registered category folders, tracks files through not_started->in_progress->need_qc->qc_in_progress->completed->final_qc, handles corrections/reverts/wrong-folder flags, applies client/category target edit times, and serves Shift Incharge + Admin dashboards."
status: mostly_complete
last_updated: 2026-07-05
isProject: true
---

# Production Workflow Tracker MVP Plan

## Confirmed Decisions

| Topic | Decision |
|-------|----------|
| Order path | Shift Incharge paste-registers full folder path on the Orders page |
| Scan depth | Recursive, unlimited depth |
| Order folder layout | Designer folders at order root; QC folders inside `_Need_QC` |
| Designer assignment | Manual assignment from real employee data plus folder validation |
| QC assignment | Manual assignment from real employee data; QC folders created under `_Need_QC` |
| Initial inventory | Captured at registration; newly added root images are supported and counted |
| Designer start | File enters `{Name}_{ID}` designer folder -> `in_progress` |
| QC start | File enters `_Need_QC/_CH_{Name}_{ID}` -> `qc_in_progress` |
| QC done | File enters `_QC_Done` -> `completed`; category order becomes `qc_done` when all files complete |
| Final QC | Reconciliation detects files in `_Final Done/<main order>` -> `final_qc` |
| Ready to Upload | Manual order action after all files are `final_qc` |
| Target edit time | Client/category master data supplies target minutes per image |
| Performance rule | Rolling 5-minute development buckets against target/order average edit time |
| Auth | Real employee-backed admin and shift-incharge users plus compatibility logins |

## Implementation Deviations From Original Plan

| Planned | Built |
|---------|-------|
| .NET 8 Windows Service | Node.js + chokidar watch agent |
| PostgreSQL | SQLite via Prisma |
| AccessTimePoller/local open detection as primary work detector | Folder events and reconciliation drive the active workflow |
| Agent offline SQLite queue | Direct HTTP to API |
| shadcn/ui | Custom Tailwind components |
| Single Production Control page | Separate Live Workflow and Orders pages |

## File State Machine

```text
not_started -> in_progress -> need_qc -> qc_in_progress -> completed -> final_qc
                                      \-> need_correction -> in_progress
```

Removed/renamed active states:

- `claimed` is now `in_progress`.
- `in_qc` is now `qc_in_progress`.

## MVP Exit Test

1. Register an order from `/shift-incharge/orders`.
2. Select client/category and confirm target average time.
3. Assign designers and QC.
4. Move files into designer folders and verify `in_progress`.
5. Paste edited files into Need QC and verify `need_qc`.
6. Move files into QC folders under Need QC and verify `qc_in_progress`.
7. Put a QC In Progress file into Need Correction and verify `need_correction`.
8. Move a correction back to designer folder and verify `in_progress`.
9. Paste first-QC final files into `_QC_Done` and verify `completed`.
10. Complete all category files and verify order status `qc_done`.
11. Move/copy completed files into `_Final Done/<main order>`, reconcile, and verify `final_qc`.
12. Mark Ready to Upload and verify order status `ready_to_upload`.
13. Verify wrong-folder flags, newly-added flags, target-time flags, logs, performance reporting, and live SSE refresh.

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
10. Cleanup/migration plan for legacy local-file-open columns.

## Related Docs

- [WORKFLOW.md](../WORKFLOW.md)
- [ARCHITECTURE.md](../ARCHITECTURE.md)
- [AUDIT-GUIDE.md](../AUDIT-GUIDE.md)
- [IMPLEMENTATION-STATUS.md](../IMPLEMENTATION-STATUS.md)
