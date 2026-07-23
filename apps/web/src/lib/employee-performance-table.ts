import { prisma } from "./db";
import {
  employeeIdFromAssignmentLabel,
  normalizeEmployeeSearch,
} from "./employee-directory";
import { isQcCompletedItem } from "./order-progress";
import type { ShiftInfo } from "./performance";
import { workflowItemTouchesWindowWhere } from "./performance-report";
import { isWithinWindow, type ShiftWindow } from "./shift-window";
import { resolveOrderTargetTimes } from "./time-tracking";

export type EmployeePerformanceTableRow = {
  employeeId: string;
  name: string;
  designation: string;
  ordersAssigned: number;
  filesAssigned: number;
  filesCompleted: number;
  workingTimeSeconds: number;
  standardTargetSeconds: number;
  totalGapSeconds: number;
};

export type EmployeePerformanceAssignmentInput = {
  orderId: string;
  role: "designer" | "qc";
  assignmentLabel: string;
  assignedAt: Date;
};

export type EmployeePerformanceFileStartInput = {
  orderId: string;
  role: "designer" | "qc";
  assignmentLabel: string;
  startedAt: Date;
};

export type EmployeePerformanceCompletionInput = {
  orderId: string;
  role: "designer" | "qc";
  assignmentLabel: string;
  completedAt: Date;
  durationSeconds: number | null;
  targetMinutes: number | null;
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
  assignments: EmployeePerformanceAssignmentInput[];
  fileStarts: EmployeePerformanceFileStartInput[];
  completions: EmployeePerformanceCompletionInput[];
};

export type WorkflowItemForPerformanceCompletion = {
  designerName: string | null;
  qcName: string | null;
  inProgressAt?: Date | null;
  qcInProgressAt?: Date | null;
  inQcAt?: Date | null;
  needQcAt: Date | null;
  completedAt: Date | null;
  editDurationSeconds: number | null;
  qcDurationSeconds: number | null;
  status: string;
  hasFinalQc: boolean;
  targetEditMinutes: number | null;
  order: {
    id: string;
    avgEditMinutes: number | null;
    productionMinutesPerImage?: number | null;
    qcMinutesPerImage?: number | null;
  };
};

type Acc = {
  employeeId: string;
  name: string;
  designation: string;
  assignedOrderIds: Set<string>;
  filesAssigned: number;
  filesCompleted: number;
  workingTimeSeconds: number;
  standardTargetSeconds: number;
  totalGapSeconds: number;
};

export function aggregateEmployeePerformanceRows(
  input: EmployeePerformanceAggregateInput
): EmployeePerformanceTableRow[] {
  const win = { windowStart: input.windowStart, windowEnd: input.windowEnd };
  const byId = new Map<string, Acc>();

  for (const emp of input.employees) {
    if (!emp.isActive) continue;
    byId.set(emp.employeeId, {
      employeeId: emp.employeeId,
      name: emp.name,
      designation: emp.designation,
      assignedOrderIds: new Set(),
      filesAssigned: 0,
      filesCompleted: 0,
      workingTimeSeconds: 0,
      standardTargetSeconds: 0,
      totalGapSeconds: 0,
    });
  }

  for (const assignment of input.assignments) {
    if (!isWithinWindow(assignment.assignedAt, win)) continue;
    const id = employeeIdFromAssignmentLabel(assignment.assignmentLabel);
    if (!id) continue;
    const acc = byId.get(id);
    if (!acc) continue;
    acc.assignedOrderIds.add(assignment.orderId);
  }

  for (const start of input.fileStarts) {
    if (!isWithinWindow(start.startedAt, win)) continue;
    const id = employeeIdFromAssignmentLabel(start.assignmentLabel);
    if (!id) continue;
    const acc = byId.get(id);
    if (!acc) continue;
    acc.filesAssigned += 1;
  }

  for (const completion of input.completions) {
    if (!isWithinWindow(completion.completedAt, win)) continue;
    const id = employeeIdFromAssignmentLabel(completion.assignmentLabel);
    if (!id) continue;
    const acc = byId.get(id);
    if (!acc) continue;
    acc.filesCompleted += 1;
    const duration =
      completion.durationSeconds != null && Number.isFinite(completion.durationSeconds)
        ? Math.max(0, Math.floor(completion.durationSeconds))
        : 0;
    acc.workingTimeSeconds += duration;
    if (
      completion.targetMinutes != null &&
      Number.isFinite(completion.targetMinutes) &&
      completion.targetMinutes > 0
    ) {
      const targetSeconds = Math.round(completion.targetMinutes * 60);
      acc.standardTargetSeconds += targetSeconds;
      acc.totalGapSeconds += duration - targetSeconds;
    }
  }

  return [...byId.values()]
    .map((acc) => ({
      employeeId: acc.employeeId,
      name: acc.name,
      designation: acc.designation,
      ordersAssigned: acc.assignedOrderIds.size,
      filesAssigned: acc.filesAssigned,
      filesCompleted: acc.filesCompleted,
      workingTimeSeconds: acc.workingTimeSeconds,
      standardTargetSeconds: acc.standardTargetSeconds,
      totalGapSeconds: acc.totalGapSeconds,
    }))
    .sort(
      (a, b) =>
        b.workingTimeSeconds - a.workingTimeSeconds ||
        a.name.localeCompare(b.name) ||
        a.employeeId.localeCompare(b.employeeId)
    );
}

export function filterEmployeePerformanceRows(
  rows: EmployeePerformanceTableRow[],
  search: string
): EmployeePerformanceTableRow[] {
  const q = normalizeEmployeeSearch(search);
  if (!q) return rows;
  return rows.filter((row) =>
    [row.name, row.employeeId, row.designation].some((value) =>
      normalizeEmployeeSearch(value).includes(q)
    )
  );
}

export function mapWorkflowItemsToFileStarts(
  items: WorkflowItemForPerformanceCompletion[],
  window: { windowStart: Date; windowEnd: Date }
): EmployeePerformanceFileStartInput[] {
  const starts: EmployeePerformanceFileStartInput[] = [];

  for (const item of items) {
    if (item.designerName && item.inProgressAt && isWithinWindow(item.inProgressAt, window)) {
      starts.push({
        orderId: item.order.id,
        role: "designer",
        assignmentLabel: item.designerName,
        startedAt: item.inProgressAt,
      });
    }

    const qcStartedAt = item.qcInProgressAt ?? item.inQcAt ?? null;
    if (item.qcName && qcStartedAt && isWithinWindow(qcStartedAt, window)) {
      starts.push({
        orderId: item.order.id,
        role: "qc",
        assignmentLabel: item.qcName,
        startedAt: qcStartedAt,
      });
    }
  }

  return starts;
}

export function mapWorkflowItemsToCompletions(
  items: WorkflowItemForPerformanceCompletion[],
  window: { windowStart: Date; windowEnd: Date }
): EmployeePerformanceCompletionInput[] {
  const completions: EmployeePerformanceCompletionInput[] = [];

  for (const item of items) {
    const target = resolveOrderTargetTimes({
      avgEditMinutes: item.order.avgEditMinutes ?? 0,
      productionMinutesPerImage: item.order.productionMinutesPerImage,
      qcMinutesPerImage: item.order.qcMinutesPerImage,
    });
    const targetProduction =
      target?.productionMinutesPerImage ??
      item.targetEditMinutes ??
      item.order.avgEditMinutes ??
      null;
    const targetQc = target?.qcMinutesPerImage ?? null;

    if (item.designerName && item.needQcAt && isWithinWindow(item.needQcAt, window)) {
      completions.push({
        orderId: item.order.id,
        role: "designer",
        assignmentLabel: item.designerName,
        completedAt: item.needQcAt,
        durationSeconds: item.editDurationSeconds,
        targetMinutes: targetProduction,
      });
    }

    if (
      item.qcName &&
      item.completedAt &&
      isWithinWindow(item.completedAt, window) &&
      isQcCompletedItem(item)
    ) {
      completions.push({
        orderId: item.order.id,
        role: "qc",
        assignmentLabel: item.qcName,
        completedAt: item.completedAt,
        durationSeconds: item.qcDurationSeconds,
        targetMinutes: targetQc,
      });
    }
  }

  return completions;
}

export type EmployeePerformanceTableResult = {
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
    isLive: boolean;
    warnings: string[];
  };
};

export async function buildEmployeePerformanceTable(options: {
  window: ShiftWindow;
  shifts: ShiftInfo[];
  currentShift: ShiftInfo | null;
  filters: { workDate: string; shiftId: string; fromDate?: string; toDate?: string };
  search?: string;
  isLive?: boolean;
}): Promise<EmployeePerformanceTableResult> {
  const { window } = options;
  const search = options.search?.trim() ?? "";

  const [employees, designerAssignments, qcAssignments, workflowItems] = await Promise.all([
    prisma.employee.findMany({
      select: {
        employeeId: true,
        name: true,
        designation: true,
        isActive: true,
      },
    }),
    prisma.orderAssignedDesigner.findMany({
      where: {
        assignedAt: { gte: window.windowStart, lt: window.windowEnd },
      },
      select: {
        orderId: true,
        designerName: true,
        assignedAt: true,
      },
    }),
    prisma.orderAssignedQc.findMany({
      where: {
        assignedAt: { gte: window.windowStart, lt: window.windowEnd },
      },
      select: {
        orderId: true,
        qcName: true,
        assignedAt: true,
      },
    }),
    prisma.workflowItem.findMany({
      where: workflowItemTouchesWindowWhere(window),
      select: {
        designerName: true,
        qcName: true,
        inProgressAt: true,
        qcInProgressAt: true,
        inQcAt: true,
        needQcAt: true,
        completedAt: true,
        editDurationSeconds: true,
        qcDurationSeconds: true,
        status: true,
        hasFinalQc: true,
        targetEditMinutes: true,
        order: {
          select: {
            id: true,
            avgEditMinutes: true,
            productionMinutesPerImage: true,
            qcMinutesPerImage: true,
          },
        },
      },
    }),
  ]);

  const assignments: EmployeePerformanceAssignmentInput[] = [
    ...designerAssignments.map((row) => ({
      orderId: row.orderId,
      role: "designer" as const,
      assignmentLabel: row.designerName,
      assignedAt: row.assignedAt,
    })),
    ...qcAssignments.map((row) => ({
      orderId: row.orderId,
      role: "qc" as const,
      assignmentLabel: row.qcName,
      assignedAt: row.assignedAt,
    })),
  ];

  const completions = mapWorkflowItemsToCompletions(workflowItems, window);
  const fileStarts = mapWorkflowItemsToFileStarts(workflowItems, window);
  const rows = filterEmployeePerformanceRows(
    aggregateEmployeePerformanceRows({
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      employees,
      assignments,
      fileStarts,
      completions,
    }),
    search
  );

  return {
    rows,
    shifts: options.shifts,
    currentShift: options.currentShift,
    meta: {
      generatedAt: new Date().toISOString(),
      workDate: options.filters.workDate,
      shiftId: options.filters.shiftId,
      fromDate: options.filters.fromDate,
      toDate: options.filters.toDate,
      windowStart: window.windowStart.toISOString(),
      windowEnd: window.windowEnd.toISOString(),
      search: search || null,
      isLive: options.isLive ?? false,
      warnings: [
        "Working time is elapsed folder duration (editDurationSeconds / qcDurationSeconds), not attended productive time.",
        "Total gap is actual elapsed seconds minus target seconds when a target exists; net = working − gap.",
      ],
    },
  };
}
