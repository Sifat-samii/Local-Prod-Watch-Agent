# Agent Onboarding — Production Tracker

Read this file first when auditing or extending this codebase (Codex, Cursor, or other agents).

## What this system is

On-prem **file-system workflow tracker** for an image-editing production floor (~150 designers). Designers and QC **do not use the app** — they work in Windows Explorer (cut/copy/paste). A **watch agent** observes order folders and posts events to the web API. Shift Incharge and Admin use dashboards to monitor progress, flags, and hourly performance.

## Monorepo layout

```
apps/web/              Next.js 15 app — API, dashboards, state engine, Prisma/SQLite
apps/watch-agent/      Node.js chokidar agent — folder/file events, desktop monitoring
packages/shared-types/ Shared enums and AgentEventPayload
```

## Start here (read order)

1. [README.md](README.md) — quick start, folder layout, 55/70 rule
2. [docs/WORKFLOW.md](docs/WORKFLOW.md) — business rules and state machine
3. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, data flow, key modules
4. [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md) — done / partial / missing
5. [docs/plans/production-tracker-mvp.md](docs/plans/production-tracker-mvp.md) — original MVP spec (updated)
6. [docs/AUDIT-GUIDE.md](docs/AUDIT-GUIDE.md) — how to verify behavior

## Critical code paths

| Concern | Primary files |
|---------|---------------|
| State machine | `apps/web/src/lib/state-engine.ts` |
| Agent event routing | `apps/web/src/lib/event-router.ts` |
| Disk ↔ DB sync | `apps/web/src/lib/order-reconcile.ts` |
| Folder/name rules | `apps/web/src/lib/folder-utils.ts` |
| Desktop detection (web) | `apps/web/src/lib/path-utils.ts` |
| Desktop detection (agent) | `apps/watch-agent/src/desktop-paths.ts` |
| Hourly 55/70 rule | `apps/web/src/lib/performance.ts` |
| Watch agent | `apps/watch-agent/src/index.ts` |
| Event ingest API | `apps/web/src/app/api/events/ingest/route.ts` |
| Schema | `apps/web/prisma/schema.prisma` |
| Shared types | `packages/shared-types/src/index.ts` |

## Dev commands

```bash
pnpm install
pnpm db:push && pnpm db:seed
pnpm dev              # web @ http://localhost:3000
pnpm dev:agent        # watch agent (separate terminal)
pnpm test             # vitest (integration tests need seeded DB)
pnpm build && pnpm lint
```

Seeded users: `admin 1` / `admin 2` (admin), `shift incharge 1` … `6` (shift_incharge). Password: `password`.

## Plan vs implementation (important)

The original plan specified **.NET 8 watch agent** and **PostgreSQL**. The MVP was built with:

- **Node.js + chokidar** watch agent (Windows polling, access-time polling)
- **SQLite** via Prisma (local dev; migrate to PostgreSQL later if needed)

Do not assume .NET or PostgreSQL exist in this repo.

## Roles and routes

| Role | Routes |
|------|--------|
| shift_incharge | `/shift-incharge/production`, `/shift-incharge/shift`, `/shift-incharge/hourly` |
| admin | `/admin/orders`, `/admin/employees`, `/admin/shifts` |

Middleware: `apps/web/src/middleware.ts` — cookie session `pt_session`, role redirects.

## Agent ↔ API contract

- Agent posts `POST /api/events/ingest` with header `x-agent-key: <AGENT_API_KEY>`
- Agent polls `GET /api/events/ingest` every 3s with `x-agent-key` for active watches (`AgentWatch` table)
- Payload shape: `AgentEventPayload` in `packages/shared-types`

## Known gaps (see IMPLEMENTATION-STATUS.md)

- No tests in `watch-agent`

## Conventions

- **Frozen inventory**: `orders.total_image_count` set at registration; never recalculated
- **Workflow items** keyed by `baseName` per order (logical file through pipeline)
- **File instances** track each physical file at each folder location
- **Reconciliation**: disk is source of truth when agent posts `reconciliation` events
- Match existing patterns; prefer surgical changes over refactors
- Run `pnpm test`, `pnpm lint`, `pnpm build` after code changes

## Safe audit checklist

1. Read `docs/AUDIT-GUIDE.md`
2. Run `pnpm test` after `pnpm db:seed`
3. Trace one event: agent `file_moved` → `event-router` → `state-engine` → Prisma
4. Compare folder rules in `folder-utils.ts` against `docs/WORKFLOW.md`
5. Check `IMPLEMENTATION-STATUS.md` before building features already marked partial
