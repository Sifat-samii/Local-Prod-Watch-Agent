import { prisma } from "@/lib/db";
import {
  employeeIdFromAssignmentLabel,
  formatEmployeeAssignment,
  isDesignerDesignation,
  isQcDesignation,
  type AssignmentRole,
} from "@/lib/employee-directory";
import { getCurrentShift } from "@/lib/analytics";
import { formatWorkDateFromDate, buildPerformanceReport } from "@/lib/performance-report";
import { resolveWorkflowItemReadablePath } from "@/lib/workflow-item-timeline";
import { isBrowserPreviewableImage } from "@/lib/workflow-item-preview";

export type EmployeeMeResponse = {
  employeeId: string;
  name: string;
  designation: string;
  isActive: boolean;
  joiningDate: string | null;
  bloodGroup: string | null;
  contactNumber: string | null;
  emergencyContactNumber: string | null;
  emergencyContactRelation: string | null;
  email: string | null;
  dateOfBirth: string | null;
  presentAddress: string | null;
  designerAssignmentLabel: string | null;
  qcAssignmentLabel: string | null;
  floorRoles: AssignmentRole[];
};

export type EmployeeDashboardResponse = {
  employee: {
    employeeId: string;
    name: string;
    designation: string;
  };
  window: {
    shiftId: string;
    shiftName: string;
    workDate: string;
    windowStart: string;
    windowEnd: string;
    isLive: boolean;
  } | null;
  kpis: {
    filesActive: number;
    filesSubmitted: number;
    filesQcCompleted: number;
    wrongFolder: number;
    corrections: number;
    reverts: number;
    avgEditMinutes: number | null;
    avgQcMinutes: number | null;
    paceStatus: string | null;
  };
  activeFiles: Array<{
    workflowItemId: string;
    fileName: string;
    orderName: string;
    status: string;
    editMinutes: number | null;
    qcMinutes: number | null;
  }>;
};

export type EmployeeTaskFile = {
  workflowItemId: string;
  baseName: string;
  fileName: string;
  status: string;
  orderId: string;
  orderName: string;
  mainFolderName: string | null;
  role: AssignmentRole;
  relativePath: string | null;
  previewable: boolean;
};

export type EmployeeTaskOrderGroup = {
  orderId: string;
  orderName: string;
  mainFolderName: string | null;
  files: EmployeeTaskFile[];
};

export type EmployeeTasksResponse = {
  orders: EmployeeTaskOrderGroup[];
  totalFiles: number;
};

function toIsoDate(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export async function buildEmployeeMe(employeeId: string): Promise<EmployeeMeResponse | null> {
  const employee = await prisma.employee.findUnique({
    where: { employeeId },
    select: {
      employeeId: true,
      name: true,
      designation: true,
      isActive: true,
      joiningDate: true,
      bloodGroup: true,
      contactNumber: true,
      emergencyContactNumber: true,
      emergencyContactRelation: true,
      email: true,
      dateOfBirth: true,
      presentAddress: true,
    },
  });
  if (!employee) return null;

  const floorRoles: AssignmentRole[] = [];
  if (isDesignerDesignation(employee.designation)) floorRoles.push("designer");
  if (isQcDesignation(employee.designation)) floorRoles.push("qc");

  return {
    ...employee,
    joiningDate: toIsoDate(employee.joiningDate),
    dateOfBirth: toIsoDate(employee.dateOfBirth),
    designerAssignmentLabel: floorRoles.includes("designer")
      ? formatEmployeeAssignment(employee, "designer")
      : null,
    qcAssignmentLabel: floorRoles.includes("qc")
      ? formatEmployeeAssignment(employee, "qc")
      : null,
    floorRoles,
  };
}

export async function buildEmployeeDashboard(
  employeeId: string
): Promise<EmployeeDashboardResponse | null> {
  const employee = await prisma.employee.findUnique({
    where: { employeeId },
    select: { employeeId: true, name: true, designation: true },
  });
  if (!employee) return null;

  const currentShift = await getCurrentShift();
  if (!currentShift) {
    return {
      employee,
      window: null,
      kpis: {
        filesActive: 0,
        filesSubmitted: 0,
        filesQcCompleted: 0,
        wrongFolder: 0,
        corrections: 0,
        reverts: 0,
        avgEditMinutes: null,
        avgQcMinutes: null,
        paceStatus: null,
      },
      activeFiles: [],
    };
  }

  const workDate = formatWorkDateFromDate(new Date());
  const report = await buildPerformanceReport({
    workDate,
    shiftId: currentShift.id,
  });

  const row = report?.employees.find((candidate) => candidate.employeeId === employeeId) ?? null;
  const activeFiles = (row?.files ?? [])
    .filter((file) => file.activeNow)
    .map((file) => ({
      workflowItemId: file.workflowItemId,
      fileName: file.fileName,
      orderName: file.orderName,
      status: file.status,
      editMinutes: file.editMinutes,
      qcMinutes: file.qcMinutes,
    }));

  return {
    employee,
    window: report
      ? {
          shiftId: report.window.shiftId,
          shiftName: report.window.shiftName,
          workDate: report.window.workDate,
          windowStart: report.window.windowStart,
          windowEnd: report.window.windowEnd,
          isLive: report.window.isLive,
        }
      : null,
    kpis: {
      filesActive: row?.filesActive ?? activeFiles.length,
      filesSubmitted: row?.filesSubmitted ?? 0,
      filesQcCompleted: row?.filesQcCompleted ?? 0,
      wrongFolder: row?.wrongFolder ?? 0,
      corrections: row?.corrections ?? 0,
      reverts: row?.reverts ?? 0,
      avgEditMinutes: row?.avgEditMinutes ?? null,
      avgQcMinutes: row?.avgQcMinutes ?? null,
      paceStatus: row?.paceStatus ?? null,
    },
    activeFiles,
  };
}

export function workflowItemBelongsToEmployee(
  item: { designerName: string | null; qcName: string | null },
  employeeId: string
): boolean {
  const designerId = item.designerName ? employeeIdFromAssignmentLabel(item.designerName) : null;
  const qcId = item.qcName ? employeeIdFromAssignmentLabel(item.qcName) : null;
  return designerId === employeeId || qcId === employeeId;
}

export async function assertEmployeeOwnsWorkflowItem(
  workflowItemId: string,
  employeeId: string
): Promise<boolean> {
  const item = await prisma.workflowItem.findUnique({
    where: { id: workflowItemId },
    select: { designerName: true, qcName: true },
  });
  if (!item) return false;
  return workflowItemBelongsToEmployee(item, employeeId);
}

export async function buildEmployeeTasks(employeeId: string): Promise<EmployeeTasksResponse> {
  const items = await prisma.workflowItem.findMany({
    where: {
      OR: [
        { status: "in_progress", designerName: { contains: `_${employeeId}` } },
        { status: "qc_in_progress", qcName: { contains: `_${employeeId}` } },
      ],
    },
    select: {
      id: true,
      baseName: true,
      rawFileName: true,
      rawRelativePath: true,
      status: true,
      designerName: true,
      qcName: true,
      hasFinalQc: true,
      finalQcFileName: true,
      order: {
        select: {
          id: true,
          folderName: true,
          folderPath: true,
          finalDonePath: true,
          mainOrder: { select: { mainFolderName: true } },
        },
      },
      fileEvents: {
        select: {
          eventType: true,
          filePath: true,
          fromPath: true,
          toPath: true,
          occurredAt: true,
        },
        orderBy: { occurredAt: "asc" },
      },
      fileInstances: {
        select: {
          relativePath: true,
          folderType: true,
          detectedAt: true,
        },
        orderBy: { detectedAt: "desc" },
      },
    },
    orderBy: [{ inProgressAt: "desc" }, { qcInProgressAt: "desc" }],
  });

  const filtered = items.filter((item) => workflowItemBelongsToEmployee(item, employeeId));
  const groups = new Map<string, EmployeeTaskOrderGroup>();

  for (const item of filtered) {
    const role: AssignmentRole =
      item.status === "qc_in_progress" &&
      employeeIdFromAssignmentLabel(item.qcName ?? "") === employeeId
        ? "qc"
        : "designer";

    const { relativePath, fullPath } = resolveWorkflowItemReadablePath({
      orderFolderPath: item.order.folderPath,
      finalDonePath: item.order.finalDonePath,
      rawRelativePath: item.rawRelativePath,
      rawFileName: item.rawFileName,
      hasFinalQc: item.hasFinalQc,
      finalQcFileName: item.finalQcFileName,
      fileInstances: item.fileInstances,
      fileEvents: item.fileEvents,
      status: item.status,
      designerName: item.designerName,
      qcName: item.qcName,
    });

    const fileName = item.rawFileName || `${item.baseName}`;
    const file: EmployeeTaskFile = {
      workflowItemId: item.id,
      baseName: item.baseName,
      fileName,
      status: item.status,
      orderId: item.order.id,
      orderName: item.order.folderName,
      mainFolderName: item.order.mainOrder?.mainFolderName ?? null,
      role,
      relativePath: relativePath ?? item.rawRelativePath,
      previewable: isBrowserPreviewableImage(fullPath ? fullPath.split(/[/\\]/).pop() ?? fileName : fileName),
    };

    const existing = groups.get(item.order.id);
    if (existing) {
      existing.files.push(file);
    } else {
      groups.set(item.order.id, {
        orderId: item.order.id,
        orderName: item.order.folderName,
        mainFolderName: item.order.mainOrder?.mainFolderName ?? null,
        files: [file],
      });
    }
  }

  const orders = [...groups.values()].sort((a, b) => a.orderName.localeCompare(b.orderName));
  return {
    orders,
    totalFiles: filtered.length,
  };
}
