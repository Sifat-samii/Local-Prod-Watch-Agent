import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { getShifts } from "./analytics";
import {
  getShiftWindowForWorkDate,
  itemTouchesWindow,
  workflowItemTouchesWindowWhere,
} from "./performance-report";
import type { ShiftWindow } from "./shift-window";
import { computeQcDurationSeconds } from "./workflow-transitions";
import type { TimePauseInterval } from "./order-time-pause";
import { getDesignerFolderFromPath } from "./folder-utils";
import {
  buildCategoryTimeReport,
  buildMainOrderTimeReport,
  resolveOrderTargetTimes,
  type CategoryTimeReport,
  type MainOrderTimeReport,
  type TimeTrackingItemInput,
} from "./time-tracking";

export type TimeTrackingReportFilters = {
  fromDate?: string | null;
  toDate?: string | null;
  shiftIds?: string[];
};

type ResolvedTimeTrackingFilters = {
  windows: Array<Pick<ShiftWindow, "windowStart" | "windowEnd">>;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateOnly(value: string | null | undefined): value is string {
  if (!value || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function datesBetween(fromDate: string, toDate: string): string[] {
  const [fromYear, fromMonth, fromDay] = fromDate.split("-").map(Number);
  const [toYear, toMonth, toDay] = toDate.split("-").map(Number);
  const start = new Date(fromYear, fromMonth - 1, fromDay);
  const end = new Date(toYear, toMonth - 1, toDay);
  if (start > end) return datesBetween(toDate, fromDate);

  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    dates.push(
      `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(
        cursor.getDate()
      ).padStart(2, "0")}`
    );
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

async function resolveTimeTrackingFilters(
  filters?: TimeTrackingReportFilters
): Promise<ResolvedTimeTrackingFilters> {
  const from = filters?.fromDate?.trim() || null;
  const to = filters?.toDate?.trim() || null;
  if (!from && !to) return { windows: [] };
  if ((from && !isValidDateOnly(from)) || (to && !isValidDateOnly(to))) {
    throw new Error("Invalid date range");
  }

  const fromDate = from ?? to!;
  const toDate = to ?? from!;
  const shiftIds = [...new Set(filters?.shiftIds?.filter(Boolean) ?? [])];
  const dates = datesBetween(fromDate, toDate);

  if (shiftIds.length === 0) {
    return {
      windows: dates.map((date) => {
        const [year, month, day] = date.split("-").map(Number);
        const windowStart = new Date(year, month - 1, day, 0, 0, 0, 0);
        const windowEnd = new Date(windowStart);
        windowEnd.setDate(windowEnd.getDate() + 1);
        return { windowStart, windowEnd };
      }),
    };
  }

  const shifts = await getShifts();
  const selectedShifts = shifts.filter((shift) => shiftIds.includes(shift.id));
  if (selectedShifts.length === 0) throw new Error("Invalid shift selection");
  return {
    windows: dates.flatMap((date) =>
      selectedShifts.map((shift) => getShiftWindowForWorkDate(shift, date))
    ),
  };
}

function itemMatchesWindows(
  item: Pick<
    TimeTrackingItemInput,
    | "inProgressAt"
    | "needQcAt"
    | "qcInProgressAt"
    | "inQcAt"
    | "completedAt"
    | "finalQcAt"
    | "finalQcCompletedAt"
  >,
  windows: ResolvedTimeTrackingFilters["windows"]
): boolean {
  if (windows.length === 0) return true;
  const now = new Date();
  return windows.some((window) =>
    itemTouchesWindow(
      {
        ...item,
        inProgressAt: item.inProgressAt ?? null,
        qcInProgressAt: item.qcInProgressAt ?? item.inQcAt ?? null,
      },
      window,
      now
    )
  );
}

function workflowItemWindowWhere(
  windows: ResolvedTimeTrackingFilters["windows"]
): Prisma.WorkflowItemWhereInput | undefined {
  if (windows.length === 0) return undefined;
  return { OR: windows.map((window) => workflowItemTouchesWindowWhere(window)) };
}

const workflowItemSelect = {
  id: true,
  baseName: true,
  rawFileName: true,
  designerName: true,
  qcName: true,
  editDurationSeconds: true,
  qcDurationSeconds: true,
  inProgressAt: true,
  qcInProgressAt: true,
  inQcAt: true,
  needQcAt: true,
  completedAt: true,
  finalQcAt: true,
  finalQcCompletedAt: true,
  durationInferred: true,
  status: true,
  hasFinalQc: true,
  isReference: true,
  fileEvents: {
    where: { eventType: { in: ["in_progress", "need_qc", "qc_in_progress", "completed"] } },
    select: { id: true, eventType: true, shiftId: true, occurredAt: true, filePath: true },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
  },
  workflowTransitionEvents: {
    where: { nextStatus: { in: ["in_progress", "need_qc"] } },
    select: {
      id: true,
      previousStatus: true,
      nextStatus: true,
      actorName: true,
      occurredAt: true,
      isInferred: true,
    },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
  },
  qualityReviewAttempts: {
    where: { stage: { in: ["qc1", "qc2"] } },
    select: {
      stage: true,
      attemptNumber: true,
      reviewerName: true,
      startedAt: true,
      resolvedAt: true,
      outcome: true,
      isInferred: true,
      reviewerUser: { select: { username: true } },
    },
    orderBy: [{ stage: "asc" }, { attemptNumber: "asc" }],
  },
  correctionLogs: {
    select: {
      correctionNumber: true,
      reclaimedByDesigner: true,
      reclaimedAt: true,
      correctionDurationSeconds: true,
    },
    orderBy: { correctionNumber: "asc" },
  },
} satisfies Prisma.WorkflowItemSelect;

type SelectedWorkflowItem = Prisma.WorkflowItemGetPayload<{ select: typeof workflowItemSelect }>;

function mapWorkflowItem(
  item: SelectedWorkflowItem,
  fallbackShiftId: string | null,
  orderFolderPath: string,
  pauses: TimePauseInterval[] = []
): TimeTrackingItemInput {
  const inferredQcDuration =
    item.qcDurationSeconds ??
    computeQcDurationSeconds(
      item.qcInProgressAt ?? item.inQcAt,
      item.completedAt ?? item.finalQcAt ?? item.finalQcCompletedAt,
      pauses
    );
  const eventAt = (eventType: string, at: Date | null) => {
    if (!at) return null;
    return [...item.fileEvents]
      .filter((event) => event.eventType === eventType)
      .sort(
        (a, b) =>
          Math.abs(a.occurredAt.getTime() - at.getTime()) -
          Math.abs(b.occurredAt.getTime() - at.getTime())
      )[0] ?? null;
  };
  const shiftAt = (eventType: string, at: Date | null): string | null => {
    if (!at) return fallbackShiftId;
    return eventAt(eventType, at)?.shiftId ?? fallbackShiftId;
  };

  const productionAttempts = [] as NonNullable<TimeTrackingItemInput["stageAttempts"]>;
  const transitions = [...item.workflowTransitionEvents].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id)
  );
  const productionMilestones =
    transitions.length > 0
      ? transitions
      : item.fileEvents
          .filter((event) => event.eventType === "in_progress" || event.eventType === "need_qc")
          .map((event) => ({
            id: event.id,
            previousStatus: "legacy_event",
            nextStatus: event.eventType,
            actorName: null,
            occurredAt: event.occurredAt,
            isInferred: false,
          }))
          .sort(
            (a, b) =>
              a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id)
          );
  let productionAttemptNumber = 0;
  let correctionCycleCounter = 0;
  for (let index = 0; index < productionMilestones.length; index++) {
    const start = productionMilestones[index]!;
    if (start.nextStatus !== "in_progress") continue;
    productionAttemptNumber++;
    const end = productionMilestones.slice(index + 1).find(
      (transition) =>
        transition.nextStatus === "need_qc" || transition.nextStatus === "in_progress"
    );
    const startEvent = eventAt("in_progress", start.occurredAt);
    // Only real Need Correction pickups are correction cycles.
    // Need QC undo/resubmit creates another in_progress but must not get a Correction tag.
    const isCorrectionPickup = start.previousStatus === "need_correction";
    if (isCorrectionPickup) correctionCycleCounter++;
    productionAttempts.push({
      workflowItemId: item.id,
      stage: "production",
      attemptNumber: productionAttemptNumber,
      correctionCycle: isCorrectionPickup ? correctionCycleCounter : 0,
      employeeName:
        (startEvent?.filePath
          ? getDesignerFolderFromPath(orderFolderPath, startEvent.filePath)
          : null) ?? start.actorName ?? item.designerName,
      shiftId: shiftAt("in_progress", start.occurredAt),
      startedAt: start.occurredAt,
      completedAt: end?.nextStatus === "need_qc" ? end.occurredAt : null,
      completionStatus: end?.nextStatus === "need_qc" ? "need_qc" : null,
      reliable: !start.isInferred && (end == null || !end.isInferred),
    });
  }

  for (const correction of item.correctionLogs) {
    const attemptNumber = correction.correctionNumber + 1;
    if (productionAttempts.some((attempt) => attempt.attemptNumber === attemptNumber)) {
      // Ensure transition-built attempts that match a correction log are tagged.
      const existing = productionAttempts.find((attempt) => attempt.attemptNumber === attemptNumber);
      if (existing && (existing.correctionCycle ?? 0) === 0) {
        existing.correctionCycle = correction.correctionNumber;
      }
      continue;
    }
    const completedAt =
      correction.reclaimedAt && correction.correctionDurationSeconds != null
        ? new Date(correction.reclaimedAt.getTime() + correction.correctionDurationSeconds * 1000)
        : null;
    productionAttempts.push({
      workflowItemId: item.id,
      stage: "production",
      attemptNumber,
      correctionCycle: correction.correctionNumber,
      employeeName: correction.reclaimedByDesigner ?? item.designerName,
      shiftId: shiftAt("in_progress", correction.reclaimedAt),
      startedAt: correction.reclaimedAt,
      completedAt,
      completionStatus: completedAt ? "need_qc" : null,
      reliable: false,
    });
  }

  // Mark production attempts whose start matches a correction reclaim as correction cycles
  // (covers file-event legacy history without previousStatus).
  for (const attempt of productionAttempts) {
    if ((attempt.correctionCycle ?? 0) > 0 || !attempt.startedAt) continue;
    const matched = item.correctionLogs.find(
      (log) =>
        log.reclaimedAt != null &&
        Math.abs(log.reclaimedAt.getTime() - attempt.startedAt!.getTime()) <= 60_000
    );
    if (matched) attempt.correctionCycle = matched.correctionNumber;
  }

  const qualityAttempts: NonNullable<TimeTrackingItemInput["stageAttempts"]> =
    item.qualityReviewAttempts.map((attempt) => {
      const stage = attempt.stage === "qc2" ? ("qc2" as const) : ("qc1" as const);
      const startedAt =
        stage === "qc2" ? attempt.startedAt ?? item.finalQcAt : attempt.startedAt;
      return {
        workflowItemId: item.id,
        stage,
        attemptNumber: attempt.attemptNumber,
        correctionCycle: Math.max(0, attempt.attemptNumber - 1),
        employeeName:
          attempt.reviewerName ??
          attempt.reviewerUser?.username ??
          (stage === "qc1" ? item.qcName : "QC2"),
        shiftId: shiftAt(stage === "qc1" ? "qc_in_progress" : "final_qc", startedAt),
        startedAt,
        completedAt: attempt.resolvedAt,
        completionStatus: attempt.outcome,
        reliable: !attempt.isInferred,
      };
    });
  if (item.status === "qc_in_progress") {
    const nextAttemptNumber =
      Math.max(
        0,
        ...qualityAttempts
          .filter((attempt) => attempt.stage === "qc1")
          .map((attempt) => attempt.attemptNumber)
      ) + 1;
    qualityAttempts.push({
      workflowItemId: item.id,
      stage: "qc1",
      attemptNumber: nextAttemptNumber,
      correctionCycle: Math.max(0, nextAttemptNumber - 1),
      employeeName: item.qcName,
      shiftId: shiftAt("qc_in_progress", item.qcInProgressAt ?? item.inQcAt),
      startedAt: item.qcInProgressAt ?? item.inQcAt,
      completedAt: null,
      completionStatus: null,
      reliable: true,
    });
  }

  return {
    id: item.id,
    baseName: item.baseName,
    rawFileName: item.rawFileName,
    designerName: item.designerName,
    qcName: item.qcName,
    editDurationSeconds: item.editDurationSeconds,
    qcDurationSeconds: inferredQcDuration,
    inProgressAt: item.inProgressAt,
    qcInProgressAt: item.qcInProgressAt,
    inQcAt: item.inQcAt,
    needQcAt: item.needQcAt,
    completedAt: item.completedAt,
    finalQcAt: item.finalQcAt,
    finalQcCompletedAt: item.finalQcCompletedAt,
    durationInferred:
      item.durationInferred || (item.qcDurationSeconds == null && inferredQcDuration != null),
    status: item.status,
    hasFinalQc: item.hasFinalQc,
    shiftId: fallbackShiftId,
    correctionCount: Math.max(
      item.correctionLogs.length,
      item.qualityReviewAttempts.filter(
        (attempt) => attempt.stage === "qc1" && attempt.outcome === "rejected"
      ).length
    ),
    stageAttempts: [...productionAttempts, ...qualityAttempts],
  };
}

function resolveOrderTarget(order: {
  avgEditMinutes: number;
  productionMinutesPerImage: number | null;
  qcMinutesPerImage: number | null;
}) {
  return resolveOrderTargetTimes(order);
}

const timeReportOrderInclude = {
  assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
  assignedQcs: { select: { id: true } },
  timePauses: {
    select: { pausedAt: true, resumedAt: true },
    orderBy: { pausedAt: "asc" as const },
  },
  workflowItems: {
    where: { isReference: false },
    select: workflowItemSelect,
    orderBy: { baseName: "asc" },
  },
} satisfies Prisma.OrderInclude;

type TimeReportOrder = Prisma.OrderGetPayload<{ include: typeof timeReportOrderInclude }>;

type MainOrderReportHeader = {
  id: string;
  mainFolderName: string;
  clientName: string | null;
  readyToUploadAt: Date | null;
};

export async function getCategoryTimeReport(
  orderId: string,
  filters?: TimeTrackingReportFilters
): Promise<CategoryTimeReport | null> {
  const resolvedFilters = await resolveTimeTrackingFilters(filters);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
      assignedQcs: { select: { id: true } },
      timePauses: {
        select: { pausedAt: true, resumedAt: true },
        orderBy: { pausedAt: "asc" },
      },
      mainOrder: {
        select: {
          id: true,
          readyToUploadAt: true,
        },
      },
    },
  });

  if (!order) return null;
  const windowWhere = workflowItemWindowWhere(resolvedFilters.windows);

  const workflowItems = await prisma.workflowItem.findMany({
    where: {
      orderId,
      isReference: false,
      ...(windowWhere ? { AND: [windowWhere] } : {}),
    },
    select: workflowItemSelect,
    orderBy: { baseName: "asc" },
  });

  const items = workflowItems
    .map((item) => mapWorkflowItem(item, order.shiftId, order.folderPath, order.timePauses))
    .filter((item) => itemMatchesWindows(item, resolvedFilters.windows));
  const target = resolveOrderTarget({
    avgEditMinutes: order.avgEditMinutes,
    productionMinutesPerImage: order.productionMinutesPerImage,
    qcMinutesPerImage: order.qcMinutesPerImage,
  });

  // Prefer main-order Ready to Upload; fall back to orphan category Ready.
  const readyToUploadAt = order.mainOrder?.readyToUploadAt ?? order.readyToUploadAt ?? null;

  return buildCategoryTimeReport({
    orderId: order.id,
    folderName: order.folderName,
    imageCategory: order.imageCategory,
    totalImageCount: resolvedFilters.windows.length > 0 ? items.length : order.totalImageCount,
    status: order.status,
    assignedDesigners: order.assignedDesigners.map((designer) => designer.designerName),
    assignedQcCount: order.assignedQcs.length,
    target,
    items,
    readyToUploadAt,
  });
}

function buildMainOrderReport(
  mainOrder: MainOrderReportHeader,
  orders: TimeReportOrder[],
  options?: { filtered?: boolean }
): MainOrderTimeReport {
  const categories = orders.map((order) => ({
    orderId: order.id,
    folderName: order.folderName,
    imageCategory: order.imageCategory,
    totalImageCount: options?.filtered ? order.workflowItems.length : order.totalImageCount,
    avgEditMinutes: order.avgEditMinutes,
    status: order.status,
    assignedDesigners: order.assignedDesigners.map((designer) => designer.designerName),
    assignedQcCount: order.assignedQcs.length,
    target: resolveOrderTarget({
      avgEditMinutes: order.avgEditMinutes,
      productionMinutesPerImage: order.productionMinutesPerImage,
      qcMinutesPerImage: order.qcMinutesPerImage,
    }),
    items: order.workflowItems.map((item) =>
      mapWorkflowItem(item, order.shiftId, order.folderPath, order.timePauses)
    ),
  }));

  const report = buildMainOrderTimeReport({
    mainOrderId: mainOrder.id,
    mainFolderName: mainOrder.mainFolderName,
    clientName: mainOrder.clientName,
    readyToUploadAt: mainOrder.readyToUploadAt,
    categories,
  });

  return report;
}

/** Batch loader used by client analytics to avoid one full report query per main order. */
export async function getMainOrderTimeReports(
  mainOrderIds: string[],
  filters?: TimeTrackingReportFilters
): Promise<Map<string, MainOrderTimeReport>> {
  const ids = [...new Set(mainOrderIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const resolvedFilters = await resolveTimeTrackingFilters(filters);
  const windowWhere = workflowItemWindowWhere(resolvedFilters.windows);

  const mainOrders = await prisma.mainOrder.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      mainFolderName: true,
      clientName: true,
      readyToUploadAt: true,
    },
  });

  const orders = await prisma.order.findMany({
    where: { mainOrderId: { in: mainOrders.map((mainOrder) => mainOrder.id) } },
    include: {
      ...timeReportOrderInclude,
      workflowItems: {
        select: workflowItemSelect,
        orderBy: { baseName: "asc" },
        where: {
          isReference: false,
          ...(windowWhere ?? {}),
        },
      },
    },
    orderBy: [{ mainOrderId: "asc" }, { orderCategoryName: "asc" }],
  });
  const ordersByMainOrder = new Map<string, TimeReportOrder[]>();
  for (const order of orders) {
    if (!order.mainOrderId) continue;
    const grouped = ordersByMainOrder.get(order.mainOrderId) ?? [];
    grouped.push(order);
    ordersByMainOrder.set(order.mainOrderId, grouped);
  }

  return new Map(
    mainOrders.map((mainOrder) => [
      mainOrder.id,
      buildMainOrderReport(mainOrder, ordersByMainOrder.get(mainOrder.id) ?? [], {
        filtered: resolvedFilters.windows.length > 0,
      }),
    ])
  );
}

export async function getMainOrderTimeReport(
  mainOrderId: string,
  filters?: TimeTrackingReportFilters
): Promise<MainOrderTimeReport | null> {
  const reports = await getMainOrderTimeReports([mainOrderId], filters);
  return reports.get(mainOrderId) ?? null;
}

export type MainOrderTimeTrackingListItem = {
  id: string;
  mainFolderName: string;
  clientName: string | null;
  status: string;
  readyToUploadAt: Date | null;
  categoryOrders: Array<{
    id: string;
    folderName: string;
    orderCategoryName: string | null;
    imageCategory: string | null;
  }>;
  _count: { categoryOrders: number };
};

export async function listMainOrdersForTimeTracking(
  filters?: TimeTrackingReportFilters
): Promise<MainOrderTimeTrackingListItem[]> {
  const resolvedFilters = await resolveTimeTrackingFilters(filters);
  const windowWhere = workflowItemWindowWhere(resolvedFilters.windows);
  return prisma.mainOrder.findMany({
    where: windowWhere
      ? {
          categoryOrders: {
            some: {
              workflowItems: {
                some: windowWhere,
              },
            },
          },
        }
      : undefined,
    orderBy: { registeredAt: "desc" },
    select: {
      id: true,
      mainFolderName: true,
      clientName: true,
      status: true,
      readyToUploadAt: true,
      categoryOrders: {
        select: {
          id: true,
          folderName: true,
          orderCategoryName: true,
          imageCategory: true,
        },
        orderBy: { orderCategoryName: "asc" },
      },
      _count: { select: { categoryOrders: true } },
    },
  });
}
