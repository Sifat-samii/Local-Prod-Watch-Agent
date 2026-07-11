# Supabase Setup

Production Tracker uses Supabase PostgreSQL through Prisma. It does not use Supabase Auth, the Data API, or RLS in Database v1.0.

## Required Environment Variables

Store local secrets in `apps/web/.env.local`. Do not commit real values. See `apps/web/.env.example` for placeholders.

```text
DATABASE_URL="postgresql://..."
DIRECT_URL="postgresql://..."
SESSION_SECRET="..."
AGENT_API_KEY="..."
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

Connection roles:

- `DATABASE_URL` is the app runtime connection used by Next.js and Prisma Client (Supabase transaction-mode pooler, port 6543).
- `DIRECT_URL` is the session-mode connection used by Prisma Migrate (port 5432). **Both must be set** — Prisma schema requires `directUrl` even at runtime.
- `SESSION_SECRET` signs login session cookies.
- `AGENT_API_KEY` must match the watch-agent environment when `pnpm dev:agent` is running.
- `NEXT_PUBLIC_APP_URL` is the public site origin (local or deployed).

### Not used

Do **not** add these unless you intentionally adopt `@supabase/supabase-js` and implement RLS policies first:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
```

The app connects to Postgres through Prisma only. Public tables currently have RLS disabled; exposing the anon key would allow unrestricted Data API access.

## Prisma Commands

Run from the repository root:

```bash
pnpm db:generate
pnpm db:migrate:status
pnpm db:migrate:deploy
```

These proxy to `@production-tracker/web` and load `apps/web/.env.local` for migration commands.

Equivalent from `apps/web`:

```bash
pnpm db:generate
pnpm db:migrate:status
pnpm db:migrate:deploy
```

Optional diff check (must produce empty output after migrations are deployed):

```bash
cd apps/web
pnpm exec -- dotenv -e .env.local -- prisma migrate diff --from-schema-datasource=prisma/schema.prisma --to-schema-datamodel=prisma/schema.prisma --script
```

Do not use this command against Supabase production:

```bash
prisma db push
```

## Vercel Deployment

### Project settings (monorepo)

| Setting | Value |
|---------|-------|
| Install Command | `pnpm install` |
| Build Command | `pnpm --filter @production-tracker/web build` |
| Output Directory | Next.js default (or set Root Directory to `apps/web` if your Vercel project is scoped there) |

### Required environment variables (Production)

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Supabase transaction pooler (`…:6543/…?pgbouncer=true`) |
| `DIRECT_URL` | Supabase session pooler (`…:5432/…`) — required by Prisma schema |
| `SESSION_SECRET` | Strong random secret for session cookies |
| `AGENT_API_KEY` | Must match on-prem watch-agent (not `dev-agent-key` in production) |
| `NEXT_PUBLIC_APP_URL` | Deployed origin, e.g. `https://your-app.vercel.app` |

Do **not** set `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` unless you add Supabase client usage.

### Migrations are not run on Vercel build

The build runs `postinstall` → `pnpm db:generate` only. **Migrations are not applied automatically** during deploy — this avoids accidental schema changes on every build and keeps migration windows operator-controlled.

Before first production deploy (or after schema changes), run manually from a trusted machine with production credentials:

```bash
pnpm db:migrate:status   # verify against prod .env.local or exported vars
pnpm db:migrate:deploy   # apply pending migrations only when intentional
```

Seed employee/user data separately if the production database is empty:

```bash
pnpm db:seed
```

Never run `db:seed` against production without explicit approval (default password is `password`).

## Local Runtime Verification

Start the web app:

```bash
pnpm dev
```

Expected:

- Next.js starts on `http://localhost:3000`.
- `/login` returns HTTP 200.
- Employee ID lookup returns employee details when the database is reachable.
- Web API routes use Prisma Client through `DATABASE_URL`.

Start the watch agent in a separate terminal:

```bash
pnpm dev:agent
```

Expected:

- The agent starts with the configured `API_URL` and `AGENT_API_KEY`.
- The agent posts heartbeats to `/api/events/agent-heartbeat`.
- The agent fetches active watches from `/api/events/ingest`.
- The web app writes or updates `AgentHeartbeat` in Supabase.

Keep both commands stopped during migration work.

## Production Change Control

Allowed:

- Additive Prisma migrations after review.
- Read-only duplicate/orphan/catalog checks.
- Prisma Migrate status and diff checks.
- `prisma generate`, typecheck, lint, build, and tests.

Not allowed without explicit maintenance approval:

- `prisma migrate reset`
- `prisma db push`
- Dropping tables
- Truncating tables
- Deleting production data
- Renaming columns
- Changing existing column types
- Enabling RLS or changing auth architecture

Before adding constraints:

- Unique constraints require duplicate checks.
- Foreign keys require orphan checks.
- Potentially failing checks require a remediation plan before migration.

## Backup And Restore Plan

Before each production migration window:

1. Confirm Supabase automated backups or point-in-time recovery are enabled for the project tier.
2. Record the current migration status (`pnpm db:migrate:status`).
3. Export a manual backup when the change has meaningful risk.
4. Test any non-trivial backfill on a staging/restored database first.
5. Keep the migration window quiet: stop `pnpm dev`, `pnpm dev:agent`, and other write-producing jobs.

Restore guidance:

- Prefer Supabase point-in-time recovery for production incidents when available.
- For manual restores, restore into staging first, validate application boot and key read paths, then plan production cutover.
- Never run an unreviewed destructive rollback directly on production.

## Current Known Limitations

- `overtime_sessions.scheduledShiftId` is normalized to `Shift.id` and enforced by migration `20260711100000_overtime_shift_relation`.
- `AuditEvent` exists but does not yet cover every workflow transition.
- JSON-like fields remain text until the JSONB cleanup phase.
- Status fields remain text until enum/status cleanup.
- Reporting still uses some mutable workflow timestamps.
- Seed/default credentials are development-only and must not be used for production accounts.
