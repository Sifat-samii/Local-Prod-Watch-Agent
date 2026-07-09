# Performance Optimization Plan

Date: 2026-07-10

## Goals

- Keep production dashboards usable for 150+ office users.
- Preserve business logic, workflow statuses, and existing behavior.
- Measure each optimization with build output, query timing, or browser traces.
- Avoid schema changes until a slow query and missing index are proven.

## Phase 1 - Completed in This Audit

- Lazy-load Recharts chart components.
- Bound performance-report workflow-item queries to the selected shift window.
- Avoid duplicate `/api/orders` flat payload for live order panels.
- Remove Clients list N+1 order-stat scans.
- Document measured before/after build results.

## Phase 2 - Query Timing and Supabase Evidence

1. Enable temporary Prisma query timing in development only.
   - Add an opt-in env flag such as `PRISMA_QUERY_LOG=1`.
   - Log query duration and model/action.
   - Do not enable verbose query logging in production by default.

2. Collect Supabase query plans.
   - Use `EXPLAIN (ANALYZE, BUFFERS)` for slow dashboard queries.
   - Check whether existing Phase 1 indexes cover:
     - `WorkflowItem` status/timestamp filters.
     - `Order.mainOrderId`, `Order.status`, `Order.clientName`.
     - event/log created/occurred timestamps.
   - Propose indexes only with query-plan proof.

3. Record API timings.
   - `/api/shift-dashboard`
   - `/api/orders?shape=main-orders`
   - `/api/orders/overview`
   - `/api/performance/report`
   - `/api/clients`

## Phase 3 - Dashboard Payload Reduction

1. Split shift dashboard payloads.
   - Initial: KPI summary, roster summary, top issues, activity.
   - Lazy: order groups, employee rows, overtime details.
   - Keep live data short-cache only, around 500-1500 ms.

2. Replace broad order payloads with summary endpoints.
   - Main-order summary cards should not require all workflow-item detail.
   - File detail/logs should load when a user opens a category or file drawer.

3. Make filters server-aware.
   - Status, priority, issue, search, designer, and QC filters should reduce data before response.
   - Add pagination or cursoring for large order/file lists.

## Phase 4 - Frontend Rendering

1. Split large client components.
   - `shift-dashboard-page.tsx`
   - `live-workflow-page.tsx`
   - `order-overview.tsx`

2. Lazy-load heavy panels.
   - Live workflow file drawer.
   - Revert/correction modals.
   - Order details and timing details.

3. Add list virtualization where row counts are high.
   - Live workflow file rows.
   - Shift dashboard employee/order lists.
   - Performance employee tables.

4. Reduce global refresh renders.
   - Use event payloads to refresh affected order IDs where possible.
   - Debounce bursts from watch-agent events.
   - Keep full refresh as fallback.

## Phase 5 - Caching Strategy

Safe to cache shortly:

- Shift definitions.
- Client/category target-time reference data.
- Employee directory for assignment dropdowns.
- Dashboard summary cards for 0.75-2 seconds with request coalescing.

Avoid aggressive caching:

- Live workflow file status.
- QC2 arrangement/rename state.
- User/session/permission-sensitive responses.
- Any endpoint after mutation unless explicitly invalidated or refetched.

## Watch-Agent Update Strategy

Current risk:

- File events publish realtime messages that cause broad page refetches.
- The live workflow and dashboards recompute more than necessary after event bursts.

Recommended next step:

- Add server-side event coalescing by order/mainOrder ID.
- Publish event payloads with affected IDs and event class.
- Client pages should refresh scoped endpoints first, with a full refetch fallback.
- Debounce UI refreshes to 500-1000 ms during high-volume file moves.

## Monitoring Plan

- Track build route sizes in every performance audit.
- Save analyzer artifacts for before/after bundle comparison.
- Add API duration logs in development and staging.
- Add a manual Lighthouse run for:
  - `/shift-incharge/shift-dashboard`
  - `/shift-incharge/production`
  - `/shift-incharge/orders?tab=overview`
  - `/admin/overview`
  - `/admin/performance`
- Capture Supabase `pg_stat_statements` slow-query samples once production-like data exists.

## Next Recommended Work

1. Instrument API timing and Prisma query timing behind env flags.
2. Optimize `/api/shift-dashboard` into summary-first and detail-later payloads.
3. Change `/api/orders/overview?orderId=...` so detail loading does not rebuild the whole overview.
4. Add server pagination/filtering to Live Workflow and Order Overview.
5. Collect browser LCP traces after the dashboard payload split.

