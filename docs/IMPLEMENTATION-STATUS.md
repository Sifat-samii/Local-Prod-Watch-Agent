# Implementation Status

Last updated: 2026-06-30. Use this to avoid re-auditing what already exists.

## Stack (as built vs original plan)

| Original plan | Built | Notes |
|---------------|-------|-------|
| .NET 8 Windows Service watch agent | **Node.js + chokidar** | `apps/watch-agent` — intentional MVP pivot |
| PostgreSQL | **SQLite** | Prisma `provider = "sqlite"` — fine for local MVP |
| shadcn/ui | Tailwind + custom `ui.tsx` | Functional, not full shadcn |
| Agent offline SQLite queue | **Not implemented** | Agent posts directly; no local queue |

## Feature checklist

| Feature | Status | Location / notes |
|---------|--------|------------------|
| pnpm monorepo scaffold | **Done** | Root `package.json`, `apps/*`, `packages/shared-types` |
| Prisma schema + seed | **Done** | 3 shifts, 2 admin, 6 shift incharge |
| Username/password auth | **Done** | `auth.ts`, `middleware.ts` |
| Role-based route guards | **Done** | admin vs shift_incharge |
| Register order (paste path) | **Done** | `POST /api/orders`, production page |
| Pre-register folder scan | **Done** | `POST /api/orders/scan` |
| Manual designer assignment | **Done** | On create or add to existing order |
| Auto-discover designers | **Done** | `OrderDiscoveredDesigner`, folder create handler |
| Assignment cross-check flags | **Done** | `unassigned_worker`, `invalid_assignment_format` |
| Frozen inventory snapshot | **Done** | `registerOrderInventory` in state-engine |
| Watch agent (order folders) | **Done** | chokidar + `AgentWatch` sync |
| Work-drive copy detection | **Done** | `work-drive-paths.ts`, `file_on_work_drive` events |
| Access-time polling | **Done** | 5s poll, `read` vs `modify`; designer reads do not start work |
| Full state machine | **Done** | claimed → in_progress → need_qc → in_qc → qc_in_progress → completed |
| Filename matching + flags | **Done** | `error_file_name`, `critical_error`, `count_mismatch`, `unknown_folder` |
| File revert logging | **Done** | `FileRevertLog`, `revert-log.ts` |
| Disk reconciliation | **Done** | `order-reconcile.ts`, agent 10s timer, API + UI on load |
| SSE realtime dashboards | **Done** | `/api/sse`, instant/deferred refresh tiers |
| Shift incharge production page | **Done** | `/shift-incharge/production` |
| Shift incharge shift dashboard | **Done** | `/shift-incharge/shift` |
| Admin orders dashboard | **Done** | `/admin/orders` — flags, revert log display + review action |
| Admin employees dashboard | **Done** | `/admin/employees` |
| Admin shifts (hourly view) | **Done** | `/admin/shifts` — view-only hourly grid |
| Hourly 55/70 backend | **Done** | `performance.ts`, recomputed on Need QC paste |
| Delete order | **Done** | Shift incharge, confirm dialog |
| Remove designer from order | **Done** | Resets affected workflow items |
| Unit tests | **Done** | `core.test.ts` |
| Integration tests | **Done** | `workflow.integration.test.ts` (~24 cases) |
| Shift incharge hourly report UI | **Done** | `/shift-incharge/hourly` |
| Complex Edit checkbox UI | **Done** | Shift incharge hourly view toggles `complexEditExcused` |
| Revert log review workflow | **Done** | Admin can mark revert logs reviewed |
| CSV employee import | **Not started** | Post-MVP per plan |
| Watch agent tests | **Missing** | No test script in watch-agent |
| Agent offline queue | **Not started** | Direct HTTP only |
| PostgreSQL migration | **Not started** | Schema is SQLite-compatible |
| Office server / Z: deployment | **Not started** | Production order folders expected on Z:; work copies on D:/E:/F: |

## Recent work (in progress / just landed)

These modules reflect active refinement — audit here first:

1. **order-reconcile.ts** — disk source-of-truth sync, pipeline-only scan
2. **file-location.ts** — authoritative location when basename in multiple folders
3. **path-utils.ts** (web) + **work-drive-paths.ts** (agent) — work-drive monitoring (duplicate logic)
4. **revert-log.ts** + `FileRevertLog` model — designer revert audit trail
5. **workflow-reset.ts** — extension-aware revert rules, reconcile preserves `in_progress` when file still on D:/E:/F: work drive
6. **POST /api/orders/reconcile** — manual reconcile endpoint
7. Production page calls reconcile on load and after mutations

## Known gaps & risks

| Issue | Severity | Detail |
|-------|----------|--------|
| Duplicate D:/E:/F: work drive logic | Low | `path-utils.ts` vs `work-drive-paths.ts` — keep in sync |
| Integration tests mutate SQLite | Low | Run `db:seed` before tests; not isolated per test |
| No root `typecheck` script | Low | Use `pnpm build` for TS check |

## Suggested next tasks (priority order)

1. Consolidate work-drive path helpers (shared package or single module)
2. Watch-agent unit tests for move-pairing and event payload shape
3. CSV employee import page (post-MVP)
4. Production deployment pass on office server / Z: drive

## Verification commands

```bash
pnpm db:push && pnpm db:seed
pnpm test
pnpm lint
pnpm build
```

Integration tests require seeded DB and write to `apps/web/dev.db`.

