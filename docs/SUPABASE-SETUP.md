# Supabase Setup

Production Tracker uses Supabase PostgreSQL through Prisma. It does not use Supabase Auth or RLS in Database v1.0.

## Required Environment Variables

Store local secrets in `apps/web/.env.local`. Do not commit real values.

```text
DATABASE_URL="postgresql://..."
DIRECT_URL="postgresql://..."
SESSION_SECRET="..."
AGENT_API_KEY="..."
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

Connection roles:

- `DATABASE_URL` is the app runtime connection used by Next.js and Prisma Client.
- `DIRECT_URL` is the direct/session connection used by Prisma Migrate.
- `AGENT_API_KEY` must match the watch-agent environment when `pnpm dev:agent` is running.

## Prisma Commands

Run commands from `apps/web`:

```bash
pnpm exec -- dotenv -e .env.local -- prisma migrate status
pnpm exec -- dotenv -e .env.local -- prisma migrate diff --from-schema-datasource=prisma/schema.prisma --to-schema-datamodel=prisma/schema.prisma --script
pnpm exec -- dotenv -e .env.local -- prisma migrate deploy
pnpm exec prisma generate
```

The diff command must produce an empty migration after migrations are deployed.

Do not use this command against Supabase production:

```bash
prisma db push
```

## Local Runtime Verification

Start the web app:

```bash
pnpm dev
```

Expected:

- Next.js starts on `http://localhost:3000`.
- `/login` returns HTTP 200.
- Web API routes can use Prisma Client through `DATABASE_URL`.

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
2. Record the current migration status.
3. Export a manual backup when the change has meaningful risk.
4. Test any non-trivial backfill on a staging/restored database first.
5. Keep the migration window quiet: stop `pnpm dev`, `pnpm dev:agent`, and other write-producing jobs.

Restore guidance:

- Prefer Supabase point-in-time recovery for production incidents when available.
- For manual restores, restore into staging first, validate application boot and key read paths, then plan production cutover.
- Never run an unreviewed destructive rollback directly on production.

## Current Known Limitations

- `overtime_sessions.scheduledShiftId` stores mixed shift codes and `Shift.id` values. Normalize before adding an FK.
- `AuditEvent` exists but does not yet cover every workflow transition.
- JSON-like fields remain text until the JSONB cleanup phase.
- Status fields remain text until enum/status cleanup.
- Reporting still uses some mutable workflow timestamps.
- Seed/default credentials are development-only and must not be used for production accounts.

