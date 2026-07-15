import { prisma } from "./db";
import { enrichCategoryOrder, resolveMainOrderRegistrationShift } from "./main-order";
import {
  computeCategoryOrderMilestones,
  formatAssignmentLabel,
  groupCategoryOrdersIntoMainOrders,
  type MainOrderDashboardGroup,
  type OrderMilestones,
} from "./shift-dashboard-orders";
import { getShifts } from "./analytics";
import { getCurrentShiftFromHour, evaluateEditingPaceStatus } from "./performance";
import { getPreviousShiftWindow, getShiftWindow, isWithinWindow } from "./shift-window";
import {
  getOvertimeSessionsForWorkDate,
  refreshLiveOvertimeMarkers,
  serializeOvertimeSession,
} from "./overtime-tracking";
import {
  isCategoryFinalQcComplete,
  isCategoryProductionClosed,
  isQcCompletedItem,
} from "./order-progress";
import { employeeIdFromAssignmentLabel } from "./employee-directory";
import { designerKeysMatch, qcKeysMatch } from "./folder-utils";
import { getShiftRosterForDashboard } from "./shift-roster";
import {
  applyGlobalActiveFileCounts,
  buildShiftEmployeeRows,
  filterOrdersForDashboard,
  summarizeEmployeeWorkStates,
  buildRosterOnDutyEmployeeRows,
  mergeFloorAndRosterEmployees,
  finalizeEmployeeWorkStates,
  summarizeRosterOnDutyByRole,
  employeeRowKey,
  sortShiftDashboardEmployeeRows,
} from "./shift-employee-rows";
import { attachShiftEmployeePaceStatuses, buildLiveDesignerPaceByLabel } from "./shift-employee-pace";
import { computeCategoryDisplayStatus } from "./order-progress";
export type { ShiftEmployeeRow } from "./shift-employee-rows";

export type ShiftDashboardFilter =
  | "all"
  | "all_active"
  | "active"
  | "registered_this_shift"
  | "from_last_shift"
  | "priority"
  | "has_issues";

function normalizeDashboardFilter(filter: ShiftDashboardFilter): ShiftDashboardFilter {
  if (filter === "all_active") return "all";
  return filter;
}

export type HandoffScenario = "continuing" | "handoff";
export type HandoffType = "none" | "continuing_only" | "handoff_only" | "mixed";

export type EmployeeContribution = {
  employeeKey: string;
  employeeId: string | null;
  name: string;
  role: "designer" | "qc";
  scenario: HandoffScenario;
  assignedAt: string;
  activeProduction: number;
  activeQc: number;
  completedThisShift: number;
  submittedThisShift: number;
};

export type CategoryOrderDashboardRow = {
  orderId: string;
  folderName: string;
  mainOrderId: string | null;
  mainFolderName: string | null;
  clientName: string | null;
  imageCategory: string | null;
  status: string;
  isPriority: boolean;
  registeredAt: string;
  originShift: { id: string | null; name: string | null };
  isCarryover: boolean;
  registeredThisShift: boolean;
  handoffType: HandoffType;
  flagCount: number;
  hasIssues: boolean;
  totalImageCount: number;
  qcProgress: number;
  statusCounts: Record<string, number>;
  continuingFromPriorShift: EmployeeContribution[];
  pickedUpThisShift: EmployeeContribution[];
  assignedDesigners: string[];
  assignedQcs: string[];
  milestones: OrderMilestones;
  display: ReturnType<typeof computeCategoryDisplayStatus>;
};

export type { MainOrderDashboardGroup, OrderMilestones };

type WorkflowItemRow = {
  id: string;
  status: string;
  hasFinalQc: boolean;
  designerName: string | null;
  qcName: string | null;
  inProgressAt: Date | null;
  targetEditMinutes?: number | null;
  needQcAt: Date | null;
  completedAt: Date | null;
  qcInProgressAt: Date | null;
  finalQcAt: Date | null;
  finalQcCompletedAt: Date | null;
};

const workflowItemProgressSelect = {
  id: true,
  status: true,
  hasFinalQc: true,
  designerName: true,
  qcName: true,
  inProgressAt: true,
  targetEditMinutes: true,
  needQcAt: true,
  completedAt: true,
  qcInProgressAt: true,
  finalQcAt: true,
  finalQcCompletedAt: true,
  isReverted: true,
};

function countByStatus(items: Array<{ status: string }>) {
  const counts: Record<string, number> = {};
  for (const item of items) {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
  }
  return counts;
}

function formatEmployeeName(label: string): string {
  return label.replace(/_\d+.*$/, "").replace(/_/g, " ").trim() || label;
}

function isCategoryOrderActive(
  items: WorkflowItemRow[],
  totalImageCount: number,
  status: string
): boolean {
  if (status === "ready_to_upload") return false;
  if (isCategoryProductionClosed(items, totalImageCount, status)) return false;
  return !isCategoryFinalQcComplete(items, totalImageCount);
}

function itemMatchesDesigner(item: WorkflowItemRow, designerName: string): boolean {
  return !!item.designerName && designerKeysMatch(item.designerName, designerName);
}

function itemMatchesQc(item: WorkflowItemRow, qcName: string): boolean {
  return !!item.qcName && qcKeysMatch(item.qcName, qcName);
}

function hasWorkThisShift(
  items: WorkflowItemRow[],
  assigneeName: string,
  role: "designer" | "qc",
  windowStart: Date
): boolean {
  const match = role === "designer" ? itemMatchesDesigner : itemMatchesQc;
  return items.some((item) => {
    if (!match(item, assigneeName)) return false;
    if (role === "designer") {
      return (
        (item.inProgressAt && item.inProgressAt >= windowStart) ||
        (item.needQcAt && item.needQcAt >= windowStart) ||
        item.status === "in_progress" ||
        item.status === "need_qc"
      );
    }
    return (
      (item.qcInProgressAt && item.qcInProgressAt >= windowStart) ||
      (item.completedAt && item.completedAt >= windowStart) ||
      item.status === "qc_in_progress" ||
      (item.status === "completed" && isQcCompletedItem(item))
    );
  });
}

function hasWorkBeforeShift(
  items: WorkflowItemRow[],
  assigneeName: string,
  role: "designer" | "qc",
  windowStart: Date
): boolean {
  const match = role === "designer" ? itemMatchesDesigner : itemMatchesQc;
  return items.some((item) => {
    if (!match(item, assigneeName)) return false;
    if (role === "designer") {
      return (
        (item.inProgressAt && item.inProgressAt < windowStart) ||
        (item.needQcAt && item.needQcAt < windowStart)
      );
    }
    return (
      (item.qcInProgressAt && item.qcInProgressAt < windowStart) ||
      (item.completedAt && item.completedAt < windowStart)
    );
  });
}

function buildEmployeeContributions(input: {
  items: WorkflowItemRow[];
  designers: Array<{ designerName: string; assignedAt: Date }>;
  qcs: Array<{ qcName: string; assignedAt: Date }>;
  windowStart: Date;
  isCarryover: boolean;
}): { continuing: EmployeeContribution[]; handoff: EmployeeContribution[]; handoffType: HandoffType } {
  const continuing: EmployeeContribution[] = [];
  const handoff: EmployeeContribution[] = [];

  const addContribution = (
    label: string,
    role: "designer" | "qc",
    assignedAt: Date,
    scenario: HandoffScenario
  ) => {
    const employeeId = employeeIdFromAssignmentLabel(label);
    const employeeKey = employeeId ?? `unregistered:${label}`;
    const target = scenario === "handoff" ? handoff : continuing;

    let row = target.find((r) => r.employeeKey === employeeKey && r.role === role);
    if (!row) {
      row = {
        employeeKey,
        employeeId,
        name: formatEmployeeName(label),
        role,
        scenario,
        assignedAt: assignedAt.toISOString(),
        activeProduction: 0,
        activeQc: 0,
        completedThisShift: 0,
        submittedThisShift: 0,
      };
      target.push(row);
    }

    for (const item of input.items) {
      const matches =
        role === "designer" ? itemMatchesDesigner(item, label) : itemMatchesQc(item, label);
      if (!matches) continue;
      if (role === "designer") {
        if (item.status === "in_progress") row.activeProduction++;
        if (item.needQcAt && item.needQcAt >= input.windowStart) row.submittedThisShift++;
      } else {
        if (item.status === "qc_in_progress") row.activeQc++;
        if (item.completedAt && item.completedAt >= input.windowStart && isQcCompletedItem(item)) {
          row.completedThisShift++;
        }
      }
    }
  };

  for (const d of input.designers) {
    const assignedThisShift = d.assignedAt >= input.windowStart;
    if (assignedThisShift) {
      if (input.isCarryover && hasWorkThisShift(input.items, d.designerName, "designer", input.windowStart)) {
        addContribution(d.designerName, "designer", d.assignedAt, "handoff");
      } else if (!input.isCarryover) {
        addContribution(d.designerName, "designer", d.assignedAt, "handoff");
      }
    } else if (
      input.isCarryover &&
      (hasWorkThisShift(input.items, d.designerName, "designer", input.windowStart) ||
        hasWorkBeforeShift(input.items, d.designerName, "designer", input.windowStart))
    ) {
      addContribution(d.designerName, "designer", d.assignedAt, "continuing");
    }
  }

  for (const q of input.qcs) {
    const assignedThisShift = q.assignedAt >= input.windowStart;
    if (assignedThisShift) {
      if (input.isCarryover && hasWorkThisShift(input.items, q.qcName, "qc", input.windowStart)) {
        addContribution(q.qcName, "qc", q.assignedAt, "handoff");
      } else if (!input.isCarryover) {
        addContribution(q.qcName, "qc", q.assignedAt, "handoff");
      }
    } else if (
      input.isCarryover &&
      (hasWorkThisShift(input.items, q.qcName, "qc", input.windowStart) ||
        hasWorkBeforeShift(input.items, q.qcName, "qc", input.windowStart))
    ) {
      addContribution(q.qcName, "qc", q.assignedAt, "continuing");
    }
  }

  const hasContinuing = continuing.length > 0;
  const hasHandoff = handoff.length > 0;
  let handoffType: HandoffType = "none";
  if (hasContinuing && hasHandoff) handoffType = "mixed";
  else if (hasContinuing) handoffType = "continuing_only";
  else if (hasHandoff) handoffType = "handoff_only";

  return { continuing, handoff, handoffType };
}

function aggregateStatusCounts(orders: CategoryOrderDashboardRow[], scope: "all" | "carryover") {
  const counts: Record<string, number> = {};
  for (const order of orders) {
    if (scope === "carryover" && !order.isCarryover) continue;
    for (const [status, count] of Object.entries(order.statusCounts)) {
      counts[status] = (counts[status] ?? 0) + count;
    }
  }
  return counts;
}

function aggregateEmployees(orders: CategoryOrderDashboardRow[], scenario: HandoffScenario) {
  const map = new Map<string, EmployeeContribution & { orderCount: number }>();
  for (const order of orders) {
    if (!order.isCarryover) continue;
    const list =
      scenario === "continuing" ? order.continuingFromPriorShift : order.pickedUpThisShift;
    for (const emp of list) {
      const existing = map.get(emp.employeeKey);
      if (!existing) {
        map.set(emp.employeeKey, { ...emp, orderCount: 1 });
      } else {
        existing.activeProduction += emp.activeProduction;
        existing.activeQc += emp.activeQc;
        existing.completedThisShift += emp.completedThisShift;
        existing.submittedThisShift += emp.submittedThisShift;
        existing.orderCount++;
      }
    }
  }
  return [...map.values()].sort(
    (a, b) => b.activeProduction + b.activeQc - (a.activeProduction + a.activeQc)
  );
}

function buildFloorTeam(
  items: Array<WorkflowItemRow & { orderId: string }>,
  windowStart: Date
) {
  const map = new Map<
    string,
    {
      employeeKey: string;
      name: string;
      role: "designer" | "qc";
      scenario: HandoffScenario;
      activeProduction: number;
      activeQc: number;
      completedThisShift: number;
      submittedThisShift: number;
      orderCount: number;
    }
  >();

  const touch = (label: string, role: "designer" | "qc") => {
    const employeeId = employeeIdFromAssignmentLabel(label);
    const key = employeeId ?? `unregistered:${label}`;
    if (!map.has(key)) {
      map.set(key, {
        employeeKey: key,
        name: formatEmployeeName(label),
        role,
        scenario: "handoff",
        activeProduction: 0,
        activeQc: 0,
        completedThisShift: 0,
        submittedThisShift: 0,
        orderCount: 0,
      });
    }
    return map.get(key)!;
  };

  const orderIdsByEmployee = new Map<string, Set<string>>();

  for (const item of items) {
    if (item.designerName) {
      const stat = touch(item.designerName, "designer");
      if (item.status === "in_progress") stat.activeProduction++;
      if (item.needQcAt && item.needQcAt >= windowStart) stat.submittedThisShift++;
      const key = stat.employeeKey;
      if (!orderIdsByEmployee.has(key)) orderIdsByEmployee.set(key, new Set());
      orderIdsByEmployee.get(key)!.add(item.orderId);
    }
    if (item.qcName) {
      const stat = touch(item.qcName, "qc");
      if (item.status === "qc_in_progress") stat.activeQc++;
      if (item.completedAt && item.completedAt >= windowStart && isQcCompletedItem(item)) {
        stat.completedThisShift++;
      }
      const key = stat.employeeKey;
      if (!orderIdsByEmployee.has(key)) orderIdsByEmployee.set(key, new Set());
      orderIdsByEmployee.get(key)!.add(item.orderId);
    }
  }

  for (const stat of map.values()) {
    stat.orderCount = orderIdsByEmployee.get(stat.employeeKey)?.size ?? 0;
  }

  return [...map.values()]
    .filter((t) => t.activeProduction > 0 || t.activeQc > 0 || t.completedThisShift > 0)
    .sort((a, b) => b.activeProduction + b.activeQc - (a.activeProduction + a.activeQc));
}

function countLiveActiveDesignerPace(
  categoryOrders: Array<{
    avgEditMinutes: number | null;
    qcMinutesPerImage: number | null;
    workflowItems: WorkflowItemRow[];
  }>,
  now: Date
) {
  const paceByDesigner = buildLiveDesignerPaceByLabel(categoryOrders, now);
  let slowActive = 0;
  let proactiveActive = 0;
  for (const status of paceByDesigner.values()) {
    if (status === "slow" || status === "critical") slowActive++;
    else if (status === "pro_active") proactiveActive++;
  }
  return { slowActive, proactiveActive };
}

function countActiveQcPace(
  categoryOrders: Array<{
    qcMinutesPerImage: number | null;
    workflowItems: WorkflowItemRow[];
  }>,
  now: Date
) {
  const byQc = new Map<string, { totalTarget: number; totalActual: number }>();

  for (const order of categoryOrders) {
    const targetMinutes = order.qcMinutesPerImage ?? 0;
    for (const item of order.workflowItems) {
      if (item.status !== "qc_in_progress" || !item.qcName || !item.qcInProgressAt) continue;
      const actualMinutes = (now.getTime() - item.qcInProgressAt.getTime()) / 60000;
      const cur = byQc.get(item.qcName) ?? { totalTarget: 0, totalActual: 0 };
      if (targetMinutes > 0) cur.totalTarget += targetMinutes;
      cur.totalActual += actualMinutes;
      byQc.set(item.qcName, cur);
    }
  }

  let slowActive = 0;
  let proactiveActive = 0;
  for (const totals of byQc.values()) {
    if (totals.totalTarget <= 0) continue;
    const status = evaluateEditingPaceStatus(totals.totalTarget, totals.totalActual);
    if (status === "slow") slowActive++;
    else if (status === "pro_active") proactiveActive++;
  }
  return { slowActive, proactiveActive };
}

export async function buildShiftDashboard(
  filterInput: ShiftDashboardFilter = "all",
  now = new Date()
) {
  const filter = normalizeDashboardFilter(filterInput);
  const shifts = await getShifts();
  const shift = getCurrentShiftFromHour(now.getHours(), shifts);
  if (!shift) {
    return { error: "NO_SHIFT_CONFIGURED" as const };
  }

  const window = getShiftWindow(now, shift);
  const previousWindow = getPreviousShiftWindow(window, shifts);
  const shiftNameById = new Map(shifts.map((s) => [s.id, s.name]));

  void refreshLiveOvertimeMarkers(now).catch(() => {
    /* Live OT markers are monitoring-only; never block dashboard reads. */
  });

  const [categoryOrdersRaw, shiftEvents, openFlags, unreviewedReverts, overtimeSessions, closedMainOrdersCount, roster] =
    await Promise.all([
      prisma.order.findMany({
        where: { mainOrderId: { not: null } },
        select: {
          id: true,
          folderName: true,
          folderPath: true,
          clientName: true,
          imageCategory: true,
          orderCategoryName: true,
          status: true,
          avgEditMinutes: true,
          qcMinutesPerImage: true,
          totalImageCount: true,
          registeredAt: true,
          readyToUploadAt: true,
          finalDonePath: true,
          finalQcArrangedAt: true,
          finalQcCompletedAt: true,
          shiftId: true,
          isPriority: true,
          mainOrderId: true,
          mainOrder: {
            select: {
              id: true,
              mainFolderName: true,
              clientName: true,
              status: true,
              registeredAt: true,
              readyToUploadAt: true,
            },
          },
          shift: { select: { id: true, name: true } },
          assignedDesigners: { select: { designerName: true, assignedAt: true } },
          assignedQcs: { select: { qcName: true, assignedAt: true } },
          workflowItems: { select: workflowItemProgressSelect },
          fileFlags: { select: { id: true } },
        },
        orderBy: [{ registeredAt: "desc" }, { folderName: "asc" }],
      }),
      prisma.fileEvent.findMany({
        where: {
          occurredAt: { gte: window.windowStart, lt: window.windowEnd },
        },
        orderBy: { occurredAt: "desc" },
        take: 40,
        select: {
          id: true,
          eventType: true,
          fileName: true,
          occurredAt: true,
          order: { select: { folderName: true, mainOrderId: true } },
        },
      }),
      prisma.fileFlag.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          flagType: true,
          details: true,
          fileName: true,
          createdAt: true,
          order: { select: { folderName: true, mainOrderId: true, id: true } },
          workflowItem: { select: { baseName: true } },
        },
      }),
      prisma.fileRevertLog.findMany({
        where: { reviewed: false },
        orderBy: { occurredAt: "desc" },
        take: 20,
        select: {
          id: true,
          orderId: true,
          fileName: true,
          revertedByDesigner: true,
          occurredAt: true,
          order: { select: { folderName: true, mainOrderId: true } },
        },
      }),
      getOvertimeSessionsForWorkDate(window.workDate),
      prisma.mainOrder.count({
        where: { status: { in: ["ready_to_upload", "uploaded"] } },
      }),
      getShiftRosterForDashboard(now),
    ]);

  const closedCategoryOrders = categoryOrdersRaw.filter((order) => {
    const items = order.workflowItems as WorkflowItemRow[];
    return isCategoryProductionClosed(items, order.totalImageCount, order.status);
  }).length;

  const allCategoryRows: CategoryOrderDashboardRow[] = [];

  for (const order of categoryOrdersRaw) {
    const items = order.workflowItems as WorkflowItemRow[];
    if (!isCategoryOrderActive(items, order.totalImageCount, order.status)) continue;

    const enriched = enrichCategoryOrder({
      id: order.id,
      folderName: order.folderName,
      folderPath: order.folderPath,
      clientName: order.clientName,
      imageCategory: order.imageCategory,
      orderCategoryName: order.orderCategoryName,
      status: order.status,
      avgEditMinutes: order.avgEditMinutes,
      totalImageCount: order.totalImageCount,
      finalDonePath: order.finalDonePath,
      assignedDesigners: order.assignedDesigners,
      assignedQcs: order.assignedQcs,
      workflowItems: items,
    });

    const registeredThisShift = isWithinWindow(order.registeredAt, window);
    const isCarryover = order.registeredAt < window.windowStart;
    const { continuing, handoff, handoffType } = buildEmployeeContributions({
      items,
      designers: order.assignedDesigners.map((d) => ({
        designerName: d.designerName,
        assignedAt: d.assignedAt,
      })),
      qcs: order.assignedQcs.map((q) => ({ qcName: q.qcName, assignedAt: q.assignedAt })),
      windowStart: window.windowStart,
      isCarryover,
    });

    const flagCount = order.fileFlags.length;

    const shiftName =
      order.shift?.name ?? (order.shiftId ? shiftNameById.get(order.shiftId) ?? null : null);

    allCategoryRows.push({
      orderId: order.id,
      folderName: order.folderName,
      mainOrderId: order.mainOrderId,
      mainFolderName: order.mainOrder?.mainFolderName ?? null,
      clientName: order.clientName ?? order.mainOrder?.clientName ?? null,
      imageCategory: order.imageCategory,
      status: order.status,
      isPriority: order.isPriority,
      registeredAt: order.registeredAt.toISOString(),
      originShift: {
        id: order.shiftId,
        name: shiftName,
      },
      isCarryover,
      registeredThisShift,
      handoffType: isCarryover ? handoffType : "none",
      flagCount,
      hasIssues: flagCount > 0,
      totalImageCount: order.totalImageCount,
      qcProgress: enriched.display.qcProgress,
      statusCounts: countByStatus(items),
      continuingFromPriorShift: continuing,
      pickedUpThisShift: handoff,
      assignedDesigners: order.assignedDesigners.map((d) =>
        formatAssignmentLabel(d.designerName)
      ),
      assignedQcs: order.assignedQcs.map((q) => formatAssignmentLabel(q.qcName)),
      display: enriched.display,
      milestones: computeCategoryOrderMilestones({
        registeredAt: order.registeredAt,
        readyToUploadAt: order.readyToUploadAt,
        finalQcArrangedAt: order.finalQcArrangedAt,
        assignedShiftName: shiftName,
        totalImageCount: order.totalImageCount,
        display: enriched.display,
        items,
      }),
    });
  }

  // Match "Main Orders active" to mains that still have production-active categories on the floor.
  const activeMainOrdersCount = new Set(
    allCategoryRows
      .map((row) => row.mainOrderId)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
  ).size;

  const filteredOrders = filterOrdersForDashboard(allCategoryRows, filter);

  const mainMetaById = new Map<
    string,
    {
      mainFolderName: string;
      clientName: string | null;
      status: string;
      registeredAt: Date;
      readyToUploadAt: Date | null;
      assignedShiftName: string | null;
    }
  >();

  const seenMainIds = new Set<string>();
  const ordersByMainId = new Map<string, typeof categoryOrdersRaw>();
  for (const order of categoryOrdersRaw) {
    if (!order.mainOrderId) continue;
    const list = ordersByMainId.get(order.mainOrderId) ?? [];
    list.push(order);
    ordersByMainId.set(order.mainOrderId, list);
  }

  for (const order of categoryOrdersRaw) {
    if (!order.mainOrder || seenMainIds.has(order.mainOrder.id)) continue;
    seenMainIds.add(order.mainOrder.id);
    const registrationShift = resolveMainOrderRegistrationShift(
      (ordersByMainId.get(order.mainOrder.id) ?? [])
        .map((row) => ({
          registeredAt: row.registeredAt,
          shiftId: row.shiftId,
          shift: row.shift,
        }))
    );
    mainMetaById.set(order.mainOrder.id, {
      mainFolderName: order.mainOrder.mainFolderName,
      clientName: order.mainOrder.clientName,
      status: order.mainOrder.status,
      registeredAt: order.mainOrder.registeredAt,
      readyToUploadAt: order.mainOrder.readyToUploadAt,
      assignedShiftName: registrationShift?.name ?? null,
    });
  }

  const mainOrderGroups = groupCategoryOrdersIntoMainOrders(filteredOrders, mainMetaById);

  const scopeOrders =
    filter === "from_last_shift" ? filteredOrders : allCategoryRows;
  const carryoverOrders = allCategoryRows.filter((o) => o.isCarryover);
  const statusScope = filter === "from_last_shift" ? "carryover" : "all";
  const statusCounts = aggregateStatusCounts(scopeOrders, statusScope);

  const mixedHandoffCount = carryoverOrders.filter((o) => o.handoffType === "mixed").length;
  const continuingEmployees = aggregateEmployees(carryoverOrders, "continuing");
  const handoffEmployees = aggregateEmployees(carryoverOrders, "handoff");

  const allItems = categoryOrdersRaw.flatMap((o) =>
    o.workflowItems.map((i) => ({ ...i, orderId: o.id, isCarryover: o.registeredAt < window.windowStart }))
  );

  const completedThisShift = allItems.filter(
    (i) => i.completedAt && isWithinWindow(i.completedAt, window) && isQcCompletedItem(i)
  ).length;

  const activeOvertime = overtimeSessions.filter((s) => s.status === "active");
  const pendingApproval = overtimeSessions.filter((s) => s.status === "ended");

  const floorTeam = buildFloorTeam(allItems, window.windowStart);

  const paceCounts = countLiveActiveDesignerPace(categoryOrdersRaw, now);
  const qcPaceCounts = countActiveQcPace(categoryOrdersRaw, now);

  const issues = [
    ...openFlags.map((f) => ({
      id: f.id,
      kind: "flag" as const,
      severity: f.flagType === "critical_error" ? "critical" : "warning",
      title: f.flagType,
      details: f.details,
      fileName: f.fileName,
      orderFolderName: f.order.folderName,
      orderId: f.order.id,
      mainOrderId: f.order.mainOrderId,
      createdAt: f.createdAt.toISOString(),
    })),
    ...unreviewedReverts.map((r) => ({
      id: r.id,
      kind: "revert" as const,
      severity: "warning" as const,
      title: "Unreviewed revert",
      details: r.revertedByDesigner
        ? `Reverted by ${r.revertedByDesigner}`
        : "File reverted to designer",
      fileName: r.fileName,
      orderFolderName: r.order.folderName,
      orderId: r.orderId,
      mainOrderId: r.order.mainOrderId,
      createdAt: r.occurredAt.toISOString(),
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const assignmentInputs = categoryOrdersRaw
    .filter((order) => {
      const items = order.workflowItems as WorkflowItemRow[];
      return isCategoryOrderActive(items, order.totalImageCount, order.status);
    })
    .map((order) => ({
      orderId: order.id,
      designers: order.assignedDesigners.map((d) => ({ designerName: d.designerName })),
      qcs: order.assignedQcs.map((q) => ({ qcName: q.qcName })),
      items: order.workflowItems as WorkflowItemRow[],
    }));

  const employeeMetricInputs = categoryOrdersRaw
    .filter((order) => order.mainOrderId != null)
    .map((order) => ({
      orderId: order.id,
      designers: order.assignedDesigners.map((d) => ({ designerName: d.designerName })),
      qcs: order.assignedQcs.map((q) => ({ qcName: q.qcName })),
      items: order.workflowItems as WorkflowItemRow[],
    }));

  const employeeMetricOrderIds = new Set(employeeMetricInputs.map((order) => order.orderId));
  const employeeMetricWorkflowItemIds = [
    ...new Set(employeeMetricInputs.flatMap((order) => order.items.map((item) => item.id))),
  ];
  const activeWorkflowItemIds = [
    ...new Set(assignmentInputs.flatMap((order) => order.items.map((item) => item.id))),
  ];
  const correctionWorkflowItemIds = [
    ...new Set([...activeWorkflowItemIds, ...employeeMetricWorkflowItemIds]),
  ];
  const correctionLogs =
    correctionWorkflowItemIds.length > 0
      ? await prisma.correctionLog.findMany({
          where: {
            workflowItemId: { in: correctionWorkflowItemIds },
            occurredAt: { gte: window.windowStart, lt: window.windowEnd },
          },
          select: { workflowItemId: true, occurredAt: true },
          orderBy: { occurredAt: "asc" },
        })
      : [];
  const correctionEndsByWorkflowItemId = new Map<string, Date>();
  for (const log of correctionLogs) {
    if (log.workflowItemId) correctionEndsByWorkflowItemId.set(log.workflowItemId, log.occurredAt);
  }

  const [employeesFloorMetrics, rosterOnDutyEmployees] = await Promise.all([
    buildShiftEmployeeRows({
      assignments: employeeMetricInputs,
      scopeOrderIds: employeeMetricOrderIds,
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      filter: "all",
      now,
      correctionEndsByWorkflowItemId,
    }),
    buildRosterOnDutyEmployeeRows(roster.activeWeekLabel, now),
  ]);

  const rosterOnDutyByRole = summarizeRosterOnDutyByRole(rosterOnDutyEmployees);
  const rosterOnDutyForList = filter === "active" ? [] : rosterOnDutyEmployees;
  const mergedEmployees = await applyGlobalActiveFileCounts(
    mergeFloorAndRosterEmployees(employeesFloorMetrics, rosterOnDutyForList)
  );
  const rosterScopeEmployees = finalizeEmployeeWorkStates(
    mergedEmployees.filter((row) =>
      rosterOnDutyEmployees.some((rosterRow) => employeeRowKey(rosterRow) === employeeRowKey(row))
    ),
    now
  );
  const workStateCounts = summarizeEmployeeWorkStates(rosterScopeEmployees);

  const employees = sortShiftDashboardEmployeeRows(
    attachShiftEmployeePaceStatuses(
      finalizeEmployeeWorkStates(mergedEmployees, now),
      {
        categoryOrders: categoryOrdersRaw,
        assignments: employeeMetricInputs,
        now,
      }
    )
  );

  const teamForFilter =
    filter === "from_last_shift"
      ? [...continuingEmployees, ...handoffEmployees]
      : floorTeam;

  const rosterShiftName = roster.active?.currentShiftName ?? shift.name;
  const rosterWeekLabel = roster.activeWeekLabel;

  return {
    shift: {
      id: shift.id,
      name: rosterShiftName,
      floorShiftName: shift.name,
      rosterWeekLabel,
      startHour: shift.startHour,
      endHour: shift.endHour,
      windowStart: window.windowStart.toISOString(),
      windowEnd: window.windowEnd.toISOString(),
      workDate: window.workDate,
      previousShift: {
        name: previousWindow.shift.name,
        windowStart: previousWindow.windowStart.toISOString(),
        windowEnd: previousWindow.windowEnd.toISOString(),
      },
    },
    roster,
    filter,
    kpiGroups: {
      fileStatus: {
        inProgress: statusCounts.in_progress ?? 0,
        needQc: statusCounts.need_qc ?? 0,
        qcInProgress: statusCounts.qc_in_progress ?? 0,
        needCorrection: statusCounts.need_correction ?? 0,
        completedThisShift,
      },
      orders: {
        activeMainOrders: activeMainOrdersCount,
        activeOrders: allCategoryRows.length,
        activeOrdersFiltered: scopeOrders.length,
        carryoverOrders: carryoverOrders.length,
        registeredThisShift: allCategoryRows.filter((o) => o.registeredThisShift).length,
        mixedHandoffOrders: mixedHandoffCount,
        closedCategoryOrders,
        closedMainOrders: closedMainOrdersCount,
      },
      employees: {
        totalThisShift: rosterOnDutyByRole.total,
        designersThisShift: rosterOnDutyByRole.designers,
        qcThisShift: rosterOnDutyByRole.qcs,
        continuingFromPriorShift: continuingEmployees.length,
        handoffThisShift: handoffEmployees.length,
        onOvertime: activeOvertime.length,
        slowActive: paceCounts.slowActive,
        proactiveActive: paceCounts.proactiveActive,
        qcSlowActive: qcPaceCounts.slowActive,
        qcProactiveActive: qcPaceCounts.proactiveActive,
        designerWorking: workStateCounts.designerWorking,
        designerIdle: workStateCounts.designerIdle,
        designerUnassigned: workStateCounts.designerUnassigned,
        qcWorking: workStateCounts.qcWorking,
        qcIdle: workStateCounts.qcIdle,
        qcUnassigned: workStateCounts.qcUnassigned,
        rosterOnDuty: roster.active?.onDutyToday ?? 0,
        rosterShiftA: roster.active?.byShift.A ?? 0,
        rosterShiftB: roster.active?.byShift.B ?? 0,
        rosterShiftC: roster.active?.byShift.C ?? 0,
      },
    },
    carryoverSummary: {
      orderCount: carryoverOrders.length,
      mixedOrderCount: mixedHandoffCount,
      continuingOnly: carryoverOrders.filter((o) => o.handoffType === "continuing_only").length,
      handoffOnly: carryoverOrders.filter((o) => o.handoffType === "handoff_only").length,
      mixed: mixedHandoffCount,
    },
    orders: filteredOrders,
    mainOrderGroups,
    employees,
    team: teamForFilter.map((e) => ({
      employeeKey: e.employeeKey,
      name: e.name,
      role: e.role,
      scenario: e.scenario,
      activeProduction: e.activeProduction,
      activeQc: e.activeQc,
      completedThisShift: e.completedThisShift,
      submittedThisShift: e.submittedThisShift,
      orderCount: e.orderCount,
    })),
    issues,
    activity: shiftEvents.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      fileName: e.fileName,
      occurredAt: e.occurredAt.toISOString(),
      orderFolderName: e.order?.folderName ?? null,
      mainOrderId: e.order?.mainOrderId ?? null,
    })),
    overtimeSummary: {
      workDate: window.workDate,
      active: activeOvertime.map(serializeOvertimeSession),
      pendingApproval: pendingApproval.map(serializeOvertimeSession),
      approvedCount: overtimeSessions.filter((s) => s.status === "approved").length,
    },
    generatedAt: now.toISOString(),
  };
}
