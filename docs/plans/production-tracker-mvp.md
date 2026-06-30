---
name: Production Tracker MVP
overview: "On-prem production tracker for 150+ image-editing designers. Node watch-agent monitors order folders on a pasted local path (E:/D: for MVP), tracks files through claimed→in_progress→need_qc→in_qc→qc_in_progress→completed, cross-checks manually assigned vs auto-discovered designers, evaluates hourly performance via 55/70 rules, and serves Shift Incharge + Admin dashboards."
status: mostly_complete
last_updated: 2026-06-30
todos:
  - id: scaffold
    content: "Scaffold pnpm monorepo: apps/web (Next.js), apps/watch-agent (Node), packages/shared-types, Prisma + SQLite"
    status: completed
  - id: schema-seed
    content: "Prisma schema + seed: 3 shifts, 2 admin, 6 shift incharge; order_assigned_designers; frozen inventory"
    status: completed
  - id: watch-agent
    content: "Node Agent: chokidar FSW, access-time poll 5s, D:/E:/F: work drive watch, reconciliation 10s, move-pairing"
    status: completed
  - id: state-engine
    content: "State machine, matching rules, QC at order root, assignment flags, RTD count validation, revert log"
    status: completed
  - id: reconciliation
    content: "Disk↔DB reconcile: order-reconcile.ts, API route, agent timer, production page on load"
    status: completed
  - id: performance
    content: "Hourly evaluator: 55/70 rules, per-file arrows, error_file_name excluded"
    status: completed
  - id: shift-incharge-ui
    content: "Production control + shift dashboard, SSE, reconcile on load"
    status: mostly_complete
    notes: "Hourly report UI missing on shift incharge side"
  - id: admin-dashboards
    content: "Admin: orders, employees, shifts (hourly view-only), SSE"
    status: completed
  - id: auth
    content: "Username/password auth, route guards"
    status: completed
  - id: qa
    content: "Unit + integration tests: matcher, transitions, hourly, reconciliation"
    status: completed
  - id: complex-edit-ui
    content: "Complex Edit checkbox on shift incharge hourly view"
    status: pending
  - id: revert-review
    content: "API + UI to mark FileRevertLog entries as reviewed"
    status: pending
  - id: csv-import
    content: "Post-MVP: CSV employee upload page"
    status: pending
  - id: agent-tests
    content: "Unit tests for watch-agent event generation"
    status: pending
isProject: true
---

# Production Workflow Tracker — MVP Plan (Repo Copy)

> **Canonical spec for agents.** See also [IMPLEMENTATION-STATUS.md](../IMPLEMENTATION-STATUS.md) for current build state.

## Confirmed decisions

| Topic | Decision |
|-------|----------|
| Order path | Shift Incharge paste-registers full folder path; drive letter from path |
| Scan depth | Recursive, unlimited depth |
| Order folder layout | Designer + QC folders at **order root**; QC sibling to Need QC |
| Duplicate order names | Never |
| Deployment | On-prem; MVP on local PC (E: or D:); office server later |
| Shifts | Morning **07:00–15:00**, Evening **15:00–23:00**, Night **23:00–07:00** |
| Current shift | Server local time |
| Designer assignment | Manual names at initiation + auto-discover from folders; cross-check |
| Performance rule | **55/70 rule only** |
| Initial inventory | **Frozen snapshot** at registration |
| `error_file_name` | Flag only — excluded from hourly performance |
| Auth | 2 admin + 6 shift incharge; password `password` |

## Implementation deviations from original plan

| Planned | Built |
|---------|-------|
| .NET 8 Windows Service | Node.js + chokidar (`apps/watch-agent`) |
| PostgreSQL | SQLite (Prisma) |
| AccessTimePoller 30s | 5s poll + work-drive monitoring |
| Agent offline SQLite queue | Direct HTTP to API |
| shadcn/ui | Custom Tailwind components |

## Order folder structure

```
FN_Summer_2026/
├── (raw images in root/subfolders)
├── Asif_2312/
├── Need_QC/
├── Zubair_1522_QC/
└── Ready to Deliver/
```

## File state machine

**Designer:** `not_started` → `claimed` → `in_progress` → `need_qc`  
**QC:** `in_qc` → `qc_in_progress` → `completed`  
**Flags:** `error_file_name`, `critical_error`, `unknown_folder`, `unassigned_worker`, `invalid_assignment_format`, `count_mismatch`

## Hourly performance (55/70)

| Priority | Condition | Status |
|----------|-----------|--------|
| 1 | `total_avg < 55` | Slow |
| 2 | `total_in_progress < 55` | Slow |
| 3 | `total_in_progress > 70` | Pro-active |
| 4 | else | Active |

## UI routes

| Dashboard | Route | Role |
|-----------|-------|------|
| Production Control | `/shift-incharge/production` | shift_incharge |
| Shift Dashboard | `/shift-incharge/shift` | shift_incharge |
| Orders Analysis | `/admin/orders` | admin |
| Employee Performance | `/admin/employees` | admin |
| Shift Overview (hourly) | `/admin/shifts` | admin |

## Remaining work

1. Shift incharge hourly report page (backend ready)
2. Complex Edit UI (PATCH API ready)
3. Revert log review workflow
4. CSV employee import (post-MVP)
5. Watch-agent tests
6. Production hardening (auth on watch list GET, PostgreSQL if needed)

## Success criteria (MVP exit test)

Register order on `E:\...`, assign designers, simulate full file journey including QC at order root, verify states/tags/durations, assignment flags, hourly Slow/Active/Pro-active, progress bar, Ready to Deliver count match, dashboards live via SSE.

**Status:** Core exit test passable today. UI polish items above remain.

## Related docs

- [WORKFLOW.md](../WORKFLOW.md) — detailed business rules
- [ARCHITECTURE.md](../ARCHITECTURE.md) — technical design
- [AUDIT-GUIDE.md](../AUDIT-GUIDE.md) — verification steps
- [AGENTS.md](../../AGENTS.md) — agent onboarding

