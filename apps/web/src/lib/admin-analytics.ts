import { computeStatusCounts } from "./order-overview";
import { isWithinWindow } from "./shift-window";
import {
  buildPerformanceReport,
  itemTouchesWindow,
  loadPerformanceDatasetForWindow,
  type EmployeePerformanceRow,
  type PerformanceReport,
} from "./performance-report";
import type { ParsedAdminFilters } from "./admin-filters";
import type { AnalyticsRequestContext } from "./analytics/request-context";
import { analyticsRepository } from "./analytics/repositories/analytics-repository";

export type AdminOverviewKpis = {
  activeMainOrders: number;
  activeCategoryOrders: number;
  filesInProduction: number;
  filesInQc: number;
  needCorrection: number;
  submittedToQc: number;
  qcCompleted: number;
  avgProductionGapMinutes: number | null;
  openIssues: number;
  activeOvertimeSessions: number;
  rosterOnDuty: number;
  employeesWithActivity: number;
};

export type AdminStatusSlice = {
  status: string;
  label: string;
  count: number;
};

export type AdminLeaderboardRow = {
  id: string;
  name: string;
  value: number;
  subtitle?: string | null;
};

export type AdminAttentionItem = {
  id: string;
  kind: "priority_order" | "open_flag" | "unreviewed_revert" | "slow_employee";
  severity: "critical" | "warning" | "info";
  title: string;
  details: string;
  orderId?: string | null;
  mainOrderId?: string | null;
  employeeId?: string | null;
  createdAt?: string | null;
};

export type AdminOverview = {
  filters: {
    workDate: string;
    fromDate?: string;
    toDate?: string;
    shiftId: string;
    shiftName: string;
    windowStart: string;
    windowEnd: string;
    isLive: boolean;
  };
  kpis: AdminOverviewKpis;
  hourlySeries: PerformanceReport["hourlySeries"];
  statusDistribution: AdminStatusSlice[];
  topEmployees: AdminLeaderboardRow[];
  topClients: AdminLeaderboardRow[];
  attention: AdminAttentionItem[];
  commandCenter: {
    workflow: Array<{ status: string; label: string; count: number }>;
    performance: {
      averageEditMinutes: number | null;
      medianEditMinutes: number | null;
      p75EditMinutes: number | null;
      targetAchievementPercent: number | null;
      sampleSize: number;
    };
    workforce: {
      activeDesigners: number;
      activeQc: number;
      employeesWorking: number;
      withoutTrackedActivity: number;
      activeOvertime: number;
    };
    delivery: {
      qcCompletedInWindow: number;
      deliveryBacklog: number;
      qc2Pending: number;
      qc2CompletedInWindow: number;
      readyToUpload: number | null;
    };
    issues: {
      reverts: number;
      corrections: number;
      wrongFolder: number;
    };
    caveats: string[];
  };
  generatedAt: string;
};

const STATUS_LABELS: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In production",
  need_qc: "Need QC",
  qc_in_progress: "QC in progress",
  need_correction: "Need correction",
  completed: "QC done",
  final_qc: "Final QC",
  final_qc_completed: "Final QC completed",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.replace(/_/g, " ");
}

export function aggregateStatusDistribution(
  counts: Record<string, number>
): AdminStatusSlice[] {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => ({
      status,
      label: statusLabel(status),
      count,
    }))
    .sort((a, b) => b.count - a.count);
}

export function buildTopEmployeesBySubmissions(
  employees: EmployeePerformanceRow[],
  limit = 5
): AdminLeaderboardRow[] {
  return employees
    .filter((row) => row.filesSubmitted > 0)
    .sort((a, b) => b.filesSubmitted - a.filesSubmitted)
    .slice(0, limit)
    .map((row) => ({
      id: row.employeeId ?? row.name,
      name: row.name,
      value: row.filesSubmitted,
      subtitle: row.designation,
    }));
}

export function buildTopClientsByVolume(
  files: Array<{ clientName: string | null }>,
  limit = 5
): AdminLeaderboardRow[] {
  const totals = new Map<string, number>();
  for (const file of files) {
    const client = file.clientName?.trim() || "Unknown";
    totals.set(client, (totals.get(client) ?? 0) + 1);
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, value]) => ({ id: name, name, value }));
}

export async function buildAdminOverview(
  parsed: ParsedAdminFilters,
  now = new Date(),
  context?: AnalyticsRequestContext
): Promise<AdminOverview | null> {
  if (!parsed.shiftWindow || parsed.error) return null;

  const { filters, shiftWindow } = parsed;
  const [dataset, snapshot] = await Promise.all([
    loadPerformanceDatasetForWindow(shiftWindow),
    analyticsRepository.loadAdminOverviewSnapshot(),
  ]);
  const report = await buildPerformanceReport({
    shiftId: filters.shiftId,
    workDate: filters.workDate,
    now,
    context,
    dataset,
    includeDetails: false,
  });
  if (!report) return null;

  const window = shiftWindow;
  const {
    activeMainOrders,
    activeCategoryOrders,
    priorityOrders,
    openFlags,
    unreviewedReverts,
  } = snapshot;
  const windowItems = dataset.workflowItems;

  const touchedItems = windowItems.filter((item) => itemTouchesWindow(item, window, now));
  const statusCounts = computeStatusCounts(
    touchedItems.map((item) => ({
      id: "",
      rawFileName: "",
      status: item.status,
      hasFinalQc: item.hasFinalQc,
      designerName: item.designerName,
      qcName: item.qcName,
      hasWrongFolderStatus: item.hasWrongFolderStatus,
    }))
  );

  const needCorrection = touchedItems.filter((item) => item.status === "need_correction").length;

  const clientFiles = touchedItems.map((item) => ({
    clientName: item.order.clientName,
  }));

  const slowEmployees = report.employees
    .filter((row) => row.paceStatus === "slow" && row.filesActive > 0)
    .slice(0, 10);

  const openIssueCount =
    openFlags.length +
    unreviewedReverts.length +
    report.shiftSummary.issues.wrongFolder;

  const workflow = [
    { status: "not_started", label: "Not Started", count: statusCounts.not_started ?? 0 },
    { status: "in_progress", label: "In Progress", count: statusCounts.in_progress ?? 0 },
    { status: "need_qc", label: "Need QC", count: statusCounts.need_qc ?? 0 },
    {
      status: "qc_in_progress",
      label: "QC In Progress",
      count: statusCounts.qc_in_progress ?? 0,
    },
    {
      status: "need_correction",
      label: "Need Correction",
      count: statusCounts.need_correction ?? 0,
    },
    {
      status: "completed",
      label: "QC Completed",
      count: (statusCounts.completed ?? 0) + (statusCounts.final_qc ?? 0),
    },
    {
      status: "final_qc_completed",
      label: "QC2 Completed",
      count: statusCounts.final_qc_completed ?? 0,
    },
  ];

  const activeDesigners = report.employees.filter(
    (employee) => employee.roles.includes("designer") && employee.filesActive > 0
  ).length;
  const activeQc = report.employees.filter(
    (employee) => employee.roles.includes("qc") && employee.filesActive > 0
  ).length;
  const employeesWorking = report.employees.filter((employee) => employee.filesActive > 0).length;

  const attention: AdminAttentionItem[] = [
    ...priorityOrders.map((order) => ({
      id: `priority-${order.id}`,
      kind: "priority_order" as const,
      severity: "info" as const,
      title: "Priority order",
      details: order.folderName,
      orderId: order.id,
      mainOrderId: order.mainOrderId,
      createdAt: null,
    })),
    ...openFlags.map((flag) => ({
      id: `flag-${flag.id}`,
      kind: "open_flag" as const,
      severity: flag.flagType === "critical_error" ? ("critical" as const) : ("warning" as const),
      title: flag.flagType,
      details: flag.details ?? flag.fileName,
      orderId: flag.order.id,
      mainOrderId: flag.order.mainOrderId,
      createdAt: flag.createdAt.toISOString(),
    })),
    ...unreviewedReverts.map((revert) => ({
      id: `revert-${revert.id}`,
      kind: "unreviewed_revert" as const,
      severity: "warning" as const,
      title: "Unreviewed revert",
      details: revert.revertedByDesigner
        ? `Reverted by ${revert.revertedByDesigner}`
        : revert.fileName,
      orderId: revert.order.id,
      mainOrderId: revert.order.mainOrderId,
      createdAt: revert.occurredAt.toISOString(),
    })),
    ...slowEmployees.map((row) => ({
      id: `slow-${row.employeeId ?? row.name}`,
      kind: "slow_employee" as const,
      severity: "warning" as const,
      title: "Slow active designer",
      details: `${row.name} · ${row.filesActive} active file(s)`,
      employeeId: row.employeeId,
      createdAt: null,
    })),
  ].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));

  return {
    filters: {
      workDate: report.window.workDate,
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      shiftId: report.window.shiftId,
      shiftName: report.window.shiftName,
      windowStart: report.window.windowStart,
      windowEnd: report.window.windowEnd,
      isLive: report.window.isLive,
    },
    kpis: {
      activeMainOrders,
      activeCategoryOrders,
      filesInProduction: report.shiftSummary.throughput.activeFiles,
      filesInQc: report.shiftSummary.throughput.qcInProgress,
      needCorrection,
      submittedToQc: report.shiftSummary.throughput.submittedToQc,
      qcCompleted: report.shiftSummary.throughput.qcCompleted,
      avgProductionGapMinutes: report.shiftSummary.timing.avgProductionGapMinutes,
      openIssues: openIssueCount,
      activeOvertimeSessions: report.shiftSummary.overtime.activeSessions,
      rosterOnDuty: report.shiftSummary.roster.onDuty,
      employeesWithActivity: report.shiftSummary.roster.employeesWithActivity,
    },
    hourlySeries: report.hourlySeries,
    statusDistribution: aggregateStatusDistribution(statusCounts),
    topEmployees: buildTopEmployeesBySubmissions(report.employees),
    topClients: buildTopClientsByVolume(clientFiles),
    attention: attention.slice(0, 25),
    commandCenter: {
      workflow,
      performance: {
        averageEditMinutes: report.canonicalMetrics.editTime.average,
        medianEditMinutes: report.canonicalMetrics.editTime.median,
        p75EditMinutes: report.canonicalMetrics.editTime.p75,
        targetAchievementPercent:
          report.canonicalMetrics.targets.achievementRatePercent,
        sampleSize: report.canonicalMetrics.editTime.sampleSize,
      },
      workforce: {
        activeDesigners,
        activeQc,
        employeesWorking,
        withoutTrackedActivity: Math.max(
          0,
          report.shiftSummary.roster.onDuty - report.shiftSummary.roster.employeesWithActivity
        ),
        activeOvertime: report.shiftSummary.overtime.activeSessions,
      },
      delivery: {
        qcCompletedInWindow: report.shiftSummary.throughput.qcCompleted,
        deliveryBacklog: (statusCounts.completed ?? 0) + (statusCounts.final_qc ?? 0),
        qc2Pending: statusCounts.final_qc ?? 0,
        qc2CompletedInWindow: report.canonicalMetrics.qc2Completed,
        readyToUpload: null,
      },
      issues: report.shiftSummary.issues,
      caveats: [
        "Workflow queues are current snapshots within the selected-window population.",
        "Ready-to-Upload portfolio count is not part of the Phase 1A Overview summary.",
        "Elapsed timing is not productive time.",
      ],
    },
    generatedAt: new Date().toISOString(),
  };
}

/** Exported for tests — counts items with any milestone in window. */
export function countItemsInWindow(
  items: Array<{
    inProgressAt: Date | null;
    needQcAt: Date | null;
    qcInProgressAt: Date | null;
    completedAt: Date | null;
    finalQcAt: Date | null;
  }>,
  window: { windowStart: Date; windowEnd: Date },
  now: Date
): number {
  return items.filter((item) => itemTouchesWindow(item, window, now)).length;
}

export function countMilestonesInWindow(
  at: Date | null,
  window: { windowStart: Date; windowEnd: Date }
): boolean {
  return !!at && isWithinWindow(at, window);
}
