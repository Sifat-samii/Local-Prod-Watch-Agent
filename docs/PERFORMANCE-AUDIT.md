# Performance Audit

Date: 2026-07-10

## Measurement Summary

Measured with `pnpm build` and `ANALYZE=true pnpm build`.

Lighthouse was not available locally (`lighthouse`, `playwright`, and `chromium` CLIs were not installed), so LCP is inferred from page structure and bundle/data-fetch behavior rather than a browser trace.

## Build Baseline

Before fixes:

| Route | First Load JS |
| --- | ---: |
| `/admin/overview` | 255 kB |
| `/admin/performance` | 246 kB |
| `/shift-incharge/hourly` | 246 kB |
| `/shift-incharge/shift-dashboard` | 146 kB |
| `/shift-incharge/orders` | 138 kB |
| `/shift-incharge/production` | 134 kB |

Analyzer finding:

- The largest client chunk was `static/chunks/4060-...js` at about 389 kB parsed / 104 kB gzip.
- That chunk contained Recharts plus d3/lodash support modules.
- It was initial for `/admin/overview`, `/admin/performance`, and `/shift-incharge/hourly`.

After fixes:

| Route | First Load JS | Change |
| --- | ---: | ---: |
| `/admin/overview` | 145 kB | -110 kB |
| `/admin/performance` | 143 kB | -103 kB |
| `/shift-incharge/hourly` | 143 kB | -103 kB |
| `/shift-incharge/shift-dashboard` | 146 kB | unchanged |
| `/shift-incharge/orders` | 138 kB | unchanged |
| `/shift-incharge/production` | 134 kB | unchanged |

## LCP Findings

Likely LCP elements:

- Admin overview: `Command Center` header or the first KPI grid after `/api/admin/overview` resolves.
- Shift dashboard: the `Shift Dashboard` header/KPI panel after `/api/shift-dashboard` resolves.
- Live workflow: `Live Workflow` shell is static, but the meaningful largest content is the main order/file list after `/api/orders` resolves.

Likely LCP blockers:

- Chart code was loaded before first paint on admin overview/performance pages.
- Several dashboard pages are client components that render loading states, then fetch large API payloads.
- Live workflow and registered orders request nested order/category/file data and render large lists immediately.
- The shift dashboard endpoint does broad server aggregation before returning the first payload.

## Page-Level Audit

### Shift Dashboard

Route: `/shift-incharge/shift-dashboard`, `/admin/shift-dashboard`

- Initial data: `/api/shift-dashboard?filter=...`
- Minimum DB work: shifts, all main-linked category orders with workflow items, shift events, flags, reverts, overtime, main-order counts, roster, correction logs, employee row helpers.
- Query size risk: high. The category order query loads every active main-linked category and selected workflow item fields for all filters.
- Client bundle risk: moderate at 146 kB first-load JS.
- Rendering risk: high. One large client component renders KPI panels, employee table, main-order cards, issues, activity, and overtime.
- Re-render risk: `useRealtime(..., { pollMs: 15000 })` can full-refresh the entire dashboard payload; `nowMs` updates every 15 seconds.
- Suspense/loading: local skeleton exists.
- Pagination/filtering gap: no server pagination for orders/employees in the dashboard payload.

### Production Control / Live Workflow

Route: `/shift-incharge/production`, `/admin/workflow`

- Initial data: `/api/orders?shape=main-orders` after this audit.
- Previous overfetch: `/api/orders` returned both enriched `mainOrders` and duplicate flat `orders`.
- Current query count: default API remains full; opted-in live panels skip the flat duplicate order query.
- Query size risk: still high. Nested category orders include workflow items, flags, and logs for all visible orders.
- Client bundle risk: moderate at 134 kB.
- Rendering risk: high. Large file tables and filters render in one client component.
- Re-render risk: realtime refresh full-fetches the page data.
- Pagination/filtering gap: all filtering is client-side and all main orders are rendered.

### Orders Page

Route: `/shift-incharge/orders`, `/admin/orders`

- Initial data: create tab loads employees and target times; overview tab loads `/api/orders/overview`.
- API pattern: overview uses two nested queries for main orders and orphan orders; detail selection calls `/api/orders/overview?orderId=...`, which rebuilds the full overview and adds detail.
- Query size risk: medium/high for large order history.
- Client bundle risk: moderate at 138 kB.
- Rendering risk: nested cards and tables; no virtualization.
- Pagination/filtering gap: overview list is loaded all at once.

### Clients Page

Route: `/shift-incharge/clients`, `/admin/clients`

- Initial data: `/api/clients`.
- Previous DB issue: one client query plus one all-orders query per client, plus another all-orders query for summary.
- Fix applied: list route now reads clients once and orders once, then computes stats in memory.
- Remaining risk: client detail still reads all orders with `clientName != null` and filters in memory.
- Client bundle risk: moderate at 122 kB.
- Rendering risk: manageable, but no server pagination.
- Suspense/loading: local loading state exists.

### Performance Reports

Route: `/admin/performance`, `/shift-incharge/hourly`

- Initial data: `/api/performance/report`.
- Previous DB issue: report loaded every workflow item with any main timestamp, then filtered to the selected shift window in memory.
- Fix applied: workflow item query now uses a broad Postgres predicate for rows that can touch the selected window.
- Client bundle risk: fixed from 246 kB to 143 kB first-load JS by lazy-loading Recharts.
- Rendering risk: employee table can grow large; expanded file details are already per-row UI but data is included in initial report.
- Pagination/filtering gap: employee rows and per-employee file details are returned in one payload.

## Database Findings

High-impact risks found:

- Historical workflow-item scans in performance report and admin overview.
- Duplicate flat-order payload in `/api/orders` for live panels.
- Clients list N+1 all-order scans.
- Shift dashboard broad aggregation across category orders and workflow items.
- Orders overview detail endpoint rebuilds the whole overview when opening one category detail.
- Realtime events often trigger full endpoint refetches instead of scoped refreshes.

No schema/index change was made. Potential missing indexes should be proven with `EXPLAIN (ANALYZE, BUFFERS)` against Supabase before migration.

## Fixes Applied

- Dynamic imported Recharts chart components on admin overview and performance pages.
- Added a shared `workflowItemTouchesWindowWhere` predicate for performance-window queries.
- Updated admin overview to use the same window-bounded workflow-item predicate.
- Added `/api/orders?shape=main-orders` path to preserve default API behavior while allowing live panels to skip duplicate flat orders.
- Updated Live Workflow and Registered Orders to use the `main-orders` response shape.
- Collapsed Clients list stats from N+1 all-order scans to one shared order scan.

## Validation

Passed:

- `pnpm build`
- `ANALYZE=true pnpm build`
- `pnpm lint`
- `pnpm --filter @production-tracker/web exec tsc --noEmit --pretty false`

Incomplete:

- `pnpm test` timed out after 120 seconds and again after 300 seconds.
- Targeted `vitest run src/lib/__tests__/core.test.ts` executed 78 tests, with 77 passing and 1 blocked by missing `DATABASE_URL` in the direct shell environment.
- Browser/Lighthouse LCP trace was not collected because local Lighthouse/Playwright CLIs were unavailable.

## Remaining Risks

- Shift dashboard remains the largest server aggregation risk.
- Live workflow still renders and refreshes all order/file rows.
- Orders overview detail loading rebuilds summary data unnecessarily.
- Client detail still filters all linked orders in memory.
- Realtime/SSE refreshes are coarse-grained.
- Prisma query logging is not enabled by default; dev logging currently only emits errors/warnings.

## App Shell and Navigation Pass

Date: 2026-07-10

Measured with `pnpm build`, chunk inspection under `apps/web/.next/static/chunks/app`, `pnpm lint`, and `pnpm --dir apps/web exec tsc --noEmit --pretty false`.

### Findings

- The protected dashboard layout did not fetch dashboard, order, report, or count data globally.
- Auth was already lightweight: `(dashboard)/layout.tsx` calls `getSession()` once, and that reads the signed session cookie instead of querying Prisma.
- Middleware performs cookie/role redirects without database reads.
- The main global bottleneck was client-side shell weight: `DashboardShell` was marked `"use client"` and wrapped every protected page.
- The global shell imported the shift roster popup and `weekly-shift-roster-import` helper graph even though the roster grid is only needed after a user clicks the roster control.
- Navigation also performed manual `router.prefetch()` on hover/focus while `Link` prefetching already covered route intent.

### Measurements

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Dashboard layout client chunk | 16.2 kB | 11.3 kB | -4.9 kB |
| `/admin/overview` first-load JS | 145 kB | 145 kB | unchanged |
| `/admin/orders` first-load JS | 129 kB | 128 kB | -1 kB |
| `/shift-incharge/shift-dashboard` first-load JS | 146 kB | 145 kB | -1 kB |
| `/shift-incharge/orders` first-load JS | 138 kB | 138 kB | unchanged |

The first-load route totals only moved slightly because the shared Next/React runtime and page-level bundles dominate the current build. The important shell improvement is that less code hydrates on every protected page and the shift roster modal no longer travels in the initial navigation path.

### Fixes Applied

- Converted `DashboardShell` back to a server component that renders children without owning route state.
- Added a small `DashboardNav` client island for active-route UI, logout, shift clock display, and roster button state.
- Added static role-filtered navigation config in `src/lib/navigation.ts`; no navigation items were removed.
- Moved tiny shift clock helpers into `src/lib/shift-clock.ts` so the app shell does not import the CSV/Prisma-oriented roster import module.
- Loaded `ShiftRosterPopup` only after the roster button is clicked.
- Replaced manual hover/focus route prefetching with normal Next.js `Link prefetch`.
- Kept page data fetching inside pages and page-owned API calls.

### Validation Notes

Passed:

- `pnpm build`
- `pnpm lint`
- `pnpm --dir apps/web exec tsc --noEmit --pretty false`

Blocked:

- `pnpm --dir apps/web test -- src/lib/__tests__/core.test.ts` entered the broader Vitest suite and failed where Prisma requires a PostgreSQL `DATABASE_URL`. The local environment currently provides a non-Postgres URL, while `schema.prisma` now requires `postgresql://` or `postgres://`.

Runtime:

- Runtime smoke started the web dev server on port `3099`, verified `/login` and `/admin/overview` returned `200`, then confirmed port `3099` was down afterward.
- `pnpm dev` should remain stopped except during explicit route smoke testing.
- `pnpm dev:agent` was not needed for this pass and should remain stopped.
