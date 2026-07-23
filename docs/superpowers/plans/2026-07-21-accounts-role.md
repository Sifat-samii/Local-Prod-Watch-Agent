# Accounts Role Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an `accounts` login role for Abu Sayem (2057) with Shift Incharge pages minus SI Orders/QC2, plus view-only Admin Orders.

**Architecture:** Dedicated `accounts` session role. Reuse SI shell and pages; middleware allowlists SI paths (excluding orders/qc2) plus `/admin/orders`. API role lists add `accounts` for SI-equivalent page APIs; keep Orders mutations and QC2 SI/admin-only; allow Accounts on Admin Orders GET APIs only.

**Tech Stack:** Next.js 15, Prisma, Vitest, existing auth/middleware/nav helpers.

**Spec:** `docs/superpowers/specs/2026-07-21-accounts-role-design.md`

## Global Constraints

- Do not make Accounts assignable as designer/QC.
- Do not grant Accounts write access on Admin Orders.
- Do not grant Accounts SI Orders or QC2 pages/APIs.
- Prefer surgical edits; no `/accounts/*` route tree.
- Skip git commits unless the user explicitly asks.

---

### Task 1: Role type + login mapping + assignment exclusion

**Files:**
- Modify: `apps/web/src/lib/session-types.ts`
- Modify: `apps/web/src/lib/auth.ts` (`isUserRole`)
- Modify: `apps/web/src/lib/edge-session.ts` (role allowlist)
- Modify: `apps/web/src/lib/employee-directory.ts` (`EmployeeLoginRole`, `getLoginRoleForDesignation`)
- Modify: `apps/web/src/lib/dashboard-routes.ts`
- Test: `apps/web/src/lib/__tests__/core.test.ts` (extend designation login tests)

**Interfaces:**
- Produces: `UserRole` includes `"accounts"`; `getLoginRoleForDesignation("Accounts") === "accounts"`; `homeForRole("accounts") === "/shift-incharge/shift-dashboard"`; `canAssignEmployeeAs` false for Accounts.

- [ ] **Step 1:** Add failing tests for Accounts login role, home route, and non-assignment.
- [ ] **Step 2:** Run tests — expect fail.
- [ ] **Step 3:** Implement role type, auth/edge validation, designation mapping, home route.
- [ ] **Step 4:** Run tests — expect pass.

---

### Task 2: Navigation + middleware path policy

**Files:**
- Modify: `apps/web/src/lib/navigation.ts` (`ACCOUNTS_LINKS`, `getAccountsNavLinks`, `getNavLinks`)
- Modify: `apps/web/src/lib/middleware-policy.ts` (path authorization for `accounts`)
- Modify: `apps/web/src/components/dashboard-shell.tsx` (Accounts → SI chrome + accounts nav)
- Test: `apps/web/src/lib/__tests__/navigation.test.ts`
- Test: `apps/web/src/lib/__tests__/middleware.test.ts`

**Interfaces:**
- Produces: Accounts nav = Dashboard, Workflow, Orders→`/admin/orders`, Clients, Time, Performance.
- Middleware allows those SI paths + `/admin/orders`; blocks `/shift-incharge/orders`, `/shift-incharge/qc2`, other `/admin/*`.

- [ ] **Step 1:** Add failing nav + middleware tests.
- [ ] **Step 2:** Run tests — expect fail.
- [ ] **Step 3:** Implement nav list + middleware allowlist + shell wiring.
- [ ] **Step 4:** Run tests — expect pass.

---

### Task 3: API role allowlists

**Files:**
- Create helper (optional): `apps/web/src/lib/role-access.ts` with shared role arrays if it reduces duplication; otherwise inline `"accounts"` into existing `requireSession([...])` calls.
- Modify: all SI page APIs used by Dashboard/Workflow/Clients/Time/Performance to include `accounts`.
- Leave QC2 and Orders mutation routes without `accounts`.
- Modify: `apps/web/src/app/api/admin/operations/orders/route.ts` and detail route to allow `accounts` on GET.
- Test: extend middleware/core tests and/or a focused `role-access` unit test listing denied vs allowed patterns.

**Denied (keep SI/admin only):**
- QC2 routes under `/api/orders/[id]/qc2/*`, `/api/main-orders/[id]/qc2`, `/api/qc2/*`
- Orders create/assign mutations (`POST /api/orders`, assignment routes, etc.)

**Allowed with accounts:** SI-equivalent GETs/mutations for allowed pages; `GET` admin operations orders list + detail.

- [ ] **Step 1:** Add failing unit tests for role helper / access matrix if introduced.
- [ ] **Step 2:** Update `requireSession` call sites per matrix.
- [ ] **Step 3:** Run targeted tests + typecheck.

---

### Task 4: Seed employee 2057 Abu Sayem

**Files:**
- Modify: `apps/web/prisma/data/production-department-employees.csv`
- Modify: `apps/web/src/lib/employee-directory.ts` (`EMPLOYEE_SEED_DATA` fallback entry)
- Test: assert seed data / `findSeedEmployeeById("2057")` + login role

- [ ] **Step 1:** Add failing test for employee 2057.
- [ ] **Step 2:** Add CSV + fallback seed rows.
- [ ] **Step 3:** Run tests — expect pass.

---

### Task 5: Docs + verification

**Files:**
- Modify: `AGENTS.md` routes table (add accounts)
- Modify: `README.md` if it lists roles/routes

- [ ] **Step 1:** Update docs briefly.
- [ ] **Step 2:** Run `pnpm test`, lint/typecheck/build equivalents for `apps/web`.
- [ ] **Step 3:** Report results; no commit unless requested.
