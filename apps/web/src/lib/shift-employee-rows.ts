import { prisma } from "./db";
import {
  employeeIdFromAssignmentLabel,
  compareShiftDashboardEmployees,
  getRosterDesignationBucket,
  isShiftLeadDesignation,
} from "./employee-directory";
import { getActiveFileCountsByEmployeeId } from "./employee-active-files";
import { resolveRosterOnDutyRowsForDate, shiftCodeFromHour } from "./weekly-shift-roster-import";
import { designerKeysMatch, qcKeysMatch } from "./folder-utils";
import { isQcCompletedItem } from "./order-progress";
import { isWithinWindow } from "./shift-window";

export type ShiftEmployeeFilter =
  | "all"
  | "all_active"
  | "active"
  | "registered_this_shift"
  | "from_last_shift"
  | "priority"
  | "has_issues";

const IDLE_GRACE_MS = 60_000;

export type ShiftEmployeeWorkState = "working" | "idle" | "unassigned";

export type ShiftEmployeePaceStatus = "slow" | "active" | null;

export type ShiftEmployeeRow = {
  employeeKey: string;
  employeeId: string | null;
  name: string;
  designation: string | null;
  role: "designer" | "qc";
  workState: ShiftEmployeeWorkState;
  paceStatus: ShiftEmployeePaceStatus;
  lastActiveAt: string | null;
  activeFileCount: number;
  totalFilesWorked: number;
  totalWorkingSeconds: number;
  assignedOrderCount: number;
};

type WorkflowItemForEmployee = {
  id: string;
  status: string;
  hasFinalQc: boolean;
  designerName: string | null;
  qcName: string | null;
  inProgressAt: Date | null;
  needQcAt: Date | null;
  completedAt: Date | null;
  qcInProgressAt: Date | null;
};

type AssignmentInput = {
  orderId: string;
  designers: Array<{ designerName: string }>;
  qcs: Array<{ qcName: string }>;
  items: WorkflowItemForEmployee[];
};

type EmployeeAccumulator = {
  employeeKey: string;
  employeeId: string | null;
  name: string;
  role: "designer" | "qc";
  assignmentLabels: Set<string>;
  assignedOrderIds: Set<string>;
  activeFileCount: number;
  totalFilesWorked: number;
  intervals: Array<{ start: Date; end: Date }>;
  lastActiveAt: Date | null;
};

function formatEmployeeName(label: string): string {
  return label.replace(/_\d+.*$/, "").replace(/_/g, " ").trim() || label;
}

function roleScopedRowKey(employeeKey: string, role: "designer" | "qc"): string {
  return `${employeeKey}:${role}`;
}

function clipInterval(
  start: Date,
  end: Date,
  windowStart: Date,
  windowEnd: Date
): { start: Date; end: Date } | null {
  const s = start < windowStart ? windowStart : start;
  const e = end > windowEnd ? windowEnd : end;
  if (e <= s) return null;
  return { start: s, end: e };
}

function mergeIntervals(intervals: Array<{ start: Date; end: Date }>): Array<{ start: Date; end: Date }> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Array<{ start: Date; end: Date }> = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = merged[merged.length - 1]!;
    if (cur.start <= last.end) {
      if (cur.end > last.end) last.end = cur.end;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function sumIntervalSeconds(intervals: Array<{ start: Date; end: Date }>): number {
  return intervals.reduce(
    (sum, iv) => sum + Math.max(0, Math.floor((iv.end.getTime() - iv.start.getTime()) / 1000)),
    0
  );
}

function itemMatchesDesigner(item: WorkflowItemForEmployee, label: string): boolean {
  return !!item.designerName && designerKeysMatch(item.designerName, label);
}

function itemMatchesQc(item: WorkflowItemForEmployee, label: string): boolean {
  return !!item.qcName && qcKeysMatch(item.qcName, label);
}

export function resolveEmployeeWorkState(
  activeFileCount: number,
  lastActiveAt: Date | null,
  assignedOrderCount: number,
  now: Date
): ShiftEmployeeWorkState {
  if (activeFileCount > 0) return "working";
  if (assignedOrderCount === 0) return "unassigned";
  if (!lastActiveAt) return "idle";
  return now.getTime() - lastActiveAt.getTime() <= IDLE_GRACE_MS ? "working" : "idle";
}

function resolveWorkState(
  activeFileCount: number,
  lastActiveAt: Date | null,
  assignedOrderCount: number,
  now: Date
): ShiftEmployeeWorkState {
  return resolveEmployeeWorkState(activeFileCount, lastActiveAt, assignedOrderCount, now);
}

function addDesignerIntervals(
  acc: EmployeeAccumulator,
  item: WorkflowItemForEmployee,
  label: string,
  windowStart: Date,
  windowEnd: Date,
  now: Date
) {
  if (!itemMatchesDesigner(item, label)) return;

  if (item.status === "in_progress") {
    acc.activeFileCount++;
    if (item.inProgressAt) {
      const iv = clipInterval(item.inProgressAt, now, windowStart, windowEnd);
      if (iv) acc.intervals.push(iv);
      acc.lastActiveAt = maxDate(acc.lastActiveAt, item.inProgressAt);
    }
  }

  if (item.needQcAt && item.inProgressAt) {
    if (isWithinWindow(item.needQcAt, { windowStart, windowEnd })) {
      acc.totalFilesWorked++;
    }
    const iv = clipInterval(item.inProgressAt, item.needQcAt, windowStart, windowEnd);
    if (iv) {
      acc.intervals.push(iv);
      acc.lastActiveAt = maxDate(acc.lastActiveAt, item.needQcAt);
    }
  }
}

function addQcIntervals(
  acc: EmployeeAccumulator,
  item: WorkflowItemForEmployee,
  label: string,
  windowStart: Date,
  windowEnd: Date,
  now: Date,
  correctionEnds: Map<string, Date>
) {
  if (!itemMatchesQc(item, label)) return;

  if (item.status === "qc_in_progress") {
    acc.activeFileCount++;
    if (item.qcInProgressAt) {
      const iv = clipInterval(item.qcInProgressAt, now, windowStart, windowEnd);
      if (iv) acc.intervals.push(iv);
      acc.lastActiveAt = maxDate(acc.lastActiveAt, item.qcInProgressAt);
    }
  }

  if (item.completedAt && isQcCompletedItem(item) && item.qcInProgressAt) {
    if (isWithinWindow(item.completedAt, { windowStart, windowEnd })) {
      acc.totalFilesWorked++;
    }
    const iv = clipInterval(item.qcInProgressAt, item.completedAt, windowStart, windowEnd);
    if (iv) {
      acc.intervals.push(iv);
      acc.lastActiveAt = maxDate(acc.lastActiveAt, item.completedAt);
    }
  }

  if (item.status === "need_correction" && item.qcInProgressAt) {
    const end = correctionEnds.get(item.id);
    if (end) {
      const iv = clipInterval(item.qcInProgressAt, end, windowStart, windowEnd);
      if (iv) acc.intervals.push(iv);
      acc.lastActiveAt = maxDate(acc.lastActiveAt, end);
    }
  }
}

function maxDate(a: Date | null, b: Date): Date {
  if (!a) return b;
  return b > a ? b : a;
}

function mergeEmployeeAccumulators(target: EmployeeAccumulator, source: EmployeeAccumulator) {
  for (const label of source.assignmentLabels) target.assignmentLabels.add(label);
  for (const orderId of source.assignedOrderIds) target.assignedOrderIds.add(orderId);
  target.activeFileCount += source.activeFileCount;
  target.totalFilesWorked += source.totalFilesWorked;
  target.intervals.push(...source.intervals);
  if (source.lastActiveAt) {
    target.lastActiveAt = maxDate(target.lastActiveAt, source.lastActiveAt);
  }
}

function mergeShiftLeadAccumulators(
  map: Map<string, EmployeeAccumulator>,
  designationById: Map<string, string>
) {
  const leadEmployeeIds = new Set(
    [...designationById.entries()]
      .filter(([, designation]) => isShiftLeadDesignation(designation))
      .map(([employeeId]) => employeeId)
  );

  for (const leadId of leadEmployeeIds) {
    const designerKey = roleScopedRowKey(leadId, "designer");
    const qcKey = roleScopedRowKey(leadId, "qc");
    const designerAcc = map.get(designerKey);
    const qcAcc = map.get(qcKey);

    if (designerAcc && qcAcc) {
      mergeEmployeeAccumulators(designerAcc, qcAcc);
      map.delete(qcKey);
      continue;
    }

    if (qcAcc && !designerAcc) {
      qcAcc.role = "designer";
      map.set(designerKey, qcAcc);
      map.delete(qcKey);
    }
  }
}

function touchEmployee(
  map: Map<string, EmployeeAccumulator>,
  label: string,
  role: "designer" | "qc",
  orderId: string
): EmployeeAccumulator {
  const employeeId = employeeIdFromAssignmentLabel(label);
  const employeeKey = employeeId ?? `unregistered:${label}`;
  const key = roleScopedRowKey(employeeKey, role);

  let acc = map.get(key);
  if (!acc) {
    acc = {
      employeeKey,
      employeeId,
      name: formatEmployeeName(label),
      role,
      assignmentLabels: new Set(),
      assignedOrderIds: new Set(),
      activeFileCount: 0,
      totalFilesWorked: 0,
      intervals: [],
      lastActiveAt: null,
    };
    map.set(key, acc);
  }

  acc.assignmentLabels.add(label);
  acc.assignedOrderIds.add(orderId);
  return acc;
}

export function filterOrdersForDashboard<T extends {
  orderId: string;
  registeredThisShift: boolean;
  isCarryover: boolean;
  isPriority: boolean;
  hasIssues: boolean;
  statusCounts: Record<string, number>;
}>(orders: T[], filter: ShiftEmployeeFilter): T[] {
  let filtered = orders;

  switch (filter) {
    case "registered_this_shift":
      filtered = filtered.filter((o) => o.registeredThisShift);
      break;
    case "from_last_shift":
      filtered = filtered.filter((o) => o.isCarryover);
      break;
    case "priority":
      filtered = filtered.filter((o) => o.isPriority);
      break;
    case "has_issues":
      filtered = filtered.filter((o) => o.hasIssues);
      break;
    case "active":
      filtered = filtered.filter((o) => orderHasLiveActivity(o.statusCounts));
      break;
    default:
      break;
  }

  return filtered;
}

function orderHasLiveActivity(statusCounts: Record<string, number>): boolean {
  const liveStatuses = ["in_progress", "need_qc", "qc_in_progress", "need_correction"];
  return liveStatuses.some((s) => (statusCounts[s] ?? 0) > 0);
}

export async function buildShiftEmployeeRows(input: {
  assignments: AssignmentInput[];
  scopeOrderIds: Set<string>;
  windowStart: Date;
  windowEnd: Date;
  filter: ShiftEmployeeFilter;
  now: Date;
  correctionEndsByWorkflowItemId?: Map<string, Date>;
}): Promise<ShiftEmployeeRow[]> {
  const {
    assignments,
    scopeOrderIds,
    windowStart,
    windowEnd,
    filter,
    now,
    correctionEndsByWorkflowItemId,
  } = input;

  const scopedAssignments = assignments.filter((a) => scopeOrderIds.has(a.orderId));
  const workflowItemIds = scopedAssignments.flatMap((a) => a.items.map((i) => i.id));

  const correctionLogs =
    correctionEndsByWorkflowItemId || workflowItemIds.length === 0
      ? []
      : await prisma.correctionLog.findMany({
          where: {
            workflowItemId: { in: workflowItemIds },
            occurredAt: { gte: windowStart, lt: windowEnd },
          },
          select: { workflowItemId: true, occurredAt: true },
          orderBy: { occurredAt: "asc" },
        });

  const correctionEnds =
    correctionEndsByWorkflowItemId ??
    new Map<string, Date>();

  if (!correctionEndsByWorkflowItemId) {
    for (const log of correctionLogs) {
      if (log.workflowItemId) {
        correctionEnds.set(log.workflowItemId, log.occurredAt);
      }
    }
  }

  const scopedCorrectionEnds =
    correctionEndsByWorkflowItemId && workflowItemIds.length > 0
      ? new Map(
          workflowItemIds
            .map((id) => [id, correctionEndsByWorkflowItemId.get(id)] as const)
            .filter((entry): entry is readonly [string, Date] => entry[1] instanceof Date)
        )
      : correctionEnds;

  const map = new Map<string, EmployeeAccumulator>();

  for (const order of scopedAssignments) {
    for (const d of order.designers) {
      touchEmployee(map, d.designerName, "designer", order.orderId);
    }
    for (const q of order.qcs) {
      touchEmployee(map, q.qcName, "qc", order.orderId);
    }
    for (const item of order.items) {
      if (item.designerName) {
        touchEmployee(map, item.designerName, "designer", order.orderId);
      }
      if (item.qcName) {
        touchEmployee(map, item.qcName, "qc", order.orderId);
      }
    }
  }

  for (const acc of map.values()) {
    acc.activeFileCount = 0;
    acc.totalFilesWorked = 0;
    acc.intervals = [];
    acc.lastActiveAt = null;

    const orderItems = scopedAssignments
      .filter((o) => acc.assignedOrderIds.has(o.orderId))
      .flatMap((o) => o.items);

    for (const label of acc.assignmentLabels) {
      for (const item of orderItems) {
        if (acc.role === "designer") {
          addDesignerIntervals(acc, item, label, windowStart, windowEnd, now);
        } else {
          addQcIntervals(acc, item, label, windowStart, windowEnd, now, scopedCorrectionEnds);
        }
      }
    }
  }

  const employeeIds = [...new Set([...map.values()].map((a) => a.employeeId).filter(Boolean))] as string[];
  const employees =
    employeeIds.length > 0
      ? await prisma.employee.findMany({
          where: { employeeId: { in: employeeIds } },
          select: { employeeId: true, name: true, designation: true },
        })
      : [];
  const designationById = new Map(employees.map((e) => [e.employeeId, e.designation]));
  const nameById = new Map(employees.map((e) => [e.employeeId, e.name]));

  mergeShiftLeadAccumulators(map, designationById);

  let rows: ShiftEmployeeRow[] = [...map.values()].map((acc) => {
    const merged = mergeIntervals(acc.intervals);
    let totalWorkingSeconds = sumIntervalSeconds(merged);

    const workState = resolveWorkState(
      acc.activeFileCount,
      acc.lastActiveAt,
      acc.assignedOrderIds.size,
      now
    );
    if (
      workState === "working" &&
      acc.activeFileCount === 0 &&
      acc.lastActiveAt &&
      now.getTime() - acc.lastActiveAt.getTime() <= IDLE_GRACE_MS
    ) {
      totalWorkingSeconds += Math.floor((now.getTime() - acc.lastActiveAt.getTime()) / 1000);
    }

    const dbName = acc.employeeId ? nameById.get(acc.employeeId) : null;

    return {
      employeeKey: acc.employeeKey,
      employeeId: acc.employeeId,
      name: dbName ?? acc.name,
      designation:
        (acc.employeeId ? designationById.get(acc.employeeId) : null) ??
        (acc.role === "designer" ? "Designer" : "QC"),
      role: acc.role,
      workState,
      paceStatus: null,
      lastActiveAt: acc.lastActiveAt?.toISOString() ?? null,
      activeFileCount: acc.activeFileCount,
      totalFilesWorked: acc.totalFilesWorked,
      totalWorkingSeconds,
      assignedOrderCount: acc.assignedOrderIds.size,
    };
  });

  if (filter === "active") {
    rows = rows.filter((r) => r.workState === "working");
  }

  return sortShiftDashboardEmployeeRows(rows);
}

export function sortShiftDashboardEmployeeRows(rows: ShiftEmployeeRow[]): ShiftEmployeeRow[] {
  return [...rows].sort((a, b) => compareShiftDashboardEmployees(a, b));
}

export function summarizeEmployeeWorkStates(rows: ShiftEmployeeRow[]) {
  const designers = rows.filter((row) => row.role === "designer");
  const qcs = rows.filter((row) => row.role === "qc");
  return {
    designerWorking: designers.filter((row) => row.workState === "working").length,
    designerIdle: designers.filter((row) => row.workState === "idle").length,
    designerUnassigned: designers.filter((row) => row.workState === "unassigned").length,
    qcWorking: qcs.filter((row) => row.workState === "working").length,
    qcIdle: qcs.filter((row) => row.workState === "idle").length,
    qcUnassigned: qcs.filter((row) => row.workState === "unassigned").length,
  };
}

export function summarizeRosterOnDutyByRole(rows: ShiftEmployeeRow[]) {
  const designers = rows.filter((row) => row.role === "designer").length;
  const qcs = rows.filter((row) => row.role === "qc").length;
  return {
    total: rows.length,
    designers,
    qcs,
  };
}

export function employeeRowKey(row: Pick<ShiftEmployeeRow, "employeeId" | "employeeKey">): string {
  return row.employeeId ?? row.employeeKey;
}

export function finalizeEmployeeWorkStates(rows: ShiftEmployeeRow[], now: Date): ShiftEmployeeRow[] {
  return rows.map((row) => ({
    ...row,
    workState: resolveEmployeeWorkState(
      row.activeFileCount,
      row.lastActiveAt ? new Date(row.lastActiveAt) : null,
      row.assignedOrderCount,
      now
    ),
  }));
}

/** Keep roster on-duty people, enriched with floor assignment/activity when available. */
export function buildRosterScopeEmployees(
  floor: ShiftEmployeeRow[],
  roster: ShiftEmployeeRow[],
  now: Date
): ShiftEmployeeRow[] {
  const rosterKeys = new Set(roster.map((row) => employeeRowKey(row)));
  const merged = finalizeEmployeeWorkStates(mergeFloorAndRosterEmployees(floor, roster), now);
  return merged.filter((row) => rosterKeys.has(employeeRowKey(row)));
}

export function isShiftWindowDate(date: Date, window: { windowStart: Date; windowEnd: Date }): boolean {
  return isWithinWindow(date, window);
}

function rosterRoleFromDesignation(designation: string | null): "designer" | "qc" {
  return getRosterDesignationBucket(designation ?? "") === "qc" ? "qc" : "designer";
}

/** Roster members scheduled for the current shift window (not yet on an order). */
export async function buildRosterOnDutyEmployeeRows(
  weekLabel: string | null,
  now: Date
): Promise<ShiftEmployeeRow[]> {
  if (!weekLabel) return [];

  const currentShiftCode = shiftCodeFromHour(now.getHours());
  const assignments = await prisma.weeklyShiftAssignment.findMany({
    where: { weekLabel, shiftCode: currentShiftCode },
    select: {
      employeeId: true,
      employeeName: true,
      shiftCode: true,
      shiftStartAt: true,
      shiftEndAt: true,
      weekStart: true,
      weekEnd: true,
},
  });

  const rosterRowsForNow = resolveRosterOnDutyRowsForDate(assignments, now);
  const onDuty = rosterRowsForNow.filter(
    (row) => now >= row.shiftStartAt && now < row.shiftEndAt
  );
  if (onDuty.length === 0) return [];

  const uniqueByEmployee = new Map<string, (typeof onDuty)[number]>();
  for (const row of onDuty) {
    if (!uniqueByEmployee.has(row.employeeId)) uniqueByEmployee.set(row.employeeId, row);
  }

  const employeeIds = [...uniqueByEmployee.keys()];
  const [employees, designerActive, qcActive] = await Promise.all([
    prisma.employee.findMany({
      where: { employeeId: { in: employeeIds } },
      select: { employeeId: true, name: true, designation: true },
    }),
    getActiveFileCountsByEmployeeId("designer"),
    getActiveFileCountsByEmployeeId("qc"),
  ]);
  const employeeById = new Map(employees.map((e) => [e.employeeId, e]));

  return [...uniqueByEmployee.values()]
    .map((assignment) => {
      const dbEmployee = employeeById.get(assignment.employeeId);
      const designation = dbEmployee?.designation ?? null;
      const role = rosterRoleFromDesignation(designation);
      const activeFileCount = isShiftLeadDesignation(designation)
        ? (designerActive.get(assignment.employeeId) ?? 0) + (qcActive.get(assignment.employeeId) ?? 0)
        : role === "qc"
          ? (qcActive.get(assignment.employeeId) ?? 0)
          : (designerActive.get(assignment.employeeId) ?? 0);

      return {
        employeeKey: assignment.employeeId,
        employeeId: assignment.employeeId,
        name: dbEmployee?.name ?? assignment.employeeName,
        designation,
        role,
        workState: resolveEmployeeWorkState(activeFileCount, null, 0, now),
        paceStatus: null,
        lastActiveAt: null,
        activeFileCount,
        totalFilesWorked: 0,
        totalWorkingSeconds: 0,
        assignedOrderCount: 0,
      };
    })
    .sort((a, b) => compareShiftDashboardEmployees(a, b));
}

/** Merge floor activity rows with on-duty roster; floor metrics win when both exist. */
export function mergeFloorAndRosterEmployees(
  floor: ShiftEmployeeRow[],
  roster: ShiftEmployeeRow[]
): ShiftEmployeeRow[] {
  const merged = new Map<string, ShiftEmployeeRow>();
  for (const row of roster) {
    merged.set(employeeRowKey(row), row);
  }
  for (const row of floor) {
    const key = employeeRowKey(row);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, row);
      continue;
    }
    merged.set(key, {
      ...existing,
      role: row.role,
      workState: row.workState,
      paceStatus: row.paceStatus,
      lastActiveAt: row.lastActiveAt ?? existing.lastActiveAt,
      activeFileCount: row.activeFileCount,
      totalFilesWorked: row.totalFilesWorked,
      totalWorkingSeconds: row.totalWorkingSeconds,
      assignedOrderCount: row.assignedOrderCount,
    });
  }
  return sortShiftDashboardEmployeeRows([...merged.values()]);
}

export async function applyGlobalActiveFileCounts(
  rows: ShiftEmployeeRow[]
): Promise<ShiftEmployeeRow[]> {
  if (rows.length === 0) return rows;

  const [designerActive, qcActive] = await Promise.all([
    getActiveFileCountsByEmployeeId("designer"),
    getActiveFileCountsByEmployeeId("qc"),
  ]);

  return rows.map((row) => {
    const employeeId = row.employeeId;
    if (!employeeId) return row;

    const globalCount = isShiftLeadDesignation(row.designation)
      ? (designerActive.get(employeeId) ?? 0) + (qcActive.get(employeeId) ?? 0)
      : row.role === "qc"
        ? (qcActive.get(employeeId) ?? 0)
        : (designerActive.get(employeeId) ?? 0);

    if (globalCount <= row.activeFileCount) return row;
    return { ...row, activeFileCount: globalCount };
  });
}

export const shiftEmployeeRowsTestUtils = {
  addDesignerIntervals,
  addQcIntervals,
  mergeEmployeeAccumulators,
  createAccumulator(
    role: "designer" | "qc",
    employeeKey = "1001",
    employeeId: string | null = "1001"
  ): EmployeeAccumulator {
    return {
      employeeKey,
      employeeId,
      name: "Test",
      role,
      assignmentLabels: new Set(),
      assignedOrderIds: new Set(),
      activeFileCount: 0,
      totalFilesWorked: 0,
      intervals: [],
      lastActiveAt: null,
    };
  },
};
