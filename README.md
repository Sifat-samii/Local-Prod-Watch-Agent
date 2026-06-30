# Production Tracker

On-prem image editing production workflow tracker. Monitors order folders on a local/network drive, tracks every file through the designer → Need QC → QC → Ready to Deliver pipeline, and provides Shift Incharge + Admin dashboards.

**For AI agents / Codex:** start with [AGENTS.md](AGENTS.md), then [docs/](docs/).

## Stack

| Package | Tech | Role |
|---------|------|------|
| **apps/web** | Next.js 15 + Prisma + SQLite | Dashboards, API, state engine |
| **apps/watch-agent** | Node.js + chokidar | File watcher, desktop monitoring |
| **packages/shared-types** | TypeScript | Shared enums and event payloads |

> Original plan used .NET agent + PostgreSQL. MVP uses Node watch-agent + SQLite. See [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).

## Quick start

### 1. Install dependencies

```bash
pnpm install
```

### 2. Initialize database

```bash
pnpm db:push
pnpm db:seed
```

Seeded users (password: `password`):

| Username | Role |
|----------|------|
| admin 1, admin 2 | admin |
| shift incharge 1 … 6 | shift_incharge |

### 3. Configure environment

Copy `apps/web/.env.example` to `apps/web/.env`. Defaults work for local dev.

Optional `apps/watch-agent/.env`:

```
API_URL=http://localhost:3000
AGENT_API_KEY=dev-agent-key
```

### 4. Run web app

```bash
pnpm dev
```

Open http://localhost:3000

### 5. Run watch agent (separate terminal)

```bash
pnpm dev:agent
```

Both processes must run for live file tracking.

## MVP test workflow

1. Create a test order folder, e.g. `E:\TestOrders\FN_Summer_2026`
2. Add raw images (`.jpg`, `.png`, etc.) in the folder or subfolders
3. Login as **shift incharge 1** / `password`
4. Paste path, set avg edit time, add designers (`Asif_2312`), **Push to Production**
5. Simulate designer workflow on the drive:
   - Create `Asif_2312` folder, cut images into it
   - Copy locally (`file_access_changed` read on designer folder → `in_progress`)
   - Create `Need_QC`, paste edited files (new extension OK, same basename)
   - Create `Zubair_1522_QC` at order root, cut from Need QC
   - Create `Ready to Deliver`, paste final files (same extension as Need QC)
6. View dashboards — order progress, flags, shift hourly report, and admin analysis

## Order folder layout

```
FN_Summer_2026/
├── raw images (any subfolder depth)
├── Asif_2312/           ← designer (order root)
├── Need_QC/
├── Zubair_1522_QC/      ← QC (order root, sibling to Need_QC)
└── Ready to Deliver/
```

## Hourly performance (55/70 rule)

Per designer per clock hour (Need QC pastes only, excludes name errors):

- **Slow** if `total_avg < 55` OR `total_in_progress < 55`
- **Pro-active** if `total_in_progress > 70`
- **Active** otherwise

Hourly UI is on **Shift Incharge → Hourly Report** and **Admin → Shifts**. Shift incharge can mark slow hours as Complex Edit excused.

## Documentation

| Doc | Purpose |
|-----|---------|
| [AGENTS.md](AGENTS.md) | Agent/Codex onboarding |
| [docs/WORKFLOW.md](docs/WORKFLOW.md) | Business rules and state machine |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design and modules |
| [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md) | Done / partial / missing |
| [docs/AUDIT-GUIDE.md](docs/AUDIT-GUIDE.md) | How to verify the system |
| [docs/plans/production-tracker-mvp.md](docs/plans/production-tracker-mvp.md) | MVP spec and todos |

## Scripts

| Command | Description |
|---------|-------------|
| `pnpm dev` | Web app |
| `pnpm dev:agent` | Watch agent |
| `pnpm build` | Production build (web) |
| `pnpm lint` | ESLint (web) |
| `pnpm test` | Vitest (run `db:seed` first) |
| `pnpm db:push` | Apply schema |
| `pnpm db:seed` | Seed users & shifts |

## Shifts

- Morning: 07:00–15:00
- Evening: 15:00–23:00
- Night: 23:00–07:00

Current shift determined by server local time.
