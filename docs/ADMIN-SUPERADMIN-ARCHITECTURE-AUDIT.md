# Admin / Superadmin Architecture, Analytics, and UX Redesign Audit

Date: 2026-07-12  
Status: authoritative implementation blueprint with Phase 0–2 implementation annotations  
Scope: repository, Prisma/PostgreSQL data design, Admin and shared dashboard UX, analytics contracts, performance, security, governance, and delivery roadmap

## 1. Executive verdict

### Maturity assessment

Production Tracker has a strong operational core and an early-to-intermediate Admin product. Its strongest foundations are the explicit filesystem workflow engine, authoritative disk reconciliation, durable watch-agent queue, idempotent ingest ledger, migration-backed PostgreSQL schema, QC2 execution logs, overtime attribution, and substantial unit/integration coverage. The Admin surface is no longer a minimal MVP: it has a Command Center, live workflow, shift dashboard, order analysis, performance, issues, staff, roster, overtime, clients, time variance, and QC2.

It is not yet an enterprise management and governance platform. The current Admin experience is a flat row of twelve links over a set of independently evolved client-fetched pages. It lacks a coherent information hierarchy, durable metric contracts for attempts/cohorts, complete audit coverage, page-level query boundaries, scalable list contracts, action-level permissions, and trustworthy SLA/capacity/system-history data.

### Main weaknesses

1. **Mutable state is being used as history.** `WorkflowItem.inProgressAt`, `needQcAt`, `qcInProgressAt`, `completedAt`, `editDurationSeconds`, and `qcDurationSeconds` are reset or overwritten during correction/revert cycles by `workflow-transitions.ts`. They support the current/latest cycle, not an immutable attempt history.
2. **Quality outcomes are not explicit.** `CorrectionLog` proves a correction occurred and `FileRevertLog.revertType` distinguishes designer/QC reverts, but there is no durable QC-attempt entity with attempt number, reviewer, submitted outcome, defect reason, or first-pass flag. QC2 rejection/return is absent.
3. **Several current labels overstate the data.** “Open flags” means recent/all `FileFlag` rows because flags have no resolved lifecycle. Client `issueRatePer100` mixes revert logs, correction logs, persistent flags, and current wrong-folder state, so it is not a quality-defect rate. “Productivity” uses elapsed folder-to-folder time, not productive time.
4. **The Admin information architecture is flat and duplicative.** `navigation.ts` exposes twelve horizontal Admin links, while `/admin/shifts` already redirects to `/admin/performance`. Shared Shift Incharge pages are reused without an Admin-specific responsibility boundary.
5. **High-traffic reads are broad.** The Command Center recomputes a full performance report and repeats shift lookup queries; Shift Dashboard loads all linked category orders and workflow items; live lists have no server cursor contract. Realtime messages usually trigger full endpoint refetches.
6. **Governance is partial.** `AuditEvent` is written for order registration, priority, Ready to Upload, QC2 arrange/complete/rename, but not client/target edits, assignment changes, overtime actions, roster upload, reconciliation, issue review, or deletion. `recordAuditEvent` is best-effort, so an audited primary action may succeed without an audit record.
7. **Some GET/read paths write.** Shift Dashboard calls roster-config upsert and starts live overtime marker refresh; time-report reads backfill QC durations; main-order detail recalculates status. These side effects complicate authorization, caching, observability, and audit guarantees.
8. **System monitoring is a present-state badge, not an operations history.** Heartbeats expose current queue/dead-letter/watch state, but event receipt/processing latency, backlog age, uptime history, route failures, unmatched events, and reconciliation runs are not centrally retained.

### Primary architectural recommendation

Keep the existing workflow engine and role routes intact while building a **contract-first Admin control plane** around them:

- a grouped, responsive Admin shell backed by one typed navigation and permission registry;
- server-owned domain read services with explicit snapshot/window/cohort contracts;
- summary-first endpoints and cursor-based detail endpoints;
- append-only transition/quality-attempt, delivery-status, reconciliation, and agent-ingest history before exposing advanced rates;
- scoped realtime invalidation rather than whole-page refresh;
- an auditable command layer for sensitive actions;
- a common trace chain from company metric to file event.

This is an evolutionary restructuring. The state engine, filesystem conventions, Shift Incharge routes, and current production actions should not be rewritten as part of the Admin redesign.

### Highest-risk areas

| Risk | Severity | Why it matters |
|---|---|---|
| First-pass, rejection, escape, and productivity claims without source facts | Critical product/data risk | Management could make decisions from metrics the database cannot prove. |
| Hosted Supabase `public` schema exposure without RLS or revoked Data API access | High security risk | Server-only Prisma is safe only if public Data API roles cannot reach these tables. Confirm per environment. |
| Seed/default passwords and long-lived custom sessions | High operational security risk | `password` remains a seed path; sessions last seven days. Production rotation is already a release gate. |
| Partial/best-effort auditing for sensitive actions | High governance risk | “Who changed what” is incomplete and audit failure does not fail the action. |
| Broad dashboard queries/full realtime refetches at production volume | High scale risk | Current local data is healthy, but 150+ staff and growing event history will magnify scans and payloads. |
| Read endpoints that mutate/backfill state | Medium-high architecture risk | Breaks read-only expectations and makes caching/retries unsafe. |
| Denormalized employee labels and no assignment history | Medium-high analytics risk | Reassignment and identity changes cannot be analyzed reliably. |

### Verification performed for this audit

- Read the repository guidance, core workflow/architecture/status/audit documentation, performance/database audits, Prisma schema, all seven migrations, Admin pages/components/APIs, analytics modules, auth/middleware, state transitions, QC2, reconciliation, overtime/roster, watch agent, shared types, and tests.
- Ran the repository's read-only `pnpm.cmd db:audit` against the configured database. It reported PostgreSQL 18.4, zero unvalidated foreign keys, zero foreign keys missing a leading index, zero order image-count mismatches, zero negative durations, zero Final QC/completed timestamp violations, zero unknown workflow/order statuses, and zero legacy categories without a `MainOrder`.
- Did not mutate production data, create a migration, install a dependency, change a role, remove a route, or implement redesign code.

## 2. Verified current-state inventory

### 2.1 Monorepo and runtime responsibilities

| Area | Verified responsibility | Evidence |
|---|---|---|
| `apps/web` | Next.js 15 App Router UI/API, custom session auth, workflow engine, Prisma/PostgreSQL, SSE | `apps/web/package.json`, `src/app`, `src/lib/state-engine.ts`, `src/lib/realtime.ts` |
| `apps/watch-agent` | Chokidar watchers, durable SQLite WAL queue, retry/DLQ delivery, watch sync, reconciliation, heartbeat | `src/index.ts`, `src/queue.ts`, `src/delivery.ts`, `src/heartbeat.ts`, version 2.0.0 |
| `packages/shared-types` | Event payload, workflow/order/flag/folder types | `packages/shared-types/src/index.ts` |

Installed versions are determined by `pnpm-lock.yaml`, not only manifest ranges: Next 15.5.19, React/React DOM 19.2.7, Prisma client/CLI 6.19.3, TypeScript 5.9.3, Recharts 2.15.4, Tailwind 3.4.19, Vitest 3.2.6. Recharts v2 is lazy-loaded on chart pages; no table/virtualization library or browser-test runner is configured in `apps/web/package.json`.

### 2.2 Repository truth that conflicts with older guidance

1. `AGENTS.md` says not to assume an offline agent queue exists, but `apps/watch-agent/src/queue.ts` implements a durable SQLite WAL queue with retry, DLQ, replay, purge, per-order sequence, and FIFO-prefix delivery. The code is authoritative.
2. Parts of `AGENTS.md`, `README.md`, and older workflow prose say `WorkflowItem.status` remains `completed` after Final QC. Current code adds an explicit QC2 completion step: `qc2-complete.ts` writes item and category status `final_qc_completed` and `finalQcCompletedAt`; migration `20260710133000_qc2_completion` added the fields. Arrangement (`final_qc`) and completion (`final_qc_completed`) are now separate.
3. `README.md` lists fewer Admin routes than currently exist. `navigation.ts` and the route tree include performance, workflow, issues, overtime, and roster.
4. `docs/DATABASE-V1-AUDIT.md` describes four migrations and an old scheduled-shift exception; the current repository has seven migrations, and `20260711100000_overtime_shift_relation` normalized/enforced that relation. The current read-only database audit passed.

These documents must be reconciled in Phase 0 so future implementation does not regress current behavior.

### 2.3 Current Admin routes and behavior

| Route | Current purpose/data source | Filters/charts/tables/actions | Realtime/export/drill-down | Current decision |
|---|---|---|---|---|
| `/admin` | Redirect to `/admin/overview` | None | Redirect | Keep redirect |
| `/admin/overview` | `AdminOverviewContent` → `/api/admin/overview` → `buildAdminOverview` | Work date/shift; 8 KPI cards; hourly, status, employee, client charts; attention list | Full refresh on any SSE event; order links; no export | Replace content in place after contracts; keep route |
| `/admin/shift-dashboard` | Shared `ShiftDashboardPage` → `/api/shift-dashboard` | Live file/order/employee KPI groups, filters, orders/employees tabs, roster drawer, OT actions | SSE full refresh; operational actions; no export | Refine and reposition as Operations / Shift |
| `/admin/workflow` | Shared `LiveWorkflowPage readOnly` → `/api/orders?...view=live` plus on-demand history/timeline/preview | Client-side filters; large file table; drawers/log modals; no reconcile in Admin UI | SSE full/scoped load support; deep file inspection; no export | Keep, server-filter/paginate, rename Live Workflow |
| `/admin/orders` | `OrderOverview readOnly` → `/api/orders/overview`, detail endpoint | Main/category selectors, QC charts, summary/detail tables; actions hidden | SSE; links to workflow/time; no export | Split list/detail routes while preserving route |
| `/admin/performance` | Shared `PerformanceReportPage` → `/api/performance/report` | Work date/shift, role tabs, KPI summaries, Recharts throughput/pace, employee/file tables | SSE; CSV export; employee detail not consistently linked | Refine as Performance Analytics |
| `/admin/shifts` | Redirect to `/admin/performance` | None | Redirect | Retain legacy redirect, remove from final nav |
| `/admin/issues` | `/api/admin/issues` → `buildIssuesReport` | Work date/shift/type, KPIs, hourly bars, issue/review tables; mark revert reviewed | SSE; client CSV; order link | Refine into Issues & Exceptions; correct “open” semantics |
| `/admin/qc2` | Shared `Qc2Page` → `/api/qc2/orders` | Main/category delivery cards, preview, arrange, complete QC2, tree, rename, Ready to Upload | SSE; mutating actions; run detail; no export | Keep capability; move under Delivery |
| `/admin/employees` | `/api/analytics/employees` → `getEmployeeStats/buildPerformanceReport` | Work date/shift/search; performance table; side summary | SSE; CSV; links to employee detail | Refine as Staff directory + shift performance entry |
| `/admin/employees/[employeeId]` | `/api/admin/employees/[employeeId]` | Work date/shift, KPI cards, summary, file table, overtime | SSE; CSV; file/order detail is shallow | Keep detail; add tabs/timeline |
| `/admin/roster` | `/api/admin/roster` + roster upload/grid APIs | Work date/shift, scheduled/active/absent/unexpected, upload, comparison table | SSE; CSV; employee links | Refine under People; audit uploads |
| `/admin/overtime` | `/api/admin/overtime` and export | Work date/shift/status, sessions, activity preview, end/approve | SSE; server CSV | Keep; add reasons, approval controls, audit |
| `/admin/clients` | Shared `ClientsPage showAnalytics` | Search/status; create/edit client; create/edit target; detail tabs, client analytics | SSE; no export; linked orders | Split list/detail/targets; preserve CRUD |
| `/admin/time-tracking` | Shared `TimeTrackingPage showClientRollup` | Main/category selectors; Order files/Production/QC tabs; client rollup | SSE; no export; no URL-complete deep link | Refine/rename Time & Variance |

Every page is protected by middleware and the dashboard layout. Admin-only page APIs call `requireSession(["admin"])`; shared APIs generally allow both current roles. Most pages are client components that render a local loading state, fetch after hydration, and subscribe through `useRealtime`. The outer `Suspense` wrappers do not make their initial API fetch server-rendered.

### 2.4 Shift Incharge routes that constrain Admin redesign

The Admin work must not change these routes or their behavior:

- `/shift-incharge/shift-dashboard`
- `/shift-incharge/production`
- `/shift-incharge/orders`
- `/shift-incharge/qc2`
- `/shift-incharge/clients`
- `/shift-incharge/time-tracking`
- `/shift-incharge/hourly`
- legacy `/shift-incharge/shift` redirect

Shared components mean Admin changes must either be backward-compatible or wrapped in Admin-specific composition. Do not change a shared component's operational actions merely to fit the new Admin IA.

### 2.5 Current Admin/shared API inventory

Admin-only reads:

- `/api/admin/overview`, `/api/admin/issues`, `/api/admin/roster`, `/api/admin/overtime`, `/api/admin/overtime/export`, `/api/admin/agent-status`
- `/api/admin/employees/[employeeId]`, `/api/admin/clients/[id]/analytics`, `/api/analytics/employees`

Shared reads/actions used by Admin:

- Shift/performance/time: `/api/shift-dashboard`, `/api/performance/report`, `/api/analytics/time-tracking`, `/api/analytics/shift`
- Orders/workflow: `/api/orders`, `/api/orders/overview`, `/api/orders/[id]`, `/api/main-orders/[id]`, `/api/orders/[id]/history`, `/api/workflow-items/[id]/timeline`, `/api/workflow-items/[id]/preview`
- Delivery: `/api/qc2/orders`, `/api/main-orders/[id]/qc2`, `/api/orders/[id]/qc2/preflight|arrange|complete|rename|runs`
- People: `/api/employees`, `/api/shift-roster`, `/api/shift-roster/grid`, `/api/shift-roster/upload`, `/api/overtime`, `/api/overtime/[sessionId]`
- Clients: `/api/clients`, `/api/clients/[id]`, `/api/clients/[id]/categories`, `/api/client-target-times`, `/api/client-target-times/[id]`
- Operations: `/api/orders/reconcile`, `/api/orders/scan`, `/api/orders/tree`, `/api/reverts/[id]`
- Realtime/agent: `/api/sse`, `/api/events/ingest`, `/api/events/agent-heartbeat`

There are no Admin APIs for audit browsing, event monitoring, data-quality issues, SLA, capacity, report catalog, export history, or historical agent health.

### 2.6 Authentication and authorization

- Custom HMAC-signed `pt_session` cookie, HTTP-only, SameSite Lax, Secure in production, seven-day max age (`auth.ts`).
- `getSession` revalidates the user and designation-derived role in PostgreSQL on each server access, so user deletion/role mismatch invalidates access despite the signed cookie.
- Middleware verifies the signature at the edge, blocks cross-role page access, returns 401 for protected APIs, and rejects cross-origin unsafe API requests (`middleware.ts`, `middleware-policy.ts`, `request-security.ts`).
- Public middleware paths for ingest/heartbeat are protected in the handlers by `x-agent-key`; SSE is middleware-public but performs `getSession` and returns 204 without a session.
- Roles are only `admin` and `shift_incharge`; there is no action permission model or object scope.

### 2.7 Realtime and state management

- No global application state library. Components use React local state and URL search params.
- `realtime.ts` is an in-process event bus. `/api/sse` streams from the current Next.js process; it is not cross-instance durable.
- `useRealtime` opens one EventSource per mounted subscriber, first calls `/api/auth/session`, debounces instant/deferred events, and usually invokes the page's full reload callback.
- Event payloads contain affected IDs in some cases, but most Admin pages ignore them.
- Reference data and live data have no explicit cache/tag policy. Most client fetches use browser defaults; agent status forces `no-store`.

### 2.8 UI system and accessibility inventory

- Inter via `next/font`, CSS custom properties, Tailwind utilities, Lucide icons, custom primitives in `ui-primitives.tsx`/`ui.tsx`, and scoped Live Workflow CSS in `globals.css`.
- Existing Admin primitives: `AdminFilterBar`, `AdminKpiCard`, `AdminChartCard`, `AdminExportButton`, `AdminOrderCharts`, `AdminRosterUpload`, `AgentStatusBadge`.
- Good foundations: visible focus utilities on buttons/inputs, consistent status badges, route loading/error boundaries, responsive KPI grids, horizontal overflow wrappers on many tables, chart lazy loading, escape handling/`aria-modal` in some modals.
- Gaps: twelve-link horizontal nav has no mobile drawer or grouped hierarchy; tables lack shared sorting/pagination/column controls; modal focus trapping/restoration is inconsistent; status and severity semantics overlap; no dark mode; no standard last-updated/stale/error banner; several long components implement their own tabs/modals/tables; charts need accessible data summaries; dense pages do not expose keyboard-first table navigation.

### 2.9 Existing automated coverage

There are 34 test files: 23 web test files and 11 watch-agent test files. Coverage includes workflow transitions/reconciliation, wrong-folder recovery, QC2 arrange/rename, audit helper, middleware/session security, ingest idempotency, shift employee calculations, delete-order cleanup, agent queue/FIFO/retry/DLQ/delivery/resilience/load, paths, and heartbeat.

Admin helper coverage exists in `core.test.ts` for filters, performance report, admin analytics helpers, and overtime CSV. There are no React rendering tests, no Playwright/Cypress suite, no chart/table interaction tests, and no end-to-end signed-in browser coverage.

## 3. Admin page decision matrix

| Current page | Decision | Justification | Migration impact |
|---|---|---|---|
| Overview | Replace content, keep route | The route is the correct landing location, but current KPIs mix floor snapshot, shift window, and all-time attention. | New summary read model; old API can remain during cutover. |
| Shift Dashboard | Refine | Operationally valuable and already shared; avoid duplicating a second live shift page. | Group under Operations; Admin wrapper can add read-only management framing without changing SI. |
| Workflow | Keep + refine | It is the strongest file-level investigation surface and already read-only for Admin. | Add server filters/cursors and preserve deep links. |
| Orders | Split | List, main-order detail, category detail, assignments, files, timing, and logs overload one component/endpoint. | Add `/admin/orders/[mainOrderId]` and category drill-down; keep query-compatible `/admin/orders`. |
| Performance | Refine | Valid shift-window throughput/timing exists, but current “productivity” language must be constrained. | Reuse `performance-report.ts` behind a canonical contract. |
| Shifts | Redirect/remove from nav | It already redirects and has no unique use case. | Keep redirect indefinitely; no data impact. |
| Issues | Refine | Useful event/review queue, but open/resolved semantics and double counting need correction. | Add issue lifecycle later; initially relabel counts. |
| QC2 | Refine/reposition | Unique operational delivery actions must remain discoverable and separate from analytics. | Route alias/redirect only after Delivery IA is live. |
| Employees | Refine | Combines directory and selected-shift performance; both are valid but need clearer tabs. | Preserve list/detail URLs; add server paging. |
| Employee detail | Keep + expand | Natural drill target for workforce analysis. | Add event/timing/quality/OT tabs incrementally. |
| Roster | Keep + refine | Unique manage/compare workflow. | Add audit, validation summary, import history. |
| Overtime | Keep + refine | Unique approval/payroll workflow. | Add reason/segregation controls and immutable approval events. |
| Clients | Split | Registry, target master, analytics, categories, and linked orders are too much for one client component. | Add detail/targets routes; keep current route as list. |
| Time Tracking | Refine/reposition | It is a valid variance investigation surface, not a general time clock. | Rename UI to Time & Variance; retain route until redirects are proven. |

No current use case is removed. Legacy URLs remain redirects only after the replacement destination is complete and tested.

## 4. Final information architecture

### 4.1 Navigation tree

```mermaid
flowchart TD
  A[Admin] --> C[Command]
  A --> O[Operations]
  A --> P[People]
  A --> Q[Quality]
  A --> D[Delivery]
  A --> L[Clients & SLA]
  A --> T[Platform]
  A --> G[Governance]
  A --> R[Reports]
  C --> C1[Command Center]
  O --> O1[Shift Operations]
  O --> O2[Live Workflow]
  O --> O3[Orders]
  O --> O4[Issues & Exceptions]
  P --> P1[Staff]
  P --> P2[Performance]
  P --> P3[Roster]
  P --> P4[Overtime]
  Q --> Q1[Quality Analytics]
  Q --> Q2[QC Operations saved view]
  D --> D1[Delivery Pipeline]
  D --> D2[QC2 Operations]
  L --> L1[Clients]
  L --> L2[Target Times]
  L --> L3[Time & Variance]
  L --> L4[SLA & Turnaround]
  T --> T1[System Health]
  T --> T2[Agents & Watches]
  T --> T3[File Event Monitor]
  G --> G1[Audit Log]
  G --> G2[Data Quality]
  R --> R1[Report Catalog & Exports]
```

QC Operations should be a saved/filterable view over Live Workflow unless future QC-only actions justify a separate page. Capacity Planning belongs under Command or Clients & SLA only after demand/deadline/availability facts exist; it must not appear in navigation as a placeholder.

### 4.2 Final route and responsibility map

| Group | Page / route | Purpose | Audience | Existing/new | Phase | Permission |
|---|---|---|---|---|---|---|
| Command | Command Center `/admin/overview` | Cross-domain current health, risk, trusted headline metrics | Admin/management | Replace | 3 | `command.view` |
| Operations | Shift Operations `/admin/operations/shift` | Current shift execution, queues, handoff, roster activity | Admin/SI | Existing alias from shift dashboard | 3 | `operations.view` |
| Operations | Live Workflow `/admin/operations/workflow` | File-level live state and investigation | Admin/SI | Existing alias | 3 | `workflow.view` |
| Operations | Orders `/admin/orders` | Searchable main-order inventory and status | Admin/SI | Refine | 3 | `orders.view` |
| Operations | Main order `/admin/orders/[mainOrderId]` | Category rollup, milestones, assignments, delivery, issues | Admin/SI | New | 3 | `orders.view` |
| Operations | Category order `/admin/orders/[mainOrderId]/categories/[orderId]` | File/assignment/timing/history detail | Admin/SI | New | 3 | `orders.view` |
| Operations | Workflow item drawer/deep link `/admin/workflow-items/[id]` | Full trace without a duplicate list page | Admin/SI | New | 3 | `workflow.trace.view` |
| Operations | Issues & Exceptions `/admin/operations/issues` | Actionable workflow violations and review queue | Admin/SI scoped | Refine | 3/4 | `issues.view`, `issues.review` |
| People | Staff `/admin/people/staff` | Employee directory and current availability context | Admin | Refine | 6 | `people.view` |
| People | Employee `/admin/people/staff/[employeeId]` | Performance, work, quality, OT trace | Admin | Refine | 6 | `people.view_detail` |
| People | Performance `/admin/people/performance` | Shift/window employee comparisons with sample rules | Admin/management | Refine | 6 | `performance.view` |
| People | Roster `/admin/people/roster` | Import, validate, compare planned vs observed staffing | Admin/SI | Refine | 6 | `roster.view/manage` |
| People | Overtime `/admin/people/overtime` | Review, approve, export attributable OT | Admin/SI limited | Refine | 6 | `overtime.view/approve/export` |
| Quality | Quality Analytics `/admin/quality` | Cohort quality outcomes once attempts exist | Admin/management | New | 4 | `quality.view` |
| Delivery | Delivery Pipeline `/admin/delivery` | QC1 → arranged → QC2 complete → ready pipeline/backlog | Admin/management | New | 5 | `delivery.view` |
| Delivery | QC2 Operations `/admin/delivery/qc2` | Preview/arrange/complete/rename/Ready actions | Admin/SI | Reposition existing | 5 | `qc2.execute` |
| Clients & SLA | Clients `/admin/clients` | Registry and portfolio status | Admin | Refine | 7 | `clients.view/manage` |
| Clients & SLA | Client `/admin/clients/[clientId]` | Orders, categories, variance, SLA, quality | Admin | New from modal | 7 | `clients.view` |
| Clients & SLA | Target Times `/admin/clients/targets` | Versioned production/QC standards | Admin | Split | 7 | `targets.manage` |
| Clients & SLA | Time & Variance `/admin/analytics/time-variance` | File/batch/order actual vs standard | Admin/SI read | Reposition | 1/7 | `variance.view` |
| Clients & SLA | SLA & Turnaround `/admin/analytics/sla` | Due-date and turnaround compliance | Admin/management | New, gated on schema | 7 | `sla.view` |
| Platform | System Health `/admin/platform/health` | Web/DB/agent health and incident summary | Admin/support | New | 8 | `platform.view` |
| Platform | Agents & Watches `/admin/platform/agents` | Heartbeats, paths, coverage, queue/DLQ | Admin/support | Expand badge | 8 | `agents.view/manage` |
| Platform | File Events `/admin/platform/events` | Cursor-paged ingest/file-event investigation | Admin/support | New | 8 | `events.view` |
| Governance | Audit Log `/admin/governance/audit` | Actor/action/entity history | Admin/auditor | New | 8 | `audit.view/export` |
| Governance | Data Quality `/admin/governance/data-quality` | Integrity exceptions and reconciliation outcomes | Admin/support | New | 8 | `data_quality.view/manage` |
| Reports | Reports & Exports `/admin/reports` | Approved report catalog and export history | Admin/management | New | 8 | `reports.run/export` |
| Command | Capacity `/admin/planning/capacity` | Demand/standard minutes/staffing forecast | Admin/management | New, hidden until facts exist | 9 | `capacity.view` |

### 4.3 Role access recommendation

Current implementation phases must keep the two existing roles. Introduce capabilities internally before adding roles.

| Capability | Admin | Shift Incharge | Future management viewer | Future technical support |
|---|---:|---:|---:|---:|
| Command/portfolio analytics | Yes | No/default scoped | Read only | No |
| Shift/live workflow/orders | Yes | Yes | Summary only | Diagnostic read |
| Assign/register/delete/reconcile | Policy-dependent; currently some allowed | Yes | No | Reconcile only with reason if authorized |
| QC2 execute/rename/Ready | Yes | Yes | No | No |
| Client/target management | Yes; currently SI also allowed | Currently yes | No | No |
| Roster import | Yes | Currently yes | No | No |
| OT end/approve/export | Yes | Currently yes | Aggregate only | No |
| Audit/export | Yes | Own operational scope later | Read if explicitly granted | Platform events only |
| Agent/system/data quality | Yes | Health badge only | Health summary | Yes |

Future `management_viewer` is justified for executives who need analytics without paths/actions. Future `technical_support` is justified because platform diagnostics contain filesystem and event details but should not grant payroll/client-management authority. Both require a role/capability migration, route/API tests, and a data-exposure review; they are not Phase 0 changes. A QC-lead role is not recommended until QC leads are confirmed as application users and their object scope is defined.

### 4.4 Traceability chain

All aggregate tiles, chart points, and table totals must expose a serialized filter context and drill through this chain:

```text
Company/shift metric
→ client
→ main order
→ category order
→ employee contribution (when applicable)
→ workflow item
→ transition / quality attempt
→ physical FileEvent / reconciliation / QC2 run
```

No chart may link only to a generic page. The destination must preserve `workDate`, `shiftId`, timezone, status/outcome, client/order/employee identifiers, and population definition in URL parameters.

## 5. Canonical metric dictionary

### 5.1 Global contract rules

1. **Timezone:** production business windows use the server/site timezone (currently expected Asia/Dhaka). Persist UTC instants; resolve named site timezone explicitly in a future `SiteConfig`. Do not depend on host-local `Date` indefinitely.
2. **Intervals:** window queries use half-open `[windowStart, windowEnd)` as `shift-window.ts` already does.
3. **Snapshot:** current state at `asOf`; do not filter by a historical event window unless reconstructing from append-only transitions.
4. **Window:** events whose canonical event timestamp falls in the selected interval.
5. **Cohort:** distinct entities entering a defined gate in an entry interval; outcomes can occur later. Cohort reports must state whether incomplete outcomes are excluded or shown pending.
6. **Attempts:** event counts and distinct-file counts are never interchangeable. Correction #2 is a second attempt, not a second file.
7. **Null/zero:** null means unavailable/no eligible sample; zero means an eligible population exists and no outcomes occurred. UI must display `—` for null and `0` for zero.
8. **Samples:** always show `n`. Do not rank employees/clients on rates below 20 eligible files; mark 20–29 “small sample”; default stable comparisons at `n ≥ 30`. Percentiles require at least 20 durations.
9. **Targets:** compare against the order/item target snapshot effective when work entered the cohort. Never silently apply today's edited client target to historical work.
10. **Current availability labels:** **Available** = supported now; **Caveated** = calculable with named limitation; **Schema** = requires new facts; **Do not publish** = a tempting but misleading calculation.

### 5.2 Snapshot metrics

| Metric | Exact contract | Source / timestamp | Null, zero, sample | Drill-down | Availability/performance |
|---|---|---|---|---|---|
| Current WIP | Distinct items whose current status is `in_progress` or `qc_in_progress` at `asOf` | `WorkflowItem.status`; snapshot | 0 valid | Workflow filtered by status | Available; indexed status query |
| Need QC queue | Current `status=need_qc` | `WorkflowItem.status`; age from current `needQcAt` | 0 valid; null age if timestamp absent | Workflow Need QC | Available; status index |
| Correction queue | Current `status=need_correction` | `WorkflowItem.status`; rejection time from latest `CorrectionLog.occurredAt` | 0 valid | Issues/workflow | Available |
| QC2/final pending | QC1-complete items/categories not `final_qc_completed`; show arranged and unarranged separately | `completed/hasFinalQc/finalQcCompletedAt`, order status | 0 valid | Delivery pipeline | Available after defining category/file grain |
| Active main/category orders | Orders not in the agreed closed set at `asOf` | `MainOrder.status`, `Order.status` | 0 valid | Orders | Available; centralize status sets (currently duplicated) |
| Priority active orders | Active category orders with `isPriority` | `Order.isPriority/status` | 0 valid | Orders priority filter | Available |
| Queue age | `asOf - current-state-enteredAt`, median/P90 by queue | Mutable milestone timestamp matching current status | Null if missing; percentiles n≥20 | Queue rows sorted by age | Caveated: latest/current timestamps only |
| Agent state | Health from heartbeat age; queue/dead/watch snapshots | `AgentHeartbeat.updatedAt` and fields | No row = “never reported”, not healthy | Agents page | Available current-only |
| Watched-path coverage | Active `AgentWatch` rows for eligible open categories ÷ eligible open categories | Snapshot; define closed statuses | Denom 0 → null | Agents → missing watches | Derivable safely |
| Ready-to-upload eligible | Main orders where every nonempty category is `final_qc_completed` and main not ready | Current category/item state | 0 valid | Delivery eligible list | Available using `canMainOrderReadyToUpload` |

### 5.3 Window production and timing metrics

| Metric | Numerator/denominator and population | Time basis/source | Rules | Availability |
|---|---|---|---|---|
| Files started | Distinct item transitions into production during window | Current `inProgressAt`; future transition `toStatus=in_progress` | Current field misses earlier correction cycles; show “latest starts” today | Caveated; transition history required for attempts |
| Files submitted | Distinct items whose current/latest `needQcAt` is in window | `needQcAt` | Final/latest submission, not submission attempts | Caveated |
| QC completed | Distinct items with QC1 acceptance `completedAt` in window | `completedAt`, require QC-complete predicate | Final/latest acceptance | Available for file completions |
| QC2 completed | Category count and file count completed in window, never mixed | `Order.finalQcCompletedAt`; item equivalent | Chart separate series/grains | Available |
| Throughput/hour | Window completion count ÷ window duration in hours; chart buckets use event count per hour | Above milestones, `[start,end)` | Partial live window uses elapsed hours for rate, full duration for forecast separately | Caveated with mutable starts/submissions; QC completions safe |
| Elapsed edit time | Latest cycle `editDurationSeconds/60` for submitted items | Folder entry to Need QC entry | Wall-clock elapsed, includes waiting/local idle; exclude inferred by default | Available/caveated |
| Elapsed QC time | Latest cycle `qcDurationSeconds/60` for QC-completed items | QC folder entry to QC completion | Wall-clock elapsed; no productive-time claim | Available/caveated |
| Productive time | Time actively editing/reviewing, excluding waiting/idle | Requires activity/session telemetry | Never substitute elapsed time | Do not publish; schema/instrumentation |
| Average/median/P75/P90 | Statistic over eligible elapsed durations at file-cycle grain | Duration fields or future attempt durations | Exclude null/negative; split production/QC; show n; percentile n≥20 | Average now; percentiles safely derivable with caveat |
| Target achievement | Eligible files with actual elapsed ≤ snapshotted target ÷ eligible files | Order/item target snapshot and duration | Exclude missing target/inferred duration; n≥20 for rate | Derivable safely for saved order target |
| Earned standard minutes | Sum snapshotted target minutes for eligible completed production/QC units | Order/item target snapshot | Production and QC separate; no double count | Derivable safely |
| Elapsed-time efficiency | Earned standard minutes ÷ measured elapsed minutes ×100 | Same population | Label exactly; not “productive efficiency”; cap only for display, never data | Derivable/caveated |
| Productivity efficiency | Earned standard minutes ÷ productive minutes ×100 | Productive-time telemetry | No current denominator | Do not publish |
| Production/QC gap | Actual elapsed − target at file-cycle grain; aggregate median preferred | Duration + snapshot target | Positive is slower; null when target/duration missing | Available/caveated |
| Completion forecast | `asOf + remaining standard minutes / recent demonstrated standard-minutes-per-clock-hour` | Current backlog plus trailing window | Require ≥2 hours and ≥30 completions; show confidence/range; exclude blocked work separately | Phase 9 derivation |

### 5.4 Quality and workflow metrics

| Metric | Canonical cohort formula | Required outcome/timestamp | Current support | Decision |
|---|---|---|---|---|
| First-pass approval | Distinct files approved on QC1 attempt 1 ÷ distinct files with QC1 attempt 1 resolved; cohort by first QC submission | Explicit QC attempt number/outcome and resolvedAt | FileEvent sequence can be incomplete after reconciliation; no explicit outcome entity | Schema; do not infer for executive use |
| Correction rate | Distinct files with at least one QC rejection ÷ distinct files with first QC attempt resolved | `CorrectionLog` numerator; attempt cohort denominator | Numerator safe, denominator not durable | Schema for rate; event count available now |
| Repeat correction rate | Distinct corrected files with `max(correctionNumber)>1` ÷ distinct corrected files | `CorrectionLog` | Supported among corrected files; not among all QC files | Derivable with exact label |
| QC revert rate | Distinct QC attempts reverted to Need QC ÷ resolved QC attempts | `FileRevertLog.revertType=qc` plus attempts | Numerator safe, denominator absent | Schema for rate; counts now |
| QC1 escape rate | Files accepted at QC1 then rejected/returned at QC2 ÷ files reviewed at QC2 | Explicit QC2 outcome | No QC2 rejection/return model | Do not publish |
| Wrong-folder rate | Wrong-folder transition events ÷ eligible workflow transitions, or distinct affected files ÷ cohort files; choose one and label | `FileEvent.eventType=wrong_folder` | Events exist, but reconciled violations may not share full transition history | Caveated; publish counts first |
| Filename violation rate | Distinct files with filename-validation event ÷ distinct files entering tracked workflow | Validation event, not current flag | Persistent flags lack lifecycle; some event types exist | Caveated; add issue occurrence history |
| Quality defects/100 | Confirmed quality defect outcomes ×100 ÷ reviewed files | Defect-coded QC rejection | Corrections do not have defect codes; workflow violations are not quality defects | Do not publish |
| Workflow violations/100 | Wrong-folder + assignment/name/routing violation occurrences ×100 ÷ workflow files or transitions | Append-only issue occurrences | Current flags/events can partially support | Schema/lifecycle recommended |
| Correction-cycle depth | Mean/median/max `correctionNumber` among files with correction; distribution 1,2,3+ | `CorrectionLog` | Supported | Available; show corrected-file population |
| Correction resolution time | Rejection→resubmission; separately rejection→pickup and pickup→resubmission | `occurredAt`, `reclaimedAt`, `correctionDurationSeconds` | Supported when stamps exist | Available with nulls |

The formula `1 - (reverts + corrections) / submissions` is prohibited. It mixes event counts and file counts, double-counts repeated corrections, treats operational reverts as defects, and has no first-attempt cohort.

### 5.5 Delivery metrics

| Metric | Contract | Source | Availability |
|---|---|---|---|
| QC1 completed | Distinct files accepted at QC1 in window or current snapshot, explicitly labeled | `completedAt`/QC-complete predicate | Available |
| Final QC pending | QC1-complete files without `hasFinalQc`, split by eligible/not eligible if preflight blocked | Item state | Available |
| Final QC arranged | Files/categories with `finalQcAt`/`finalQcArrangedAt` in window | Item/Order | Available |
| QC2 completed | Files/categories with `finalQcCompletedAt` in window | Item/Order | Available |
| Ready eligible | Main order passes `canMainOrderReadyToUpload` and is not ready | Current state | Available |
| Ready to Upload | Main orders marked in window; snapshot reported separately | `MainOrder.readyToUploadAt` | Available |
| Delivery backlog | Current QC1-complete but not Ready pipeline, shown by stage and queue age | Current state and milestone timestamps | Available/caveated for age |
| Delivery turnaround | Main/order QC1 completion milestone → Ready to Upload; also arrangement→QC2 complete | Max category/file milestones → main ready | Derivable safely for completed orders |
| Ready reversal rate | Reversal events ÷ Ready marks in cohort | Delivery status transition with actor/reason | No reversal action/history | Do not publish |

### 5.6 Workforce metrics

| Metric | Contract | Support/limitations |
|---|---|---|
| Active employees | HR-active employees at `asOf` | `Employee` has no employment status; do not equate row count with active headcount. Schema required. |
| On-duty employees | Distinct roster assignments overlapping selected shift window | Available from `WeeklyShiftAssignment`; duplicate-safe count required. |
| Employees with activity | Distinct employee IDs with a qualifying transition/current active item in window | Available but labels without employee IDs form “unregistered activity.” |
| Idle employees | On-duty employees available for work and not working after a defined grace period | Current code infers from file state; cannot distinguish break, absence, offline work. Show “no tracked activity,” not idle, until presence model exists. |
| Unassigned activity | Activity attributed to unregistered label or employee not assigned to that order/role | Flags/labels can support counts; explicit occurrence history improves trust. |
| Output per productive hour | Eligible output ÷ productive hours | Unsupported because productive time is absent. |
| Quality-adjusted output | Output weighted by confirmed quality outcomes | Unsupported until explicit outcomes/weights are governed. |
| Category-normalized performance | Earned standard minutes ÷ elapsed or productive minutes, grouped by employee/category | Elapsed version derivable with snapshot targets; productive version unavailable. |
| Overtime utilization | Attributed approved OT activity seconds ÷ approved OT session elapsed seconds | Derivable if session/activity semantics are confirmed; show production/QC split and unattributed time. |

### 5.7 Business, SLA, and capacity metrics

| Metric | Contract | Support/decision |
|---|---|---|
| Category/order turnaround | Registration→QC1, registration→QC2 complete, registration→Ready; report each separately | Milestones exist; derivable for completed orders. |
| Main-order turnaround | `MainOrder.registeredAt`→`readyToUploadAt` | Available for ready orders; no uploaded completion. |
| Category target compliance | Eligible file cycles meeting saved order target ÷ eligible cycles | Derivable with caveats above. |
| Client SLA compliance | Ready/uploaded by contractual due timestamp ÷ due cohort | No due timestamp/SLA policy/uploaded timestamp; schema required. |
| Delayed/at-risk orders | Current/predicted completion after due timestamp | No due timestamp; do not publish. |
| Capacity deficit | Remaining standard hours − available productive capacity before due dates | Demand standards partly exist; due dates, availability, productive capacity absent. Phase 9 after schema. |
| Staffing requirement | Standard workload by role/time bucket ÷ governed productive capacity per person | Requires demand schedule, skill/role availability, shrinkage, and productivity baseline. Phase 9. |

### 5.8 System reliability metrics

| Metric | Contract | Source/support |
|---|---|---|
| Last heartbeat / current health | `asOf-AgentHeartbeat.updatedAt`, thresholds 30s degraded/120s offline | Available in `agent-status.ts`; thresholds should be config. |
| Agent uptime | Healthy sampled intervals ÷ scheduled intervals | No heartbeat history; current row is overwritten. Schema required. |
| Route/watch availability | Active watches ÷ eligible open categories; list missing/duplicate/path errors | Derivable from `AgentWatch` + orders; actual filesystem reachability is not stored. |
| Event processing rate | Successfully persisted/processed agent events per interval | `ProcessedAgentEvent.processedAt` supports accepted IDs; skipped/failures absent. Label “accepted event rate.” |
| Event latency | processedAt − detected/enqueued/receivedAt, with P50/P90/P99 | No correlated central timestamps/event ID on `FileEvent`; schema required. |
| Event backlog | Sum/latest `AgentHeartbeat.queueDepth` by agent | Current snapshot only; available. |
| Dead-letter count | Latest heartbeat deadLetterCount | Current snapshot only; available. |
| Unmatched/skipped event count | Ingest outcomes by reason | Returned to agent but not persisted centrally; schema required. |
| Reconciliation backlog | Due/scheduled reconciliation runs not complete | No run/schedule entity; unavailable. |
| DB/API health | Connection/query/error/latency SLOs | No application telemetry store; add external monitoring and bounded internal summary. |

### 5.9 Metrics that must not be shown yet

- First-pass approval, QC1 escape, QC2 rejection, quality defects per 100, quality-adjusted output.
- Productive hours/output per productive hour/productivity efficiency.
- SLA compliance, delayed/at-risk order, contractual delivery breach.
- Ready-to-upload reversal rate.
- Agent uptime, event latency distribution, unmatched-event trend, reconciliation backlog.
- Capacity deficit and staffing requirement.

These may appear in design documentation as “requires data,” but not as zero-valued cards or placeholder production navigation.

## 6. Data inventory, gaps, and schema recommendations

### 6.1 Verified entity inventory

All primary keys are CUID text except `AgentHeartbeat.agentId`, `ProcessedAgentEvent.eventId`, `Employee.employeeId`, and the singleton roster config. PostgreSQL foreign-key columns have leading indexes according to the current schema/migrations and the 2026-07-12 read-only audit.

| Entity | Purpose and relationships | Constraints/indexes | Lifecycle, deletion, audit/reporting assessment |
|---|---|---|---|
| `User` | Login identity; actor for registration, Ready, QC2, OT approval, audit | Unique username | No `updatedAt`, disabled/last-login/password-change fields, or direct Employee FK. Deleted actors become null on most relations. Roles are free-form strings at DB level. |
| `Employee` | Directory record keyed by business employee ID | Unique `employeeId`; name/designation indexes | No active/employment dates/team/skill history. Restrict deletion when roster/OT references exist. User identity and workflow labels are not normalized to it. |
| `Shift` | Repeating clock window | Unique name | Hours only; no site timezone/effective dating. Restrict on operational references. |
| `WeeklyShiftAssignment` | Concrete roster windows linked by employeeId | Unique week/start/employee; overlap indexes | Good window history if imports are retained. Employee name/shift name duplicated as snapshots. Import actor/file/hash not stored. |
| `ShiftRosterConfig` | Active/next week pointer | Singleton | `ensureShiftRosterConfig` upserts from read paths; changes lack actor/history. |
| `MainOrder` | Client main folder, category parent, delivery/Ready rollup | Unique path; status/time/client/actor indexes | Category deletion is not cascade (`Order.mainOrderId` SetNull). Ready mark stored, reversal/upload history absent. Client is denormalized name. |
| `Order` | Tracked category, targets, assignments, delivery milestones | Unique path; main/shift/status/date/actor indexes | Main link SetNull; many child operational rows cascade. Holds saved production/QC targets, which are useful snapshots. No dueAt/closedAt/uploadedAt. |
| `Client` | Client master | Unique normalized name key; status/name indexes | Category targets cascade only through relation behavior defined below; no SLA, owner, effective dates, or audit. |
| `ClientCategoryTargetTime` | Current target master by client/category | Unique normalized pair; client/category indexes | Target updates overwrite history. Client FK is optional/SetNull and duplicated name remains. No effective version/source/approver. |
| `OrderAssignedDesigner` / `OrderAssignedQc` | Current order assignment labels and shift | Unique order+name; order/shift indexes | Cascade with order; no unassignment/effective history or employee FK. Analytics cannot distinguish reassignment periods. |
| `OrderDiscoveredDesigner` | Folder labels found on disk | Unique order+folder | Useful exception evidence; cascades with order; no resolution state. |
| `WorkflowItem` | Logical inventory file and current/latest workflow state | Unique order+inventory path; order/base/status and milestone indexes | Central mutable row. Cascade with order. Historical cycles are overwritten; local-open legacy fields inactive. Final QC completion is now a status and timestamp. |
| `FileInstance` | Detected physical copies/locations | Item and item/folder indexes | Cascade with item. Represents detected instances, not a durable location history; rows are deleted/recreated during transitions. |
| `WorkflowFolder` | Known workflow folders | Unique order+relative path | Cascade with order; useful current inventory, limited historical value. |
| `FileEvent` | Append-only workflow/file event | Order/time, shift/time, item, event/time indexes | Cascades on order, item SetNull. Has occurredAt but no receivedAt/processedAt/eventId/correlation/outcome. Deleting an order destroys its event history. |
| `FileFlag` | Persistent file/order exception marker | Order/type, item, type/time indexes | Cascades on order. No open/resolved/ignored state, actor, resolved timestamp, or occurrence history; some flags are updated/reused. |
| `FileRevertLog` | Designer/QC revert occurrence and review/reclaim timing | Order/time, item/type, review/time indexes | Append-like; cascades with order, item SetNull. Review lacks reviewer/reason; quality meaning is ambiguous by revert type. |
| `CorrectionLog` | QC rejection/correction cycle | Unique item+correction number; order/item/time indexes | Strongest quality evidence; cascades with order, item SetNull. No defect code/outcome beyond correction creation. |
| `HourlyPerformance` | Legacy stored hourly bucket | Unique shift/designer/hour | Runtime says legacy endpoint is 410; values may be stale/unused. Keep out of new contracts until an ownership decision. |
| `OvertimeSession` | Employee/day scheduled and approved OT totals | Employee/date, workDate/status, scheduled shift, approver indexes | Employee restrict, shift/approver SetNull. Good status timestamps, but no immutable approval/reversal history and totals are mutable aggregates. |
| `OvertimeActivity` | File/order-attributed OT interval | Unique session/item/type/live; relation indexes | Session cascade, order restrict, others SetNull. Good attribution; live rows are mutable. Order deletion must clean these explicitly. |
| `Qc2ArrangeRun` | Preview/execute run summary and details JSON | Order/main/time, actor indexes | Cascades with order, so delivery-run history is lost on deletion. Mode/status/counts strong; per-file details are untyped text JSON. |
| `Qc2RenameLog` | Delivered file rename history | Order/main/item/actor time indexes | Cascades with order; useful audit evidence. No failure rows because only executed renames are logged here. |
| `AgentWatch` | Current category watch registration | Unique order; active index | Cascades with order. No watch-state history, validation result, last reconcile, or failure reason. |
| `ProcessedAgentEvent` | Seven-day ingest idempotency ledger | Event ID PK; order/time indexes | Old rows pruned probabilistically. Stores only type/order/processedAt; no processing outcome or latency stages. |
| `AgentHeartbeat` | Latest agent health snapshot | Agent ID PK; updatedAt index | Upsert overwrites history. Good current health, unsuitable for uptime/trends. |
| `AuditEvent` | Cross-domain actor/action history | Entity/actor/time/correlation indexes | Parent FKs SetNull preserves row, but `entityId`/actorName remain. Coverage is partial; metadata is text JSON; helper is best-effort. |

### 6.2 Where current analytics rely on inference

| Question | Verified answer |
|---|---|
| First QC attempt explicitly identifiable? | No canonical attempt row. It may be reconstructed from `FileEvent` sequences but reconciliation can bypass a complete sequence. |
| QC approval/rejection explicit? | QC1 rejection is evidenced by `CorrectionLog`; approval is inferred from completion transition/status. No defect/outcome entity. |
| QC reverts distinguishable from quality failure? | `FileRevertLog.revertType="qc"` distinguishes the operation, but not its reason or quality meaning. |
| QC2 rejection/return recorded? | No. Arrange runs, completion, and renames exist; reject/return does not. |
| Final QC arrange vs complete separate? | Yes now: `finalQcArrangedAt/final_qc` and `finalQcCompletedAt/final_qc_completed`. |
| Ready reversal recorded? | No reversal action or event was found. |
| Target-time versions preserved? | Order target fields snapshot registration values, but target-master edits overwrite the master and have no version history. |
| Productive vs elapsed time separable? | No. Durations are wall-clock folder-state intervals; local-open fields are inactive. |
| Idle reliably determinable? | No. Current UI infers from roster/current tracked work and a grace window. |
| Added-later files identifiable? | Yes via `newly_added` flag and inventory behavior, though `FlagType` shared union is incomplete. |
| Manual reconciliation actor/reason/run stored? | No. State changes occur but there is no `ReconciliationRun` or required audit reason. |
| Agent latency/backlog measurable? | Current backlog yes from heartbeat; latency and historical backlog no. |

### 6.3 Recommended additive data changes

No migration should be created until its implementation phase, data-volume plan, and rollback are reviewed.

| Gap / proposed model | Key fields and behavior | Business impact | Migration/backfill feasibility | Risk / phase |
|---|---|---|---|---|
| `WorkflowTransitionEvent` | item/order/main IDs, from/to status, stage, attemptNo, actor employee/user, source, eventId/correlationId, occurred/received/processed timestamps, outcome/reason, reconciliationRunId | Durable throughput, attempts, trace, latency | Additive. Backfill only coarse milestones from current rows/FileEvent; mark inferred. | Medium-high write-path change; Phase 2 |
| `QualityReviewAttempt` | item, stage QC1/QC2, attemptNo, reviewer, started/resolved, outcome approved/rejected/reverted/returned, defectCode/reason | Trustworthy first pass, correction, escape, reviewer quality | Additive. Historical first attempts cannot be fully backfilled; start truth from cutover. | High semantic design; Phase 2/4 |
| `FileIssueOccurrence` or lifecycle fields on `FileFlag` | occurrence type/severity/status, opened/resolved/ignored timestamps and actors, reason, source event | True open issues, resolution time, non-duplicated violation rates | Existing flags can be migrated as open/legacy with unknown occurrence history. | Medium; Phase 2/3 |
| `OrderAssignmentHistory` | order, employeeId, role, shift, assignedAt/by, endedAt/by, reason; current uniqueness partial index | Attribution across reassignment, capacity, governance | Backfill current rows as active with original `assignedAt`; previous assignments unknown. | Medium; Phase 6 |
| `User.employeeId`, status/security fields | optional unique employee FK, active/disabledAt, passwordChangedAt, lastLoginAt | Reliable actor identity and account governance | Employee IDs parse from many usernames; backfill review required. | Medium security migration; Phase 8/10 |
| `TargetTimeVersion` and `OrderTargetSnapshot` | client/category, production/QC/total, effective range, source, approvedBy; order references immutable version/snapshot | Historical target compliance and safe target edits | Current master becomes first version; order fields can seed snapshots. | Medium; Phase 7 |
| `DeliveryStatusEvent` | main/order, from/to delivery stage, actor, reason, occurredAt; uploadedAt/external reference | Ready reversal, uploaded completion, delivery funnel | Backfill current marks/arrange/complete from timestamps/AuditEvent. | Medium; Phase 5 |
| `ReconciliationRun` + item results | scope/source/actor/reason, started/completed, counts, status, error, paths/hash | Governance, data quality, backlog, failure investigation | No reliable historical backfill; start at cutover. | Medium-high due volume; Phase 8 |
| `AgentHealthSample` | agent snapshot at controlled interval, heartbeat/queue/DLQ/watch/error fields | Uptime and backlog trends | Start at cutover; retention/rollup required. | Medium volume; Phase 8 |
| `AgentIngestResult` | eventId, agent/order, detected/enqueued/received/processed, outcome/reason, attempts | Latency, unmatched/skipped/failure rates | Agent payload needs enqueuedAt/attempt; no full backfill. | High-volume table; partition/retention evidence first; Phase 8 |
| `ClientSlaPolicy` + order due snapshot | client/category/service, due rule/turnaround, effective version; calculated dueAt snapshot on main/order | SLA/at-risk/forecast | New data must be entered; no valid historical SLA backfill without contracts. | High product input; Phase 7 |
| Employee employment/skills/availability | status, effective dates, role skills, planned leave/availability | Active headcount and capacity | Requires HR source/ownership; do not infer. | Organizational dependency; Phase 9 |
| `AuditEvent` hardening | required command transaction/outbox, action result, reason, requestId, IP/agent, typed JSONB | Complete non-repudiation | Existing text metadata can remain; new writes use versioned schema. | High for sensitive commands; Phase 2/8 |
| `ExportRun` | report key, filters, actor, row count, status, storage/expiry, created/completed | Export governance and large report reliability | Additive; no backfill needed. | Low-medium; Phase 8 |

Avoid premature partitioning/indexes. `FileEvent`, transition, ingest, health, and audit tables should first receive measured daily volumes, `pg_stat_statements`, and `EXPLAIN (ANALYZE, BUFFERS)` evidence. When introduced, every foreign-key column needs a leading index; high-cardinality histories should use `(entityId, occurredAt, id)` cursor indexes, and partial indexes should match proven open/pending predicates.

### 6.4 Data retention and deletion policy

- Operational master/current rows: retain while the order/client/employee is active; prefer soft closure over deletion for production entities.
- Audit, quality attempts, delivery status, and workflow transition history: preserve after parent cleanup using `SetNull` plus denormalized identifiers/snapshots. Current `FileEvent`, `Qc2ArrangeRun`, and `Qc2RenameLog` cascades should be reconsidered before Admin deletion expands.
- High-volume ingest/heartbeat: short raw retention (for example 30–90 days only after measuring needs), daily aggregates longer, DLQ according to incident policy. Do not choose durations without management/legal/operations input.
- Exports: expire generated files; retain export audit metadata.
- Any destructive Admin action must show affected history and require reason; production order deletion should remain Shift Incharge-only until command/audit policy is approved.

## 7. Page-by-page product and UX specification

### 7.1 Shared page contract

Every Admin page must provide:

- page title, one-sentence scope, primary action area, and breadcrumb;
- URL-owned filters with site timezone and explicit snapshot/window/cohort mode;
- generated/last-updated timestamp, live/stale state, manual refresh, and a recoverable error banner that retains last good data;
- skeleton matching first paint, domain-specific empty state, and partial-section errors;
- filter-preserving deep links and exports;
- server pagination/cursors for potentially unbounded rows;
- an accessible table alternative/summary for charts;
- permission-checked actions in both UI and command handler.

### 7.2 Command Center — `/admin/overview`

**Questions:** What is happening now, what is at risk, what needs intervention, and can the live data be trusted?

**Structure:** Header with live/as-of state → global shift/date/client filters → “Now” KPI row → queues/risk row → hourly throughput and delivery pipeline → prioritized attention table → system-health strip. Keep only 6–8 headline KPIs above the fold.

**KPIs:** current WIP, Need QC, correction queue, delivery backlog, active main orders, files QC-completed in selected window, on-duty vs activity, agents degraded/offline. Do not show first-pass/SLA until supported.

**Charts:** (1) multi-line hourly event chart: x hour, y files, series started/submitted/QC1/QC2; click preserves hour/outcome. (2) horizontal pipeline bars: stages and counts; better than a funnel because stages are current snapshots, not one cohort. (3) queue-age distribution (buckets/P90), only after state-entered timestamps are reliable.

**Attention table:** severity, domain, issue, client, main/category order, owner, age, trust/source, recommended action. Sort severity then age. Cursor page; export only the filtered population.

**Actions/auth:** Read-focused. Links to operational pages. Admin sees all; future management viewer sees aggregates with filesystem paths suppressed. Agent/system action lives on Platform, not here.

### 7.3 Shift Operations — `/admin/operations/shift`

**Questions:** Is the current shift staffed, on pace, carrying backlog, or blocked?

**Structure:** Current shift/handoff header, filters (`all`, `active`, `from_last_shift`), compact KPI groups, tabs Orders/Employees/Activity, roster drawer, OT summary. Reuse shared calculations but load summary first and detail tabs on demand.

**Tables:** Orders: priority, client/main/category, progress, stage, queue age, assigned D/QC, issues, handoff. Employees: name/ID/role, roster state, tracked work state, active files, submissions/QC completions, elapsed standard variance, last tracked activity. Label “No tracked activity,” not “Idle,” unless presence data exists.

**Actions:** End/approve OT and roster upload require capability, confirmation for approval, optional/required notes per policy, and audit. Shift Incharge behavior remains unchanged during Admin wrapper work.

### 7.4 Live Workflow — `/admin/operations/workflow`

**Questions:** Where is every file now; why is it there; which physical event caused it?

**Structure:** Sticky server filter bar (client/main/category/status/priority/issue/designer/QC/search), main-order summary rows, lazy category file table, right-side file detail drawer. Default to active orders; closed history is explicit.

**Table:** file/delivery name, status + Final QC overlay, client/main/category, designer, QC, current location, current-state age, target/elapsed gap, issue badges, latest event time. Cursor by stable `(statusEnteredAt,id)` or `(updated event,id)`; virtualize only after row thresholds prove it necessary.

**Drawer:** current truth, inventory path, assignments, durations/targets, flags, correction/revert attempts, transition timeline, FileEvents, QC2 rename/run. Keyboard previous/next and deep-linkable item ID.

**Actions:** Admin default read-only. Manual reconcile is a separate sensitive command requiring scope preview, reason, confirmation, `ReconciliationRun`, and audit. Do not make filesystem paths available to a future management viewer.

### 7.5 Orders list — `/admin/orders`

**Questions:** Which orders are active/completed, how far along are they, and which are risky?

**KPIs/charts:** active main orders, registered in window, QC1 completed, QC2 completed, Ready; stacked stage bar by category count. Avoid loading workflow rows for list cards.

**Table:** main order, client, categories, images, registered/assigned shift, QC progress, delivery stage, priority, issue count, oldest queue age, assigned team count, last activity. Server search/filter/sort; cursor by `(registeredAt,id)`. Row opens main-order detail.

**Actions:** Admin priority may remain if policy approves; assignment/register/delete remain their existing operational route until explicit permission design. Bulk export read-only; no bulk filesystem mutation.

### 7.6 Main-order detail — `/admin/orders/[mainOrderId]`

**Questions:** What is the complete status, timeline, team, quality, timing, and delivery state of this client order?

**Structure:** identity/status header; milestones; weighted QC progress and delivery pipeline; tabs Categories, Files, Team, Time & Variance, Issues, Delivery, Audit.

**Categories table:** category, images, QC progress, status, D/QC assignments, target, actual median/P90, corrections, Final QC/QC2 timestamps. Files load only for selected category/tab.

**Actions:** priority/Ready/QC2 links according to capability. Ready requires eligibility preview and confirmation; future reversal requires reason and distinct permission. Every action writes audit and delivery status event.

### 7.7 Category order detail — `/admin/orders/[mainOrderId]/categories/[orderId]`

**Questions:** Which files/assignees/targets caused this category's state and variance?

**Structure:** breadcrumb, category status/milestones, assigned team, QC progress, target cards; tabs Files, Attempts, Timing, Issues, Delivery runs, Audit.

**Table:** cursor-paged file list with current status, owner, latest-cycle durations, target/gap, correction depth, QC2 state, issue. File row opens workflow item drawer.

**Actions:** assignments/reconcile/QC2 only when permission allows; changing targets on an existing order must be an explicit order override, never a silent master edit.

### 7.8 Issues & Exceptions — `/admin/operations/issues`

**Questions:** What requires action, who owns it, how old is it, and what was resolved?

**Structure:** snapshot/window switch; filters type/severity/status/client/order/owner/age; KPIs open by severity, new in window, resolved in window, P90 resolution; trend chart and issue table.

**Table:** status, type, severity, file/order, source event, owner, opened/age, resolution, reviewer. Until lifecycle schema exists, label the current page “Issue events” and show `FileFlag` as persistent markers, not open cases.

**Actions:** acknowledge, assign, resolve, ignore all require actor; ignore/resolve require reason and audit. Current revert review remains Admin-only.

### 7.9 Staff and employee detail — `/admin/people/staff`, `/admin/people/staff/[employeeId]`

**Staff questions:** Who is in the directory, who is scheduled, and who has tracked activity? Separate Directory and Selected Shift tabs.

**Staff table:** employee ID, name, designation, account state (after schema), roster shift, tracked role, activity/output, sample size, no-tracked-activity state. Search server-side; do not rank mixed Designer and QC metrics in one score.

**Employee detail:** identity/roster header; tabs Shift Summary, Files, Time & Variance, Quality, Overtime, Audit. KPIs separate production and QC, show n, median/P90, target achievement only when eligible. File rows deep-link to order/item.

**Actions/auth:** Directory/account management is not currently supported and should not be invented in Phase 6. Admin read; future management sees aggregate detail without filesystem paths.

### 7.10 Performance Analytics — `/admin/people/performance`

**Questions:** How do production and QC throughput, elapsed time, target achievement, and workload compare across shifts/employees/categories?

**Structure:** window filters + population statement; tabs Overview, Designers, QC, Categories, Shifts. KPI row includes completions, elapsed median/P90, target achievement with n, earned standard minutes, elapsed-time efficiency.

**Charts:** hourly throughput line; target-vs-actual box/distribution by category; scatter target minutes vs actual colored by category (only with sufficient n); ranked table rather than misleading single composite score. Drill to employee/category then file.

**Exclusions:** no productive-hour or quality-adjusted rankings until data exists. The current `paceStatus` is operational current/latest-cycle context, not a historical performance grade.

### 7.11 Roster — `/admin/people/roster`

**Questions:** What was scheduled, what imported successfully, and where does tracked activity disagree?

**Structure:** active/next week cards, import history/validation, week/shift filters, planned-vs-observed KPIs, comparison table, full grid drawer.

**Import flow:** preview file → validate unknown/duplicate/overlap rows → show diff → confirm with reason → transaction → audit/import record. Never upsert a config as a GET side effect.

**Table:** employee, designation, scheduled window, observed activity, mismatch class, submitted/QC completed, last tracked event. “Absent” should be “No tracked activity” unless attendance source exists.

### 7.12 Overtime — `/admin/people/overtime`

**Questions:** Who is in OT, what attributable work occurred, which sessions await approval, and what will be exported?

**Structure:** date/shift/status/employee filters, active/pending/approved/unattributed KPIs, session table with expandable activities, approval side panel, export.

**Table:** employee, scheduled end, OT start/end, elapsed, attributed production/QC, unattributed, status, approver/time, notes. Sort pending oldest first.

**Actions:** start/end/approve/reopen (if added) are sensitive; confirmation, reason/notes, segregation-of-duties policy decision, immutable status event, and audit required. Export records filter/actor/row count.

### 7.13 Quality Analytics — `/admin/quality`

**Gate:** Do not implement outcome-rate cards until `QualityReviewAttempt` is writing complete QC1/QC2 facts.

**Questions:** What is first-pass approval by cohort, where are repeat corrections, what defect reasons recur, and are QC1 escapes occurring?

**Structure:** cohort-entry date/shift/client/category/QC filters; completeness banner; KPIs first-pass, correction, repeat, median correction resolution, QC1 escape; trend and defect Pareto; cohort table.

**Charts:** cohort line (x entry period, y rate, series category/client with n); correction-depth stacked bars; defect-code Pareto; reviewer comparison table only with n≥30 and case-mix context. Every rate drills to numerator and denominator files.

### 7.14 Delivery Pipeline and QC2 Operations — `/admin/delivery`, `/admin/delivery/qc2`

**Pipeline questions:** How many categories/files are at QC1 complete, unarranged, arranged, QC2 complete, eligible, and Ready; how old are queues?

**Pipeline structure:** snapshot stage bars, window completions, backlog-age chart, main-order table. Table columns client/main, categories/files at each stage, oldest age, preflight blockers, QC2 owner/run, Ready eligibility.

**QC2 operations:** preserve preview, execute, complete, tree, rename, run result, and Ready action from current `Qc2Page`. Add explicit confirmation for execute/complete/Ready and surface last run actor/time/counts. Do not merge this action-heavy page into analytics.

**Auth:** `delivery.view` vs `qc2.execute`, `qc2.rename`, `delivery.ready_mark` capabilities. Future Ready reversal is separate and reason-required.

### 7.15 Clients, target times, time variance, and SLA

**Clients `/admin/clients`:** server-paged registry with status, active orders, current backlog, completed window volume, categories, missing target count. Create/edit is sensitive master-data action with audit.

**Client detail `/admin/clients/[clientId]`:** tabs Overview, Orders, Categories/Targets, Time & Variance, Quality, SLA, Audit. Current `client-analytics.ts` issue rate must be removed/relabelled until populations are corrected.

**Target Times `/admin/clients/targets`:** version list and effective dates; columns client/category, production/QC/total, effective range, source/approver, orders using version. Edit creates a version; it does not rewrite history.

**Time & Variance `/admin/analytics/time-variance`:** retain the current file/production/QC tabs and batch allocation logic. Add URL-complete client/main/category/date filters, reliability/inferred flags, median/P90, export, and no read-time backfill.

**SLA `/admin/analytics/sla`:** hidden until policy/due snapshots exist. Then show due cohort, on-time rate with n, turnaround distribution, due-soon/late table, and forecast confidence. Ready to Upload is not “uploaded” unless the business explicitly defines it so.

### 7.16 Platform pages

**System Health `/admin/platform/health`:** cards for web/API/DB/agent status, incident banners, recent error/latency series from an external telemetry source, and dependency table. Avoid exposing secrets or raw connection strings.

**Agents & Watches `/admin/platform/agents`:** agent ID/host/version/profile, health/last heartbeat/start, queue/DLQ, last ingest, watch coverage, last error. Detail: current paths, missing watches, heartbeat/history, DLQ link, reconcile history. Replay/purge must remain a local-agent CLI/support operation until authenticated remote control is safely designed.

**File Events `/admin/platform/events`:** cursor-paged by `(occurredAt,id)`; filters time, agent, order, event/outcome, file, correlation. Columns occurred/received/processed, latency, result/reason, order/item, paths with permission-aware redaction. Current schema can initially show `FileEvent` only and must label missing stages.

### 7.17 Governance and Reports

**Audit Log `/admin/governance/audit`:** cursor-paged immutable events with actor/source/action/entity/status/path/time/correlation filters; detail shows previous/new state and safe JSON metadata. Export is audited. Missing audit coverage is displayed as data quality, not silently ignored.

**Data Quality `/admin/governance/data-quality`:** invariant checks (image counts, timestamps, unknown statuses, orphan links), missing targets, unregistered labels, watch coverage, failed reconciliation runs, stale agents. Each issue has owner/status/run/evidence/resolution. `pnpm db:audit` checks are a starting set, not an API executed on every page load.

**Reports `/admin/reports`:** curated report catalog with definition, data-through timestamp, filters, row estimate, format, and permission. Small exports stream; large exports create `ExportRun`. No arbitrary SQL/report builder in initial phases.

### 7.18 Capacity Planning — `/admin/planning/capacity`

Do not expose until order due dates, standard-minute snapshots, employee availability, role skills, and a governed productive-capacity baseline exist. When ready: horizon/day/shift/client/category filters; demand standard hours, available hours, deficit, due-risk; stacked demand-vs-capacity bars and scenario inputs. Scenarios are explicitly hypothetical and never overwrite operational data.

## 8. Shared component and design-system architecture

### 8.1 Component layers

```text
AdminDashboardShell (server)
├─ AdminResponsiveNav (small client island; grouped desktop sidebar + mobile drawer)
├─ AdminTopBar (identity, timezone/shift, global search entry, health summary)
└─ AdminPageShell
   ├─ AdminPageHeader / Breadcrumbs / Actions
   ├─ AdminFilterBar (URL contract)
   ├─ AdminDataFreshness (as-of, live, stale, retry)
   ├─ AdminKpiGrid → AdminKpiCard
   ├─ AdminChartGrid → AdminChartCard → accessible chart + data summary
   ├─ AdminDataTable (server sort/filter/cursor)
   ├─ AdminDetailDrawer / AdminTimeline
   └─ AdminLoadingState / AdminEmptyState / AdminErrorState
```

The shell must remain server-rendered with a small navigation client island, preserving the successful performance work documented in `NAVIGATION-PERFORMANCE-PLAN.md`. Never load dashboard counts, report data, charts, upload panels, or modal code in the global shell.

### 8.2 Recommended primitives and responsibilities

| Component | Responsibility |
|---|---|
| `AdminRouteManifest` | One typed definition of groups, routes, aliases, labels, icons, permissions, active matching, and phase visibility. |
| `AdminResponsiveNav` | Grouped sidebar ≥1280px; compact rail/tablet; accessible drawer/mobile. Handles long labels and active nested routes. |
| `AdminPageShell` | Width/density rules, breadcrumb/header/action slots, freshness banner, section spacing. |
| `AdminFilterBar` | Typed date/shift/client/order/employee/status inputs; URL serialization; Apply/Reset; filter chips; no page-specific fork for basic filters. |
| `AdminKpiCard` | Label, value, unit, population/help text, comparison, sample, state, drill link. Never color a neutral zero as an error. |
| `AdminChartCard` | Title, metric definition link, population, sample, last updated, loading/empty/error, accessible table toggle. |
| `AdminDataTable` | Column definitions, server sorting/filtering/search, cursor pagination, selection, column visibility, sticky header, row actions, export-current-filter. Implement locally first; no dependency until needs prove it. |
| `AdminStatusBadge` | Workflow/delivery/order state only. Uses stable semantic palette and text/icon, not color alone. |
| `AdminAlertBadge` | Severity/lifecycle only; distinct from workflow status. |
| `AdminDetailDrawer` | Deep-linkable, focus-trapped, escape/close/restored focus, responsive full-screen mobile. |
| `AdminTimeline` | Ordered actor/source/status/path events; handles inferred vs explicit evidence. |
| `AdminActionDialog` | Impact preview, confirmation phrase when destructive, mandatory reason policy, error/retry, audit correlation ID. |
| `AdminExportButton` | Uses server export contract for governed/large data; client CSV only for already-loaded small tables. |
| `AdminMetricDefinition` | Inline definition/population/time basis/sample/source link. |
| `AdminDataFreshness` | Generated/data-through time, live/stale/disconnected state, last successful refresh, retained-data warning. |

### 8.3 Visual rules

- Keep Inter and existing CSS variables. Introduce spacing/density tokens before visual restyling; avoid a dependency-led redesign.
- Use one semantic state palette: neutral/not started, blue/in work, amber/queue, violet/QC, red/correction/error, indigo/arranged, lime/QC2 complete/Ready. Severity uses info/warning/critical with icon + label.
- Dense management tables default to 40–44px rows; file-event tables may use compact density. Minimum interactive target remains 36–40px.
- Charts use the existing Recharts dynamic-import boundary. Prefer line for time, horizontal bar for ranked/stage comparison, stacked bar for composition, distribution/box plot only when implementable accessibly. Donut only for ≤5 mutually exclusive snapshot categories.
- Desktop-first is appropriate for the production floor, but mobile must support triage/read and safe approvals. Wide investigation tables can use cards/drawers on mobile rather than compressing all columns.
- Long employee/client/order/file labels use a two-line clamp plus full accessible title/copy action; IDs remain distinct monospace metadata.
- Dark mode is deferred; current product has no theme infrastructure and operational semantic colors must first pass contrast in one theme.

### 8.4 Accessibility acceptance rules

- WCAG 2.2 AA contrast and visible focus for every interactive control.
- Navigation drawer, dialogs, and drawers trap focus, close on Escape, restore trigger focus, and expose accessible names/descriptions.
- Tables use real headers/scope, keyboard-reachable row actions, and no clickable `<tr>` without an equivalent link/button.
- Charts have text summaries and downloadable/visible tabular data; tooltips are not the only source.
- Live refresh never steals focus; announce only material alerts in a polite region.
- Reduced-motion preference disables decorative pulse/ping/fade where appropriate.

## 9. API, query, cache, and realtime architecture

### 9.1 Boundary rules

1. Route handlers authenticate and parse a versioned request schema.
2. Domain query services own populations and select only required fields.
3. Metric functions are pure and tested; Prisma rows are mapped into explicit input contracts.
4. Commands are separate from reads, require capabilities, validate object state, write the primary change and required audit/outbox in one transaction, then publish realtime.
5. GET handlers do not repair, upsert, recalculate, or start background writes. Repairs become explicit maintenance/reconciliation commands.
6. Lists use stable cursor pagination. Offset is acceptable only for bounded reference lists.
7. Every response includes `contractVersion`, normalized `filters`, `window/asOf`, `generatedAt`, `dataThrough`, `population`, and `warnings`.

### 9.2 Existing APIs to reuse or extend

| Existing | Recommendation |
|---|---|
| `/api/admin/overview` | Keep URL; replace internals with one command-center summary query service and versioned response. |
| `/api/performance/report` | Extract canonical metric core; add pagination/detail endpoint instead of embedding 50 files per employee. Keep shared SI contract backward compatible. |
| `/api/shift-dashboard` | Preserve shared response; add Admin summary/detail version or query flag without changing SI behavior. |
| `/api/orders?...view=live` | Keep scoped shapes; add server filters/cursor and item detail endpoints. |
| `/api/orders/overview` | Retain during order-page split; add main-order/category summary endpoints that do not load full workflow rows. |
| `/api/admin/issues` | Extend with lifecycle only after schema; immediately correct labels/population metadata. |
| `/api/admin/overtime`, `/api/admin/roster` | Reuse; separate commands and add audit/import history. |
| `/api/qc2/*` | Preserve operational engines/contracts; add capability checks, reason/confirmation metadata, and delivery status history. |
| `/api/clients/*`, target APIs | Preserve CRUD while moving to command/audit layer; add target versions later. |
| `/api/workflow-items/[id]/timeline` | Expand as the unified trace read model with transition/attempt/run evidence. |
| `/api/admin/agent-status` | Keep as current summary; add dedicated Platform APIs for histories/coverage. |

### 9.3 New API families

```text
GET  /api/admin/v1/command-center
GET  /api/admin/v1/orders?cursor&limit&...
GET  /api/admin/v1/main-orders/:id/summary
GET  /api/admin/v1/orders/:id/files?cursor&...
GET  /api/admin/v1/workflow-items/:id/trace
GET  /api/admin/v1/quality/summary
GET  /api/admin/v1/quality/attempts?cursor&...
GET  /api/admin/v1/delivery/summary
GET  /api/admin/v1/people/performance
GET  /api/admin/v1/platform/agents
GET  /api/admin/v1/platform/events?cursor&...
GET  /api/admin/v1/governance/audit?cursor&...
GET  /api/admin/v1/data-quality/runs
POST /api/admin/v1/commands/:commandName
POST /api/admin/v1/exports
```

The `/v1` segment is optional, but response contracts must be versioned in code. Do not add one endpoint per chart; group queries by page responsibility and split only when loading cadence/volume differs.

### 9.4 Aggregation strategy

- Compute current snapshots with grouped/count queries, not by loading every workflow row into Node.
- Compute window counts from append-only transition/attempt tables after Phase 2; until then, use bounded milestone predicates and disclose caveats.
- Return summary and first page together; load file histories, per-employee files, QC2 run detail, and audit metadata on demand.
- Use SQL/Prisma `groupBy` or reviewed parameterized SQL for heavy percentiles/time buckets. Keep query text in tested server modules; never interpolate filters.
- Introduce materialized/summary tables only after production plans prove recurring query cost. If used, expose refresh/data-through state.
- Centralize shift definitions and resolved windows per request so routes do not repeat `getShifts/getCurrentShift` calls.

### 9.5 Cache policy

| Data | Policy |
|---|---|
| Shift definitions, employee directory, client/target reference | Server cache 1–5 minutes with explicit tag invalidation after mutation. |
| Live command/shift/order summaries | Request coalescing/microcache 0.5–2 seconds per role+filter; never share permission-sensitive variants incorrectly. |
| Live workflow/file state, QC2 preflight, action eligibility | `no-store` or very short request coalescing; refresh after command. |
| Historical closed reports | Cache by immutable filter/contract version when data is final; invalidate on reconciliation/backfill. |
| Session/permissions | No shared cache; current DB revalidation behavior is security-positive. |

### 9.6 Realtime policy

- Publish `{type, entityType, entityId, orderId, mainOrderId, domains, version, at}` after committed commands/events.
- Pages subscribe to the event classes they need and invalidate affected summary/detail keys. Burst coalescing target: 500–1,000ms by main/order.
- Retain a visibility refresh and manual refresh fallback.
- In-process SSE is acceptable for one web instance. Before horizontal scale, use a shared pub/sub transport or database notification layer; otherwise clients connected to another instance miss events.
- One EventSource per browser shell should multiplex updates to page subscribers rather than one connection per component.

## 10. Security and governance findings

### Critical

No confirmed exploitable critical issue was found in repository code. The following becomes critical if hosted Supabase exposes `public` tables to `anon`/`authenticated`: RLS is intentionally absent. Because the application uses server-side Prisma, the required production stance is either (a) `public` is not exposed/granted through the Data API, or (b) RLS and policies are enabled and tested for every exposed table. This must be verified per deployed environment, not assumed from code.

### High

| Finding | Evidence/impact | Recommendation |
|---|---|---|
| Partial, best-effort audit | `recordAuditEvent` catches failures; only seven action families call it | Required audit/outbox in the same transaction for sensitive/destructive commands; alert on delivery failure. |
| Seed/default credential path | README/seeded password `password`; auth can create fallback seeded login | Disable fallback creation and rotate all production credentials; add account status/password-change policy. |
| Coarse roles, no action permissions | `User.role` string and `requireSession` role arrays | Capability registry enforced server-side; add roles only after migration design. |
| Master/financial/operational mutations lack audit | Client/target, roster, OT, assignment, reconcile, issue review, delete paths | Route through audited commands; require reason according to action matrix. |
| No guaranteed hosted DB defense in depth | Server Prisma, no RLS by design | Confirm Data API grants/exposure; document connection keys; never expose `DATABASE_URL`/service credentials client-side. |

### Medium

| Finding | Evidence/impact | Recommendation |
|---|---|---|
| GET/read side effects | roster config upsert, time-report duration backfill, main-order recalc, live OT refresh | Move to explicit jobs/commands; make reads idempotent and cache-safe. |
| Loose input validation | Many handlers cast `req.json`; agent payload is type assertion | Shared Zod schemas, limits, enum validation, batch size/path length controls. |
| Manual reconcile has no actor/reason/run | `/api/orders/reconcile` permits both roles | Sensitive command with scope preview, reason, run/result, audit. |
| Filesystem paths exposed broadly | Order/tree/preview/timeline/shared pages return paths | Path access capability; redact for future viewer; avoid exports containing paths unless permitted. |
| Audit/event history can cascade on order deletion | `FileEvent`, QC2 runs/logs cascade | Preserve governance records or snapshot them before allowing broader delete. |
| Agent API key comparison/rate surface | Public event endpoints use shared header key; no per-agent credential/rotation/rate limit | Per-agent credentials or signed requests, key rotation, body/batch limit, ingress rate/size monitoring. |
| In-memory login rate limit | `login-rate-limit.ts` is process-local | Acceptable on-prem single instance; move to shared store/proxy if multi-instance. |
| Exports lack common governance | Mixed client CSV/server CSV | Permission-check fields, record actor/filter/row count, formula-injection-safe CSV, expiry for files. |

### Low

- Public-prefix matching uses `startsWith`; handlers still protect real routes, but exact public route matching is clearer.
- Session expiry is seven days with no device/session registry. Current `getSession` DB validation mitigates role/deletion staleness; sensitive environments may require shorter expiry and session revocation.
- Custom modal/focus behavior is inconsistent, which is accessibility/usability rather than authorization risk.
- Several status/role fields are unconstrained strings. Application code validates conventions, but DB check/reference tables would reduce drift after status governance is stable.

### Action classification

| Action | Class | Confirmation/reason/audit |
|---|---|---|
| View aggregate/detail | Read only | Permission and object/path redaction; no reason |
| Review/acknowledge issue | Operational | Audit; reason for ignore/resolve |
| Assign/reassign, target/client edit, roster import | Sensitive | Preview/diff, confirmation, reason for override, required audit |
| OT approval, QC2 arrange/complete/rename, Ready mark | Sensitive | State/impact preview, confirmation, audit; reason for exceptions |
| Manual reconcile | Sensitive technical | Scope preview, mandatory reason, run record, audit |
| Order deletion, DLQ purge, Ready reversal | Destructive | Explicit phrase/strong confirmation, mandatory reason, dedicated permission, transaction/audit |

UI hiding never authorizes an action. Every command checks capability and object state in its handler/service.

## 11. Performance findings

### 11.1 Immediate wins

1. Resolve shifts once per request. `/api/admin/overview` currently resolves filters, then separately fetches shifts/current shift while `buildAdminOverview → buildPerformanceReport` repeats both.
2. Replace Command Center's broad row loading with grouped summary queries; separate attention/current issues from selected shift window.
3. Stop GET side-effect work and background refresh launches.
4. Move embedded per-employee file arrays and category workflow rows to detail endpoints.
5. Add server cursors to Live Workflow, Orders, Issues, Audit/Event lists; use `(sortTimestamp,id)` composite indexes only with query-plan evidence.
6. Scope realtime refresh by entity/domain and share one SSE connection.
7. Keep dynamic Recharts imports and the server shell/client-nav split.

### 11.2 High-traffic query paths

| Page | Current query path / determinable work | Main bottleneck | Recommended shape |
|---|---|---|---|
| Command Center | Route filter resolution ≈2 shift queries; `buildPerformanceReport` ≈8 queries; overview adds 6; route asks shifts/current again ≈2: roughly 18 DB operations, depending on Prisma relation load strategy | Repeated reference reads, broad workflow rows, all-time flags/reverts, full recomputation on SSE | One resolved context; 4–7 parallel aggregate queries; separate cursor attention; microcache/coalescing |
| Shift Dashboard | `getShifts`; 8-way main Promise; correction query; two employee-directory queries; roster on-duty assignments + employee + two active-file queries; roster state upsert/config/week summaries; background OT refresh | Loads all linked category workflow rows and performs read-time writes; large client component | Summary endpoint first; order/employee/activity/OT tabs deferred; no write on GET |
| Live Workflow | `/api/orders?shape=main-orders&scope=active&view=live`; nested flags/item state; on-demand histories already split | All active rows rendered and full refresh after events | Server filters/cursor by category; scoped item/order patch; lazy drawer |
| Orders | `/api/orders/overview` two summary queries; detail endpoint now detail-only | Entire history list, nested summaries, no paging | Main summary table cursor; dedicated main/category detail |
| Performance | `buildPerformanceReport`: shifts twice, then employees/roster/workflow/revert/correction/OT in parallel | Workflow OR predicate over mutable timestamps; returns 50 files per employee; repeated use by other pages | Aggregate summary + employee cursor; file detail separately; transition read model later |
| Clients | List is improved to clients+orders; detail loads up to 50 main orders with nested items/logs; recent reports may backfill durations | Broad detail and read-time repair; analytics mixes populations | Client summary aggregates; orders/category tabs deferred; target version lookup cached |
| Time & Variance | List/rollup plus main/category report; report calls duration backfill then reloads | Read mutates, large item payload, selector state not URL-complete | Offline/explicit repair job; immutable report query; cursor/export |
| QC2 | Orders summary plus per-category preflight/tree/run requests on intent | Filesystem scans are inherently variable; action/page can refetch broadly | Preserve intent loading; cache only reference summary; never cache preflight result beyond immediate confirmation |

Query counts are code-path estimates, not database traces. Prisma relation loading behavior and conditional branches can change exact counts. Validate each proposed index/SQL with staging-size data and `EXPLAIN (ANALYZE, BUFFERS)`.

### 11.3 Index recommendations (evidence-gated)

Current migrations already cover all leading FKs and core status/time predicates. Do not create speculative indexes in the redesign audit. Candidate patterns to validate later:

- partial current-queue indexes on `WorkflowItem` for a proven small status subset;
- `(status, milestoneTimestamp, id)` for server queue cursors;
- `(clientName, registeredAt, id)` or, preferably after normalization, `(clientId, registeredAt, id)` for client order lists;
- `(outcome, resolvedAt, id)` and `(reviewerEmployeeId, resolvedAt, id)` on future quality attempts;
- `(agentId, receivedAt, id)` and `(outcome, receivedAt, id)` on future ingest results;
- GIN only if JSONB containment queries are proven; structured columns are preferred for common filters.

### 11.4 Frontend and rendering

- Existing measured first-load JS after lazy chart fixes is approximately 119–148kB on interactive routes; preserve that budget and record per phase.
- `shift-dashboard-page.tsx` (~1,600 lines) and `live-workflow-page.tsx` (~2,600 lines) should be split by responsibility, but component extraction alone is not a performance fix unless data/render boundaries also change.
- Use CSS/content-visibility or virtualization only after row counts/traces justify it. Cursor paging is the primary server protection.
- Route-specific skeletons should match above-fold summaries; keep last good data during background refresh.
- Record API duration, payload bytes, query count/duration, render row count, hydration/JS size, LCP/INP for Command Center, Shift, Workflow, Orders, Performance.

## Testing and QA strategy

### Unit and contract tests

- Metric formulas at the correct grain: event, attempt, distinct file, category, main order, employee.
- Snapshot versus window versus cohort; reject attempts to combine incompatible populations.
- Half-open interval boundaries, Asia/Dhaka/site timezone, daylight/host-timezone independence, and overnight shifts.
- Null versus zero, missing targets, inferred durations, empty populations, and sample-size labels/suppression.
- Mean/median/P75/P90 and deterministic rounding.
- QC1/arranged/QC2-complete/Ready stage ordering and eligibility.
- Navigation route uniqueness, grouped order, alias/nested active matching, permission visibility, and no placeholder routes.
- Capability policy for every command and data/path redaction rule.
- Cursor encoding/order stability with equal timestamps and inserted rows.

### API/integration tests

- Admin-only and shared API authorization for both roles, direct URL access, missing/expired/role-changed session, cross-origin unsafe requests, and agent-key failures.
- Versioned response metadata, normalized filters, population warnings, data-through timestamps, and backward-compatible adapters.
- Drill-down filters reconcile exactly to the aggregate numerator/denominator.
- Exports use the same filters/population, escape CSV formulas, enforce field permissions, and write export audit.
- Sensitive commands validate state, reason, confirmation token where used, audit atomically, and publish scoped realtime only after commit.
- Reconciliation run creation/result and failure behavior.
- SSE scoped invalidation, burst coalescing, reconnect/visibility refresh, and stale-response cancellation.
- Query-count/payload regression assertions around summary endpoints.
- Migration/backfill tests on production-like snapshots for every additive schema phase.

### UI/browser tests

- Signed-in Admin and Shift Incharge route smoke; role redirects and legacy aliases.
- Desktop grouped sidebar, compact/tablet layout, mobile drawer, keyboard navigation, focus trap/restoration, Escape, current-page announcement.
- URL filter Apply/Reset/back-forward/deep link; long client/order/employee/file labels and overflow.
- Loading skeleton, empty population, partial-section error, retained stale data, disconnected live state, retry.
- KPI definition/sample/warning, chart empty state and accessible data table, tooltip keyboard access where applicable.
- Table search/sort/filter/cursor next/back, column visibility, row drawer, bulk selection permission, export-current-filter.
- Tabs and drawers preserve filters and deep links; workflow item previous/next keyboard behavior.
- Confirmation/reason dialogs for sensitive/destructive actions; double-submit protection and server error recovery.
- Responsive checks at representative mobile/tablet/desktop widths; contrast, zoom 200%, reduced motion.

### Required workflow/data edge cases

| Edge case | Expected assertion |
|---|---|
| No submissions / zero active employees | Eligible counts show 0; rates/averages show `—`; no divide-by-zero. |
| Overnight shift | Events belong to the shift-start work date and `[start,end)` once only. |
| Files added later | Included as `newly_added`, denominator/image count reconciles, cohort entry is explicit. |
| Multiple corrections | Event count, distinct corrected files, repeat rate, depth, and latest current state remain distinct. |
| QC revert | Operational QC revert is not silently counted as a quality rejection. |
| Filename changed | `baseName` identity and delivery rename history remain traceable. |
| Wrong folder | Primary state preserved; issue occurrence/state not double-counted in a rate. |
| Agent offline | Current health degrades/offlines at thresholds; historical uptime remains unavailable until samples exist. |
| Route/path unavailable | Watch coverage/path error is distinct from agent heartbeat health. |
| Duplicate agent event | Idempotency ledger prevents a second transition/attempt/audit fact. |
| Missing target | Excluded from target denominator, shown in data quality, never assigned a guessed target. |
| Main order partially QC2 complete | Pipeline shows mixed categories; Ready remains disabled. |
| Ready reversal | No action is offered until model/policy exists; future tests require reason/event/audit. |
| Unassigned/unregistered activity | Preserved in trace and excluded or separately grouped in employee rankings. |
| Reconciliation corrects missed events | Current state updates; transition source is reconciliation and historical inference is marked. |
| Empty/zero-image category | Does not incorrectly satisfy Ready eligibility or corrupt weighted progress. |
| Concurrent QC2/Ready actions | Idempotent/serialized eligibility; no duplicate status events. |
| Target edited after order registration | Historical order report uses snapshot, not current target master. |

### Non-functional gates

- Browser LCP/INP and accessibility traces must be collected in production build, not inferred from dev mode.
- API timing and payload budgets are recorded per high-traffic route on the same dataset before/after.
- Agent event burst/load, web concurrency, database pool behavior, and remote/on-prem network profiles are tested separately.
- Backup/restore and migration rollback/forward-fix are rehearsed on staging data.
- No test leaves the web server, agent, watcher, or database maintenance process running.

## 12. Phased implementation roadmap

### Phase 0 — Admin foundation and contract safety

**Objective:** establish the grouped responsive shell, route manifest, permissions vocabulary, metric glossary, and documentation truth without changing workflow/business behavior.

**Scope:** Admin-only shell/navigation composition; legacy URL aliases; shared page shell/freshness/metric-definition primitives; reconcile contradictory docs; route/navigation/permission tests. No database migration and no Shift Incharge UI change.

**Repository:** `navigation.ts`, dashboard shell/nav, new `components/admin/shell/*`, Admin route wrappers, `docs/ADMIN-METRICS.md`, workflow/README/status docs.

**API/DB/UI:** no API/DB contract change; existing pages remain destinations. Mobile drawer and grouped desktop navigation. Future/unimplemented pages remain hidden.

**Risks:** active-route regression, global client bundle growth, shared shell effects. **Tests:** route uniqueness, alias/active matching, role visibility, keyboard/mobile nav, build sizes. **Acceptance:** all current Admin use cases reachable; `/shift-incharge/*` unchanged; no placeholder nav; build/lint/tests pass. **Rollback:** revert shell/manifest; current flat nav remains viable.

### Phase 1 — Canonical current metrics and query boundaries

**Objective:** make current supported metrics explicit, tested, and faster before visual redesign.

**Scope:** versioned metric contracts; one request context for shift/timezone; pure metric functions; correct misleading labels; split read-time repairs into explicit maintenance commands/jobs; instrument query/API timing behind safe flags; summary/detail read services for Command Center and performance. No advanced quality/SLA/productive-time metrics.

**DB:** preferably none. Any index is a separate reviewed migration only after plans. **API:** additive v1 response metadata; preserve old shared contracts. **UI:** population/sample/help labels and last-updated only.

**Risks:** numeric changes reveal old inconsistencies. **Tests:** snapshot/window boundaries, overnight shift, null/zero, mutable-cycle caveats, sample rules, API contract snapshots. **Acceptance:** every displayed Admin metric maps to `ADMIN-METRICS.md`; Command Center shift lookup is not repeated; GETs are free of repair writes; old SI responses unchanged. **Rollback:** keep old services behind adapters/feature flag.

#### Phase 1A implementation status — 2026-07-13

Implemented the backward-compatible analytics foundation for Admin Overview and the shared Performance Report:

- `AnalyticsRequestContext` resolves the authenticated user, shift list, current shift, normalized filters, half-open work window, and timezone metadata once.
- `AnalyticsRepository` owns Prisma for the migrated Overview/Performance paths; existing service modules compose business logic and preserve legacy DTO fields.
- Canonical contract v1.0.0 and pure statistics cover supported snapshot/window metrics, average/median/P75/P90, target achievement, earned standard minutes, and elapsed efficiency. Unsupported quality/SLA/productive-time/capacity/health-history metrics remain unavailable.
- Both APIs expose additive contract/freshness/window metadata. Performance keeps its existing detailed default and adds `view=summary` with no embedded employee file rows.
- Overview reuses the performance dataset rather than resolving shifts repeatedly and querying workflow items twice.
- Time-tracking GET reads no longer persist QC-duration repairs; missing values are derived in memory from stored timestamps.

Measured on the configured database with authentication excluded: Overview dropped from 22 to 15 analytics queries (9,292 → 9,679 bytes after additive metadata); detailed Performance dropped from 11 to 8 queries (27,411 → 28,154 bytes after additive metadata/canonical metrics); the new summary response is 8,080 bytes. Comparable single-run times were 372.13 ms → 358.12 ms for Overview and 15.42 ms → 12.61 ms for detailed Performance. These are actual local measurements, but the small dataset and connection/cache variance are not a production latency benchmark.

Deferred to Phase 1B: migrate remaining legacy analytics modules behind repositories; move Shift Dashboard live OT marker refresh out of GET without changing Shift Incharge monitoring; add employee/file detail paging; address other read-time repair/job boundaries; add production-like query/payload tracing.

#### Phase 1B Command Center implementation status — 2026-07-13

Admin Overview now serves as the operational Command Center without changing the Phase 1A repository or canonical metric definitions. The page uses one summary request and reusable widgets for executive snapshot, workflow distribution, production performance, prioritized attention, workforce state, and delivery status. Every action targets an existing Admin route; Workflow accepts a validated initial `status` query for evidence-oriented drill-down.

Only supported signals are shown. No deadline, SLA, attendance, unassigned-work, first-pass, productive-time, trend, or agent-uptime alert is fabricated. Ready-to-Upload portfolio count remains unavailable in the Overview summary and links to Orders. Client/priority/order/category dashboard scoping is deferred because Phase 1A only canonicalized work date and shift, and Phase 1B explicitly forbids changing repositories/contracts.

Recommended next scope: a reviewed portfolio-filter extension to request context/repositories; durable issue aging and assignment facts; Ready-to-Upload summary count; lazy detail endpoints; browser rendering automation and production viewport/performance traces. These should precede broader governance/schema work.

Phase 1B production-build observation: the page still performs one Overview request and the analytics query count remains 15. The additive Command Center DTO measured 10,760 bytes on the configured dataset. `/admin/overview` changed from 7.19 kB / 149 kB first-load JS after Phase 1A to 9.69 kB / 151 kB; shared first-load JS measured 102 kB. The removed leaderboard/donut compositions offset part of the new reusable widget code. Browser runtime inspection was unavailable in the implementation session, so signed-in laptop/mobile layout remains a browser-automation acceptance gap.

### Phase 2 — Append-only facts, command audit, and issue lifecycle

**Implementation status (2026-07-13): complete locally; production migration not applied.** Migration `20260713120000_phase_2_append_only_facts` adds immutable transition/attempt facts, durable issue lifecycle, reconciliation run/item history, coverage checkpoints, and strict audit fields/guards. Verified workflow writes now dual-write without changing transition patches. Sensitive command paths use transaction-aware audit writes where the primary operation is database-only; filesystem commands group database evidence where possible and surface audit failures.

The dry-run-first backfill marks reconstructed facts inferred/legacy and is resumable. On the configured local dataset it predicted and inserted 2,478 transition milestones, 865 proven/inferred attempt outcomes, and 70 legacy issues; a second apply inserted zero. These counts are environment-specific and are not production estimates.

No quality rate or new Admin analytics was exposed. Unsupported QC2 rejection, first-pass, escape, and defect facts remain unavailable. Realtime publishes only after successful commits; a durable outbox remains a later governance option if delivery guarantees require it.

**Objective:** create trustworthy history for attempts, quality, governance, and latency while preserving the state engine.

**Scope:** transition/quality attempt design, issue lifecycle, audited command wrapper/outbox, correlation IDs, initial write-path dual recording; historical backfill explicitly marked inferred.

**DB/API:** additive migrations and backfill script; no destructive rewrite. **UI:** data-completeness banners only. **Risks:** high-volume writes, transaction latency, duplicate events. **Tests:** idempotency, attempt numbering, reconciliation source, audit atomicity, migration/backfill, load. **Acceptance:** new transitions have complete correlation/outcome/source; failures observable; current state results identical. **Rollback:** stop dual writes; additive tables remain unused.

### Phase 3 — Command Center and Operations

**Objective:** deliver summary-first Command Center, Shift Operations, server-paged Workflow/Orders, and complete drill chain.

**Prerequisites:** Phases 0–1; Phase 2 facts used where available but unsupported rates remain hidden. **DB:** evidence-based cursor indexes only. **API/UI:** new summaries/cursors/detail drawer; scoped realtime. **Risks:** live freshness and paging consistency. **Tests:** cursor stability, filters/deep links, burst refresh, stale-data behavior, Admin read-only workflow. **Acceptance:** above-fold summary meets agreed payload/latency budget and every attention row drills to evidence. **Rollback:** legacy components/routes remain behind feature flag.

### Phase 4 — Quality

**Objective:** implement issue lifecycle and trustworthy QC cohort analytics.

**Prerequisites:** sufficient complete `QualityReviewAttempt` data and agreed defect taxonomy. **DB:** defect/reference data if approved. **API/UI:** quality cohorts, attempts, resolution workflow, numerator/denominator drill. **Risks:** case-mix fairness and incomplete historical data. **Tests:** first attempt/repeat/escape cohorts, pending outcomes, sample suppression. **Acceptance:** all rates reconcile to file lists and show n/completeness. **Rollback:** hide analytics; retain event collection.

### Phase 5 — Delivery

**Objective:** separate delivery analytics from QC2 operations and add durable delivery status history.

**Scope:** pipeline summary, backlog/turnaround, QC2 action hardening, Ready status events; no reversal until policy exists. **DB:** `DeliveryStatusEvent`; possible uploaded/due fields later. **Tests:** partial category, idempotent arrange/complete, Ready eligibility, rename, failure/rollback. **Acceptance:** pipeline counts reconcile at file/category/main grains. **Rollback:** current QC2 page remains operational.

### Phase 6 — People, roster, and overtime

**Objective:** staff directory/performance separation, assignment history, safer roster import, auditable OT.

**DB:** assignment history/import/status events; optional identity link only after review. **Risks:** identity backfill and payroll sensitivity. **Tests:** overnight roster, reassignment attribution, OT boundaries/approval/export, permissions. **Acceptance:** no “idle/absent” overclaim; every approval/import is audited. **Rollback:** old APIs/adapters remain.

### Phase 7 — Clients, target versions, time variance, and SLA

**Objective:** split client master/analytics, version targets, then introduce SLA only from contractual facts.

**DB:** target versions/order snapshots; SLA policy/due snapshot after data ownership. **Risks:** historical target interpretation and contract rule complexity. **Tests:** effective dating, order snapshot immutability, timezone/due rules, client normalization. **Acceptance:** historical reports never change after target master edit; SLA cards hidden when no policy. **Rollback:** existing saved order target fields remain source.

### Phase 8 — Platform, governance, and reports

**Objective:** agent/watch/event health, audit browser, data quality, governed exports.

**DB:** health/ingest/reconciliation/export history with retention. **Risks:** telemetry volume and sensitive paths. **Tests:** retention, cursor pagination, redaction, agent outage/DLQ, export audit. **Acceptance:** current vs historical health clearly separated; audit coverage dashboard exposes gaps. **Rollback:** current agent badge and CLI remain.

### Phase 9 — Capacity and advanced analytics

**Objective:** forecasts and staffing scenarios from governed demand/capacity inputs.

**Prerequisites:** due dates, target snapshots, employee availability/skills, stable baselines. **DB/API/UI:** scenario inputs/results, no operational mutation. **Risks:** false precision. **Tests:** zero demand/capacity, overnight, missing skills, confidence ranges. **Acceptance:** assumptions visible and scenarios reproducible. **Rollback:** hide page; no workflow dependency.

### Phase 10 — Hardening and rollout

**Objective:** browser automation, accessibility, security, performance, backup/restore, operational rollout.

**Scope:** Playwright or approved browser runner, API/integration contract suite, WCAG audit, permission matrix, load/soak, LCP/INP budgets, backup/restore, secrets/session review, staged feature flags, documentation/training.

**Acceptance:** signed-in desktop/mobile smoke; no critical/high unresolved security findings; production-like load budgets pass; rollback playbook rehearsed. **Rollback:** feature flags/legacy redirects and additive-schema compatibility.

## 13. Copy-ready Phase 0 implementation prompt

```text
Implement Phase 0 of docs/ADMIN-SUPERADMIN-ARCHITECTURE-AUDIT.md for Production Tracker.

Objective
Create the Admin foundation and contract-safety layer only. Do not redesign page contents, change workflow rules, create migrations, install dependencies, change roles, or alter any /shift-incharge page behavior.

Required work
1. Read AGENTS.md, README.md, docs/WORKFLOW.md, docs/ARCHITECTURE.md, docs/IMPLEMENTATION-STATUS.md, docs/ADMIN-METRICS.md, docs/NAVIGATION-PERFORMANCE-PLAN.md, and the audit blueprint.
2. Replace the flat Admin navigation definition with one typed Admin route manifest containing group, label, href, icon, current permission key, aliases, active-match rule, and visibility. Keep the Shift Incharge manifest/behavior unchanged.
3. Build an Admin-only responsive navigation composition: grouped desktop sidebar/rail and accessible mobile drawer. Keep DashboardShell server-rendered and keep the client island small. Do not fetch counts or page data globally.
4. Add/reuse AdminPageShell, AdminDataFreshness, and AdminMetricDefinition primitives. Do not mechanically rewrite every page; prove them on /admin/overview and one simple Admin page while preserving content and APIs.
5. Keep every current Admin destination reachable. Keep /admin → /admin/overview and /admin/shifts → /admin/performance. Do not expose future routes or placeholders.
6. Reconcile documentation conflicts: durable SQLite watch-agent queue exists; final_qc arrangement and final_qc_completed completion are separate in current code; current Admin route list must match navigation.
7. Add tests for route uniqueness, role visibility, nested active matching, aliases, no placeholder visibility, and permission metadata. Add keyboard/focus tests if the existing test stack can support them without a dependency; otherwise document the browser-test gap.

Guardrails
- No Prisma schema/migration/data changes.
- No dependency installation.
- No Shift Incharge page or workflow behavior changes.
- No new role.
- No chart/metric formula change.
- Preserve server shell + lazy roster behavior and avoid increasing shared bundle materially.
- Use server-side permission metadata as architecture vocabulary only; do not claim action-level enforcement is complete.

Verification
Run relevant unit tests, pnpm lint, pnpm build, and report route first-load/shared chunk changes. Inspect mobile/desktop navigation with an available browser; if unavailable, state that limitation. Update docs/IMPLEMENTATION-STATUS.md and docs/ARCHITECTURE.md.

Acceptance
All existing Admin routes/use cases remain reachable, current role redirects still work, nested routes activate the correct nav item, the nav is keyboard/mobile accessible, no future page appears, shared shell remains lightweight, and no business/API/database behavior changes.
```

## 14. Copy-ready Phase 1 implementation prompt

```text
Implement Phase 1 (Canonical current metrics and query boundaries) from docs/ADMIN-SUPERADMIN-ARCHITECTURE-AUDIT.md.

Objective
Make only currently supportable Admin metrics explicit, tested, and more efficient before redesigning analytics UI. Preserve Shift Incharge API/UI behavior and do not publish unsupported quality, SLA, productive-time, agent-uptime, or capacity metrics.

Required work
1. Audit docs/ADMIN-METRICS.md against admin-analytics.ts, performance-report.ts, issues-analytics.ts, client-analytics.ts, time-tracking*.ts, shift-dashboard.ts, and current API responses.
2. Introduce typed metric contract metadata: contract version, metric ID, snapshot/window/cohort type, population, timestamp, exclusions, null/zero behavior, sample size, and source warning.
3. Resolve shift/timezone context once per request. Remove repeated getShifts/getCurrentShift calls in Admin overview/performance paths without changing resolved windows.
4. Extract pure tested metric functions. Correct misleading labels: FileFlag is not automatically an open issue; current timing is elapsed, not productive; current starts/submissions are latest-cycle fields; client issueRatePer100 is not a quality-defect rate.
5. Make GET/read handlers side-effect free in the affected reporting paths. Move QC-duration backfill, roster-config creation, status repair, and live OT marker refresh to explicit maintenance/command/job boundaries while preserving resulting data behavior.
6. Add summary/detail query boundaries for Command Center and performance. Do not embed per-employee file arrays in the initial summary; provide an additive detail endpoint/adapter. Preserve existing shared endpoint contracts for Shift Incharge.
7. Add opt-in API/query timing instrumentation that does not log secrets, SQL parameters, or sensitive paths in production by default.
8. Update docs/ADMIN-METRICS.md as the current canonical dictionary and link gaps to the blueprint. Do not create a migration unless a separately reviewed query plan proves an index is needed; default scope is no migration.

Tests
- Half-open window and overnight shifts.
- Snapshot vs window separation.
- Latest-cycle correction/revert cases.
- Null vs zero and missing targets.
- Sample-size metadata.
- Current QC1/QC2/Ready stage separation.
- API authorization and backward-compatible shared response adapters.
- Query-count regression tests where practical.

Verification
Run targeted tests, full pnpm test when the configured DB is available, pnpm lint, pnpm build, and the read-only pnpm db:audit. Measure /api/admin/overview and /api/performance/report query count, duration, and payload before/after on the same dataset.

Acceptance
Every Admin metric displayed has a canonical contract; unsupported metrics are absent; affected GETs perform no repairs/writes; shift logic is calculated once per request; Command Center/performance initial payloads are smaller or no worse; Shift Incharge behavior remains unchanged; tests and documentation pass.
```

## Phase 3 implementation record

Phase 3 is implemented for the four approved Admin destinations only: Shift Dashboard, Workflow, Orders, and Issues. The implementation reuses Phase 1A summaries and Phase 2 facts, introduces bounded operations repositories and Admin-only APIs, moves filter state into URLs, and loads detailed histories on demand. Existing Admin destinations remain reachable and no future navigation item was exposed.

Contract safety decisions:

- Shift Incharge pages and shared endpoints were not modified.
- Workflow and Orders use keyset pagination; Issue lifecycle rows use a bounded Prisma cursor.
- Current-state lists do not claim historical completeness. The workflow trace exposes inferred-history and truncation metadata.
- Resolve and ignore require a reason and go through the transactionally audited Phase 2 command.
- No new metric, Prisma schema field, migration, dependency, role, or API replacement was introduced.
- Browser automation remains an environment-dependent verification step; unit, lint, build, and database audit are the required repository gates.

## 15. Recommended Codex configuration by phase

“Full access” is not recommended for database/security/destructive phases; explicit approvals create a safer review boundary.

| Phase | Reasoning | Model | Approval mode | Analysis | Multi-file | DB migration | Dependency | Tests | Long reasoning |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| 0 Foundation/shell | High | GPT-5.4 | Approve for me | Yes | Yes | No | No | Yes | Yes |
| 1 Metrics/query boundaries | Extra High | GPT-5.5 | Approve for me; ask if an index/migration becomes necessary | Yes | Yes | Normally no | No | Yes | Yes |
| 2 Append-only facts/audit | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Yes | No expected | Yes/load | Yes |
| 3 Command/Operations | High | GPT-5.5 | Approve for me; ask for schema changes | Yes | Yes | Possible evidence-based | Possible virtualization only if proven | Yes/browser | Yes |
| 4 Quality | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Likely | No expected | Yes | Yes |
| 5 Delivery | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Yes | No | Yes/integration | Yes |
| 6 People/roster/OT | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Likely | No | Yes | Yes |
| 7 Clients/targets/SLA | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Yes | No | Yes | Yes |
| 8 Platform/governance/reports | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Yes/high-volume | Maybe monitoring/export tooling after review | Yes/load/security | Yes |
| 9 Capacity | Extra High | GPT-5.5 | Ask for approval | Yes | Yes | Likely | Maybe chart/math only after proof | Yes/scenario | Yes |
| 10 Hardening | High | GPT-5.4 | Ask for dependency/infra approval | Yes | Yes | Possible fixes | Likely browser tooling | Full/soak | Yes |

GPT-5.4 Mini is suitable only for bounded mechanical subtasks after an approved design—for example generating repetitive contract tests, updating route documentation, or applying a proven component rename. It should not own metric semantics, schema design, permission design, workflow transitions, SLA logic, or migration review.

## 16. Final acceptance principles

1. Repository behavior is the source of truth; contradictory docs are fixed before feature work.
2. No metric ships without entity grain, population, time basis, numerator/denominator, exclusions, sample handling, and drill path.
3. Snapshot, window, and cohort metrics never share an unlabeled series or total.
4. Current-state mutable fields do not masquerade as attempt history.
5. Read endpoints do not mutate or repair.
6. Sensitive commands are capability-checked, reasoned where required, transactional, and auditable.
7. Summary pages do not load unbounded file/event histories.
8. Realtime refresh is scoped and cannot become a query-amplification mechanism.
9. Shift Incharge production behavior remains stable through Admin restructuring.
10. Future navigation is revealed only when its data, permissions, states, tests, and destination are production-ready.
