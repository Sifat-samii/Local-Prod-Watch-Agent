---
name: Watch Agent V2
overview: "Production-grade filesystem watcher for Production Tracker — durable delivery, accurate move detection, scoped reconciliation, Final Done live watch, health reporting, and Windows service deployment."
status: in_progress
target: watch-agent-v2
last_updated: 2026-07-07
depends_on:
  - docs/WORKFLOW.md
  - docs/ARCHITECTURE.md
  - apps/watch-agent/src/index.ts
  - apps/web/src/lib/event-router.ts
  - apps/web/src/lib/order-reconcile.ts
---

# Watch Agent V2 — Target Specification

## 1. Purpose

The Watch Agent V2 is the on-prem **filesystem sensor** for Production Tracker. It observes registered production order folders on Windows (local disks and network shares), converts physical file/folder operations into structured events, and delivers them reliably to the web API.

The agent does **not** own workflow business rules. It must be:

- **Accurate** — correctly distinguish moves, copies, deletes, and in-progress writes
- **Robust** — survive API outages, network blips, and process restarts without losing events
- **Timely** — reflect designer/QC actions in dashboards within seconds, not minutes
- **Observable** — report health so Shift Incharge / Admin can trust the system is watching

This document is the build target. Implementation follows the phases in §12.

---

## 2. Relationship to the Web App

```text
Windows Explorer
       |
       v
+--------------------------------------+
|           Watch Agent V2             |
|  chokidar watchers + local queue     |
|  move pairing + write-finish gates   |
+--------------------------------------+
       |  POST /api/events/ingest
       |  GET  /api/events/ingest (watch list + config)
       |  POST /api/events/agent-heartbeat (new, Phase 4)
       v
+--------------------------------------+
|              Web App                 |
|  event-router -> state-engine        |
|  order-reconcile (authoritative)     |
+--------------------------------------+
```

**Division of responsibility**

| Layer | Owns |
|-------|------|
| Watch Agent | Detection, dedupe at source, durable delivery, watch lifecycle, heartbeat |
| Web App | State transitions, wrong-folder rules, reconciliation logic, UI refresh tiers, ingest idempotency |

Reconciliation remains **authoritative on the server**. The agent triggers it intelligently; it does not replace it.

---

## 3. Goals and Non-Goals

### 3.1 Goals

1. Zero event loss under normal API downtime (minutes to hours)
2. Idempotent event delivery (safe retries)
3. Accurate `file_moved` vs `file_deleted` + `file_created` on Windows and UNC paths
4. Live detection for category workflow folders **and** Final Done paths
5. Reduced unnecessary full-disk reconciliation
6. Production deployment as a Windows Service with auto-restart
7. Operator-visible agent health in the dashboard
8. Dedicated unit and integration test coverage for agent logic

### 3.2 Non-Goals (V2)

- Replacing chokidar with a custom kernel driver
- PostgreSQL migration (agent queue stays local SQLite)
- Multi-agent leader election across machines (document extension point only)
- Offline agent -> offline web app sync (web app must be reachable)
- Designers/QC interacting with the agent directly

---

## 4. Watch Scope

### 4.1 Category order folders (existing)

One watcher per active `AgentWatch` row:

- Path: registered category folder (`Order.folderPath`)
- Depth: unlimited under category root
- Events: images + pipeline folder events (see §6)

### 4.2 Final Done paths (Phase 3)

One additional watcher per category order:

- Path: `Order.finalDonePath` (`_Final Done/<main order>/<category>`)
- Purpose: near-instant Final QC detection without waiting for full reconcile

### 4.3 Watch registry sync

Poll `GET /api/events/ingest` every **3s** (configurable). Start/stop/restart watchers as `AgentWatch` rows change.

### 4.4 Ignored paths (agent-side pre-filter)

Skip before enqueue:

- Non-image extensions (`IMAGE_EXTENSIONS`)
- Temp/partial files: `~$*`, `*.tmp`, `*.partial`, `*.crdownload`, `Thumbs.db`, `.DS_Store`, `desktop.ini`
- Files outside order tree (`isUnderOrderTree`)
- Folder events outside `shouldReportFolderEvent` rules

---

## 5. Event Types

All events use `AgentEventPayload` from `@production-tracker/shared-types`.

| eventType | When emitted | Required fields |
|-----------|--------------|-----------------|
| `file_created` | New stable image in watched tree | `eventId`, `orderId`, `orderPath`, `filePath`, `fileName`, `occurredAt` |
| `file_moved` | Paired unlink+add or native rename | above + `fromPath`, `toPath` |
| `file_deleted` | Unlink without pair (non-designer) | `fromPath` |
| `file_removed_from_designer` | Unlink from designer folder without pair | `fromPath` |
| `folder_created` | Pipeline folder created | `folderName` |
| `folder_deleted` | Pipeline folder removed | `folderName` |
| `reconciliation` | Scoped or full disk sync request | `filePath` = order root or hint path |

### 5.1 V2 metadata

- `eventId` — UUID v4, **required in V2**
- `detectedAt` — agent detection timestamp
- `workstationName` — `os.hostname()`
- `fileSize` — bytes after write-finish (Phase 2)

---

## 6. Accuracy — Move Detection and Write Finish

### 6.1 Move pairing

Windows often emits unlink + add instead of rename. Pairing rules:

1. Key: `orderId + lowercase(fileName)`
2. On unlink: schedule pending entry
3. On add within window: emit single `file_moved`
4. On timeout: emit `file_deleted` or `file_removed_from_designer`

Configurable windows per deployment profile:

| Profile | `movePairMs` | Use case |
|---------|--------------|----------|
| `local` | 800 | Fast local SSD |
| `network` | 2500 | UNC / NAS |
| `large_files` | 5000 | Heavy PSD/PSB over network |

### 6.2 Write-finish gating

Do not enqueue until file is stable (`awaitWriteFinish`). Extension-specific thresholds for psd/psb in Phase 2.

### 6.3 Ordering guarantees

- Events for the **same order** are delivered FIFO from the queue (monotonic `sequence` per order)
- Cross-order events may be batched for throughput

---

## 7. Robustness — Durable Event Queue

### 7.1 Local persistence (SQLite via better-sqlite3, WAL mode)

```sql
CREATE TABLE queued_events (
  id            TEXT PRIMARY KEY,   -- eventId (UUID)
  order_id      TEXT NOT NULL,
  payload_json  TEXT NOT NULL,
  sequence      INTEGER NOT NULL,   -- monotonic per order
  status        TEXT NOT NULL,      -- pending | dead
  attempts      INTEGER NOT NULL DEFAULT 0,
  last_error    TEXT,
  created_at    TEXT NOT NULL,
  next_retry_at TEXT
);
```

Flow: chokidar handler -> validate -> **write to queue** -> delivery loop claims per-order frontier batch -> POST -> on 2xx delete; on transport failure increment attempts + backoff; after max attempts -> `dead`.

### 7.2 Delivery policy

| Setting | Default |
|---------|---------|
| Batch size | 25 events |
| Flush interval | 150ms |
| Initial retry delay | 1s |
| Max retry delay | 5min |
| Max attempts | 20 |
| Dead letter retention | 7 days |

The delivery loop is the **only** path to HTTP POST (no fire-and-forget).

### 7.3 Idempotent server ingest

- Web app persists processed `eventId` in `ProcessedAgentEvent`
- Duplicate `eventId` -> `{ ok: true, duplicate: true }` without re-running transitions
- Makes retries safe

### 7.4 Startup recovery

On start: open queue, replay pending events in `(order_id, sequence)` order via the normal delivery loop.

---

## 8. Reconciliation Strategy (Phase 3)

Replace blind 10s full reconcile of all orders with:

| Tier | Trigger | Scope |
|------|---------|-------|
| Live event | move/create to deferred folder | transition only |
| Idle | no events for order in 30s | full reconcile that order |
| Safety net | global interval 120s | full reconcile all orders |

---

## 9. Observability and Health (Phase 4)

- `POST /api/events/agent-heartbeat` every 15s (agentId, hostname, version, watchedOrderCount, queueDepth, deadLetterCount, lastSuccessfulIngestAt)
- Dashboard "agent last seen" indicator
- Structured JSON logging, no secrets

---

## 10. Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `API_URL` | yes | — | Web app base URL |
| `AGENT_API_KEY` | yes | — | Must not be default in production |
| `AGENT_ID` | no | auto-persisted | Stable instance identity |
| `AGENT_PROFILE` | no | `local` | `local` \| `network` \| `large_files` |
| `SYNC_MS` | no | 3000 | Watch list poll interval |
| `IDLE_RECONCILE_MS` | no | 30000 | Reconcile an order after this much inactivity |
| `SAFETY_RECONCILE_MS` | no | 120000 | Global safety-net full reconcile interval |
| `FINAL_DONE_DEBOUNCE_MS` | no | 1000 | Debounce for Final Done live reconciles |
| `QUEUE_PATH` | no | `./agent-queue.db` | Local queue database |
| `QUEUE_BATCH_SIZE` | no | 25 | Delivery batch size |
| `QUEUE_FLUSH_MS` | no | 150 | Delivery loop interval |
| `QUEUE_MAX_ATTEMPTS` | no | 20 | Attempts before dead letter |

Production guard: reject insecure `AGENT_API_KEY` values when `NODE_ENV=production`.

---

## 11. Deployment (Phase 4)

- One agent process per filesystem root / floor PC
- Node.js 22 LTS
- Windows Service via NSSM or node-windows, delayed auto-start, auto-restart
- Graceful shutdown: stop watchers, flush delivery loop, final heartbeat

---

## 12. Implementation Phases

### Phase 0 — Foundation (no behavior change) — DONE

- [x] Extract agent modules: `config`, `filters`, `events`, `api`, `pairing`, `watchers`
- [x] Add agent unit test harness (vitest)
- [x] Tests for `paths`, `filters`, `pairing`

### Phase 1 — Durable queue + idempotent ingest — DONE

- [x] Local SQLite queue (`queue.ts`) with per-order sequence, retry/backoff, dead letters
- [x] Delivery loop (`delivery.ts`) as the only POST path
- [x] Required `eventId` on all events (`events.ts`)
- [x] Server `ProcessedAgentEvent` dedupe in ingest route
- [x] Startup recovery via queue replay
- [x] Queue unit tests

### Phase 2 — Accuracy — DONE

- [x] Configurable move-pair profiles wired to watchers (`config.ts` `PROFILE_TUNING`)
- [x] Size-aware pairing via known-size cache + tolerance ratio
- [x] Profile-based write-finish thresholds (psd/psb covered by `awaitWriteFinish` + `large_files` profile)
- [x] Zero-byte skip + `fileSize` on file events
- [x] Per-order sequence ordering asserted end-to-end (`delivery.test.ts`)

### Phase 3 — Final Done live watch + smart reconcile — DONE

- [x] Watch `Order.finalDonePath` per order (server returns it from `getActiveWatches`)
- [x] Final Done changes fire a debounced `reconciliation` (reuses authoritative `reconcileOrderFromDisk`)
- [x] Replaced blanket 10s reconcile with idle (30s) + safety-net (120s) scheduling

### Phase 4 — Operations — DONE

- [x] Heartbeat API (`POST /api/events/agent-heartbeat`) + `AgentHeartbeat` table
- [x] Admin read API (`GET /api/admin/agent-status`) + health classification
- [x] Dashboard agent status indicator (`AgentStatusBadge` on admin overview)
- [x] Structured JSON logging + size-based file rotation (`logger.ts`)
- [x] Stable agent identity persisted next to the queue (`resolveAgentId`)
- [x] Windows Service install/uninstall scripts (NSSM) + runbook (§18)

### Phase 5 — Hardening — DONE

- [x] Dead-letter export/replay/purge CLI (`pnpm queue ...`) + queue methods
- [x] Load test: 50 orders x 20 events drain with per-order FIFO
- [x] Watch resilience tests for unavailable / UNC-offline paths
- [x] Manual UNC disconnect/reconnect soak procedure (§18)

---

## 13. Testing Strategy

### 13.1 Agent unit tests (`apps/watch-agent/src/__tests__`)

| Module | Cases |
|--------|-------|
| `paths` | Designer/QC folder detection, `shouldReportFolderEvent` |
| `filters` | Temp files, extensions |
| `pairing` | Pair within window, timeout delete, designer removal |
| `queue` | Enqueue, per-order frontier, retry/backoff, dead letter, recovery |

### 13.2 Web app tests

- Ingest dedupe by `eventId`

### 13.3 Manual QA checklist

1. Register order -> agent picks up watch within 3s
2. Move file through designer -> Need QC -> QC folder -> QC Done (each < 5s UI)
3. Stop web app -> move 10 files -> start web app -> all transitions applied
4. Kill agent -> restart -> no duplicate transitions

---

## 14. API Changes Summary

| Route | Change |
|-------|--------|
| `POST /api/events/ingest` | Dedupe by `eventId`; per-event `duplicate` result |
| `GET /api/events/ingest` | Returns `finalDonePath` per watch (Phase 3) |
| `POST /api/events/agent-heartbeat` | New — agent health upsert, `x-agent-key` (Phase 4) |
| `GET /api/admin/agent-status` | New — dashboard reads agent health, session admin (Phase 4) |
| Prisma | `ProcessedAgentEvent` (Phase 1); `AgentHeartbeat` (Phase 4) |

Agent-facing routes remain authenticated via `x-agent-key` and are exempt from browser CSRF; `/api/admin/agent-status` uses session admin auth.

---

## 15. Risks and Mitigations

| Risk | Mitigation |
|------|------------|
| Queue DB corruption | WAL mode; dead-letter retention; replay |
| Duplicate transitions on retry | Server-side `eventId` dedupe |
| NAS polling lag | `network` profile; longer pair window |
| Native build failure (better-sqlite3) | Prebuilt binaries for Node 22 x64; documented fallback |
| Large PSD false "complete" | Extension-specific stability threshold + size gate (Phase 2) |

---

## 16. Success Metrics

| Metric | V1 | V2 target |
|--------|-----|-----------|
| Event loss during 5min API outage | High | Zero |
| UI update latency (local move) | 1–5s | < 3s p95 |
| Final QC detection | up to 10s+ | < 5s p95 (Phase 3) |
| Agent test coverage | 0% | > 80% agent modules |
| Operator visibility | Console only | Dashboard heartbeat (Phase 4) |

---

## 17. References

- `apps/watch-agent/src/*` — agent modules
- `apps/web/src/lib/event-router.ts` — ingest routing
- `apps/web/src/lib/order-reconcile.ts` — authoritative disk sync
- `docs/WORKFLOW.md`, `docs/ARCHITECTURE.md`

---

## 18. Operations Runbook

### 18.1 Run modes

```bash
# Foreground (dev / manual)
pnpm dev:agent

# Production (built-in guard rejects insecure AGENT_API_KEY)
NODE_ENV=production AGENT_API_KEY=<unique-key> pnpm --filter @production-tracker/watch-agent start
```

### 18.2 Install as a Windows service (NSSM)

1. Install NSSM (https://nssm.cc) and ensure `nssm` is on PATH.
2. From `apps/watch-agent`:

```powershell
./scripts/install-service.ps1 -ApiUrl "http://tracker.local:3000" -AgentKey "<unique-key>" -Profile network
```

3. Manage: `nssm status|restart|stop ProductionTrackerWatchAgent`.
4. Remove: `./scripts/uninstall-service.ps1`.

The service uses delayed auto-start (so UNC shares are mounted first) and auto-restarts on crash.

### 18.3 Dead-letter queue operations

```bash
pnpm --filter @production-tracker/watch-agent queue stats
pnpm --filter @production-tracker/watch-agent queue dlq:list
pnpm --filter @production-tracker/watch-agent queue dlq:export dlq-backup.json
pnpm --filter @production-tracker/watch-agent queue dlq:replay        # requeue all
pnpm --filter @production-tracker/watch-agent queue dlq:replay <id>   # requeue one
pnpm --filter @production-tracker/watch-agent queue dlq:purge         # delete all
```

Dead letters occur only after `QUEUE_MAX_ATTEMPTS` (default 20) transport failures. Investigate the API before replaying.

### 18.4 Health monitoring

- The admin Overview page shows a **Watch Agent** badge (online / degraded / offline), watched-order count, queue depth, and dead-letter count per agent.
- Thresholds: degraded after 30s without a heartbeat, offline after 120s.
- Heartbeats are sent every `HEARTBEAT_MS` (default 15s).

### 18.5 Manual UNC disconnect/reconnect soak (Phase 5)

Automated tests cover missing-path resilience; validate real UNC behavior manually before rollout:

1. Point an order folder at a UNC share and start the agent.
2. Move a few files through the workflow; confirm dashboard updates.
3. Disconnect the share (unplug network / `net use <share> /delete`).
4. Move/create files locally on another watched order; confirm those still deliver.
5. Confirm the agent logs `watch_error` but does not crash.
6. Reconnect the share; within one sync cycle + safety reconcile (≤120s) the reconnected order should reconcile from disk.
7. Confirm queue depth returns to 0 and no unexpected dead letters.
