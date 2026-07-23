# Accounts Role Design

Date: 2026-07-21  
Status: Approved for planning

## Goal

Add an Accounts-department login user who can operate most Shift Incharge surfaces (full write), plus view-only Admin Orders, without Orders-registration or QC2 access, and without being assignable on production orders.

## User

| Field | Value |
|--------|--------|
| Employee ID | `2057` |
| Name | Abu Sayem |
| Designation | Accounts |
| Login username | `Abu Sayem_2057` |
| Password | seeded default `password` (same as other employees) |

## Role model

- Introduce a new session role: `accounts`.
- Map designation `Accounts` (normalized) → login role `accounts` via `getLoginRoleForDesignation`.
- Do **not** treat Accounts as special-access for designer/QC assignment (`canAssignEmployeeAs` stays false for this designation).
- Default home after login / role mismatch: `/shift-incharge/shift-dashboard`.

Chosen approach: dedicated `accounts` role (not reusing `shift_incharge` with UI-only hiding), so middleware and API checks remain explicit.

## Pages and navigation

Accounts uses the Shift Incharge dashboard shell with this nav:

| Nav label | Path | Access |
|-----------|------|--------|
| Dashboard | `/shift-incharge/shift-dashboard` | Full write (same as Shift Incharge) |
| Workflow | `/shift-incharge/production` | Full write |
| Orders | `/admin/orders` | View-only (Admin Orders workspace) |
| Clients | `/shift-incharge/clients` | Full write |
| Time | `/shift-incharge/time-tracking` | Full write |
| Performance | `/shift-incharge/performance` | Full write |

### Explicitly blocked

- `/shift-incharge/orders` (Shift Incharge Orders / registration)
- `/shift-incharge/qc2`
- `/admin/qc2` and all other `/admin/*` pages except `/admin/orders`

### Middleware

- Allow `accounts` on the Shift Incharge paths listed above.
- Allow `accounts` on `/admin/orders` only (not the rest of `/admin`).
- On blocked paths, redirect to Accounts home (`/shift-incharge/shift-dashboard`).

## Auth and API policy

### Session / types

- Extend `UserRole` and edge-session validation to accept `accounts`.
- Update login, home-for-role, navigation accessors, and dashboard shell role branching as needed.

### Shift Incharge–equivalent APIs (allowed pages)

For Dashboard, Workflow, Clients, Time, and Performance: allow `accounts` on the same APIs Shift Incharge uses for those pages, including mutations. Read APIs those pages need (including order/workflow GETs used by Live Workflow) remain allowed.

### Denied even if called directly

- Shift Incharge Orders **mutation** surfaces used for registration and team assignment (create/update/delete/assign). Do not block unrelated GETs required by Workflow or other allowed pages.
- All QC2 arrange/rename/complete/list routes.

### Shell on Admin Orders

Accounts keeps the Shift Incharge nav chrome for all allowed pages. `/admin/orders` reuses the existing Admin Orders page component as-is (it may render its own inner admin page shell). No separate Accounts layout in this phase.

### Admin Orders (view-only)

Admin Orders UI is the existing `OperationsWorkspace` in `orders` mode (list + on-demand detail). It is already read-oriented.

Enforce view-only by allowing `accounts` only on:

- `GET /api/admin/operations/orders`
- `GET /api/admin/operations/orders/[id]`

Do not allow `accounts` on other admin APIs or any mutating admin routes.

## Data / seed

- Add employee `2057` / Abu Sayem / Accounts to the employee seed source of truth (CSV and/or `EMPLOYEE_SEED_DATA` fallback so seed remains consistent).
- Seed must create the corresponding `User` row with role `accounts` via existing designation→role login user creation.

## Testing

- Designation `Accounts` maps to login role `accounts`.
- Nav for `accounts` matches the table above (no SI Orders, no QC2; Orders points to `/admin/orders`).
- Middleware: allowed paths pass; SI Orders, QC2, and non-orders admin paths redirect home.
- Assignment eligibility: Accounts is not assignable as designer/QC.
- Seed includes employee `2057` and a login user for that designation role.

## Out of scope

- Separate `/accounts/*` route tree.
- New Accounts-only pages or reports.
- Changing Admin or Shift Incharge capabilities for existing roles.
- Making Accounts assignable on the floor.
- Write access on Admin Orders.
`)