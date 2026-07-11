# Production Readiness Audit

Date: 2026-07-11

## Decision

The current checkpoint is behaviorally stable and materially closer to production deployment.
No workflow state, folder rule, QC calculation, assignment rule, or delivery action was removed or
weakened. The remaining release gates are operational and scale-validation work, listed below.

## Web Application Audit

Implemented:

- Batched main-order timing reports and legacy QC-duration repair across category orders.
- Removed duplicate workflow-item loading from category and main-order timing requests.
- Replaced client analytics report fan-out with one batched report load.
- Added stale-request cancellation to Time Tracking, Clients, and Performance pages.
- Preserved client tabs and analytics state during background realtime refreshes.
- Preserved the existing route skeleton and added a dashboard error boundary for recovery.
- Corrected the remaining visible mojibake fallback in the Time Tracking KPI.

Production build result:

- Final build completed successfully in 40.5 seconds.
- Shared first-load JavaScript: 103 kB.
- Interactive routes: approximately 119-148 kB first-load JavaScript.
- Warm authenticated API timings on the current local dataset: approximately 48-82 ms.
- Main-order timing report: 95 ms over HTTP for 236 files and 3 categories.
- QC timing verification: 9.02 minute average QC1 and 137 QC1 batches.

The first request after process startup was slower because of application and database connection
warm-up. Subsequent requests were consistently below 100 ms on the current local dataset.

## Watch Agent Audit

Verified architecture:

- Chokidar handlers only enqueue; one durable SQLite WAL queue owns delivery.
- Per-order sequence numbers preserve FIFO ordering.
- Failed posts use exponential retry and dead-letter retention.
- File move pairing is name and size aware.
- Final Done bursts are debounced into scoped reconciliation.
- Idle and safety reconciliation remain available as correctness fallbacks.
- Heartbeats expose queue depth, dead letters, watched orders, and last successful ingest.

Implemented:

- Added a configurable HTTP deadline (`API_REQUEST_TIMEOUT_MS`, default 30 seconds).
- Applied the deadline to ingest, watch synchronization, and heartbeat requests.
- Prevented overlapping watch-list synchronization and heartbeat cycles.
- Normalized trailing slashes in `API_URL`.
- Added timeout and URL-normalization tests.

Validation: 62 agent tests and TypeScript checks pass. The queue load test drains 1,000
interleaved events across 50 orders while preserving per-order FIFO.

## Database And Schema Audit

Database: local PostgreSQL 18.4 through Prisma.

Implemented:

- Added leading indexes for every previously unindexed foreign-key column.
- Added range indexes used by performance and shift queries.
- Added the final missing relation from `overtime_sessions.scheduledShiftId` to `Shift.id`.
- Normalized legacy shift codes to canonical IDs before enforcing that relation.
- Added the read-only `pnpm db:audit` command for repeatable integrity checks.

Current audit result:

- 7 migrations applied; migration status is current.
- 0 unvalidated foreign keys.
- 0 foreign keys missing a leading index.
- 0 order/image-count mismatches.
- 0 negative production or QC durations.
- 0 Final QC rows missing `finalQcAt`.
- 0 completed rows missing `completedAt`.
- 0 unknown workflow or order statuses.
- 0 category orders without a MainOrder.

## System Audit

The strongest parts of the system are its explicit workflow engine, durable agent queue,
idempotent event ledger, authoritative disk reconciliation, migration-backed PostgreSQL schema,
and focused integration coverage. Realtime refreshes are coalesced and the live workflow endpoint
supports scoped category/main-order refreshes.

The next scale improvements should be triggered by production-like volume:

1. Split Shift Dashboard into summary-first and deferred detail endpoints when active workflow
   rows make its warm API time exceed 500 ms.
2. Add server cursor pagination or row virtualization when Live Workflow regularly exceeds
   roughly 1,000 visible file rows.
3. Add retention/archive policies for `ProcessedAgentEvent`, `FileEvent`, and `AuditEvent` after
   real daily growth is measured.
4. Capture `pg_stat_statements` and `EXPLAIN (ANALYZE, BUFFERS)` from staging/production before
   adding further speculative indexes.

## Release Gates

- Add automated signed-in browser smoke tests for desktop and mobile. No controllable browser was
  available in this audit environment, so visual/Lighthouse claims are intentionally not made.
- Run a target-machine soak test against the real Windows/network storage profile with the agent
  installed as an auto-restarting service.
- Verify backup and restore on a staging restore before production cutover.
- Replace seeded/default passwords and rotate `SESSION_SECRET` and `AGENT_API_KEY`.
- For hosted Supabase, confirm the `public` schema is not exposed to Data API roles, or enable and
  test appropriate RLS policies. The app uses server-side Prisma and does not require public Data
  API access.
- Establish process monitoring for the web service, PostgreSQL, agent heartbeat age, queue depth,
  dead-letter count, disk space, and backup freshness.
