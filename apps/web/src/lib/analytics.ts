import { prisma } from "./db";
import {
  evaluateEditingPaceStatus,
  DEV_REPORT_BUCKET_MINUTES,
  getCurrentShiftFromHour,
  getRecentReportBuckets,
  type HourlyFileDetail,
  perFileArrow,
  type ShiftInfo,
} from "./performance";
import {
  employeeIdFromAssignmentLabel,
  normalizeEmployeeSearch,
  type EmployeeRecord,
} from "./employee-directory";
import { computeCategoryQcProgress, isQcCompletedItem } from "./order-progress";
import {
  buildPerformanceReport,
  type EmployeePerformanceRow,
} from "./performance-report";

export async function getShifts(): Promise<ShiftInfo[]> {
  const shifts = await prisma.shift.findMany({ orderBy: { startHour: "asc" } });
  return shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));
}

export async function getCurrentShift(): Promise<ShiftInfo | null> {
  const shifts = await getShifts();
  const now = new Date();
  return getCurrentShiftFromHour(now.getHours(), shifts);
}

export async function getHourlyReportForShift(shiftId: string, date?: Date) {
  const shift = await prisma.shift.findUnique({ where: { id: shiftId } });
  if (!shift) return null;

  const refDate = date ?? new Date();
  const buckets = getRecentReportBuckets(refDate);
  await refreshFiveMinutePerformanceRows(shiftId, buckets, refDate);

  const performances = await prisma.hourlyPerformance.findMany({
    where: {
      shiftId,
      hourStart: {
        gte: buckets[0]?.start,
        lt: buckets[buckets.length - 1]?.end,
      },
    },
    orderBy: [{ hourStart: "asc" }, { designerName: "asc" }],
  });

  const designers = [...new Set(performances.map((p) => p.designerName))];

  return {
    shift,
    buckets: buckets.map((b) => ({ ...b, start: b.start.toISOString(), end: b.end.toISOString() })),
    performances,
    designers,
    settings: {
      bucketMinutes: DEV_REPORT_BUCKET_MINUTES,
      bucketCount: buckets.length,
    },
  };
}

async function refreshFiveMinutePerformanceRows(
  shiftId: string,
  buckets: { start: Date; end: Date; label: string }[],
  now: Date
) {
  const firstBucket = buckets[0];
  const lastBucket = buckets[buckets.length - 1];
  if (!firstBucket || !lastBucket) return;

  const items = await prisma.workflowItem.findMany({
    where: {
      designerName: { not: null },
      OR: [{ inProgressAt: { not: null } }, { claimedAt: { not: null } }],
      order: { shiftId },
    },
    include: {
      order: {
        select: {
          id: true,
          folderName: true,
          clientName: true,
          avgEditMinutes: true,
        },
      },
    },
  });

  const rows = new Map<
    string,
    {
      shiftId: string;
      designerName: string;
      bucketStart: Date;
      details: HourlyFileDetail[];
    }
  >();

  for (const item of items) {
    if (!item.designerName) continue;
    const startedAt = item.inProgressAt ?? item.claimedAt;
    if (!startedAt) continue;

    const editingEndedAt = item.needQcAt ?? item.completedAt ?? null;
    const effectiveEnd = editingEndedAt ?? now;
    if (startedAt >= lastBucket.end || effectiveEnd < firstBucket.start) continue;

    for (const bucket of buckets) {
      if (startedAt >= bucket.end || effectiveEnd < bucket.start) continue;

      const compareEnd = effectiveEnd < bucket.end ? effectiveEnd : bucket.end;
      const overlapStart = startedAt > bucket.start ? startedAt : bucket.start;
      const elapsedMinutes = Math.max(0, (compareEnd.getTime() - startedAt.getTime()) / 60000);
      const bucketMinutes = Math.max(0, (compareEnd.getTime() - overlapStart.getTime()) / 60000);
      const avgMinutes = item.targetEditMinutes ?? (item.order.clientName ? null : item.order.avgEditMinutes);
      if (avgMinutes == null) continue;
      const paceStatus = evaluateEditingPaceStatus(avgMinutes, elapsedMinutes);
      const key = `${bucket.start.toISOString()}::${item.designerName}`;

      const row =
        rows.get(key) ??
        {
          shiftId,
          designerName: item.designerName,
          bucketStart: bucket.start,
          details: [],
        };

      row.details.push({
        fileName: item.needQcFileName ?? item.rawFileName,
        baseName: item.baseName,
        orderId: item.orderId,
        orderName: item.order.folderName,
        avgMinutes,
        inProgressMinutes: elapsedMinutes,
        bucketMinutes,
        overByMinutes: Math.max(0, elapsedMinutes - avgMinutes),
        startedAt: startedAt.toISOString(),
        endedAt: editingEndedAt?.toISOString() ?? null,
        currentStatus: item.status,
        paceStatus,
        arrow: perFileArrow(avgMinutes, elapsedMinutes),
        active: item.status === "in_progress",
      });
      rows.set(key, row);
    }
  }

  const activeRowKeys = [...rows.values()].map((row) => ({
    designerName: row.designerName,
    hourStart: row.bucketStart,
  }));

  await prisma.hourlyPerformance.deleteMany({
    where: {
      shiftId,
      hourStart: {
        gte: firstBucket.start,
        lt: lastBucket.end,
      },
      ...(activeRowKeys.length > 0
        ? {
            NOT: {
              OR: activeRowKeys,
            },
          }
        : {}),
    },
  });

  for (const row of rows.values()) {
    const totalAvg = row.details.reduce((sum, detail) => sum + detail.avgMinutes, 0);
    const totalInProgress = row.details.reduce((sum, detail) => sum + detail.inProgressMinutes, 0);
    const completedInBucket = row.details.filter((detail) => {
      if (!detail.endedAt) return false;
      const endedAt = new Date(detail.endedAt);
      return endedAt >= row.bucketStart && endedAt < new Date(row.bucketStart.getTime() + DEV_REPORT_BUCKET_MINUTES * 60 * 1000);
    }).length;
    const slowFiles = row.details.filter((detail) => detail.paceStatus === "slow").length;

    await prisma.hourlyPerformance.upsert({
      where: {
        shiftId_designerName_hourStart: {
          shiftId: row.shiftId,
          designerName: row.designerName,
          hourStart: row.bucketStart,
        },
      },
      create: {
        shiftId: row.shiftId,
        designerName: row.designerName,
        hourStart: row.bucketStart,
        filesCompleted: completedInBucket,
        totalAvgMinutes: totalAvg,
        totalInProgressMin: totalInProgress,
        status: evaluateEditingPaceStatus(totalAvg, totalInProgress),
        fileDetails: JSON.stringify(row.details),
        errorCount: slowFiles,
      },
      update: {
        filesCompleted: completedInBucket,
        totalAvgMinutes: totalAvg,
        totalInProgressMin: totalInProgress,
        status: evaluateEditingPaceStatus(totalAvg, totalInProgress),
        fileDetails: JSON.stringify(row.details),
        errorCount: slowFiles,
        computedAt: new Date(),
      },
    });
  }
}

export async function getOrderStats(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      workflowItems: { orderBy: { baseName: "asc" } },
      fileFlags: { orderBy: { createdAt: "desc" } },
      fileRevertLogs: { orderBy: { occurredAt: "desc" } },
      assignedDesigners: true,
      discoveredDesigners: true,
      workflowFolders: true,
    },
  });
  if (!order) return null;

  const completed = order.workflowItems.filter(isQcCompletedItem).length;
  const progress = computeCategoryQcProgress(order.workflowItems, order.totalImageCount);

  return {
    order,
    completed,
    progress,
    workflowItems: order.workflowItems,
    fileFlags: order.fileFlags,
    fileRevertLogs: order.fileRevertLogs,
  };
}

type EmployeeStatAccumulator = {
  employeeKey: string;
  employeeId: string | null;
  name: string;
  designation: string;
  displayName: string;
  designerName: string;
  filesCompleted: number;
  filesSubmittedToQc: number;
  activeFiles: number;
  qcFiles: number;
  qcCompleted: number;
  totalEditSeconds: number;
  totalQcSeconds: number;
  errors: number;
  slowHours: number;
  proActiveHours: number;
  orders: Set<string>;
};

function buildEmployeeStat(employee: EmployeeRecord): EmployeeStatAccumulator {
  const displayName = `${employee.name}_${employee.employeeId}_${employee.designation}`;
  return {
    employeeKey: employee.employeeId,
    employeeId: employee.employeeId,
    name: employee.name,
    designation: employee.designation,
    displayName,
    designerName: displayName,
    filesCompleted: 0,
    filesSubmittedToQc: 0,
    activeFiles: 0,
    qcFiles: 0,
    qcCompleted: 0,
    totalEditSeconds: 0,
    totalQcSeconds: 0,
    errors: 0,
    slowHours: 0,
    proActiveHours: 0,
    orders: new Set<string>(),
  };
}

function buildUnregisteredEmployeeStat(label: string): EmployeeStatAccumulator {
  return {
    employeeKey: `unregistered:${label}`,
    employeeId: employeeIdFromAssignmentLabel(label),
    name: label,
    designation: "Unregistered",
    displayName: label,
    designerName: label,
    filesCompleted: 0,
    filesSubmittedToQc: 0,
    activeFiles: 0,
    qcFiles: 0,
    qcCompleted: 0,
    totalEditSeconds: 0,
    totalQcSeconds: 0,
    errors: 0,
    slowHours: 0,
    proActiveHours: 0,
    orders: new Set<string>(),
  };
}

export async function getEmployeeStats(
  search?: string,
  options?: { shiftId?: string; workDate?: string; now?: Date }
) {
  if (options?.shiftId || options?.workDate) {
    const report = await buildPerformanceReport({
      shiftId: options.shiftId,
      workDate: options.workDate,
      now: options.now,
    });
    if (!report) return [];

    const query = normalizeEmployeeSearch(search ?? "");
    return report.employees
      .filter((employee) => {
        if (!query) return true;
        return [employee.employeeId ?? "", employee.name, employee.designation].some((value) =>
          normalizeEmployeeSearch(value).includes(query)
        );
      })
      .map((employee) => mapPerformanceEmployeeRow(employee))
      .sort((a, b) => {
        if (b.activityCount !== a.activityCount) return b.activityCount - a.activityCount;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      });
  }

  const employees = (await prisma.employee.findMany({
    orderBy: [{ name: "asc" }, { employeeId: "asc" }],
  })) as EmployeeRecord[];

  const byEmployee = new Map<string, EmployeeStatAccumulator>();
  for (const employee of employees) {
    byEmployee.set(employee.employeeId, buildEmployeeStat(employee));
  }

  const getStatForLabel = (label: string): EmployeeStatAccumulator => {
    const employeeId = employeeIdFromAssignmentLabel(label);
    if (employeeId && byEmployee.has(employeeId)) return byEmployee.get(employeeId)!;
    const key = `unregistered:${label}`;
    if (!byEmployee.has(key)) byEmployee.set(key, buildUnregisteredEmployeeStat(label));
    return byEmployee.get(key)!;
  };

  const items = await prisma.workflowItem.findMany({
    include: { order: true, fileFlags: true },
  });

  for (const item of items) {
    const isError = item.status === "error_file_name" || item.status === "critical_error";
    if (item.designerName) {
      const designer = getStatForLabel(item.designerName);
      designer.orders.add(item.orderId);
      if (item.status === "in_progress") designer.activeFiles++;
      if (item.needQcAt || ["need_qc", "qc_in_progress", "need_correction", "completed"].includes(item.status)) {
        designer.filesSubmittedToQc++;
      }
      if (isQcCompletedItem(item)) designer.filesCompleted++;
      if (item.editDurationSeconds != null) designer.totalEditSeconds += item.editDurationSeconds;
      if (isError) designer.errors++;
    }

    if (item.qcName) {
      const qc = getStatForLabel(item.qcName);
      qc.orders.add(item.orderId);
      if (item.qcInProgressAt || ["qc_in_progress", "need_correction", "completed"].includes(item.status)) {
        qc.qcFiles++;
      }
      if (isQcCompletedItem(item)) qc.qcCompleted++;
      if (item.qcDurationSeconds != null) qc.totalQcSeconds += item.qcDurationSeconds;
      if (isError) qc.errors++;
    }
  }

  const hourly = await prisma.hourlyPerformance.findMany();
  for (const h of hourly) {
    const stat = getStatForLabel(h.designerName);
    if (h.status === "slow" && !h.complexEditExcused) stat.slowHours++;
    if (h.status === "pro_active") stat.proActiveHours++;
  }

  const query = normalizeEmployeeSearch(search ?? "");
  return [...byEmployee.values()]
    .filter((employee) => {
      if (!query) return true;
      return [
        employee.employeeId ?? "",
        employee.name,
        employee.designation,
        employee.displayName,
      ].some((value) => normalizeEmployeeSearch(value).includes(query));
    })
    .map((employee) => ({
      ...employee,
      orders: [...employee.orders],
      activityCount:
        employee.filesCompleted +
        employee.filesSubmittedToQc +
        employee.activeFiles +
        employee.qcFiles +
        employee.qcCompleted,
    }))
    .sort((a, b) => {
      if (b.activityCount !== a.activityCount) return b.activityCount - a.activityCount;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
}

function mapPerformanceEmployeeRow(row: EmployeePerformanceRow) {
  const displayName = row.employeeId
    ? `${row.name}_${row.employeeId}_${row.designation}`
    : row.name;
  const totalEditSeconds = row.files.reduce(
    (sum, file) => sum + (file.editMinutes != null ? Math.round(file.editMinutes * 60) : 0),
    0
  );
  const totalQcSeconds = row.files.reduce(
    (sum, file) => sum + (file.qcMinutes != null ? Math.round(file.qcMinutes * 60) : 0),
    0
  );
  const orders = [...new Set(row.files.map((file) => file.orderId))];
  const errors = row.files.filter(
    (file) => file.status === "error_file_name" || file.status === "critical_error"
  ).length;

  return {
    employeeKey: row.employeeId ?? `unregistered:${row.name}`,
    employeeId: row.employeeId,
    name: row.name,
    designation: row.designation,
    displayName,
    designerName: displayName,
    filesCompleted: row.filesQcCompleted,
    filesSubmittedToQc: row.filesSubmitted,
    activeFiles: row.filesActive,
    qcFiles: row.roles.includes("qc") ? row.filesStarted : 0,
    qcCompleted: row.filesQcCompleted,
    totalEditSeconds,
    totalQcSeconds,
    errors,
    slowHours: row.slowFiles,
    proActiveHours: row.paceStatus === "pro_active" ? 1 : 0,
    orders,
    activityCount: row.filesSubmitted + row.filesQcCompleted + row.filesActive,
    paceStatus: row.paceStatus,
    avgProductionGapMinutes: row.avgProductionGapMinutes,
    reverts: row.reverts,
    corrections: row.corrections,
    wrongFolder: row.wrongFolder,
    overtimeSeconds: row.overtimeSeconds,
    rosterShift: row.rosterShift,
    roles: row.roles,
  };
}
