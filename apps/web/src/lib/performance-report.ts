import type { Prisma } from "@prisma/client";
import {
  employeeIdFromAssignmentLabel,
  type EmployeeRecord,
} from "./employee-directory";
import { isQcCompletedItem } from "./order-progress";
import {
  evaluateEditingPaceStatus,
  getCurrentShiftFromHour,
  type ShiftInfo,
} from "./performance";
import { formatWorkDate, getShiftWindow, isWithinWindow, type ShiftWindow } from "./shift-window";
import { resolveOrderTargetTimes } from "./time-tracking";
import type { AnalyticsRequestContext } from "./analytics/request-context";
import {
  analyticsRepository,
  type PerformanceDataset,
  type PerformanceWorkflowItem,
} from "./analytics/repositories/analytics-repository";
import { summarizeDistribution, summarizeTargets } from "./analytics/statistics";

const SHIFT_CODE_BY_ID: Record<string, string> = {
  morning: "A",
  evening: "B",
  night: "C",
};

export type PerformanceReportFileRow = {
  workflowItemId: string;
  fileName: string;
  orderId: string;
  orderName: string;
  status: string;
  hasFinalQc: boolean;
  designerName: string | null;
  qcName: string | null;
  editMinutes: number | null;
  qcMinutes: number | null;
  targetProductionMinutes: number | null;
  targetQcMinutes: number | null;
  productionGapMinutes: number | null;
  submittedInWindow: boolean;
  completedInWindow: boolean;
  activeNow: boolean;
};

export type EmployeePerformanceRow = {
  employeeId: string | null;
  name: string;
  designation: string;
  rosterShift: string | null;
  roles: Array<"designer" | "qc">;
  filesStarted: number;
  filesSubmitted: number;
  filesQcCompleted: number;
  filesActive: number;
  avgEditMinutes: number | null;
  avgQcMinutes: number | null;
  avgProductionGapMinutes: number | null;
  slowFiles: number;
  reverts: number;
  corrections: number;
  wrongFolder: number;
  overtimeSeconds: number;
  paceStatus: "idle" | "active" | "slow" | "pro_active";
  files: PerformanceReportFileRow[];
};

export type HourlyThroughputBucket = {
  label: string;
  hourStart: string;
  submittedToQc: number;
  qcCompleted: number;
  editsStarted: number;
};

export type PerformanceReport = {
  window: {
    shiftId: string;
    shiftName: string;
    workDate: string;
    windowStart: string;
    windowEnd: string;
    isLive: boolean;
  };
  shiftSummary: {
    throughput: {
      editsStarted: number;
      submittedToQc: number;
      qcInProgress: number;
      qcCompleted: number;
      finalQc: number;
      activeFiles: number;
    };
    timing: {
      avgEditMinutes: number | null;
      avgQcMinutes: number | null;
      avgProductionGapMinutes: number | null;
      filesWithEditTime: number;
      filesWithQcTime: number;
    };
    roster: {
      onDuty: number;
      employeesWithActivity: number;
    };
    issues: {
      reverts: number;
      corrections: number;
      wrongFolder: number;
    };
    overtime: {
      sessionCount: number;
      totalSeconds: number;
      activeSessions: number;
    };
  };
  hourlySeries: HourlyThroughputBucket[];
  employees: EmployeePerformanceRow[];
  canonicalMetrics: {
    editTime: ReturnType<typeof summarizeDistribution>;
    qcTime: ReturnType<typeof summarizeDistribution>;
    targets: ReturnType<typeof summarizeTargets>;
    qc2Completed: number;
  };
  detailsIncluded: boolean;
  generatedAt: string;
};

export function loadPerformanceDatasetForWindow(window: ShiftWindow) {
  return analyticsRepository.loadPerformanceDataset({
    window,
    shiftCode: SHIFT_CODE_BY_ID[window.shift.id] ?? null,
    workflowWhere: workflowItemTouchesWindowWhere(window),
  });
}

export function loadPerformanceDatasetForContext(context: AnalyticsRequestContext) {
  return loadPerformanceDatasetForWindow(context.window);
}

type WorkflowItemRow = PerformanceWorkflowItem;

function roundMinutes(value: number): number {
  return Math.round(value * 100) / 100;
}

function secondsToMinutes(seconds: number): number {
  return seconds / 60;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return roundMinutes(values.reduce((sum, v) => sum + v, 0) / values.length);
}

export const ALL_SHIFTS_ID = "all";

export function getShiftWindowForWorkDate(shift: ShiftInfo, workDate: string): ShiftWindow {
  const [year, month, day] = workDate.split("-").map(Number);
  const windowStart = new Date(year, month - 1, day, shift.startHour, 0, 0, 0);
  const windowEnd = new Date(year, month - 1, day, shift.endHour, 0, 0, 0);
  if (shift.startHour >= shift.endHour) {
    windowEnd.setDate(windowEnd.getDate() + 1);
  }
  return { shift, windowStart, windowEnd, workDate };
}

/** Calendar span covering every configured shift from fromDate through toDate. */
export function resolveAllShiftsWindow(
  shifts: ShiftInfo[],
  fromDate: string,
  toDate: string
): ShiftWindow | null {
  if (shifts.length === 0) return null;
  const startCandidates = shifts.map((shift) => getShiftWindowForWorkDate(shift, fromDate).windowStart);
  const endCandidates = shifts.map((shift) => getShiftWindowForWorkDate(shift, toDate).windowEnd);
  const windowStart = new Date(Math.min(...startCandidates.map((d) => d.getTime())));
  const windowEnd = new Date(Math.max(...endCandidates.map((d) => d.getTime())));
  return {
    shift: {
      id: ALL_SHIFTS_ID,
      name: "All",
      startHour: windowStart.getHours(),
      endHour: windowEnd.getHours(),
    },
    windowStart,
    windowEnd,
    workDate: fromDate,
  };
}

export function resolveShiftWindow(
  shifts: ShiftInfo[],
  shiftId: string,
  options?: { workDate?: string; reference?: Date }
): ShiftWindow | null {
  if (shiftId === ALL_SHIFTS_ID) {
    const workDate = options?.workDate ?? formatWorkDate(options?.reference ?? new Date());
    return resolveAllShiftsWindow(shifts, workDate, workDate);
  }
  const shift = shifts.find((s) => s.id === shiftId) ?? shifts[0];
  if (!shift) return null;
  if (options?.workDate) return getShiftWindowForWorkDate(shift, options.workDate);
  return getShiftWindow(options?.reference ?? new Date(), shift);
}

export function itemTouchesWindow(
  item: Pick<
    WorkflowItemRow,
    "inProgressAt" | "needQcAt" | "qcInProgressAt" | "completedAt" | "finalQcAt"
  > & { finalQcCompletedAt?: Date | null },
  window: Pick<ShiftWindow, "windowStart" | "windowEnd">,
  now: Date
): boolean {
  const { windowStart, windowEnd } = window;
  const milestones = [
    item.inProgressAt,
    item.needQcAt,
    item.qcInProgressAt,
    item.completedAt,
    item.finalQcAt,
    item.finalQcCompletedAt,
  ].filter((value): value is Date => value instanceof Date);

  if (milestones.some((at) => isWithinWindow(at, window))) return true;

  if (item.inProgressAt && item.inProgressAt < windowEnd) {
    const end = item.needQcAt ?? now;
    if (end > windowStart) return true;
  }

  if (item.qcInProgressAt && item.qcInProgressAt < windowEnd) {
    const end = item.completedAt ?? now;
    if (end > windowStart) return true;
  }

  return false;
}

export function workflowItemTouchesWindowWhere(
  window: Pick<ShiftWindow, "windowStart" | "windowEnd">
): Prisma.WorkflowItemWhereInput {
  const { windowStart, windowEnd } = window;

  return {
    OR: [
      { inProgressAt: { gte: windowStart, lt: windowEnd } },
      { needQcAt: { gte: windowStart, lt: windowEnd } },
      { qcInProgressAt: { gte: windowStart, lt: windowEnd } },
      { completedAt: { gte: windowStart, lt: windowEnd } },
      { finalQcAt: { gte: windowStart, lt: windowEnd } },
      { finalQcCompletedAt: { gte: windowStart, lt: windowEnd } },
      {
        AND: [
          { inProgressAt: { lt: windowEnd } },
          { OR: [{ needQcAt: null }, { needQcAt: { gt: windowStart } }] },
        ],
      },
      {
        AND: [
          { qcInProgressAt: { lt: windowEnd } },
          { OR: [{ completedAt: null }, { completedAt: { gt: windowStart } }] },
        ],
      },
    ],
  };
}

export function buildHourlySeries(
  items: Array<
    Pick<WorkflowItemRow, "inProgressAt" | "needQcAt" | "completedAt">
  >,
  window: ShiftWindow
): HourlyThroughputBucket[] {
  const buckets: HourlyThroughputBucket[] = [];
  const cursor = new Date(window.windowStart);
  cursor.setMinutes(0, 0, 0);

  while (cursor < window.windowEnd) {
    const hourStart = new Date(cursor);
    const hourEnd = new Date(cursor);
    hourEnd.setHours(hourEnd.getHours() + 1);

    let submittedToQc = 0;
    let qcCompleted = 0;
    let editsStarted = 0;

    for (const item of items) {
      if (item.needQcAt && item.needQcAt >= hourStart && item.needQcAt < hourEnd) submittedToQc++;
      if (item.completedAt && item.completedAt >= hourStart && item.completedAt < hourEnd) qcCompleted++;
      if (item.inProgressAt && item.inProgressAt >= hourStart && item.inProgressAt < hourEnd) editsStarted++;
    }

    buckets.push({
      label: `${hourStart.getHours().toString().padStart(2, "0")}:00`,
      hourStart: hourStart.toISOString(),
      submittedToQc,
      qcCompleted,
      editsStarted,
    });

    cursor.setHours(cursor.getHours() + 1);
  }

  return buckets;
}

type EmployeeAccumulator = {
  employeeId: string | null;
  name: string;
  designation: string;
  rosterShift: string | null;
  roles: Set<"designer" | "qc">;
  filesStarted: number;
  filesSubmitted: number;
  filesQcCompleted: number;
  filesActive: number;
  editMinutes: number[];
  qcMinutes: number[];
  productionGaps: number[];
  slowFiles: number;
  reverts: number;
  corrections: number;
  wrongFolder: number;
  overtimeSeconds: number;
  paceTotals: { target: number; actual: number }[];
  files: PerformanceReportFileRow[];
};

function displayNameFromLabel(label: string): string {
  const cleaned = label.replace(/_\d+.*/, "").replace(/_/g, " ").trim();
  return cleaned || label;
}

function getEmployeeAccumulator(
  map: Map<string, EmployeeAccumulator>,
  label: string,
  employeesById: Map<string, EmployeeRecord>
): EmployeeAccumulator {
  const employeeId = employeeIdFromAssignmentLabel(label);
  const key = employeeId ?? `label:${label}`;
  const existing = map.get(key);
  if (existing) return existing;

  const employee = employeeId ? employeesById.get(employeeId) : undefined;
  const acc: EmployeeAccumulator = {
    employeeId: employeeId ?? null,
    name: employee?.name ?? displayNameFromLabel(label),
    designation: employee?.designation ?? "Unregistered",
    rosterShift: null,
    roles: new Set(),
    filesStarted: 0,
    filesSubmitted: 0,
    filesQcCompleted: 0,
    filesActive: 0,
    editMinutes: [],
    qcMinutes: [],
    productionGaps: [],
    slowFiles: 0,
    reverts: 0,
    corrections: 0,
    wrongFolder: 0,
    overtimeSeconds: 0,
    paceTotals: [],
    files: [],
  };
  map.set(key, acc);
  return acc;
}

function ensureEmployeeById(
  map: Map<string, EmployeeAccumulator>,
  employeeId: string,
  employeesById: Map<string, EmployeeRecord>
): EmployeeAccumulator {
  const existing = map.get(employeeId);
  if (existing) return existing;
  const employee = employeesById.get(employeeId);
  const acc: EmployeeAccumulator = {
    employeeId,
    name: employee?.name ?? employeeId,
    designation: employee?.designation ?? "Unregistered",
    rosterShift: null,
    roles: new Set(),
    filesStarted: 0,
    filesSubmitted: 0,
    filesQcCompleted: 0,
    filesActive: 0,
    editMinutes: [],
    qcMinutes: [],
    productionGaps: [],
    slowFiles: 0,
    reverts: 0,
    corrections: 0,
    wrongFolder: 0,
    overtimeSeconds: 0,
    paceTotals: [],
    files: [],
  };
  map.set(employeeId, acc);
  return acc;
}

function resolvePaceStatus(acc: EmployeeAccumulator): EmployeePerformanceRow["paceStatus"] {
  if (acc.paceTotals.length === 0) {
    return acc.filesActive > 0 ? "active" : "idle";
  }
  const totalTarget = acc.paceTotals.reduce((sum, row) => sum + row.target, 0);
  const totalActual = acc.paceTotals.reduce((sum, row) => sum + row.actual, 0);
  if (totalTarget <= 0) return acc.filesActive > 0 ? "active" : "idle";
  return evaluateEditingPaceStatus(totalTarget, totalActual);
}

export async function buildPerformanceReport(options?: {
  shiftId?: string;
  workDate?: string;
  now?: Date;
  context?: AnalyticsRequestContext;
  dataset?: PerformanceDataset;
  includeDetails?: boolean;
}): Promise<PerformanceReport | null> {
  const now = options?.context?.now ?? options?.now ?? new Date();
  const shifts = options?.context?.shifts ?? (await analyticsRepository.listShifts());
  if (shifts.length === 0) return null;

  const current = options?.context?.currentShift ?? getCurrentShiftFromHour(now.getHours(), shifts);
  const shiftId = options?.shiftId ?? current?.id ?? shifts[0]?.id;
  if (!shiftId) return null;

  const window =
    options?.context?.window ??
    resolveShiftWindow(shifts, shiftId, {
      workDate: options?.workDate,
      reference: now,
    });
  if (!window) return null;

  const shiftCode = SHIFT_CODE_BY_ID[window.shift.id] ?? null;
  const dataset =
    options?.dataset ??
    (await analyticsRepository.loadPerformanceDataset({
      window,
      shiftCode,
      workflowWhere: workflowItemTouchesWindowWhere(window),
    }));
  const { employees, rosterRows, workflowItems, revertLogs, correctionLogs, overtimeSessions } =
    dataset;
  const includeDetails = options?.includeDetails ?? true;

  const employeesById = new Map(employees.map((e) => [e.employeeId, e as EmployeeRecord]));
  const rosterByEmployeeId = new Map(rosterRows.map((row) => [row.employeeId, row.shiftCode]));

  const items = (workflowItems as WorkflowItemRow[]).filter((item) =>
    itemTouchesWindow(item, window, now)
  );

  const employeeMap = new Map<string, EmployeeAccumulator>();
  const shiftProductionGaps: number[] = [];
  const targetMetricInputs: Array<{ actualMinutes: number | null; targetMinutes: number | null }> = [];

  for (const item of items) {
    const target = resolveOrderTargetTimes(item.order);

    const editMinutes =
      item.editDurationSeconds != null ? roundMinutes(secondsToMinutes(item.editDurationSeconds)) : null;
    const qcMinutes =
      item.qcDurationSeconds != null ? roundMinutes(secondsToMinutes(item.qcDurationSeconds)) : null;
    const targetProduction = target?.productionMinutesPerImage ?? item.targetEditMinutes ?? item.order.avgEditMinutes ?? null;
    const productionGap =
      editMinutes != null && targetProduction != null
        ? roundMinutes(editMinutes - targetProduction)
        : null;

    const submittedInWindow = !!(item.needQcAt && isWithinWindow(item.needQcAt, window));
    const completedInWindow = !!(item.completedAt && isWithinWindow(item.completedAt, window));
    const startedInWindow = !!(item.inProgressAt && isWithinWindow(item.inProgressAt, window));
    const activeNow = item.status === "in_progress" || item.status === "qc_in_progress";

    if (productionGap != null && submittedInWindow) shiftProductionGaps.push(productionGap);
    if (submittedInWindow) {
      targetMetricInputs.push({ actualMinutes: editMinutes, targetMinutes: targetProduction });
    }

    const fileRow: PerformanceReportFileRow = {
      workflowItemId: item.id,
      fileName: item.rawFileName,
      orderId: item.order.id,
      orderName: item.order.folderName,
      status: item.status,
      hasFinalQc: item.hasFinalQc,
      designerName: item.designerName,
      qcName: item.qcName,
      editMinutes,
      qcMinutes,
      targetProductionMinutes: targetProduction,
      targetQcMinutes: target?.qcMinutesPerImage ?? null,
      productionGapMinutes: productionGap,
      submittedInWindow,
      completedInWindow,
      activeNow,
    };

    if (item.designerName) {
      const acc = getEmployeeAccumulator(employeeMap, item.designerName, employeesById);
      acc.roles.add("designer");
      if (acc.employeeId) acc.rosterShift = rosterByEmployeeId.get(acc.employeeId) ?? acc.rosterShift;
      if (startedInWindow || (item.inProgressAt && item.inProgressAt < window.windowEnd)) acc.filesStarted++;
      if (submittedInWindow) acc.filesSubmitted++;
      if (activeNow && item.status === "in_progress") acc.filesActive++;
      if (editMinutes != null) acc.editMinutes.push(editMinutes);
      if (productionGap != null && submittedInWindow) {
        acc.productionGaps.push(productionGap);
        if (productionGap > 0.5) acc.slowFiles++;
        if (targetProduction != null && editMinutes != null) {
          acc.paceTotals.push({ target: targetProduction, actual: editMinutes });
        }
      }
      if (item.hasWrongFolderStatus) acc.wrongFolder++;
      acc.files.push(fileRow);
    }

    if (item.qcName) {
      const acc = getEmployeeAccumulator(employeeMap, item.qcName, employeesById);
      acc.roles.add("qc");
      if (acc.employeeId) acc.rosterShift = rosterByEmployeeId.get(acc.employeeId) ?? acc.rosterShift;
      if (item.qcInProgressAt && isWithinWindow(item.qcInProgressAt, window)) acc.filesStarted++;
      if (completedInWindow && isQcCompletedItem(item)) acc.filesQcCompleted++;
      if (activeNow && item.status === "qc_in_progress") acc.filesActive++;
      if (qcMinutes != null) acc.qcMinutes.push(qcMinutes);
      if (!acc.files.some((f) => f.workflowItemId === item.id)) acc.files.push(fileRow);
    }
  }

  for (const log of revertLogs) {
    if (!log.revertedByDesigner) continue;
    getEmployeeAccumulator(employeeMap, log.revertedByDesigner, employeesById).reverts++;
  }

  for (const log of correctionLogs) {
    if (log.qcName) getEmployeeAccumulator(employeeMap, log.qcName, employeesById).corrections++;
    if (log.designerName) getEmployeeAccumulator(employeeMap, log.designerName, employeesById);
  }

  for (const session of overtimeSessions) {
    const acc = employeeMap.get(session.employeeId) ?? ensureEmployeeById(employeeMap, session.employeeId, employeesById);
    acc.overtimeSeconds += session.totalOvertimeSeconds;
  }

  for (const row of rosterRows) {
    const acc = ensureEmployeeById(employeeMap, row.employeeId, employeesById);
    acc.rosterShift = row.shiftCode;
  }

  const employeeRows: EmployeePerformanceRow[] = [...employeeMap.values()]
    .map((acc) => ({
      employeeId: acc.employeeId,
      name: acc.name,
      designation: acc.designation,
      rosterShift: acc.rosterShift ? `Shift ${acc.rosterShift}` : null,
      roles: [...acc.roles],
      filesStarted: acc.filesStarted,
      filesSubmitted: acc.filesSubmitted,
      filesQcCompleted: acc.filesQcCompleted,
      filesActive: acc.filesActive,
      avgEditMinutes: average(acc.editMinutes),
      avgQcMinutes: average(acc.qcMinutes),
      avgProductionGapMinutes: average(acc.productionGaps),
      slowFiles: acc.slowFiles,
      reverts: acc.reverts,
      corrections: acc.corrections,
      wrongFolder: acc.wrongFolder,
      overtimeSeconds: acc.overtimeSeconds,
      paceStatus: resolvePaceStatus(acc),
      files: includeDetails ? acc.files.slice(0, 50) : [],
    }))
    .sort((a, b) => {
      const activityA = a.filesSubmitted + a.filesQcCompleted + a.filesActive;
      const activityB = b.filesSubmitted + b.filesQcCompleted + b.filesActive;
      if (activityB !== activityA) return activityB - activityA;
      return a.name.localeCompare(b.name);
    });

  const allEditMinutes = items
    .filter((item) => item.needQcAt && isWithinWindow(item.needQcAt, window))
    .map((item) => item.editDurationSeconds)
    .filter((value): value is number => value != null)
    .map(secondsToMinutes);
  const allQcMinutes = items
    .filter((item) => item.completedAt && isWithinWindow(item.completedAt, window))
    .map((item) => item.qcDurationSeconds)
    .filter((value): value is number => value != null)
    .map(secondsToMinutes);

  const liveWindow = current
    ? resolveShiftWindow(shifts, current.id, { reference: now })
    : null;

  return {
    window: {
      shiftId: window.shift.id,
      shiftName: window.shift.name,
      workDate: window.workDate,
      windowStart: window.windowStart.toISOString(),
      windowEnd: window.windowEnd.toISOString(),
      isLive:
        !!liveWindow &&
        liveWindow.windowStart.getTime() === window.windowStart.getTime() &&
        liveWindow.shift.id === window.shift.id,
    },
    shiftSummary: {
      throughput: {
        editsStarted: items.filter(
          (item) => item.inProgressAt && isWithinWindow(item.inProgressAt, window)
        ).length,
        submittedToQc: items.filter(
          (item) => item.needQcAt && isWithinWindow(item.needQcAt, window)
        ).length,
        qcInProgress: items.filter((item) => item.status === "qc_in_progress").length,
        qcCompleted: items.filter(
          (item) => item.completedAt && isWithinWindow(item.completedAt, window)
        ).length,
        finalQc: items.filter(
          (item) => item.finalQcAt && isWithinWindow(item.finalQcAt, window)
        ).length,
        activeFiles: items.filter(
          (item) => item.status === "in_progress" || item.status === "qc_in_progress"
        ).length,
      },
      timing: {
        avgEditMinutes: average(allEditMinutes),
        avgQcMinutes: average(allQcMinutes),
        avgProductionGapMinutes: average(shiftProductionGaps),
        filesWithEditTime: allEditMinutes.length,
        filesWithQcTime: allQcMinutes.length,
      },
      roster: {
        onDuty: rosterRows.length,
        employeesWithActivity: employeeRows.filter(
          (row) => row.filesSubmitted + row.filesQcCompleted + row.filesActive > 0
        ).length,
      },
      issues: {
        reverts: revertLogs.length,
        corrections: correctionLogs.length,
        wrongFolder: items.filter((item) => item.hasWrongFolderStatus).length,
      },
      overtime: {
        sessionCount: overtimeSessions.length,
        totalSeconds: overtimeSessions.reduce((sum, s) => sum + s.totalOvertimeSeconds, 0),
        activeSessions: overtimeSessions.filter((s) => s.status === "active").length,
      },
    },
    hourlySeries: buildHourlySeries(items, window),
    employees: employeeRows,
    canonicalMetrics: {
      editTime: summarizeDistribution(allEditMinutes),
      qcTime: summarizeDistribution(allQcMinutes),
      targets: summarizeTargets(targetMetricInputs),
      qc2Completed: items.filter(
        (item) => item.finalQcCompletedAt && isWithinWindow(item.finalQcCompletedAt, window)
      ).length,
    },
    detailsIncluded: includeDetails,
    generatedAt: now.toISOString(),
  };
}

export async function listPerformanceShifts() {
  return analyticsRepository.listShifts();
}

export function defaultShiftIdForNow(shifts: ShiftInfo[], now = new Date()): string | null {
  return getCurrentShiftFromHour(now.getHours(), shifts)?.id ?? shifts[0]?.id ?? null;
}

export function formatWorkDateFromDate(date: Date): string {
  return formatWorkDate(date);
}
