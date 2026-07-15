import { buildAdminOverview } from "@/lib/admin-analytics";
import { adminOverviewCacheKey, readAdminOverviewCache } from "@/lib/admin-overview-cache";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import type { AssistantFilterContext } from "./resolve-filters";

/**
 * Admin overview KPIs — same builder + short TTL cache as GET /api/admin/overview.
 */
export async function getAdminOverviewTool(
  filterCtx: AssistantFilterContext
): Promise<AssistantToolResult> {
  const { context, parsed } = filterCtx;

  try {
    const cached = await readAdminOverviewCache(adminOverviewCacheKey(context), () =>
      buildAdminOverview(parsed, context.now, context)
    );
    const overview = cached.value;
    if (!overview) {
      return makeToolResult({
        tool: "get_admin_overview",
        status: "empty",
        filters: context.filters,
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: "Unable to build overview for the selected filters.",
      });
    }

    const k = overview.kpis;
    const cc = overview.commandCenter;
    const facts = [
      fact("activeMainOrders", "Active main orders", k.activeMainOrders, "overview.kpis.activeMainOrders", "orders"),
      fact("activeCategoryOrders", "Active category orders", k.activeCategoryOrders, "overview.kpis.activeCategoryOrders", "orders"),
      fact("filesInProduction", "Files in production", k.filesInProduction, "overview.kpis.filesInProduction", "files"),
      fact("filesInQc", "Files in QC", k.filesInQc, "overview.kpis.filesInQc", "files"),
      fact("needCorrection", "Need correction", k.needCorrection, "need_correction", "files"),
      fact("submittedToQc", "Submitted to QC", k.submittedToQc, "files_submitted", "files"),
      fact("qcCompleted", "QC completed (window)", k.qcCompleted, "qc_completed", "files"),
      fact("openIssues", "Open issues", k.openIssues, "overview.kpis.openIssues", "issues"),
      fact("activeOvertimeSessions", "Active overtime sessions", k.activeOvertimeSessions, "overview.kpis.activeOvertimeSessions", "sessions"),
      fact("rosterOnDuty", "Roster on duty", k.rosterOnDuty, "overview.kpis.rosterOnDuty", "people"),
      fact("employeesWithActivity", "Employees with activity", k.employeesWithActivity, "overview.kpis.employeesWithActivity", "people"),
      fact("avgProductionGapMinutes", "Avg production gap", k.avgProductionGapMinutes, "overview.kpis.avgProductionGapMinutes", "minutes"),
      fact("deliveryBacklog", "Delivery backlog", cc.delivery.deliveryBacklog, "delivery_backlog", "orders"),
      fact("qc2Pending", "QC2 pending", cc.delivery.qc2Pending, "overview.commandCenter.delivery.qc2Pending", "orders"),
      fact("qc2CompletedInWindow", "QC2 completed (window)", cc.delivery.qc2CompletedInWindow, "qc2_completed", "files"),
      fact("readyToUpload", "Ready to upload", cc.delivery.readyToUpload, "ready_to_upload", "main orders"),
      fact("reverts", "Reverts", cc.issues.reverts, "overview.commandCenter.issues.reverts", "events"),
      fact("corrections", "Corrections", cc.issues.corrections, "overview.commandCenter.issues.corrections", "events"),
      fact("wrongFolder", "Wrong folder", cc.issues.wrongFolder, "overview.commandCenter.issues.wrongFolder", "events"),
      fact(
        "targetAchievementPercent",
        "Target achievement",
        cc.performance.targetAchievementPercent,
        "target_achievement",
        "%"
      ),
      fact("avgEditMinutes", "Average edit time", cc.performance.averageEditMinutes, "edit_time", "minutes"),
    ];

    return makeToolResult({
      tool: "get_admin_overview",
      status: "ok",
      generatedAt: overview.generatedAt,
      filters: {
        workDate: overview.filters.workDate,
        shiftId: overview.filters.shiftId,
        fromDate: overview.filters.fromDate,
        toDate: overview.filters.toDate,
        windowStart: overview.filters.windowStart,
        windowEnd: overview.filters.windowEnd,
        isLive: overview.filters.isLive,
      },
      metricIds: [
        "active_orders",
        "active_files",
        "need_correction",
        "files_submitted",
        "qc_completed",
        "delivery_backlog",
        "qc2_completed",
        "ready_to_upload",
        "target_achievement",
      ],
      limitations: [
        ...(cc.caveats ?? []),
        "Current-state metrics are snapshots; milestone metrics use latest-cycle timestamps.",
        `Cache: ${cached.cacheStatus}`,
      ],
      facts,
      data: {
        filters: overview.filters,
        kpis: overview.kpis,
        commandCenter: overview.commandCenter,
        statusDistribution: overview.statusDistribution,
        topEmployees: overview.topEmployees.slice(0, 5),
        topClients: overview.topClients.slice(0, 5),
        attention: overview.attention.slice(0, 10),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_admin_overview",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Overview tool failed",
    });
  }
}
