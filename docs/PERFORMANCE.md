# Performance Notes

Last updated: 2026-07-09.

## Shift Dashboard LCP Audit

Affected routes:

- `/shift-incharge/shift-dashboard`
- `/admin/shift-dashboard`

Baseline signal:

- Local Chrome Performance reported LCP around `10.35s`.
- Production build before optimization passed; route first-load JS was about `145 kB`.
- The running dev server showed repeated `GET /api/shift-dashboard?filter=all` requests taking roughly `65-72s`, so backend/API latency and request contention were the primary bottlenecks.

Likely LCP element:

- After dashboard data loads: the `Shift Dashboard` heading and KPI area in `ShiftDashboardPage`.
- Before this fix: the page rendered only the generic spinner/loading state until the full dashboard API returned, so meaningful above-the-fold content was gated by the slowest dashboard query.

Root causes found:

- `ShiftDashboardPage` was client-only and all-or-nothing: no meaningful dashboard shell rendered until `/api/shift-dashboard` completed.
- The dashboard API builds a broad payload in one request: active orders, main-order groups, workflow item summaries, employee rows, roster, overtime, issues, activity, and live pace data.
- Realtime fallback polling could start while the initial load was still in flight, causing duplicate expensive dashboard requests.
- The API performs expensive read-time work, including live overtime refresh, so duplicate requests amplify latency.
- Large orders and employee tables remain a rendering risk when the production database grows.

Implemented fixes:

- Added a dashboard-specific skeleton that renders the route title, KPI placeholders, filter controls, table shell, and side-panel placeholders immediately.
- Removed the dashboard root fade-in animation from the loaded content so the LCP candidate is not delayed by page-level animation.
- Added request abort/stale-result handling and skipped background refreshes while initial or active dashboard requests are in flight.
- Raised the realtime fallback poll interval for this page from the shared 3s default to 30s while keeping SSE and 15s clock-driven refreshes.
- Added short server-side coalescing for `/api/shift-dashboard` responses per filter after auth. This keeps the response contract unchanged while preventing duplicate requests from rebuilding the same expensive payload within two seconds.
- Removed hourly performance bucket refresh from the shift-dashboard read path. Designer/QC pace now comes from live workflow state updated by the watch agent.
- Added opt-in Next bundle analyzer tooling. Use `ANALYZE=true npm run build` from `apps/web` or set the equivalent environment variable in PowerShell before building.

Validation checklist:

- Run production mode before measuring LCP: `npm run build`, then `npm run start`.
- In PowerShell from `apps/web`, bundle analysis can be run with `$env:ANALYZE="true"; npm run build`.
- Measure `/shift-incharge/shift-dashboard` in Chrome Performance or Lighthouse with production mode, not `next dev`.
- Capture the LCP element and timing before and after large database days, especially when active orders and roster rows are high.

Recommended next phase:

- Split `/api/shift-dashboard` into summary-first and detail endpoints so initial paint only needs shift, roster, KPI, and first-page employee data.
- Consider splitting live pace into a smaller summary endpoint if active order counts grow enough to make workflow item scans expensive again.
- Add pagination or virtualization for employee rows and main-order cards once production row counts are known.
- Add a lightweight production performance smoke script that records dashboard API timing and response size.
