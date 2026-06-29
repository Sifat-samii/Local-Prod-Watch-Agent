# Production Tracker

On-prem image editing production workflow tracker. Monitors order folders on a local/network drive, tracks every file through the designer → Need QC → QC → Ready to Deliver pipeline, and provides Shift Incharge + Admin dashboards.

## Stack

- **apps/web** — Next.js 15 + Prisma + SQLite (MVP) dashboards & API
- **apps/watch-agent** — Node.js file watcher (chokidar + access-time polling)
- **packages/shared-types** — shared enums/types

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

### 3. Run web app

```bash
pnpm dev
```

Open http://localhost:3000

### 4. Run watch agent (separate terminal)

```bash
pnpm dev:agent
```

Set `API_URL` and `AGENT_API_KEY` in `apps/watch-agent/.env` if needed (defaults to localhost + `dev-agent-key`).

## MVP test workflow

1. Create a test order folder, e.g. `E:\TestOrders\FN_Summer_2026`
2. Add raw images (`.jpg`, `.png`, etc.) in the folder or subfolders
3. Login as **shift incharge 1** / `password`
4. Paste path, set avg edit time, add designers (`Asif_2312`), **Push to Production**
5. Simulate designer workflow on the drive:
   - Create `Asif_2312` folder, cut images into it
   - Copy locally (access time polled → `in_progress`)
   - Create `Need_QC`, paste edited files (new extension OK, same basename)
   - Create `Zubair_1522_QC` at order root, cut from Need QC
   - Create `Ready to Deliver`, paste final files (same extension as Need QC)
6. View dashboards — hourly report, order progress, flags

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

## Environment

`apps/web/.env`:

```
DATABASE_URL="file:./dev.db"
SESSION_SECRET="..."
AGENT_API_KEY="dev-agent-key"
```

## Scripts

| Command | Description |
|---------|-------------|
| `pnpm dev` | Web app |
| `pnpm dev:agent` | Watch agent |
| `pnpm build` | Production build |
| `pnpm test` | Unit tests |
| `pnpm db:seed` | Seed users & shifts |

## Shifts

- Morning: 07:00–15:00
- Evening: 15:00–23:00
- Night: 23:00–07:00

Current shift determined by server local time.
