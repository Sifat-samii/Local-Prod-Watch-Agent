# Audit Guide

Use this when onboarding (Codex, Cursor, or manual review) to verify the system matches requirements.

## Prerequisites

```bash
cd "e:\Cursor projects\Production_Tracker"   # adjust path
pnpm install
pnpm db:push && pnpm db:seed
```

Create `apps/web/.env` from `apps/web/.env.example`.

## 1. Automated checks

```bash
pnpm test      # unit + integration (needs seeded DB)
pnpm lint
pnpm build
```

Expected: all tests pass, no lint errors, Next.js build succeeds.

**Note:** D:/E:/F: work-drive cases are tested via mocked paths in integration tests.

## 2. Manual smoke test

### Start services

Terminal 1: `pnpm dev`  
Terminal 2: `pnpm dev:agent`

### Register an order

1. Login: `shift incharge 1` / `password`
2. Go to `/shift-incharge/production`
3. Create test folder on the Z: production server, e.g. `Z:\TestOrders\FN_Audit_2026`
4. Add 2–3 `.jpg` files in root or subfolders
5. Paste path, set avg edit time (e.g. 8 min), add designer `Asif_2312`
6. Push to Production
7. Confirm: image count matches, agent logs show watch registered

### Simulate designer workflow

On disk (Explorer):

1. Create `Asif_2312` at order root
2. Cut a raw image into `Asif_2312` → UI should show `claimed`
3. Copy file to D:/E:/F: work drive → should become `in_progress`
4. Create `Need_QC`, paste a **new** edited file (basename match, any ext) → `need_qc`
5. Create `Zubair_1522_QC` at order root, cut from Need QC → `in_qc`
6. Copy to D:/E:/F: work drive → `qc_in_progress`
7. Create `Ready to Deliver`, paste final (same name+ext as in QC folder) → `completed`

### Verify dashboards

| Check | Where |
|-------|-------|
| Order progress updates | Production page workflow table |
| Flags (if triggered) | Shift dashboard, admin orders |
| Hourly performance | Admin → Shifts (after Need QC paste) |
| Revert (optional) | Cut file back to order root → revert log on admin orders |
| SSE refresh | Changes appear without full page reload |

## 3. Code audit paths

### Event flow trace

Start: `apps/watch-agent/src/index.ts` → `postEvent()`  
End: `apps/web/src/app/api/events/ingest/route.ts` → `routeAgentEvent()` in `event-router.ts`

For each `eventType` in `packages/shared-types`, confirm a handler exists in `event-router.ts` and the correct `process*` function in `state-engine.ts`.

### Business rules trace

| Rule | Verify in |
|------|-----------|
| Designer folder `Name_ID` | `folder-utils.ts` `DESIGNER_REGEX` |
| QC folder `Name_ID_QC` at order root | `parseQcFolder`, integration tests |
| Basename match at Need QC | `processNeedQcPaste` in state-engine |
| Full name match at RTD | `processReadyToDeliverPaste` |
| 55/70 hourly | `performance.ts` + `core.test.ts` |
| Frozen inventory | `registerOrderInventory` — count never updated after registration |
| Reconciliation | `order-reconcile.ts` + agent `RECONCILE_MS` timer |

### Schema audit

Compare `prisma/schema.prisma` models against `docs/WORKFLOW.md` tables. Key relations:

- `WorkflowItem` ↔ `FileInstance` (1:many)
- `Order` ↔ `WorkflowItem` (1:many, unique `orderId + baseName`)
- `FileEvent.shiftId` — every event tagged to shift

### Auth audit

- `middleware.ts` PUBLIC paths — confirm intentional exposure
- Admin routes blocked for shift_incharge and vice versa
- Agent ingest POST requires `x-agent-key`

## 4. Test inventory

| File | What it proves |
|------|----------------|
| `core.test.ts` | Folder parsing, 55/70 math, file-location priority, refresh tiers |
| `workflow.integration.test.ts` | End-to-end state transitions, flags, revert, reconciliation |

Gaps not covered by tests:

- API route handlers (HTTP layer)
- React dashboard pages
- Watch-agent runtime behavior
- Auth login/logout flows
- SSE transport

## 5. Questions to answer in an audit report

1. Does the state machine in code match `docs/WORKFLOW.md`?
2. Are all flag types in the plan actually created in `state-engine.ts`?
3. Is reconciliation consistent with live FSW events (race conditions)?
4. Are order paths on Z: and work-drive paths limited to D:/E:/F: or configured `WORK_DRIVE_PATHS`?
5. Does hourly performance exclude `error_file_name` files?
6. Is `total_image_count` ever mutated after registration? (should be no)
7. What UI features have backend support but no frontend? (see IMPLEMENTATION-STATUS.md)
8. Security: is public `GET /api/events/ingest` acceptable for production?

## 6. File map (quick reference)

```
apps/web/src/lib/
  state-engine.ts      # State machine
  event-router.ts      # Agent event dispatch
  order-reconcile.ts   # Disk sync
  folder-utils.ts      # Name/folder rules
  performance.ts       # 55/70 + shifts
  analytics.ts         # Dashboard aggregations
  file-location.ts     # Multi-location priority
  path-utils.ts        # D:/E:/F: work drive (web)
  revert-log.ts        # Revert audit
  workflow-reset.ts    # Status reset logic

apps/watch-agent/src/
  index.ts             # Agent main loop
  paths.ts             # Order path helpers
  work-drive-paths.ts     # D:/E:/F: work drive roots (agent)

packages/shared-types/src/index.ts
```

## 7. Reporting template

When finishing an audit, document:

- **Scope**: what was reviewed
- **Pass/Fail**: automated checks
- **Behavioral findings**: mismatches vs WORKFLOW.md
- **Security findings**: auth, API exposure
- **Coverage gaps**: untested paths
- **Recommended fixes**: ordered by severity

