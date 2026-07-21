import { prisma } from "./db";
import { executeAuditedCommand } from "./audit-event";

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

export async function loadOrderTimePauses(orderId: string): Promise<TimePauseInterval[]> {
  return prisma.orderTimePause.findMany({
    where: { orderId },
    select: { pausedAt: true, resumedAt: true },
    orderBy: { pausedAt: "asc" },
  });
}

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
