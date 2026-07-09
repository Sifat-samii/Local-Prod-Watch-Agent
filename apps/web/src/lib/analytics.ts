import { prisma } from "./db";
import {
  getCurrentShiftFromHour,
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
    overtimeSeconds: row.overtimeSeconds,
    rosterShift: row.rosterShift,
    roles: row.roles,
  };
}
