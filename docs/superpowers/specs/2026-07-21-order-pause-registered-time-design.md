# Design: Live Workflow registered time + category pause/resume

**Date:** 2026-07-21  
**Status:** Draft written; awaiting user confirmation to proceed to implementation plan  

**Surfaces:** `/shift-incharge/production`, `/admin/workflow` (shared `live-workflow-page.tsx`)

## Problem

1. Live Workflow order panels do not show when the order was registered, even though `registeredAt` already exists on `MainOrder` / `Order` and is shown on other pages.
2. There is no way to freeze edit/QC/live Age clocks for a category order while floor work continues (e.g. waiting on client, machine downtime).

## Decisions (confirmed)

| Decision | Choice |
|----------|--------|
| Pause scope | Per **category** `Order` (independent categories) |
| When Pause is available | Only after work has started; hide for `not_started` and finished statuses |
| What Pause freezes | Live Age + edit/QC duration math in reports; folder workflow still progresses |
| Out of scope | Overtime freeze; blocking status/folder progression; main-order-level pause |

## Approach

**Pause-interval table** (not timestamp mutation, not a single accumulated counter alone).

- Keep historical `inProgressAt` / `qcInProgressAt` stamps unchanged.
- Store pause intervals and subtract overlapping pause time when computing elapsed durations.
- Keep `Order.timeTrackingPausedAt` as a denormalized “currently paused” flag for UI/API.

## Data model

### `Order` additions

```prisma
timeTrackingPausedAt DateTime?
timePauses           OrderTimePause[]
```

### New model `OrderTimePause`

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

`User` gains the inverse relations `orderTimePausesPaused` / `orderTimePausesResumed` (names may match repo naming style).

**Invariants**

- At most one open pause per order (`resumedAt IS NULL`).
- `timeTrackingPausedAt` is non-null iff an open pause exists.
- Pause/resume never clears or rewrites workflow item milestone timestamps.

## API

Extend `PATCH /api/orders/[id]` (existing audited command pattern):

| Action | Behavior |
|--------|----------|
| `pause_time_tracking` | Reject if already paused or order status not pause-eligible. Create `OrderTimePause` with `pausedAt = now()`, set `timeTrackingPausedAt`. Audit + `publishEvent("order_updated", …)`. |
| `resume_time_tracking` | Reject if not paused. Close open pause (`resumedAt = now()`), clear `timeTrackingPausedAt`. Audit + publish. |

**Auth:** same as other order PATCH actions (`shift_incharge`, `admin`). UI may still hide the control in `readOnly` admin workflow view if that view already disables mutations.

### Pause-eligible category statuses

Category `Order.status` is rolled up by `recalculateOrderStatus` to one of:
`not_started` | `in_progress` | `qc_done` | `final_qc` | `final_qc_completed` | `ready_to_upload`.

**Eligible (show Pause/Resume):** only `in_progress`.

**Not eligible:** `not_started`, `qc_done`, `final_qc`, `final_qc_completed`, `ready_to_upload` (and legacy `ready_to_deliver` / `uploaded` if present).

Item-level statuses (`need_qc`, `qc_in_progress`, `need_correction`, etc.) can still be active while the category rollup remains `in_progress`. Eligibility uses **category order status** only, via a shared helper `isOrderTimeTrackingPauseEligible(status)` used by both API and UI.

If a category is paused and later rolls up out of `in_progress`, keep existing pause intervals for duration math, but hide the control; do not auto-resume on status change (open pause stays open until an explicit Resume, or until a future cleanup decision — for v1, Resume remains available while an open pause exists even if status left `in_progress`, so operators can close the interval).

## Duration math

Add a pure helper (e.g. `apps/web/src/lib/order-time-pause.ts`):

```ts
effectiveElapsedMs(start: Date, end: Date, pauses: { pausedAt: Date; resumedAt: Date | null }[]): number
```

Subtract the overlap of each pause interval with `[start, end]`. Open pauses use `end` (or `now`) as the effective resume bound when computing live Age.

Wire into:

1. Live UI Age — `statusAgeMs` (or a wrapper that accepts order-level pauses) so Age freezes while paused.
2. `computeEditDurationSeconds` / `computeQcDurationSeconds` — when closing edit/QC segments, pass the order’s pause intervals overlapping the segment.
3. Time-tracking report paths that recompute or display those durations from timestamps.

Already-stored `editDurationSeconds` / `qcDurationSeconds` written **before** this feature remain as historical values; new closes after deploy use pause-aware math.

## UI (Live Workflow)

### Registered time

- **Main panel header:** `Registered {formatDateTime(mainOrder.registeredAt)}` under title/path (same formatter style as Orders overview).
- **Category workspace header** (active category in `LiveOrderWorkflow`): `Registered {formatDateTime(order.registeredAt)}`.

Add `registeredAt: string` to local `MainOrder` / `Order` types. API already returns the field on Prisma rows; ensure orphan/shell main orders include it when present.

### Pause / Resume control

- On each **running** category header: **Pause** when `timeTrackingPausedAt == null`, **Resume** when set.
- While paused: visible **Paused** badge; Age column values for that category’s items use pause-aware elapsed.
- Loading/disabled state while the PATCH is in flight; error toast/message on failure; success triggers existing reload/SSE refresh.
- Do not show the control when not pause-eligible or when the page is `readOnly`.

## Testing

- Unit: `effectiveElapsedMs` overlap cases (none, closed, open, multiple, pause before/after window).
- Unit: pause eligibility helper.
- API/integration: pause then resume; double-pause rejected; resume when not paused rejected; edit/QC duration exclude pause overlap.
- UI: not required for automated browser suite (known gap); keep manual smoke in mind.

## Non-goals

- Pausing overtime sessions/activities.
- Preventing watch-agent status transitions while paused.
- Main-order pause that cascades to all categories.
- Rewriting past `editDurationSeconds` / `qcDurationSeconds` via migration.

## Rollout

1. Prisma migration + deploy.
2. Lib helpers + PATCH actions + tests.
3. Live Workflow UI (registered time + Pause/Resume).
4. Manual smoke on `/shift-incharge/production`.
