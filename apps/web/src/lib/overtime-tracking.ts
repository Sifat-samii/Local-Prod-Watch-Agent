import { prisma } from "./db";
import { employeeIdFromAssignmentLabel } from "./employee-directory";
import {
  formatWorkDate,
  getShiftWindow,
  overtimeSecondsAfterScheduledEnd,
  type ShiftWindow,
} from "./shift-window";
import { getShifts } from "./analytics";
import { getCurrentShiftFromHour } from "./performance";
import { publishEvent } from "./realtime";
import type { Prisma } from "@prisma/client";
import { recordAuditEventInTransaction } from "./audit-event";

const LIVE_OVERTIME_REFRESH_MIN_INTERVAL_MS = 30_000;
const SHIFT_ID_BY_CODE: Record<string, string> = {
  A: "morning",
  B: "evening",
  C: "night",
};
let lastLiveOvertimeRefreshAt = 0;
let liveOvertimeRefreshPromise: Promise<void> | null = null;

export type ScheduledShiftBounds = {
  employeeId: string;
  employeeName: string;
  workDate: string;
  scheduledShiftId: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
};

export async function resolveScheduledEndForEmployee(
  employeeId: string,
  employeeName: string,
  at: Date,
  floorWindow?: ShiftWindow
): Promise<ScheduledShiftBounds> {
  const roster = await prisma.weeklyShiftAssignment.findFirst({
    where: {
      employeeId,
      shiftStartAt: { lte: at },
      shiftEndAt: { gt: at },
    },
    orderBy: { shiftStartAt: "desc" },
  });

  if (roster) {
    return {
      employeeId,
      employeeName,
      workDate: formatWorkDate(roster.shiftStartAt),
      scheduledShiftId: SHIFT_ID_BY_CODE[roster.shiftCode] ?? null,
      scheduledStartAt: roster.shiftStartAt,
      scheduledEndAt: roster.shiftEndAt,
    };
  }

  const shifts = await getShifts();
  const shift =
    floorWindow?.shift ??
    getCurrentShiftFromHour(at.getHours(), shifts) ??
    shifts[0];
  if (!shift) {
    const fallbackEnd = new Date(at);
    fallbackEnd.setHours(fallbackEnd.getHours() + 8, 0, 0, 0);
    return {
      employeeId,
      employeeName,
      workDate: formatWorkDate(at),
      scheduledShiftId: null,
      scheduledStartAt: at,
      scheduledEndAt: fallbackEnd,
    };
  }

  const window = floorWindow ?? getShiftWindow(at, shift);
  return {
    employeeId,
    employeeName,
    workDate: window.workDate,
    scheduledShiftId: shift.id,
    scheduledStartAt: window.windowStart,
    scheduledEndAt: window.windowEnd,
  };
}

async function recalcSessionTotalsWithDb(
  db: Pick<Prisma.TransactionClient, "overtimeActivity" | "overtimeSession">,
  sessionId: string
) {
  const activities = await db.overtimeActivity.findMany({
    where: { overtimeSessionId: sessionId, isLive: false },
  });
  let totalProductionSeconds = 0;
  let totalQcSeconds = 0;
  for (const a of activities) {
    if (a.activityType === "production") totalProductionSeconds += a.durationSeconds;
    else if (a.activityType === "qc") totalQcSeconds += a.durationSeconds;
  }
  const totalOvertimeSeconds = totalProductionSeconds + totalQcSeconds;
  await db.overtimeSession.update({
    where: { id: sessionId },
    data: { totalProductionSeconds, totalQcSeconds, totalOvertimeSeconds },
  });
}

async function recalcSessionTotals(sessionId: string) {
  return recalcSessionTotalsWithDb(prisma, sessionId);
}

async function findOrCreateSession(bounds: ScheduledShiftBounds, overtimeStartedAt: Date, startMode: "auto" | "manual") {
  const existing = await prisma.overtimeSession.findFirst({
    where: {
      employeeId: bounds.employeeId,
      workDate: bounds.workDate,
      status: { in: ["active", "ended"] },
    },
    orderBy: { overtimeStartedAt: "asc" },
  });

  if (existing) {
    if (existing.status === "ended") {
      return prisma.overtimeSession.update({
        where: { id: existing.id },
        data: { status: "active", overtimeEndedAt: null },
      });
    }
    return existing;
  }

  return prisma.overtimeSession.create({
    data: {
      employeeId: bounds.employeeId,
      employeeName: bounds.employeeName,
      workDate: bounds.workDate,
      scheduledShiftId: bounds.scheduledShiftId,
      scheduledStartAt: bounds.scheduledStartAt,
      scheduledEndAt: bounds.scheduledEndAt,
      overtimeStartedAt,
      status: "active",
      startMode,
    },
  });
}

async function upsertCompletedActivity(input: {
  sessionId: string;
  workflowItemId: string;
  orderId: string;
  mainOrderId: string | null;
  activityType: "production" | "qc";
  startedAt: Date;
  endedAt: Date;
  durationSeconds: number;
  fileName: string | null;
  orderFolderName: string;
}) {
  if (input.durationSeconds <= 0) return;

  const existing = await prisma.overtimeActivity.findFirst({
    where: {
      overtimeSessionId: input.sessionId,
      workflowItemId: input.workflowItemId,
      activityType: input.activityType,
      isLive: false,
    },
  });

  if (existing) {
    await prisma.overtimeActivity.update({
      where: { id: existing.id },
      data: {
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        durationSeconds: input.durationSeconds,
        fileName: input.fileName,
        orderFolderName: input.orderFolderName,
      },
    });
  } else {
    await prisma.overtimeActivity.create({
      data: {
        overtimeSessionId: input.sessionId,
        workflowItemId: input.workflowItemId,
        orderId: input.orderId,
        mainOrderId: input.mainOrderId,
        activityType: input.activityType,
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        durationSeconds: input.durationSeconds,
        fileName: input.fileName,
        orderFolderName: input.orderFolderName,
        isLive: false,
      },
    });
  }

  await recalcSessionTotals(input.sessionId);
}

export async function processOvertimeForWorkflowItem(workflowItemId: string): Promise<void> {
  const item = await prisma.workflowItem.findUnique({
    where: { id: workflowItemId },
    include: { order: { select: { id: true, folderName: true, mainOrderId: true } } },
  });
  if (!item || !item.order) return;

  const orderId = item.order.id;
  const mainOrderId = item.order.mainOrderId;
  const orderFolderName = item.order.folderName;

  if (item.designerName && item.inProgressAt && item.needQcAt && item.editDurationSeconds != null) {
    const employeeId = employeeIdFromAssignmentLabel(item.designerName);
    if (employeeId) {
      const bounds = await resolveScheduledEndForEmployee(
        employeeId,
        item.designerName,
        item.inProgressAt
      );
      const otSeconds = overtimeSecondsAfterScheduledEnd(
        item.inProgressAt,
        item.needQcAt,
        bounds.scheduledEndAt
      );
      if (otSeconds > 0) {
        const session = await findOrCreateSession(bounds, bounds.scheduledEndAt, "auto");
        await upsertCompletedActivity({
          sessionId: session.id,
          workflowItemId: item.id,
          orderId,
          mainOrderId,
          activityType: "production",
          startedAt: item.inProgressAt,
          endedAt: item.needQcAt,
          durationSeconds: otSeconds,
          fileName: item.needQcFileName ?? item.rawFileName,
          orderFolderName,
        });
        publishEvent("overtime_updated", { sessionId: session.id, employeeId });
      }
    }
  }

  if (item.qcName && item.qcInProgressAt && item.completedAt && item.qcDurationSeconds != null) {
    const employeeId = employeeIdFromAssignmentLabel(item.qcName);
    if (employeeId) {
      const bounds = await resolveScheduledEndForEmployee(
        employeeId,
        item.qcName,
        item.qcInProgressAt
      );
      const otSeconds = overtimeSecondsAfterScheduledEnd(
        item.qcInProgressAt,
        item.completedAt,
        bounds.scheduledEndAt
      );
      if (otSeconds > 0) {
        const session = await findOrCreateSession(bounds, bounds.scheduledEndAt, "auto");
        await upsertCompletedActivity({
          sessionId: session.id,
          workflowItemId: item.id,
          orderId,
          mainOrderId,
          activityType: "qc",
          startedAt: item.qcInProgressAt,
          endedAt: item.completedAt,
          durationSeconds: otSeconds,
          fileName: item.completedFileName ?? item.needQcFileName ?? item.rawFileName,
          orderFolderName,
        });
        publishEvent("overtime_updated", { sessionId: session.id, employeeId });
      }
    }
  }
}

async function refreshLiveOvertimeMarkersNow(now: Date): Promise<void> {
  const shifts = await getShifts();
  const shift = getCurrentShiftFromHour(now.getHours(), shifts);
  if (!shift) return;
  const floorWindow = getShiftWindow(now, shift);

  const liveItems = await prisma.workflowItem.findMany({
    where: {
      status: { in: ["in_progress", "qc_in_progress"] },
      OR: [{ designerName: { not: null } }, { qcName: { not: null } }],
    },
    include: { order: { select: { id: true, folderName: true, mainOrderId: true } } },
  });

  for (const item of liveItems) {
    const isProduction = item.status === "in_progress" && item.designerName;
    const label = isProduction ? item.designerName! : item.qcName;
    const segmentStart = isProduction
      ? (item.inProgressAt ?? item.claimedAt)
      : (item.qcInProgressAt ?? item.inQcAt);
    if (!label || !segmentStart || !item.order) continue;

    const employeeId = employeeIdFromAssignmentLabel(label);
    if (!employeeId) continue;

    const bounds = await resolveScheduledEndForEmployee(employeeId, label, segmentStart, floorWindow);
    if (now <= bounds.scheduledEndAt) continue;

    const otSeconds = overtimeSecondsAfterScheduledEnd(segmentStart, now, bounds.scheduledEndAt);
    if (otSeconds <= 0) continue;

    const session = await findOrCreateSession(bounds, bounds.scheduledEndAt, "auto");
    const activityType = isProduction ? "production" : "qc";

    const existingLive = await prisma.overtimeActivity.findFirst({
      where: {
        overtimeSessionId: session.id,
        workflowItemId: item.id,
        activityType,
        isLive: true,
      },
    });

    if (existingLive) {
      await prisma.overtimeActivity.update({
        where: { id: existingLive.id },
        data: { endedAt: now, durationSeconds: otSeconds },
      });
    } else {
      await prisma.overtimeActivity.create({
        data: {
          overtimeSessionId: session.id,
          workflowItemId: item.id,
          orderId: item.order.id,
          mainOrderId: item.order.mainOrderId,
          activityType,
          startedAt: bounds.scheduledEndAt,
          endedAt: now,
          durationSeconds: otSeconds,
          fileName: item.rawFileName,
          orderFolderName: item.order.folderName,
          isLive: true,
        },
      });
    }
  }
}

/** Refresh live OT markers for in-progress work past scheduled end (monitoring only). */
export async function refreshLiveOvertimeMarkers(now = new Date()): Promise<void> {
  const nowMs = now.getTime();
  if (liveOvertimeRefreshPromise) return liveOvertimeRefreshPromise;
  if (nowMs - lastLiveOvertimeRefreshAt < LIVE_OVERTIME_REFRESH_MIN_INTERVAL_MS) return;

  lastLiveOvertimeRefreshAt = nowMs;
  liveOvertimeRefreshPromise = refreshLiveOvertimeMarkersNow(now).finally(() => {
    liveOvertimeRefreshPromise = null;
  });
  return liveOvertimeRefreshPromise;
}

export async function getOvertimeSessionsForWorkDate(workDate: string) {
  return prisma.overtimeSession.findMany({
    where: { workDate },
    include: {
      activities: {
        orderBy: { startedAt: "desc" },
        take: 20,
      },
    },
    orderBy: [{ status: "asc" }, { overtimeStartedAt: "desc" }],
  });
}

export async function endOvertimeSession(
  sessionId: string,
  audit?: { actorUserId: string; actorName?: string | null; requestId: string; reason?: string | null }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const session = await tx.overtimeSession.findUnique({ where: { id: sessionId } });
    if (!session || session.status === "approved") return null;
    await tx.overtimeActivity.deleteMany({
      where: { overtimeSessionId: sessionId, isLive: true },
    });
    await recalcSessionTotalsWithDb(tx, sessionId);
    const result = await tx.overtimeSession.update({
      where: { id: sessionId },
      data: {
        status: "ended",
        overtimeEndedAt: new Date(),
      },
      include: { activities: { orderBy: { startedAt: "desc" } } },
    });
    if (audit) {
      await recordAuditEventInTransaction(tx, {
        eventType: "overtime.ended",
        entityType: "OvertimeSession",
        entityId: sessionId,
        actorUserId: audit.actorUserId,
        actorName: audit.actorName,
        source: "api.overtime",
        correlationId: audit.requestId,
        requestId: audit.requestId,
        reason: audit.reason,
        previousStatus: session.status,
        newStatus: result.status,
        previousState: { status: session.status, overtimeEndedAt: session.overtimeEndedAt },
        newState: { status: result.status, overtimeEndedAt: result.overtimeEndedAt },
      });
    }
    return result;
  });
  if (!updated) return null;
  publishEvent("overtime_updated", { sessionId });
  return updated;
}

export async function approveOvertimeSession(
  sessionId: string,
  approvedById: string,
  notes?: string,
  audit?: { actorName?: string | null; requestId: string; reason?: string | null }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const session = await tx.overtimeSession.findUnique({ where: { id: sessionId } });
    if (!session) return null;
    await tx.overtimeActivity.deleteMany({
      where: { overtimeSessionId: sessionId, isLive: true },
    });
    await recalcSessionTotalsWithDb(tx, sessionId);
    const result = await tx.overtimeSession.update({
      where: { id: sessionId },
      data: {
        status: "approved",
        approvedById,
        approvedAt: new Date(),
        overtimeEndedAt: session.overtimeEndedAt ?? new Date(),
        notes: notes ?? session.notes,
      },
      include: { activities: { orderBy: { startedAt: "desc" } } },
    });
    if (audit) {
      await recordAuditEventInTransaction(tx, {
        eventType: "overtime.approved",
        entityType: "OvertimeSession",
        entityId: sessionId,
        actorUserId: approvedById,
        actorName: audit.actorName,
        source: "api.overtime",
        correlationId: audit.requestId,
        requestId: audit.requestId,
        reason: audit.reason ?? notes ?? null,
        previousStatus: session.status,
        newStatus: result.status,
        previousState: { status: session.status, approvedAt: session.approvedAt },
        newState: { status: result.status, approvedAt: result.approvedAt },
      });
    }
    return result;
  });
  if (!updated) return null;
  publishEvent("overtime_updated", { sessionId });
  return updated;
}

export async function startManualOvertimeSession(employeeId: string, employeeName: string) {
  const now = new Date();
  const bounds = await resolveScheduledEndForEmployee(employeeId, employeeName, now);
  const existing = await prisma.overtimeSession.findFirst({
    where: { employeeId, workDate: bounds.workDate, status: "active" },
  });
  if (existing) return existing;

  const session = await prisma.overtimeSession.create({
    data: {
      employeeId,
      employeeName,
      workDate: bounds.workDate,
      scheduledShiftId: bounds.scheduledShiftId,
      scheduledStartAt: bounds.scheduledStartAt,
      scheduledEndAt: bounds.scheduledEndAt,
      overtimeStartedAt: now,
      status: "active",
      startMode: "manual",
    },
  });
  publishEvent("overtime_updated", { sessionId: session.id, employeeId });
  return session;
}

export function serializeOvertimeSession(session: Awaited<ReturnType<typeof getOvertimeSessionsForWorkDate>>[number]) {
  return {
    id: session.id,
    employeeId: session.employeeId,
    employeeName: session.employeeName,
    workDate: session.workDate,
    scheduledShiftId: session.scheduledShiftId,
    scheduledStartAt: session.scheduledStartAt.toISOString(),
    scheduledEndAt: session.scheduledEndAt.toISOString(),
    overtimeStartedAt: session.overtimeStartedAt.toISOString(),
    overtimeEndedAt: session.overtimeEndedAt?.toISOString() ?? null,
    status: session.status,
    startMode: session.startMode,
    totalProductionSeconds: session.totalProductionSeconds,
    totalQcSeconds: session.totalQcSeconds,
    totalOvertimeSeconds: session.totalOvertimeSeconds,
    approvedById: session.approvedById,
    approvedAt: session.approvedAt?.toISOString() ?? null,
    notes: session.notes,
    activities: session.activities.map((a) => ({
      id: a.id,
      activityType: a.activityType,
      startedAt: a.startedAt.toISOString(),
      endedAt: a.endedAt?.toISOString() ?? null,
      durationSeconds: a.durationSeconds,
      fileName: a.fileName,
      orderFolderName: a.orderFolderName,
      orderId: a.orderId,
      mainOrderId: a.mainOrderId,
      isLive: a.isLive,
    })),
  };
}
