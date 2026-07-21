# Order Pause + Registered Time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show `registeredAt` on every Live Workflow order panel, and add per-category Pause/Resume that freezes live Age plus edit/QC duration math without blocking folder workflow.

**Architecture:** Store pause intervals on `OrderTimePause` with denormalized `Order.timeTrackingPausedAt`. Pure `effectiveElapsedMs` subtracts pause overlap; duration helpers and live Age consume it. `PATCH /api/orders/[id]` gains `pause_time_tracking` / `resume_time_tracking`. Live Workflow UI shows registered times and the Pause/Resume control on category headers.

**Tech Stack:** Next.js 15, Prisma/PostgreSQL, Vitest, existing `executeAuditedCommand` + SSE `publishEvent` patterns.

**Spec:** `docs/superpowers/specs/2026-07-21-order-pause-registered-time-design.md`

## Global Constraints

- Pause scope is **category `Order` only** (not main-order cascade).
- Pause eligibility for starting a pause: category status === `in_progress` only.
- Resume remains available while an open pause exists (`timeTrackingPausedAt != null`), even if status later leaves `in_progress`.
- Do **not** rewrite historical `inProgressAt` / `qcInProgressAt` timestamps.
- Do **not** block watch-agent / status progression while paused.
- Do **not** freeze overtime.
- Do not weaken auth: `requireSession(["shift_incharge", "admin"])` for PATCH actions.
- Never log secrets/tokens.
- Prefer small surgical diffs; reuse existing Live Workflow / PATCH patterns.
- After code changes: run project `build`, `lint`, and `test` (or web filter equivalents) before claiming done.

---

## File map

| File | Responsibility |
|------|----------------|
| `apps/web/prisma/schema.prisma` | `Order.timeTrackingPausedAt`, `OrderTimePause`, User relations |
| `apps/web/prisma/migrations/20260721180000_order_time_pause/migration.sql` | SQL migration |
| `apps/web/src/lib/order-time-pause.ts` | Eligibility + `effectiveElapsedMs` + pause/resume service helpers |
| `apps/web/src/lib/__tests__/order-time-pause.test.ts` | Pure unit tests |
| `apps/web/src/lib/workflow-transitions.ts` | Optional pauses on duration helpers |
| `apps/web/src/lib/live-workflow-priority.ts` | Optional pauses on `statusAgeMs` |
| `apps/web/src/lib/live-orders-query.ts` | Include `timePauses`; orphan `registeredAt` |
| `apps/web/src/app/api/orders/[id]/route.ts` | PATCH pause/resume actions |
| `apps/web/src/lib/__tests__/order-time-pause.integration.test.ts` | API/service integration tests |
| `apps/web/src/lib/__tests__/test-db-cleanup.ts` | Delete `OrderTimePause` before Order |
| `apps/web/src/lib/state-engine.ts` | Pass pauses into QC duration close |
| `apps/web/src/lib/order-reconcile.ts` | Pass pauses into QC duration close |
| `apps/web/src/lib/time-tracking-report.ts` | Pass pauses when recomputing QC duration |
| `apps/web/src/components/live-workflow/live-workflow-page.tsx` | Registered labels + Pause/Resume UI + Age |

---

### Task 1: Schema + migration

**Files:**
- Modify: `apps/web/prisma/schema.prisma`
- Create: `apps/web/prisma/migrations/20260721180000_order_time_pause/migration.sql`
- Modify: `apps/web/src/lib/__tests__/test-db-cleanup.ts`

**Interfaces:**
- Produces: Prisma models `Order.timeTrackingPausedAt`, `Order.timePauses`, `OrderTimePause`

- [ ] **Step 1: Add Prisma fields**

On `User`, add:

```prisma
  orderTimePausesPaused    OrderTimePause[] @relation("OrderTimePausePausedBy")
  orderTimePausesResumed   OrderTimePause[] @relation("OrderTimePauseResumedBy")
```

On `Order`, add before the relation block ends:

```prisma
  timeTrackingPausedAt DateTime?
  timePauses           OrderTimePause[]
```

Add model (near `Order`):

```prisma
model OrderTimePause {
  id          String    @id @default(cuid())
  orderId     String
  order       Order     @relation(fields: [orderId], references: [id], onDelete: Cascade)
  pausedAt    DateTime
  resumedAt   DateTime?
  pausedById  String?
  pausedBy    User?     @relation("OrderTimePausePausedBy", fields: [pausedById], references: [id], onDelete: SetNull)
  resumedById String?
  resumedBy   User?     @relation("OrderTimePauseResumedBy", fields: [resumedById], references: [id], onDelete: SetNull)
  createdAt   DateTime  @default(now())

  @@index([orderId])
  @@index([orderId, resumedAt])
}
```

- [ ] **Step 2: Write migration SQL**

`apps/web/prisma/migrations/20260721180000_order_time_pause/migration.sql`:

```sql
-- AlterTable
ALTER TABLE "Order" ADD COLUMN "timeTrackingPausedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OrderTimePause" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "pausedAt" TIMESTAMP(3) NOT NULL,
    "resumedAt" TIMESTAMP(3),
    "pausedById" TEXT,
    "resumedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderTimePause_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderTimePause_orderId_idx" ON "OrderTimePause"("orderId");

-- CreateIndex
CREATE INDEX "OrderTimePause_orderId_resumedAt_idx" ON "OrderTimePause"("orderId", "resumedAt");

-- AddForeignKey
ALTER TABLE "OrderTimePause" ADD CONSTRAINT "OrderTimePause_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderTimePause" ADD CONSTRAINT "OrderTimePause_pausedById_fkey" FOREIGN KEY ("pausedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OrderTimePause" ADD CONSTRAINT "OrderTimePause_resumedById_fkey" FOREIGN KEY ("resumedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

- [ ] **Step 3: Update test cleanup**

In `cleanupOrderById` (or equivalent) in `apps/web/src/lib/__tests__/test-db-cleanup.ts`, before deleting the order / related rows that would FK-fail, add:

```ts
await prisma.orderTimePause.deleteMany({ where: { orderId } });
```

- [ ] **Step 4: Generate client + deploy migration**

Run from repo root:

```bash
pnpm db:generate
pnpm db:migrate:deploy
```

Expected: migration applied; Prisma client includes `orderTimePause`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/prisma/schema.prisma apps/web/prisma/migrations/20260721180000_order_time_pause/migration.sql apps/web/src/lib/__tests__/test-db-cleanup.ts
git commit -m "Add OrderTimePause schema for category time-tracking pause"
```

---

### Task 2: Pure pause helpers (TDD)

**Files:**
- Create: `apps/web/src/lib/order-time-pause.ts`
- Create: `apps/web/src/lib/__tests__/order-time-pause.test.ts`

**Interfaces:**
- Produces:
  - `export type TimePauseInterval = { pausedAt: Date; resumedAt: Date | null }`
  - `export function isOrderTimeTrackingPauseEligible(status: string): boolean`
  - `export function canShowOrderTimeTrackingPauseControl(status: string, timeTrackingPausedAt: Date | string | null | undefined): boolean`
  - `export function effectiveElapsedMs(start: Date, end: Date, pauses: TimePauseInterval[]): number`

- [ ] **Step 1: Write failing unit tests**

Create `apps/web/src/lib/__tests__/order-time-pause.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  canShowOrderTimeTrackingPauseControl,
  effectiveElapsedMs,
  isOrderTimeTrackingPauseEligible,
} from "../order-time-pause";

describe("isOrderTimeTrackingPauseEligible", () => {
  it("allows only in_progress", () => {
    expect(isOrderTimeTrackingPauseEligible("in_progress")).toBe(true);
    expect(isOrderTimeTrackingPauseEligible("not_started")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("qc_done")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("final_qc")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("final_qc_completed")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("ready_to_upload")).toBe(false);
  });
});

describe("canShowOrderTimeTrackingPauseControl", () => {
  it("shows when eligible or when an open pause exists", () => {
    expect(canShowOrderTimeTrackingPauseControl("in_progress", null)).toBe(true);
    expect(canShowOrderTimeTrackingPauseControl("qc_done", null)).toBe(false);
    expect(
      canShowOrderTimeTrackingPauseControl("qc_done", new Date("2026-07-21T10:00:00.000Z"))
    ).toBe(true);
  });
});

describe("effectiveElapsedMs", () => {
  const start = new Date("2026-07-21T10:00:00.000Z");
  const end = new Date("2026-07-21T11:00:00.000Z");

  it("returns full window with no pauses", () => {
    expect(effectiveElapsedMs(start, end, [])).toBe(3_600_000);
  });

  it("subtracts closed pause overlap", () => {
    const pauses = [
      {
        pausedAt: new Date("2026-07-21T10:20:00.000Z"),
        resumedAt: new Date("2026-07-21T10:30:00.000Z"),
      },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(3_000_000);
  });

  it("treats open pause as lasting until end", () => {
    const pauses = [
      { pausedAt: new Date("2026-07-21T10:45:00.000Z"), resumedAt: null },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(2_700_000);
  });

  it("ignores pauses fully outside the window", () => {
    const pauses = [
      {
        pausedAt: new Date("2026-07-21T08:00:00.000Z"),
        resumedAt: new Date("2026-07-21T09:00:00.000Z"),
      },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(3_600_000);
  });

  it("clamps to zero when pause covers whole window", () => {
    const pauses = [
      {
        pausedAt: new Date("2026-07-21T09:00:00.000Z"),
        resumedAt: new Date("2026-07-21T12:00:00.000Z"),
      },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(0);
  });
});
```

- [ ] **Step 2: Run tests — expect fail**

```bash
pnpm --filter @production-tracker/web exec vitest run src/lib/__tests__/order-time-pause.test.ts
```

Expected: FAIL (module not found / exports missing).

- [ ] **Step 3: Implement helpers**

Create `apps/web/src/lib/order-time-pause.ts`:

```ts
export type TimePauseInterval = {
  pausedAt: Date;
  resumedAt: Date | null;
};

export function isOrderTimeTrackingPauseEligible(status: string): boolean {
  return status === "in_progress";
}

export function canShowOrderTimeTrackingPauseControl(
  status: string,
  timeTrackingPausedAt: Date | string | null | undefined
): boolean {
  if (timeTrackingPausedAt) return true;
  return isOrderTimeTrackingPauseEligible(status);
}

function overlapMs(
  windowStart: number,
  windowEnd: number,
  pauseStart: number,
  pauseEnd: number
): number {
  const start = Math.max(windowStart, pauseStart);
  const end = Math.min(windowEnd, pauseEnd);
  return Math.max(0, end - start);
}

/** Wall elapsed minus pause overlaps inside [start, end]. */
export function effectiveElapsedMs(
  start: Date,
  end: Date,
  pauses: TimePauseInterval[]
): number {
  const windowStart = start.getTime();
  const windowEnd = end.getTime();
  if (!(windowEnd > windowStart)) return 0;

  let paused = 0;
  for (const pause of pauses) {
    const pauseStart = pause.pausedAt.getTime();
    const pauseEnd = (pause.resumedAt ?? end).getTime();
    paused += overlapMs(windowStart, windowEnd, pauseStart, pauseEnd);
  }

  return Math.max(0, windowEnd - windowStart - paused);
}
```

- [ ] **Step 4: Run tests — expect pass**

```bash
pnpm --filter @production-tracker/web exec vitest run src/lib/__tests__/order-time-pause.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/order-time-pause.ts apps/web/src/lib/__tests__/order-time-pause.test.ts
git commit -m "Add order time-pause elapsed helpers"
```

---

### Task 3: Wire duration + Age helpers to pauses

**Files:**
- Modify: `apps/web/src/lib/workflow-transitions.ts`
- Modify: `apps/web/src/lib/live-workflow-priority.ts`
- Modify: `apps/web/src/lib/__tests__/workflow-transitions.test.ts` (extend existing duration tests)
- Modify: `apps/web/src/lib/__tests__/order-time-pause.test.ts` or add Age cases in a small extension under live-workflow-priority tests if one exists; otherwise add Age cases to `order-time-pause.test.ts` via re-export / direct `statusAgeMs` import

**Interfaces:**
- Consumes: `TimePauseInterval`, `effectiveElapsedMs`
- Produces updated signatures:
  - `computeEditDurationSeconds(inProgressAt, claimedAt, occurredAt, pauses?: TimePauseInterval[])`
  - `computeQcDurationSeconds(qcInProgressAt, completedAt, pauses?: TimePauseInterval[])`
  - `statusAgeMs(item, pauses?: TimePauseInterval[], now?: Date)`

- [ ] **Step 1: Extend failing tests for duration helpers**

Append to `apps/web/src/lib/__tests__/workflow-transitions.test.ts`:

```ts
import type { TimePauseInterval } from "../order-time-pause";
import { computeQcDurationSeconds } from "../workflow-transitions";

it("computeEditDurationSeconds subtracts pause overlap", () => {
  const started = new Date("2026-07-06T09:00:00.000Z");
  const occurredAt = new Date("2026-07-06T10:00:00.000Z");
  const pauses: TimePauseInterval[] = [
    {
      pausedAt: new Date("2026-07-06T09:10:00.000Z"),
      resumedAt: new Date("2026-07-06T09:20:00.000Z"),
    },
  ];
  const result = computeEditDurationSeconds(started, null, occurredAt, pauses);
  expect(result.editDurationSeconds).toBe(3000);
  expect(result.durationInferred).toBe(false);
});

it("computeQcDurationSeconds subtracts pause overlap", () => {
  const qcStart = new Date("2026-07-06T09:00:00.000Z");
  const completed = new Date("2026-07-06T09:30:00.000Z");
  const pauses: TimePauseInterval[] = [
    {
      pausedAt: new Date("2026-07-06T09:05:00.000Z"),
      resumedAt: new Date("2026-07-06T09:15:00.000Z"),
    },
  ];
  expect(computeQcDurationSeconds(qcStart, completed, pauses)).toBe(1200);
});
```

Add to `apps/web/src/lib/__tests__/order-time-pause.test.ts` (or create `live-workflow-priority` age test file if cleaner):

```ts
import { statusAgeMs } from "../live-workflow-priority";

describe("statusAgeMs with pauses", () => {
  it("subtracts open pause from in_progress age", () => {
    const now = new Date("2026-07-21T11:00:00.000Z");
    const ms = statusAgeMs(
      {
        status: "in_progress",
        inProgressAt: "2026-07-21T10:00:00.000Z",
      },
      [{ pausedAt: new Date("2026-07-21T10:30:00.000Z"), resumedAt: null }],
      now
    );
    expect(ms).toBe(1_800_000);
  });
});
```

- [ ] **Step 2: Run tests — expect fail**

```bash
pnpm --filter @production-tracker/web exec vitest run src/lib/__tests__/workflow-transitions.test.ts src/lib/__tests__/order-time-pause.test.ts
```

Expected: FAIL on new assertions (extra args ignored / Age unchanged).

- [ ] **Step 3: Implement signature updates**

In `workflow-transitions.ts`:

```ts
import { effectiveElapsedMs, type TimePauseInterval } from "./order-time-pause";

export function computeEditDurationSeconds(
  inProgressAt: Date | null | undefined,
  claimedAt: Date | null | undefined,
  occurredAt: Date,
  pauses: TimePauseInterval[] = []
): { editDurationSeconds: number | null; durationInferred: boolean } {
  const startedAt = inProgressAt ?? claimedAt;
  if (!startedAt) {
    return { editDurationSeconds: null, durationInferred: true };
  }
  return {
    editDurationSeconds: Math.floor(
      effectiveElapsedMs(startedAt, occurredAt, pauses) / 1000
    ),
    durationInferred: false,
  };
}

export function computeQcDurationSeconds(
  qcInProgressAt: Date | null | undefined,
  completedAt: Date | null | undefined,
  pauses: TimePauseInterval[] = []
): number | null {
  if (!qcInProgressAt || !completedAt) return null;
  return Math.floor(effectiveElapsedMs(qcInProgressAt, completedAt, pauses) / 1000);
}
```

In `live-workflow-priority.ts`:

```ts
import { effectiveElapsedMs, type TimePauseInterval } from "./order-time-pause";

export function statusAgeMs(
  item: TimestampedWorkflowItem,
  pauses: TimePauseInterval[] = [],
  now: Date = new Date()
): number | null {
  const ts = getStatusTimestamp(item);
  if (!ts) return null;
  return effectiveElapsedMs(new Date(ts), now, pauses);
}
```

- [ ] **Step 4: Run tests — expect pass**

```bash
pnpm --filter @production-tracker/web exec vitest run src/lib/__tests__/workflow-transitions.test.ts src/lib/__tests__/order-time-pause.test.ts
```

Expected: PASS (existing duration tests still pass with default `[]` pauses).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/workflow-transitions.ts apps/web/src/lib/live-workflow-priority.ts apps/web/src/lib/__tests__/workflow-transitions.test.ts apps/web/src/lib/__tests__/order-time-pause.test.ts
git commit -m "Subtract order pauses from edit/QC duration and status age"
```

---

### Task 4: Pause/resume service + PATCH API

**Files:**
- Modify: `apps/web/src/lib/order-time-pause.ts` (add service functions)
- Modify: `apps/web/src/app/api/orders/[id]/route.ts`
- Create: `apps/web/src/lib/__tests__/order-time-pause.integration.test.ts`

**Interfaces:**
- Produces:
  - `export async function pauseOrderTimeTracking(args: { orderId: string; actorUserId: string; actorName: string; requestId: string; reason?: string | null })`
  - `export async function resumeOrderTimeTracking(args: { orderId: string; actorUserId: string; actorName: string; requestId: string; reason?: string | null })`
  - Throws/`Error` messages: `"Order not found"`, `"Order time tracking is already paused"`, `"Order is not eligible for time tracking pause"`, `"Order time tracking is not paused"`
  - PATCH body actions: `"pause_time_tracking"` | `"resume_time_tracking"`
  - Response: `{ ok: true, order: { id, status, timeTrackingPausedAt, ... } }` (include enough for UI refresh)

- [ ] **Step 1: Write integration test (failing)**

Create `apps/web/src/lib/__tests__/order-time-pause.integration.test.ts` following existing cleanup patterns (`cleanupOrderById` / create order via prisma like other integration tests):

```ts
import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "../db";
import {
  pauseOrderTimeTracking,
  resumeOrderTimeTracking,
} from "../order-time-pause";
import { cleanupOrderById } from "./test-db-cleanup";

describe("order time tracking pause/resume", () => {
  const createdOrderIds: string[] = [];

  afterEach(async () => {
    for (const id of createdOrderIds.splice(0)) {
      await cleanupOrderById(id);
    }
  });

  async function createInProgressOrder() {
    const order = await prisma.order.create({
      data: {
        folderName: `Pause Test ${Date.now()}`,
        folderPath: `C:\\tmp\\pause-test-${Date.now()}`,
        avgEditMinutes: 5,
        status: "in_progress",
        totalImageCount: 1,
      },
    });
    createdOrderIds.push(order.id);
    return order;
  }

  it("pauses and resumes an in_progress order", async () => {
    const order = await createInProgressOrder();
    const paused = await pauseOrderTimeTracking({
      orderId: order.id,
      actorUserId: "test-user",
      actorName: "tester",
      requestId: "req-1",
    });
    expect(paused.timeTrackingPausedAt).not.toBeNull();
    const open = await prisma.orderTimePause.findFirst({
      where: { orderId: order.id, resumedAt: null },
    });
    expect(open).not.toBeNull();

    const resumed = await resumeOrderTimeTracking({
      orderId: order.id,
      actorUserId: "test-user",
      actorName: "tester",
      requestId: "req-2",
    });
    expect(resumed.timeTrackingPausedAt).toBeNull();
    const stillOpen = await prisma.orderTimePause.findFirst({
      where: { orderId: order.id, resumedAt: null },
    });
    expect(stillOpen).toBeNull();
  });

  it("rejects double pause and resume when not paused", async () => {
    const order = await createInProgressOrder();
    await pauseOrderTimeTracking({
      orderId: order.id,
      actorUserId: "test-user",
      actorName: "tester",
      requestId: "req-1",
    });
    await expect(
      pauseOrderTimeTracking({
        orderId: order.id,
        actorUserId: "test-user",
        actorName: "tester",
        requestId: "req-2",
      })
    ).rejects.toThrow(/already paused/i);

    await resumeOrderTimeTracking({
      orderId: order.id,
      actorUserId: "test-user",
      actorName: "tester",
      requestId: "req-3",
    });
    await expect(
      resumeOrderTimeTracking({
        orderId: order.id,
        actorUserId: "test-user",
        actorName: "tester",
        requestId: "req-4",
      })
    ).rejects.toThrow(/not paused/i);
  });

  it("rejects pause when not_started", async () => {
    const order = await prisma.order.create({
      data: {
        folderName: `Pause NS ${Date.now()}`,
        folderPath: `C:\\tmp\\pause-ns-${Date.now()}`,
        avgEditMinutes: 5,
        status: "not_started",
        totalImageCount: 0,
      },
    });
    createdOrderIds.push(order.id);
    await expect(
      pauseOrderTimeTracking({
        orderId: order.id,
        actorUserId: "test-user",
        actorName: "tester",
        requestId: "req-1",
      })
    ).rejects.toThrow(/not eligible/i);
  });
});
```

**Note:** If `executeAuditedCommand` requires a real `actorUserId` FK, create/lookup a seed user (same pattern as other audited integration tests) instead of `"test-user"`. Prefer matching an existing test helper if one exists; otherwise create a disposable user and delete in cleanup.

- [ ] **Step 2: Run test — expect fail**

```bash
pnpm --filter @production-tracker/web test -- src/lib/__tests__/order-time-pause.integration.test.ts
```

Expected: FAIL (functions missing).

- [ ] **Step 3: Implement service functions**

Append to `order-time-pause.ts` (imports: `prisma`, `executeAuditedCommand`):

```ts
export async function pauseOrderTimeTracking(args: {
  orderId: string;
  actorUserId: string;
  actorName: string;
  requestId: string;
  reason?: string | null;
}) {
  const order = await prisma.order.findUnique({ where: { id: args.orderId } });
  if (!order) throw new Error("Order not found");
  if (order.timeTrackingPausedAt) {
    throw new Error("Order time tracking is already paused");
  }
  if (!isOrderTimeTrackingPauseEligible(order.status)) {
    throw new Error("Order is not eligible for time tracking pause");
  }

  const now = new Date();
  return executeAuditedCommand({
    execute: async (tx) => {
      await tx.orderTimePause.create({
        data: {
          orderId: order.id,
          pausedAt: now,
          pausedById: args.actorUserId,
        },
      });
      return tx.order.update({
        where: { id: order.id },
        data: { timeTrackingPausedAt: now },
      });
    },
    audit: (result) => ({
      eventType: "order.time_tracking_paused",
      entityType: "Order",
      entityId: order.id,
      orderId: order.id,
      mainOrderId: order.mainOrderId,
      actorUserId: args.actorUserId,
      actorName: args.actorName,
      source: "api.orders",
      correlationId: args.requestId,
      requestId: args.requestId,
      reason: args.reason ?? null,
      previousState: { timeTrackingPausedAt: null },
      newState: { timeTrackingPausedAt: result.timeTrackingPausedAt },
    }),
  });
}

export async function resumeOrderTimeTracking(args: {
  orderId: string;
  actorUserId: string;
  actorName: string;
  requestId: string;
  reason?: string | null;
}) {
  const order = await prisma.order.findUnique({ where: { id: args.orderId } });
  if (!order) throw new Error("Order not found");
  if (!order.timeTrackingPausedAt) {
    throw new Error("Order time tracking is not paused");
  }

  const now = new Date();
  return executeAuditedCommand({
    execute: async (tx) => {
      const open = await tx.orderTimePause.findFirst({
        where: { orderId: order.id, resumedAt: null },
        orderBy: { pausedAt: "desc" },
      });
      if (!open) {
        throw new Error("Order time tracking is not paused");
      }
      await tx.orderTimePause.update({
        where: { id: open.id },
        data: { resumedAt: now, resumedById: args.actorUserId },
      });
      return tx.order.update({
        where: { id: order.id },
        data: { timeTrackingPausedAt: null },
      });
    },
    audit: (result) => ({
      eventType: "order.time_tracking_resumed",
      entityType: "Order",
      entityId: order.id,
      orderId: order.id,
      mainOrderId: order.mainOrderId,
      actorUserId: args.actorUserId,
      actorName: args.actorName,
      source: "api.orders",
      correlationId: args.requestId,
      requestId: args.requestId,
      reason: args.reason ?? null,
      previousState: { timeTrackingPausedAt: order.timeTrackingPausedAt },
      newState: { timeTrackingPausedAt: result.timeTrackingPausedAt },
    }),
  });
}
```

Wire PATCH in `apps/web/src/app/api/orders/[id]/route.ts` (after existing actions, before final unknown-action response):

```ts
if (body.action === "pause_time_tracking" || body.action === "resume_time_tracking") {
  const requestId = req.headers.get("x-request-id") ?? randomUUID();
  try {
    const updated =
      body.action === "pause_time_tracking"
        ? await pauseOrderTimeTracking({
            orderId: id,
            actorUserId: session.id,
            actorName: session.username,
            requestId,
            reason: typeof body.reason === "string" ? body.reason : null,
          })
        : await resumeOrderTimeTracking({
            orderId: id,
            actorUserId: session.id,
            actorName: session.username,
            requestId,
            reason: typeof body.reason === "string" ? body.reason : null,
          });
    publishEvent("order_updated", {
      orderId: id,
      timeTrackingPausedAt: updated.timeTrackingPausedAt,
    });
    return NextResponse.json({ ok: true, order: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error";
    if (msg === "Order not found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (
      msg.includes("already paused") ||
      msg.includes("not paused") ||
      msg.includes("not eligible")
    ) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    throw err;
  }
}
```

- [ ] **Step 4: Run integration tests — expect pass**

```bash
pnpm --filter @production-tracker/web test -- src/lib/__tests__/order-time-pause.integration.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/order-time-pause.ts apps/web/src/app/api/orders/[id]/route.ts apps/web/src/lib/__tests__/order-time-pause.integration.test.ts
git commit -m "Add pause/resume time tracking API for category orders"
```

---

### Task 5: Pass pauses into duration close sites + live query

**Files:**
- Modify: `apps/web/src/lib/order-time-pause.ts` (add `loadOrderTimePauses`)
- Modify: `apps/web/src/lib/workflow-transitions.ts` (`applyNeedQcSubmitTransition`)
- Modify: `apps/web/src/lib/state-engine.ts` (QC Done duration close ~L1614)
- Modify: `apps/web/src/lib/order-reconcile.ts` (QC duration close ~L791)
- Modify: `apps/web/src/lib/time-tracking-report.ts` (recompute path ~L206)
- Modify: `apps/web/src/lib/live-orders-query.ts`

**Interfaces:**
- Produces: `export async function loadOrderTimePauses(orderId: string): Promise<TimePauseInterval[]>`
- Live include adds:

```ts
timePauses: {
  select: { pausedAt: true, resumedAt: true },
  orderBy: { pausedAt: "asc" as const },
},
```

- Orphan main shell must set `registeredAt: order.registeredAt` (and keep category `registeredAt` / `timeTrackingPausedAt` / `timePauses` from the order row).

- [ ] **Step 1: Add loader**

```ts
export async function loadOrderTimePauses(orderId: string): Promise<TimePauseInterval[]> {
  const rows = await prisma.orderTimePause.findMany({
    where: { orderId },
    select: { pausedAt: true, resumedAt: true },
    orderBy: { pausedAt: "asc" },
  });
  return rows;
}
```

- [ ] **Step 2: Update close sites**

In `applyNeedQcSubmitTransition`, before `computeEditDurationSeconds`:

```ts
const pauses = await loadOrderTimePauses(item.orderId);
const { editDurationSeconds, durationInferred } = computeEditDurationSeconds(
  item.inProgressAt,
  item.claimedAt,
  options.occurredAt,
  pauses
);
```

In `state-engine.ts` and `order-reconcile.ts` at `computeQcDurationSeconds(...)` call sites, load pauses for `orderId` and pass as 3rd arg.

In `time-tracking-report.ts`, when selecting orders/items, also select `order.timePauses` (or load per order once and pass into `mapWorkflowItem`). Prefer selecting pauses once per order and passing into the inferred QC duration call:

```ts
computeQcDurationSeconds(
  item.qcInProgressAt ?? item.inQcAt,
  item.completedAt ?? item.finalQcAt ?? item.finalQcCompletedAt,
  pauses
);
```

- [ ] **Step 3: Update live query include + orphan registeredAt**

In `liveCategoryOrderInclude`, add `timePauses` select as above.

In orphan mapping inside `fetchAllLiveMainOrders`:

```ts
return enrichMainOrder({
  id: `orphan-${order.id}`,
  mainFolderName: order.folderName.split(" - ")[0] ?? order.folderName,
  mainFolderPath: order.folderPath,
  clientName: order.clientName,
  finalDoneRootPath: null,
  status: order.status,
  registeredAt: order.registeredAt,
  readyToUploadAt: order.readyToUploadAt,
  categoryOrders: [normalized],
});
```

`enrichMainOrder` returns `{ ...mainOrder, categories, display, registrationShift }`, so extra scalars/relations on the input are forwarded. Extend its TypeScript input type to include optional `registeredAt` on the main object and `timeTrackingPausedAt` / `timePauses` on category orders so orphan shells and live includes type-check. Do **not** drop those fields.

- [ ] **Step 4: Run focused tests**

```bash
pnpm --filter @production-tracker/web test -- src/lib/__tests__/order-time-pause.test.ts src/lib/__tests__/order-time-pause.integration.test.ts src/lib/__tests__/workflow-transitions.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/order-time-pause.ts apps/web/src/lib/workflow-transitions.ts apps/web/src/lib/state-engine.ts apps/web/src/lib/order-reconcile.ts apps/web/src/lib/time-tracking-report.ts apps/web/src/lib/live-orders-query.ts
git commit -m "Apply pause intervals when closing edit/QC durations and loading live orders"
```

---

### Task 6: Live Workflow UI — registered time + Pause/Resume

**Files:**
- Modify: `apps/web/src/components/live-workflow/live-workflow-page.tsx`

**Interfaces:**
- Consumes: PATCH actions; `canShowOrderTimeTrackingPauseControl`; `statusAgeMs` with pauses
- Local types gain:
  - `Order.registeredAt: string`
  - `Order.timeTrackingPausedAt?: string | null`
  - `Order.timePauses?: { pausedAt: string; resumedAt: string | null }[]`
  - `MainOrder.registeredAt: string`

- [ ] **Step 1: Extend local types**

Update `interface Order` and `interface MainOrder` in `live-workflow-page.tsx` with the fields above.

- [ ] **Step 2: Show registered time**

In `LiveMainOrderPanel` header (under title / path, near client + registered shift), always show:

```tsx
<span className="text-sm text-[var(--lw-text-muted)]">
  Registered {formatDateTime(mainOrder.registeredAt)}
</span>
```

In `LiveOrderWorkflow` category header (under title / path ~`lw-category-header`), show:

```tsx
<div className="mt-1 text-sm text-[var(--lw-text-muted)]">
  Registered {formatDateTime(order.registeredAt)}
</div>
```

- [ ] **Step 3: Pause-aware Age**

Update `itemAgeMs` to accept order pauses:

```ts
function itemAgeMs(
  item: WorkflowItem,
  pauses: { pausedAt: string; resumedAt: string | null }[] = []
): number | null {
  return statusAgeMs(
    {
      status: item.status,
      inProgressAt: item.inProgressAt,
      needQcAt: item.needQcAt,
      qcInProgressAt: item.qcInProgressAt,
      completedAt: item.completedAt,
      finalQcCompletedAt: item.finalQcCompletedAt,
      wrongFolderAt: item.wrongFolderAt,
      claimedAt: item.claimedAt,
    },
    pauses.map((p) => ({
      pausedAt: new Date(p.pausedAt),
      resumedAt: p.resumedAt ? new Date(p.resumedAt) : null,
    }))
  );
}
```

Pass `order.timePauses ?? []` at all `itemAgeMs(item)` call sites inside `LiveOrderWorkflow`.

- [ ] **Step 4: Pause/Resume button**

In category header actions row (near `OrderTargetBadges` / status badge), when `!readOnly && canShowOrderTimeTrackingPauseControl(order.status, order.timeTrackingPausedAt)`:

- If `order.timeTrackingPausedAt`: show **Paused** badge + **Resume** button
- Else: show **Pause** button

Implement with local loading/error state:

```ts
const [pauseBusy, setPauseBusy] = useState(false);
const [pauseError, setPauseError] = useState<string | null>(null);

async function togglePause() {
  setPauseBusy(true);
  setPauseError(null);
  try {
    const action = order.timeTrackingPausedAt
      ? "resume_time_tracking"
      : "pause_time_tracking";
    const res = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(typeof data.error === "string" ? data.error : "Request failed");
    }
    onReload();
  } catch (e) {
    setPauseError(e instanceof Error ? e.message : "Request failed");
  } finally {
    setPauseBusy(false);
  }
}
```

Button UX requirements:
- Disabled while `pauseBusy` or `refreshing`
- Visible loading label (`Pausing…` / `Resuming…`)
- Inline error text under the header actions if `pauseError` is set
- Match existing Live Workflow button classes (reuse nearby small button styles; do not invent a new card layout)

**Required prop wiring (currently missing):** `LiveMainOrderPanel` renders `<LiveOrderWorkflow order={...} items={...} ... embedded />` without `readOnly` / `onReload` / `refreshing`. Extend `LiveOrderWorkflow` props and pass them from `LiveMainOrderPanel`:

```tsx
<LiveOrderWorkflow
  order={activeOrder}
  items={activeItems}
  filtersActive={filtersActive}
  visibleCols={visibleCols}
  onToggleCol={onToggleCol}
  embedded
  readOnly={readOnly}
  refreshing={refreshing}
  onReload={onReload}
/>
```

- [ ] **Step 5: Manual smoke checklist (document in commit message body mentally; no browser suite)**

1. Open `/shift-incharge/production` — registered time visible on main panel + category header.
2. On an `in_progress` category, Pause → Age freezes; badge shows Paused; button becomes Resume.
3. Resume → Age advances again.
4. Admin `/admin/workflow` if `readOnly`: control hidden; registered time still shown.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/live-workflow/live-workflow-page.tsx
git commit -m "Show registered time and pause/resume on live workflow panels"
```

---

### Task 7: Verification gate

**Files:** none new

- [ ] **Step 1: Run full web checks**

```bash
pnpm --filter @production-tracker/web lint
pnpm --filter @production-tracker/web test
pnpm --filter @production-tracker/web build
```

Expected: lint clean (or only pre-existing unrelated warnings), all tests pass, build succeeds.

- [ ] **Step 2: Fix any failures introduced by this plan**

If typecheck fails on orphan main order missing `registeredAt` in enrich types, extend the orphan object and/or enrich typing — do not cast away safety.

- [ ] **Step 3: Final commit only if fixes were needed**

```bash
git add -u
git commit -m "Fix verification issues for order pause and registered time"
```

---

## Spec coverage self-check

| Spec requirement | Task |
|------------------|------|
| Show registeredAt on main + category panels | Task 6 |
| Per-category Pause/Resume | Tasks 4 + 6 |
| Eligible only `in_progress`; Resume if open pause | Tasks 2 + 4 + 6 |
| Freeze Age + edit/QC durations; not OT; not progression | Tasks 2–5 |
| Pause-interval table + denormalized flag | Task 1 |
| PATCH audited actions | Task 4 |
| Tests for math + pause/resume | Tasks 2–4 |
| Live query includes pauses / orphan registeredAt | Task 5 |

## Placeholder / consistency self-check

- No TBD/TODO left in steps.
- Signatures consistent: `TimePauseInterval`, `effectiveElapsedMs`, `pauseOrderTimeTracking`, `resumeOrderTimeTracking`, `loadOrderTimePauses`.
- UI PATCH action strings match API: `pause_time_tracking` / `resume_time_tracking`.
