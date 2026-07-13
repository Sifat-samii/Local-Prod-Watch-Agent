import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ShiftWindow } from "@/lib/shift-window";

const performanceWorkflowItemSelect = {
  id: true,
  baseName: true,
  rawFileName: true,
  status: true,
  hasFinalQc: true,
  designerName: true,
  qcName: true,
  editDurationSeconds: true,
  qcDurationSeconds: true,
  targetEditMinutes: true,
  inProgressAt: true,
  needQcAt: true,
  qcInProgressAt: true,
  completedAt: true,
  finalQcAt: true,
  finalQcCompletedAt: true,
  hasWrongFolderStatus: true,
  order: {
    select: {
      id: true,
      folderName: true,
      clientName: true,
      imageCategory: true,
      avgEditMinutes: true,
      productionMinutesPerImage: true,
      qcMinutesPerImage: true,
    },
  },
} satisfies Prisma.WorkflowItemSelect;

export type PerformanceWorkflowItem = Prisma.WorkflowItemGetPayload<{
  select: typeof performanceWorkflowItemSelect;
}>;

export type PerformanceDataset = Awaited<ReturnType<AnalyticsRepository["loadPerformanceDataset"]>>;
export type AdminOverviewSnapshot = Awaited<ReturnType<AnalyticsRepository["loadAdminOverviewSnapshot"]>>;

const CLOSED_CATEGORY_STATUSES = [
  "ready_to_upload",
  "uploaded",
  "qc_done",
  "final_qc",
  "final_qc_completed",
];

export class AnalyticsRepository {
  listShifts() {
    return prisma.shift.findMany({
      orderBy: { startHour: "asc" },
      select: { id: true, name: true, startHour: true, endHour: true },
    });
  }

  async loadPerformanceDataset(input: {
    window: ShiftWindow;
    shiftCode: string | null;
    workflowWhere: Prisma.WorkflowItemWhereInput;
  }) {
    const { window, shiftCode, workflowWhere } = input;
    const [employees, rosterRows, workflowItems, revertLogs, correctionLogs, overtimeSessions] =
      await Promise.all([
        prisma.employee.findMany(),
        shiftCode
          ? prisma.weeklyShiftAssignment.findMany({
              where: {
                shiftCode,
                shiftStartAt: { lt: window.windowEnd },
                shiftEndAt: { gt: window.windowStart },
              },
              distinct: ["employeeId"],
            })
          : Promise.resolve([]),
        prisma.workflowItem.findMany({
          where: workflowWhere,
          select: performanceWorkflowItemSelect,
        }),
        prisma.fileRevertLog.findMany({
          where: { occurredAt: { gte: window.windowStart, lt: window.windowEnd } },
        }),
        prisma.correctionLog.findMany({
          where: { occurredAt: { gte: window.windowStart, lt: window.windowEnd } },
        }),
        prisma.overtimeSession.findMany({
          where: { workDate: window.workDate },
          select: {
            employeeId: true,
            status: true,
            totalOvertimeSeconds: true,
          },
        }),
      ]);

    return { employees, rosterRows, workflowItems, revertLogs, correctionLogs, overtimeSessions };
  }

  async loadAdminOverviewSnapshot() {
    const [activeMainOrders, activeCategoryOrders, priorityOrders, openFlags, unreviewedReverts] =
      await Promise.all([
        prisma.mainOrder.count({ where: { status: { notIn: ["ready_to_upload", "uploaded"] } } }),
        prisma.order.count({ where: { status: { notIn: CLOSED_CATEGORY_STATUSES } } }),
        prisma.order.findMany({
          where: { isPriority: true, status: { notIn: CLOSED_CATEGORY_STATUSES } },
          select: { id: true, folderName: true, mainOrderId: true, clientName: true },
          take: 20,
        }),
        prisma.fileFlag.findMany({
          orderBy: { createdAt: "desc" },
          include: { order: { select: { id: true, folderName: true, mainOrderId: true } } },
          take: 30,
        }),
        prisma.fileRevertLog.findMany({
          where: { reviewed: false },
          include: { order: { select: { id: true, folderName: true, mainOrderId: true } } },
          orderBy: { occurredAt: "desc" },
          take: 30,
        }),
      ]);

    return { activeMainOrders, activeCategoryOrders, priorityOrders, openFlags, unreviewedReverts };
  }
}

export const analyticsRepository = new AnalyticsRepository();

