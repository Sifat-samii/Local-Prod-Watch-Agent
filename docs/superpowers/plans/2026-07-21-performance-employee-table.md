# Performance Employee Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the current Performance pages with a single comprehensive employee table (admin + shift incharge) showing assignments, completions, working time, gap, and net time, with date-range, shift, and name/ID search filters.

**Architecture:** Add a focused pure aggregation module (`employee-performance-table.ts`) that builds one row per active employee from workflow durations, assignment rows, and client targets. Serve it from the existing `GET /api/performance/report` shape (simplified payload). Replace `PerformanceReportPage` with a table-first UI. Delete `/shift-incharge/hourly` and add `/shift-incharge/performance`.

**Tech Stack:** Next.js 15 App Router, Prisma/PostgreSQL, Vitest, existing `admin-filters` / `ShiftWindow` / `resolveOrderTargetTimes` helpers.

## Global Constraints

- Working time source: sum of `WorkflowItem.editDurationSeconds` (designer production done) + `WorkflowItem.qcDurationSeconds` (QC done) for completions in the selected window.
- Files completed: designer = `needQcAt` in window; QC = `completedAt` in window and `isQcCompletedItem`; dual-role employees sum both.
- Total gap: sum of `(actualSeconds - targetSeconds)` for those same completions when a target exists (designer uses production target; QC uses QC target). Files without a target contribute `0` to gap.
- Net column: `workingTimeSeconds - totalGapSeconds` (exact arithmetic the product owner requested).
- Population: every **active** `Employee` row, including zeros when no activity in range.
- Orders assigned: distinct `orderId` from `OrderAssignedDesigner` / `OrderAssignedQc` matching the employee where `assignedAt` is in `[windowStart, windowEnd)`.
- Do not treat elapsed durations as Photoshop productive/idle time.
- Preserve admin route `/admin/performance`. Delete `/shift-incharge/hourly`; add `/shift-incharge/performance`; redirect legacy hourly → new performance.
- Asia/Dhaka analytics timezone metadata; reuse existing half-open `ShiftWindow`.
- TDD required: failing test before production code.
- Prefer small surgical diffs; do not refactor unrelated Photoshop/employee-portal WIP.

---

## File Structure

| File | Responsibility |
|------|----------------|
| `apps/web/src/lib/employee-performance-table.ts` | Types, pure row aggregation, search filter, DB-backed builder |
| `apps/web/src/lib/__tests__/employee-performance-table.test.ts` | Unit tests for aggregation + search |
| `apps/web/src/app/api/performance/report/route.ts` | Return new table payload (keep auth + filter parsing) |
| `apps/web/src/components/performance/performance-report-page.tsx` | Replace with table + filters UI |
| `apps/web/src/app/(dashboard)/admin/performance/page.tsx` | Thin wrapper (may stay) |
| `apps/web/src/app/(dashboard)/shift-incharge/performance/page.tsx` | New SI page |
| `apps/web/src/app/(dashboard)/shift-incharge/hourly/page.tsx` | Delete; add redirect page or next.config redirect |
| `apps/web/src/lib/navigation.ts` | SI Performance href → `/shift-incharge/performance` |
| `apps/web/src/lib/__tests__/middleware.test.ts` / nav tests if any | Update hourly → performance expectations |
| `docs/ADMIN-METRICS.md` | Document new table metric definitions (short addition) |

---

### Task 1: Pure aggregation helpers (TDD)

**Files:**
- Create: `apps/web/src/lib/employee-performance-table.ts`
- Test: `apps/web/src/lib/__tests__/employee-performance-table.test.ts`

**Interfaces:**
- Produces:
  - `EmployeePerformanceTableRow`
  - `aggregateEmployeePerformanceRows(input): EmployeePerformanceTableRow[]`
  - `filterEmployeePerformanceRows(rows, search): EmployeePerformanceTableRow[]`
  - `formatDurationSeconds(seconds: number): string` (optional UI helper; may live in component)

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, expect, it } from "vitest";
import {
  aggregateEmployeePerformanceRows,
  filterEmployeePerformanceRows,
  type EmployeePerformanceAggregateInput,
} from "@/lib/employee-performance-table";

const windowStart = new Date("2026-07-13T01:00:00.000Z");
const windowEnd = new Date("2026-07-13T09:00:00.000Z");

function baseInput(
  overrides: Partial<EmployeePerformanceAggregateInput> = {}
): EmployeePerformanceAggregateInput {
  return {
    windowStart,
    windowEnd,
    employees: [
      {
        employeeId: "2061",
        name: "Alice Designer",
        designation: "Senior Designer",
        isActive: true,
      },
      {
        employeeId: "3001",
        name: "Bob QC",
        designation: "QC",
        isActive: true,
      },
      {
        employeeId: "9999",
        name: "Inactive",
        designation: "Designer",
        isActive: false,
      },
    ],
    assignments: [
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_Designer_2061",
        assignedAt: new Date("2026-07-13T02:00:00.000Z"),
      },
      {
        orderId: "ord-2",
        role: "qc",
        assignmentLabel: "Bob_QC_3001_QC",
        assignedAt: new Date("2026-07-13T03:00:00.000Z"),
      },
    ],
    completions: [
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_Designer_2061",
        completedAt: new Date("2026-07-13T04:00:00.000Z"),
        durationSeconds: 600,
        targetMinutes: 8,
      },
      {
        orderId: "ord-2",
        role: "qc",
        assignmentLabel: "Bob_QC_3001_QC",
        completedAt: new Date("2026-07-13T05:00:00.000Z"),
        durationSeconds: 300,
        targetMinutes: 4,
      },
    ],
    ...overrides,
  };
}

describe("aggregateEmployeePerformanceRows", () => {
  it("lists every active employee with zeros when idle", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({ assignments: [], completions: [] })
    );
    expect(rows.map((r) => r.employeeId).sort()).toEqual(["2061", "3001"]);
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice).toMatchObject({
      name: "Alice Designer",
      designation: "Senior Designer",
      ordersAssigned: 0,
      filesCompleted: 0,
      workingTimeSeconds: 0,
      totalGapSeconds: 0,
      netWorkingSeconds: 0,
    });
  });

  it("sums designer and QC completions, working time, gap, and net", () => {
    const rows = aggregateEmployeePerformanceRows(baseInput());
    const alice = rows.find((r) => r.employeeId === "2061")!;
    // 600 actual - 8*60 target = 120 gap; net = 600 - 120 = 480
    expect(alice.ordersAssigned).toBe(1);
    expect(alice.filesCompleted).toBe(1);
    expect(alice.workingTimeSeconds).toBe(600);
    expect(alice.totalGapSeconds).toBe(120);
    expect(alice.netWorkingSeconds).toBe(480);

    const bob = rows.find((r) => r.employeeId === "3001")!;
    // 300 - 4*60 = 60 gap; net = 240
    expect(bob.ordersAssigned).toBe(1);
    expect(bob.filesCompleted).toBe(1);
    expect(bob.workingTimeSeconds).toBe(300);
    expect(bob.totalGapSeconds).toBe(60);
    expect(bob.netWorkingSeconds).toBe(240);
  });

  it("combines designer + QC metrics for dual-role employees", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        employees: [
          {
            employeeId: "2061",
            name: "Alice",
            designation: "Designer",
            isActive: true,
          },
        ],
        assignments: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_2061",
            assignedAt: new Date("2026-07-13T02:00:00.000Z"),
          },
          {
            orderId: "ord-2",
            role: "qc",
            assignmentLabel: "Alice_2061_QC",
            assignedAt: new Date("2026-07-13T02:30:00.000Z"),
          },
        ],
        completions: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_2061",
            completedAt: new Date("2026-07-13T04:00:00.000Z"),
            durationSeconds: 600,
            targetMinutes: 10,
          },
          {
            orderId: "ord-2",
            role: "qc",
            assignmentLabel: "Alice_2061_QC",
            completedAt: new Date("2026-07-13T05:00:00.000Z"),
            durationSeconds: 120,
            targetMinutes: 2,
          },
        ],
      })
    );
    const alice = rows[0]!;
    expect(alice.ordersAssigned).toBe(2);
    expect(alice.filesCompleted).toBe(2);
    expect(alice.workingTimeSeconds).toBe(720);
    // gaps: (600-600)=0 + (120-120)=0
    expect(alice.totalGapSeconds).toBe(0);
    expect(alice.netWorkingSeconds).toBe(720);
  });

  it("ignores completions and assignments outside the window", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        assignments: [
          {
            orderId: "ord-old",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            assignedAt: new Date("2026-07-12T02:00:00.000Z"),
          },
        ],
        completions: [
          {
            orderId: "ord-old",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            completedAt: new Date("2026-07-12T04:00:00.000Z"),
            durationSeconds: 999,
            targetMinutes: 1,
          },
        ],
      })
    );
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice.ordersAssigned).toBe(0);
    expect(alice.filesCompleted).toBe(0);
    expect(alice.workingTimeSeconds).toBe(0);
  });

  it("treats missing targets as zero gap contribution", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        completions: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            completedAt: new Date("2026-07-13T04:00:00.000Z"),
            durationSeconds: 600,
            targetMinutes: null,
          },
        ],
        assignments: [],
      })
    );
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice.workingTimeSeconds).toBe(600);
    expect(alice.totalGapSeconds).toBe(0);
    expect(alice.netWorkingSeconds).toBe(600);
  });
});

describe("filterEmployeePerformanceRows", () => {
  it("filters by name or employee id substring", () => {
    const rows = aggregateEmployeePerformanceRows(baseInput());
    expect(filterEmployeePerformanceRows(rows, "3001")).toHaveLength(1);
    expect(filterEmployeePerformanceRows(rows, "alice")).toHaveLength(1);
    expect(filterEmployeePerformanceRows(rows, "")).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @production-tracker/web test src/lib/__tests__/employee-performance-table.test.ts`

Expected: FAIL — module `@/lib/employee-performance-table` not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
// apps/web/src/lib/employee-performance-table.ts
import { employeeIdFromAssignmentLabel, normalizeEmployeeSearch } from "./employee-directory";
import { isWithinWindow, type ShiftWindow } from "./shift-window";

export type EmployeePerformanceTableRow = {
  employeeId: string;
  name: string;
  designation: string;
  ordersAssigned: number;
  filesCompleted: number;
  workingTimeSeconds: number;
  totalGapSeconds: number;
  netWorkingSeconds: number;
};

export type EmployeePerformanceAggregateInput = {
  windowStart: Date;
  windowEnd: Date;
  employees: Array<{
    employeeId: string;
    name: string;
    designation: string;
    isActive: boolean;
  }>;
  assignments: Array<{
    orderId: string;
    role: "designer" | "qc";
    assignmentLabel: string;
    assignedAt: Date;
  }>;
  completions: Array<{
    orderId: string;
    role: "designer" | "qc";
    assignmentLabel: string;
    completedAt: Date;
    durationSeconds: number | null;
    targetMinutes: number | null;
  }>;
};

type Acc = {
  employeeId: string;
  name: string;
  designation: string;
  assignedOrderIds: Set<string>;
  filesCompleted: number;
  workingTimeSeconds: number;
  totalGapSeconds: number;
};

function windowOf(start: Date, end: Date): Pick<ShiftWindow, "windowStart" | "windowEnd"> {
  return { windowStart: start, windowEnd: end };
}

export function aggregateEmployeePerformanceRows(
  input: EmployeePerformanceAggregateInput
): EmployeePerformanceTableRow[] {
  const win = windowOf(input.windowStart, input.windowEnd);
  const byId = new Map<string, Acc>();

  for (const emp of input.employees) {
    if (!emp.isActive) continue;
    byId.set(emp.employeeId, {
      employeeId: emp.employeeId,
      name: emp.name,
      designation: emp.designation,
      assignedOrderIds: new Set(),
      filesCompleted: 0,
      workingTimeSeconds: 0,
      totalGapSeconds: 0,
    });
  }

  for (const a of input.assignments) {
    if (!isWithinWindow(a.assignedAt, win as ShiftWindow)) continue;
    const id = employeeIdFromAssignmentLabel(a.assignmentLabel);
    if (!id) continue;
    const acc = byId.get(id);
    if (!acc) continue;
    acc.assignedOrderIds.add(a.orderId);
  }

  for (const c of input.completions) {
    if (!isWithinWindow(c.completedAt, win as ShiftWindow)) continue;
    const id = employeeIdFromAssignmentLabel(c.assignmentLabel);
    if (!id) continue;
    const acc = byId.get(id);
    if (!acc) continue;
    acc.filesCompleted += 1;
    const duration = c.durationSeconds != null && Number.isFinite(c.durationSeconds)
      ? Math.max(0, Math.floor(c.durationSeconds))
      : 0;
    acc.workingTimeSeconds += duration;
    if (c.targetMinutes != null && Number.isFinite(c.targetMinutes) && c.targetMinutes > 0) {
      const targetSeconds = Math.round(c.targetMinutes * 60);
      acc.totalGapSeconds += duration - targetSeconds;
    }
  }

  return [...byId.values()]
    .map((acc) => ({
      employeeId: acc.employeeId,
      name: acc.name,
      designation: acc.designation,
      ordersAssigned: acc.assignedOrderIds.size,
      filesCompleted: acc.filesCompleted,
      workingTimeSeconds: acc.workingTimeSeconds,
      totalGapSeconds: acc.totalGapSeconds,
      netWorkingSeconds: acc.workingTimeSeconds - acc.totalGapSeconds,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.employeeId.localeCompare(b.employeeId));
}

export function filterEmployeePerformanceRows(
  rows: EmployeePerformanceTableRow[],
  search: string
): EmployeePerformanceTableRow[] {
  const q = normalizeEmployeeSearch(search);
  if (!q) return rows;
  return rows.filter((row) =>
    [row.name, row.employeeId, row.designation].some((v) =>
      normalizeEmployeeSearch(v).includes(q)
    )
  );
}
```

Note: `isWithinWindow` expects a full `ShiftWindow`; if the type requires `shift`/`workDate`, cast carefully or pass a minimal compatible object — match the real `isWithinWindow` signature in `shift-window.ts` when implementing.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @production-tracker/web test src/lib/__tests__/employee-performance-table.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/employee-performance-table.ts apps/web/src/lib/__tests__/employee-performance-table.test.ts docs/superpowers/plans/2026-07-21-performance-employee-table.md
git commit -m "feat(performance): add employee performance table aggregation"
```

---

### Task 2: Database-backed builder

**Files:**
- Modify: `apps/web/src/lib/employee-performance-table.ts`
- Test: extend `apps/web/src/lib/__tests__/employee-performance-table.test.ts` with a mocked-prisma or fixture mapping test for `buildCompletionsFromWorkflowItems` / `mapAssignments`

**Interfaces:**
- Consumes: `ShiftWindow`, `resolveOrderTargetTimes`, `isQcCompletedItem`, `employeeIdFromAssignmentLabel`
- Produces: `async function buildEmployeePerformanceTable(options: { window: ShiftWindow; search?: string }): Promise<{ rows: EmployeePerformanceTableRow[]; meta: ... }>`

- [ ] **Step 1: Write failing tests for workflow → completion mapping**

```typescript
import { mapWorkflowItemsToCompletions } from "@/lib/employee-performance-table";

it("maps designer needQcAt to completion with edit duration and production target", () => {
  const completions = mapWorkflowItemsToCompletions(
    [
      {
        designerName: "Alice_2061",
        qcName: null,
        needQcAt: new Date("2026-07-13T04:00:00.000Z"),
        completedAt: null,
        editDurationSeconds: 600,
        qcDurationSeconds: null,
        status: "need_qc",
        hasFinalQc: false,
        targetEditMinutes: null,
        order: {
          id: "ord-1",
          avgEditMinutes: null,
          productionMinutesPerImage: 10,
          qcMinutesPerImage: 5,
        },
      },
    ],
    { windowStart, windowEnd }
  );
  expect(completions).toEqual([
    {
      orderId: "ord-1",
      role: "designer",
      assignmentLabel: "Alice_2061",
      completedAt: new Date("2026-07-13T04:00:00.000Z"),
      durationSeconds: 600,
      targetMinutes: 10,
    },
  ]);
});

it("maps QC completedAt with qc duration and qc target", () => {
  const completions = mapWorkflowItemsToCompletions(
    [
      {
        designerName: null,
        qcName: "Bob_3001_QC",
        needQcAt: null,
        completedAt: new Date("2026-07-13T05:00:00.000Z"),
        editDurationSeconds: null,
        qcDurationSeconds: 300,
        status: "completed",
        hasFinalQc: false,
        targetEditMinutes: null,
        order: {
          id: "ord-2",
          avgEditMinutes: null,
          productionMinutesPerImage: 10,
          qcMinutesPerImage: 4,
        },
      },
    ],
    { windowStart, windowEnd }
  );
  expect(completions[0]).toMatchObject({
    role: "qc",
    durationSeconds: 300,
    targetMinutes: 4,
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL (export missing)**

- [ ] **Step 3: Implement `mapWorkflowItemsToCompletions` + `buildEmployeePerformanceTable`**

`buildEmployeePerformanceTable` loads:
1. `prisma.employee.findMany({ where: { isActive: true } })`
2. `OrderAssignedDesigner` / `OrderAssignedQc` with `assignedAt` in window (or load broader and filter in pure layer)
3. Workflow items touching window (reuse `workflowItemTouchesWindowWhere` from `performance-report.ts`) with order target fields
4. Map → aggregate → optional search filter

Return:

```typescript
{
  rows: EmployeePerformanceTableRow[];
  shifts: ShiftInfo[];
  currentShift: ShiftInfo | null;
  meta: {
    generatedAt: string;
    workDate: string;
    shiftId: string;
    fromDate?: string;
    toDate?: string;
    windowStart: string;
    windowEnd: string;
    search: string | null;
    warnings: string[];
  };
}
```

- [ ] **Step 4: Tests PASS**

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/employee-performance-table.ts apps/web/src/lib/__tests__/employee-performance-table.test.ts
git commit -m "feat(performance): load employee performance table from prisma"
```

---

### Task 3: API route returns new table payload

**Files:**
- Modify: `apps/web/src/app/api/performance/report/route.ts`
- Test: add focused test in `apps/web/src/lib/__tests__/employee-performance-table.test.ts` OR a small route unit if the project already patterns route tests; otherwise assert builder integration and keep route thin.

**Interfaces:**
- Consumes: `buildEmployeePerformanceTable`, `resolveAnalyticsRequestContext`
- Query: existing `workDate`/`fromDate`/`toDate`/`shiftId` plus new `search`

- [ ] **Step 1: Write failing assertion for response contract**

Document expected JSON:

```json
{
  "rows": [
    {
      "employeeId": "2061",
      "name": "Alice Designer",
      "designation": "Senior Designer",
      "ordersAssigned": 1,
      "filesCompleted": 1,
      "workingTimeSeconds": 600,
      "totalGapSeconds": 120,
      "netWorkingSeconds": 480
    }
  ],
  "shifts": [],
  "currentShift": null,
  "meta": { "generatedAt": "...", "search": null }
}
```

Update any tests that parse the old `report.employees` / `shiftSummary` shape (`performance-contract.test.ts`, assistant `get-performance.ts`) to either:
- keep calling `buildPerformanceReport` for assistant tools, OR
- point assistant at the new builder with a reduced schema.

**Decision locked:** Keep `buildPerformanceReport` for assistant/overview consumers. Change only the Performance **page** API usage:

- Prefer new route `GET /api/performance/employees` so we do not break assistant/overview.
- Create: `apps/web/src/app/api/performance/employees/route.ts`

- [ ] **Step 2: Run test / typecheck expecting missing route**

- [ ] **Step 3: Implement route**

```typescript
export async function GET(req: NextRequest) {
  const session = await requireSession(["shift_incharge", "admin"]);
  if (session instanceof NextResponse) return session;
  const context = await resolveAnalyticsRequestContext(req, session);
  if (context instanceof NextResponse) return context;
  const search = req.nextUrl.searchParams.get("search") ?? "";
  const result = await buildEmployeePerformanceTable({
    window: context.window,
    search,
    shifts: context.shifts,
    currentShift: context.currentShift,
    filters: context.filters,
  });
  return NextResponse.json(result);
}
```

- [ ] **Step 4: Manual/automated smoke — 200 JSON with `rows`**

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/performance/employees/route.ts
git commit -m "feat(performance): add employees performance table API"
```

---

### Task 4: Replace Performance UI with employee table

**Files:**
- Modify: `apps/web/src/components/performance/performance-report-page.tsx` (rewrite)
- Modify: `apps/web/src/app/(dashboard)/admin/performance/page.tsx` if title/Suspense only

**UI requirements:**
- Remove tabs, charts, KPI cards, issues/overtime panels from this page.
- One table columns: Name | ID | Designation | Orders assigned | Files completed | Working time | Total gap | Working − gap
- Filters: From/To date, shift (reuse `AdminFilterBar` for admin `filterMode="url"`; local controls for SI), plus name/ID search input.
- Loading, empty, and error states required.
- Format durations as `Hh Mm Ss` or `Xm Ys` consistently (reuse `edit-timer-format` if suitable).
- Disable interactions while loading.

- [ ] **Step 1: Write a minimal component behavior test if the repo has React Testing Library; otherwise skip UI unit tests and rely on typecheck + manual checklist** (this repo primarily uses Vitest without RTL for pages — document smoke checklist).

Smoke checklist:
1. Open `/admin/performance` — table loads.
2. Search by ID filters rows client-side or via `?search=`.
3. Change date range / shift — refetch.
4. Empty search with no employees shows empty state copy.
5. API error shows error state with retry.

- [ ] **Step 2: Rewrite `PerformanceReportPage` to fetch `/api/performance/employees`**

- [ ] **Step 3: Verify TypeScript for the component**

Run: `pnpm --filter @production-tracker/web exec tsc --noEmit -p tsconfig.json` (or project equivalent)

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/performance/performance-report-page.tsx
git commit -m "feat(performance): redesign performance page as employee table"
```

---

### Task 5: Shift-incharge route swap + delete hourly

**Files:**
- Create: `apps/web/src/app/(dashboard)/shift-incharge/performance/page.tsx`
- Delete: `apps/web/src/app/(dashboard)/shift-incharge/hourly/page.tsx`
- Create redirect: `apps/web/src/app/(dashboard)/shift-incharge/hourly/page.tsx` that `redirect("/shift-incharge/performance")` **OR** delete and add next.config redirect — prefer thin redirect page so bookmarks work.
- Modify: `apps/web/src/lib/navigation.ts` — SI link href to `/shift-incharge/performance`
- Grep and update any remaining `/shift-incharge/hourly` references (assistant deep links, docs, tests)

- [ ] **Step 1: Write/adjust navigation or middleware test expecting new href**

```typescript
expect(SHIFT_INCHARGE_LINKS.some((l) => l.href === "/shift-incharge/performance")).toBe(true);
expect(SHIFT_INCHARGE_LINKS.some((l) => l.href === "/shift-incharge/hourly")).toBe(false);
```

- [ ] **Step 2: FAIL then update navigation**

- [ ] **Step 3: Add SI performance page; replace hourly with redirect**

```tsx
// shift-incharge/performance/page.tsx
import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { PerformanceReportPage } from "@/components/performance/performance-report-page";

export default function ShiftInchargePerformancePage() {
  return (
    <Suspense fallback={<LoadingState message="Loading performance…" />}>
      <PerformanceReportPage title="Performance" filterMode="local" />
    </Suspense>
  );
}
```

```tsx
// shift-incharge/hourly/page.tsx — redirect only
import { redirect } from "next/navigation";

export default function LegacyHourlyRedirect() {
  redirect("/shift-incharge/performance");
}
```

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/(dashboard)/shift-incharge/performance/page.tsx apps/web/src/app/(dashboard)/shift-incharge/hourly/page.tsx apps/web/src/lib/navigation.ts
git commit -m "feat(performance): replace shift-incharge hourly with performance page"
```

---

### Task 6: Docs + verification

**Files:**
- Modify: `docs/ADMIN-METRICS.md` — add “Employee performance table” section with the locked formulas
- Modify: `docs/WORKFLOW.md` only if it references hourly route

- [ ] **Step 1: Document metrics**

| Column | Formula |
|--------|---------|
| Orders assigned | Distinct assignment `orderId` with `assignedAt` in window |
| Files completed | Designer `needQcAt` + QC `completedAt` counts in window |
| Working time | Σ editDurationSeconds + Σ qcDurationSeconds for those completions |
| Total gap | Σ (actualSeconds − targetSeconds) when target present |
| Working − gap | workingTimeSeconds − totalGapSeconds |

- [ ] **Step 2: Run full verification**

```bash
pnpm --filter @production-tracker/web test src/lib/__tests__/employee-performance-table.test.ts
pnpm --filter @production-tracker/web test
pnpm --filter @production-tracker/web lint
pnpm --filter @production-tracker/web exec tsc --noEmit
pnpm --filter @production-tracker/web build
```

- [ ] **Step 3: Fix any failures**

- [ ] **Step 4: Commit docs**

```bash
git add docs/ADMIN-METRICS.md
git commit -m "docs: define employee performance table metrics"
```

---

## Self-Review

1. **Spec coverage:** Table columns, filters, admin + SI pages, hourly removal/redirect, working time = elapsed durations (C), net = working − gap — all tasked.
2. **Placeholders:** None intentionally left.
3. **Type consistency:** `EmployeePerformanceTableRow` fields used uniformly across lib, API, and UI.
4. **Non-goals:** Does not remove `buildPerformanceReport` (still used by assistant/overview). Does not wire Photoshop idle.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-07-21-performance-employee-table.md`.

**Executing now with executing-plans + TDD** (user already requested).
