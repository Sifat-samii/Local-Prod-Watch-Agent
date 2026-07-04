---
name: Production Tracker MVP
overview: "On-prem production tracker for image-editing teams. Node watch-agent monitors registered order folders, tracks files through not_started->in_progress->need_qc->qc_in_progress->completed, handles corrections/reverts/wrong-folder flags, applies client/category target edit times, and serves Shift Incharge + Admin dashboards."
status: mostly_complete
last_updated: 2026-07-04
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
| QC start | File enters `_Need_QC/{Name}_{ID}_QC` -> `qc_in_progress` |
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
not_started -> in_progress -> need_qc -> qc_in_progress -> completed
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
9. Paste final files into _Done and verify `completed`.
10. Complete all files and verify order status `ready_to_deliver`.
11. Verify wrong-folder flags, newly-added flags, target-time flags, logs, performance reporting, and live SSE refresh.

## Remaining Work

1. Watch-agent unit tests.
2. React/UI smoke tests.
3. Database-backed weekly shift roster import.
4. Optional UI/API for uploading target-time CSV beyond seed-time import.
5. Production deployment hardening.
6. Optional PostgreSQL migration if production scale requires it.
7. Cleanup/migration plan for legacy local-file-open columns.

## Related Docs

- [WORKFLOW.md](../WORKFLOW.md)
- [ARCHITECTURE.md](../ARCHITECTURE.md)
- [AUDIT-GUIDE.md](../AUDIT-GUIDE.md)
- [IMPLEMENTATION-STATUS.md](../IMPLEMENTATION-STATUS.md)
