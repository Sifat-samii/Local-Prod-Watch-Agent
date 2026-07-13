# Navigation Performance Plan

Date: 2026-07-10

## Goal

Keep the protected app shell lightweight so moving between Production Tracker pages feels immediate for office production users. The shell should handle identity, role-filtered navigation, logout, and minimal route feedback only. Page data, dashboard counts, reports, order lists, charts, modals, and workflow polling should stay inside the page that owns them.

## Current App Shell Shape

- `apps/web/src/app/(dashboard)/layout.tsx` performs one protected-route session check and redirects unauthenticated users.
- `apps/web/src/components/dashboard-shell.tsx` is a server component.
- `apps/web/src/components/dashboard-nav.tsx` remains the Shift Incharge app-shell client island.
- `apps/web/src/components/admin/shell/admin-navigation.tsx` is the Admin-only navigation client island; `AdminDashboardShell` stays server-rendered.
- `apps/web/src/lib/navigation.ts` owns the unchanged flat Shift Incharge menu and the typed, grouped current-route Admin manifest.
- `apps/web/src/lib/shift-clock.ts` owns tiny clock-label helpers used by navigation and assignment UI.

## Bottlenecks Found

- The previous `DashboardShell` was a client component that wrapped every protected page.
- The shell imported `ShiftRosterPopup` globally even though it is only needed after user intent.
- The shell imported `weekly-shift-roster-import`, which includes heavier roster parsing/import code, just to map the current hour to a shift label.
- The nav manually called `router.prefetch()` on hover/focus in addition to Next.js `Link` prefetching.

No global dashboard, order, report, or count query was found in the protected layout. No schema or permission change was needed.

## Fixes Applied

- Split shell rendering from navigation interactivity.
- Kept `DashboardShell` server-rendered and free of route state.
- Moved nav interactivity into `DashboardNav`.
- Added static nav configuration with the same role visibility as before.
- Lazy-loaded `ShiftRosterPopup` on click.
- Replaced the roster import dependency with a tiny shared clock helper.
- Removed manual hover/focus prefetching and kept normal `Link` navigation.
- Added immediate top-bar route progress feedback from the small nav client island.

## Measurements

Measured with production builds and generated chunk inspection.

| Metric | Before | After |
| --- | ---: | ---: |
| Dashboard layout app chunk | 16.2 kB | 11.3 kB |
| Shared first-load JS | 103 kB | 103 kB |
| `/admin/orders` first-load JS | 129 kB | 128 kB |
| `/shift-incharge/shift-dashboard` first-load JS | 146 kB | 145 kB |

The shell chunk reduction is the main win. Page-level totals remain mostly governed by page components, shared UI, and data-fetch/render cost.

## Guardrails

- Do not put dashboard counts, order counts, reports, roster grids, or workflow data in the global shell.
- Do not import page-only tables, charts, upload panels, modals, or report components from `DashboardShell` or `DashboardNav`.
- Keep permission-sensitive decisions in middleware, protected layouts, route handlers, and server-side checks.
- Keep designers blocked according to the existing auth rules.
- Keep `Link` navigation for internal routes and avoid full page reloads.

## Next Optimization Phase

The exact next target should be page-owned refresh behavior:

1. Add scoped refresh events for Live Workflow and Shift Dashboard so one file event does not refetch and re-render the full page payload.
2. Paginate or virtualize large workflow/order lists.
3. Split details, logs, and per-file panels behind user intent.
4. Add route-specific skeletons for `/admin/overview`, `/shift-incharge/shift-dashboard`, `/shift-incharge/production`, and `/shift-incharge/orders` that match the real first paint.
5. Run browser traces with Lighthouse or Playwright once a browser runner is available, then confirm the real LCP element per route.

## Latest Implementation Note

Date: 2026-07-10

The app shell should remain a shared module, but only for lightweight navigation, identity display, logout, and transition feedback. The correct performance model is not to duplicate a separate navbar per page; it is to keep one server-rendered shell and a tiny client nav island, while every heavy route owns its own data fetching and loading state.

The latest pass added route transition feedback without adding global data fetching. Slow routes should now show an immediate pending state in the nav and a top progress bar while their page-specific server/API work completes.

## Admin Phase 0 Measurement

Date: 2026-07-12

The Admin shell now uses grouped desktop navigation, a compact rail, and a mobile drawer. It still owns no dashboard queries, counts, charts, tables, or workflow polling. Shift Incharge continues to render the existing `DashboardNav` and flat route list.

Measured before and after the Phase 0 change with production builds from the same working tree and dependencies:

| Route/metric | Phase 0 baseline | Phase 0 result |
| --- | ---: | ---: |
| Shared first-load JS | 103 kB | 103 kB |
| `/admin/overview` route / first-load JS | 5.64 kB / 147 kB | 7.19 kB / 148 kB |
| `/admin/orders` route / first-load JS | 184 B / 129 kB | 184 B / 129 kB |
| `/admin/shift-dashboard` route / first-load JS | 139 B / 148 kB | 139 B / 148 kB |
| `/shift-incharge/shift-dashboard` route / first-load JS | 139 B / 148 kB | 139 B / 148 kB |
| `/shift-incharge/orders` route / first-load JS | 10.1 kB / 139 kB | 10.1 kB / 139 kB |

The 1 kB Admin Overview first-load increase is page-owned freshness and metric-definition presentation. Shared JS and the measured Shift Incharge routes did not increase.

## Runtime Notes

- Keep `pnpm dev` stopped during code changes.
- Start `pnpm dev` only for explicit route smoke testing, then stop it. This pass used port `3099` and confirmed it was down after verification.
- Keep `pnpm dev:agent` stopped unless testing filesystem watch-agent behavior.
