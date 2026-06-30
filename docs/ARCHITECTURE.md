# Architecture

## High-level data flow

```mermaid
flowchart LR
  subgraph floor [Production Floor]
    Explorer[Windows Explorer]
    WorkDrive[D:/E:/F: work drives]
  end

  subgraph agent [watch-agent]
    Chokidar[chokidar FSW]
    AccessPoll[Access-time poll 5s]
    WorkDriveWatch[Work-drive watcher]
    ReconcileTimer[Reconcile timer 10s]
  end

  subgraph web [apps/web]
    Ingest["POST /api/events/ingest"]
    Router[event-router.ts]
    Engine[state-engine.ts]
    Reconcile[order-reconcile.ts]
    DB[(SQLite / Prisma)]
    SSE[SSE /api/sse]
    UI[Dashboards]
  end

  Explorer --> Chokidar
  WorkDrive --> WorkDriveWatch
  Chokidar --> Ingest
  WorkDriveWatch --> Ingest
  AccessPoll --> Ingest
  ReconcileTimer --> Ingest
  Ingest --> Router
  Router --> Engine
  Router --> Reconcile
  Engine --> DB
  Reconcile --> DB
  DB --> UI
  Engine --> SSE
  SSE --> UI
```

## Components

### apps/web (Next.js 15)

| Layer | Location | Responsibility |
|-------|----------|----------------|
| API routes | `src/app/api/` | REST endpoints, agent ingest, SSE |
| Dashboards | `src/app/(dashboard)/` | Shift incharge + admin UI |
| Domain logic | `src/lib/` | State machine, analytics, auth |
| Data | `prisma/schema.prisma` | SQLite models |
| Auth | `src/lib/auth.ts`, `src/middleware.ts` | Cookie session, role guards |

### apps/watch-agent (Node.js)

Runs on a machine with access to Z: order folders and D:/E:/F: designer work drives.

| Mechanism | Interval | Purpose |
|-----------|----------|---------|
| Watch sync | 3s | Poll API for new `AgentWatch` registrations |
| chokidar per order | realtime | Folder create/delete, file create/move/delete |
| Access-time poll | 5s | Detect share-file reads/changes; QC reads can start `qc_in_progress` |
| Reconciliation | 10s | Post `reconciliation` event → web runs disk sync |
| Work-drive reconcile | 5s | Refresh work-drive file index |
| Move pairing | 800ms | Pair unlink+add for cut/paste detection |

### packages/shared-types

Single source for `WorkflowStatus`, `AgentEventType`, `AgentEventPayload`, `IMAGE_EXTENSIONS`.

## Core modules

### state-engine.ts

Workflow brain. Handles:

- `scanOrderFolder` / `registerOrderInventory` — frozen snapshot at push-to-production
- `processFileInDesignerFolder`, `processFileAccessChanged`, `processNeedQcPaste`, etc.
- Flag creation (`error_file_name`, `critical_error`, `unassigned_worker`, …)
- Hourly performance recompute on successful Need QC pastes

### event-router.ts

- `routeAgentEvent(payload)` — dispatches to state-engine or reconcile
- `classifyAgentEventRefreshTier` — `instant` vs `deferred` SSE refresh (Need QC/QC/RTD pastes debounced)
- `registerWatch` / `getActiveWatches` — agent registration

### order-reconcile.ts

Filesystem source-of-truth sync when agent posts `reconciliation`:

- Scans pipeline folders only (designer, Need QC, QC, Ready to Deliver, order root)
- Uses `file-location.ts` priority when same basename exists in multiple places
- Aligns `WorkflowItem.status`, handles reverts, folder registry

### file-location.ts

When one logical file (`baseName`) appears in multiple folders, picks authoritative location by pipeline priority (e.g. Ready to Deliver > QC > Need QC > designer > root).

### performance.ts

- Shift resolution from server local time (Morning 07–15, Evening 15–23, Night 23–07)
- Clock-based hour buckets
- 55/70 hourly status evaluation
- Per-file timing arrows (faster/slower than order avg)

### workflow-reset.ts + revert-log.ts

- Reset workflow items when files return to order root or designer removed
- `FileRevertLog` records designer reverts for admin review

## Database (key models)

| Model | Purpose |
|-------|---------|
| `Order` | Registered folder path, frozen `totalImageCount`, `avgEditMinutes`, status |
| `WorkflowItem` | One row per raw image basename; status + timestamps + durations |
| `FileInstance` | Physical file at a folder location |
| `WorkflowFolder` | Known designer/QC/system folders |
| `FileEvent` | Audit log with `shiftId` |
| `FileFlag` | Errors and warnings |
| `FileRevertLog` | Revert events (`reviewed` flag for admin) |
| `HourlyPerformance` | Per designer per clock hour (55/70 status) |
| `AgentWatch` | Active folder paths the agent should watch |
| `OrderAssignedDesigner` | Manual shift incharge assignment |
| `OrderDiscoveredDesigner` | Auto-discovered from folder names |

## Realtime

- In-process event bus: `src/lib/realtime.ts`
- Clients connect to `GET /api/sse`
- State changes emit `instant` or `deferred` refresh signals

## API surface

| Route | Auth | Purpose |
|-------|------|---------|
| `POST /api/events/ingest` | API key | Agent events |
| `GET /api/events/ingest` | API key | Active watches list |
| `POST /api/orders` | Session | Register order / add designers |
| `POST /api/orders/scan` | Session | Pre-register folder preview |
| `POST /api/orders/reconcile` | Session | Manual disk reconcile |
| `GET /api/orders/[id]` | Session | Order detail + stats |
| `DELETE /api/orders/[id]` | Session | Delete order |
| `GET /api/performance/hourly` | Session | Hourly report |
| `PATCH /api/performance/hourly` | Session | Set `complexEditExcused` |
| `PATCH /api/reverts/[id]` | Admin session | Mark revert log reviewed/unreviewed |
| `GET /api/analytics/shift` | Session | Shift dashboard data |
| `GET /api/analytics/employees` | Session | Employee analytics |
| `GET /api/sse` | Public | SSE stream |

## Environment

**apps/web/.env** (see `.env.example`):

```
DATABASE_URL="file:./dev.db"
SESSION_SECRET="..."
AGENT_API_KEY="dev-agent-key"
```

**apps/watch-agent** (optional `.env`):

```
API_URL="http://localhost:3000"
AGENT_API_KEY="dev-agent-key"
```

## Tests

| File | Scope |
|------|-------|
| `src/lib/__tests__/core.test.ts` | Unit: folder-utils, performance, path-utils, refresh tiers |
| `src/lib/__tests__/workflow.integration.test.ts` | Full pipeline via `routeAgentEvent` (~24 cases; needs `db:seed`) |

No watch-agent tests yet.

