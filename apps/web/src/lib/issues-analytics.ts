import { prisma } from "./db";
import { isWithinWindow } from "./shift-window";
import type { ParsedAdminFilters } from "./admin-filters";

export type IssueKind = "revert" | "correction" | "flag" | "wrong_folder";

export type IssueRow = {
  id: string;
  kind: IssueKind;
  type: string;
  severity: "critical" | "warning" | "info";
  title: string;
  details: string;
  fileName: string;
  orderId: string;
  orderFolderName: string;
  mainOrderId: string | null;
  employeeName: string | null;
  occurredAt: string;
  reviewed: boolean;
  ageHours: number;
};

export type IssuesHourlyBucket = {
  label: string;
  hourStart: string;
  reverts: number;
  corrections: number;
  flags: number;
  wrongFolder: number;
  total: number;
};

export type IssuesReport = {
  filters: {
    workDate: string;
    shiftId: string;
    shiftName: string;
    windowStart: string;
    windowEnd: string;
    isLive: boolean;
  };
  kpis: {
    reverts: number;
    corrections: number;
    wrongFolder: number;
    missingTarget: number;
    unreviewedReverts: number;
    openFlags: number;
    total: number;
  };
  hourlySeries: IssuesHourlyBucket[];
  items: IssueRow[];
  reviewQueue: IssueRow[];
  generatedAt: string;
};

function roundAgeHours(at: Date, now: Date): number {
  return Math.round(((now.getTime() - at.getTime()) / 3_600_000) * 10) / 10;
}

function flagSeverity(flagType: string): "critical" | "warning" | "info" {
  if (flagType === "critical_error") return "critical";
  if (flagType === "missing_target_time" || flagType === "wrong_folder") return "warning";
  return "info";
}

export function buildIssuesHourlySeries(
  items: Array<{ occurredAt: Date; kind: IssueKind }>,
  window: { windowStart: Date; windowEnd: Date }
): IssuesHourlyBucket[] {
  const buckets: IssuesHourlyBucket[] = [];
  const cursor = new Date(window.windowStart);
  cursor.setMinutes(0, 0, 0);

  while (cursor < window.windowEnd) {
    const hourEnd = new Date(cursor);
    hourEnd.setHours(hourEnd.getHours() + 1);

    const inHour = items.filter(
      (item) => item.occurredAt >= cursor && item.occurredAt < hourEnd
    );

    const reverts = inHour.filter((i) => i.kind === "revert").length;
    const corrections = inHour.filter((i) => i.kind === "correction").length;
    const flags = inHour.filter((i) => i.kind === "flag").length;
    const wrongFolder = inHour.filter((i) => i.kind === "wrong_folder").length;

    buckets.push({
      label: `${cursor.getHours().toString().padStart(2, "0")}:00`,
      hourStart: cursor.toISOString(),
      reverts,
      corrections,
      flags,
      wrongFolder,
      total: reverts + corrections + flags + wrongFolder,
    });

    cursor.setHours(cursor.getHours() + 1);
  }

  return buckets;
}

export function filterIssuesByType(items: IssueRow[], typeFilter?: string | null): IssueRow[] {
  if (!typeFilter || typeFilter === "all") return items;
  return items.filter((item) => item.kind === typeFilter || item.type === typeFilter);
}

export async function buildIssuesReport(
  parsed: ParsedAdminFilters,
  options?: { typeFilter?: string | null; now?: Date }
): Promise<IssuesReport | null> {
  if (!parsed.shiftWindow || parsed.error) return null;

  const now = options?.now ?? new Date();
  const window = parsed.shiftWindow;
  const { windowStart, windowEnd } = window;

  const [revertLogs, correctionLogs, flags, wrongFolderItems, currentShift] =
    await Promise.all([
      prisma.fileRevertLog.findMany({
        where: { occurredAt: { gte: windowStart, lt: windowEnd } },
        include: {
          order: { select: { id: true, folderName: true, mainOrderId: true } },
        },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.correctionLog.findMany({
        where: { occurredAt: { gte: windowStart, lt: windowEnd } },
        include: {
          order: { select: { id: true, folderName: true, mainOrderId: true } },
        },
        orderBy: { occurredAt: "desc" },
      }),
      prisma.fileFlag.findMany({
        where: { createdAt: { gte: windowStart, lt: windowEnd } },
        include: {
          order: { select: { id: true, folderName: true, mainOrderId: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.workflowItem.findMany({
        where: {
          hasWrongFolderStatus: true,
          OR: [
            { inProgressAt: { gte: windowStart, lt: windowEnd } },
            { needQcAt: { gte: windowStart, lt: windowEnd } },
            { qcInProgressAt: { gte: windowStart, lt: windowEnd } },
          ],
        },
        include: {
          order: { select: { id: true, folderName: true, mainOrderId: true } },
        },
      }),
      prisma.shift.findFirst({ where: { id: parsed.filters.shiftId } }),
    ]);

  const missingTarget = flags.filter((f) => f.flagType === "missing_target_time").length;
  const unreviewedReverts = revertLogs.filter((r) => !r.reviewed).length;

  const timelineInputs: Array<{ occurredAt: Date; kind: IssueKind }> = [];

  const rows: IssueRow[] = [];

  for (const log of revertLogs) {
    timelineInputs.push({ occurredAt: log.occurredAt, kind: "revert" });
    rows.push({
      id: `revert-${log.id}`,
      kind: "revert",
      type: log.revertType === "qc" ? "qc_revert" : "designer_revert",
      severity: log.reviewed ? "info" : "warning",
      title: log.reviewed ? "Revert (reviewed)" : "Unreviewed revert",
      details: log.revertedByDesigner
        ? `Reverted by ${log.revertedByDesigner}`
        : `From ${log.previousStatus}`,
      fileName: log.fileName,
      orderId: log.order.id,
      orderFolderName: log.order.folderName,
      mainOrderId: log.order.mainOrderId,
      employeeName: log.revertedByDesigner,
      occurredAt: log.occurredAt.toISOString(),
      reviewed: log.reviewed,
      ageHours: roundAgeHours(log.occurredAt, now),
    });
  }

  for (const log of correctionLogs) {
    timelineInputs.push({ occurredAt: log.occurredAt, kind: "correction" });
    rows.push({
      id: `correction-${log.id}`,
      kind: "correction",
      type: "correction",
      severity: "warning",
      title: `Correction #${log.correctionNumber}`,
      details: [log.qcName, log.designerName].filter(Boolean).join(" · ") || log.fileName,
      fileName: log.fileName,
      orderId: log.order.id,
      orderFolderName: log.order.folderName,
      mainOrderId: log.order.mainOrderId,
      employeeName: log.qcName ?? log.designerName,
      occurredAt: log.occurredAt.toISOString(),
      reviewed: true,
      ageHours: roundAgeHours(log.occurredAt, now),
    });
  }

  for (const flag of flags) {
    timelineInputs.push({ occurredAt: flag.createdAt, kind: "flag" });
    rows.push({
      id: `flag-${flag.id}`,
      kind: "flag",
      type: flag.flagType,
      severity: flagSeverity(flag.flagType),
      title: flag.flagType.replace(/_/g, " "),
      details: flag.details,
      fileName: flag.fileName ?? "—",
      orderId: flag.order.id,
      orderFolderName: flag.order.folderName,
      mainOrderId: flag.order.mainOrderId,
      employeeName: null,
      occurredAt: flag.createdAt.toISOString(),
      reviewed: true,
      ageHours: roundAgeHours(flag.createdAt, now),
    });
  }

  for (const item of wrongFolderItems) {
    const at =
      item.wrongFolderAt ??
      item.needQcAt ??
      item.qcInProgressAt ??
      item.inProgressAt ??
      now;
    if (!isWithinWindow(at, window)) continue;
    timelineInputs.push({ occurredAt: at, kind: "wrong_folder" });
    rows.push({
      id: `wrong-folder-${item.id}`,
      kind: "wrong_folder",
      type: "wrong_folder",
      severity: "warning",
      title: "Wrong folder",
      details: item.wrongFolderDetails ?? item.rawFileName,
      fileName: item.rawFileName,
      orderId: item.order.id,
      orderFolderName: item.order.folderName,
      mainOrderId: item.order.mainOrderId,
      employeeName: item.designerName ?? item.qcName,
      occurredAt: at.toISOString(),
      reviewed: true,
      ageHours: roundAgeHours(at, now),
    });
  }

  rows.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const filtered = filterIssuesByType(rows, options?.typeFilter);
  const reviewQueue = rows.filter((row) => row.kind === "revert" && !row.reviewed);

  const liveWindow = currentShift
    ? {
        shift: {
          id: currentShift.id,
          name: currentShift.name,
          startHour: currentShift.startHour,
          endHour: currentShift.endHour,
        },
        windowStart,
        windowEnd,
        workDate: window.workDate,
      }
    : null;

  return {
    filters: {
      workDate: window.workDate,
      shiftId: parsed.filters.shiftId,
      shiftName: currentShift?.name ?? parsed.filters.shiftId,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      isLive: !!liveWindow && liveWindow.workDate === window.workDate,
    },
    kpis: {
      reverts: revertLogs.length,
      corrections: correctionLogs.length,
      wrongFolder: wrongFolderItems.length,
      missingTarget,
      unreviewedReverts,
      openFlags: flags.length,
      total: rows.length,
    },
    hourlySeries: buildIssuesHourlySeries(timelineInputs, window),
    items: filtered.slice(0, 200),
    reviewQueue: reviewQueue.slice(0, 50),
    generatedAt: now.toISOString(),
  };
}
