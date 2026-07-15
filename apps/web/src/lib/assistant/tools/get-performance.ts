import { buildPerformanceReport } from "@/lib/performance-report";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import type { AssistantFilterContext } from "./resolve-filters";

/**
 * Shift performance — same builder as GET /api/performance/report.
 * Uses includeDetails:false so employee rows stay light unless needed.
 */
export async function getShiftPerformanceTool(
  filterCtx: AssistantFilterContext,
  options: { includeEmployeeRows?: boolean } = {}
): Promise<AssistantToolResult> {
  const { context } = filterCtx;
  try {
    const report = await buildPerformanceReport({
      context,
      now: context.now,
      includeDetails: options.includeEmployeeRows === true,
    });
    if (!report) {
      return makeToolResult({
        tool: "get_shift_performance",
        status: "empty",
        filters: context.filters,
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: "Unable to build performance report for the selected filters.",
      });
    }

    const t = report.shiftSummary.throughput;
    const timing = report.shiftSummary.timing;
    const cm = report.canonicalMetrics;

    const employeeFacts =
      options.includeEmployeeRows === true
        ? report.employees.slice(0, 15).flatMap((row, index) => [
            fact(
              `emp.${index}.submitted`,
              `${row.name} submitted`,
              row.filesSubmitted,
              `performance.employees[${index}].filesSubmitted`,
              "files"
            ),
          ])
        : [];

    return makeToolResult({
      tool: "get_shift_performance",
      status: "ok",
      generatedAt: report.generatedAt,
      filters: {
        workDate: report.window.workDate,
        shiftId: report.window.shiftId,
        windowStart: report.window.windowStart,
        windowEnd: report.window.windowEnd,
        isLive: report.window.isLive,
      },
      metricIds: [
        "files_started",
        "files_submitted",
        "qc_in_progress",
        "qc_completed",
        "active_files",
        "edit_time",
        "qc_time",
        "target_achievement",
        "qc2_completed",
      ],
      limitations: [
        "Throughput and timing use the same formulas as the Performance admin page.",
        options.includeEmployeeRows
          ? "Employee rows capped at 15 for the assistant."
          : "Employee detail rows omitted (includeDetails=false).",
      ],
      facts: [
        fact("editsStarted", "Edits started", t.editsStarted, "files_started", "files"),
        fact("submittedToQc", "Submitted to QC", t.submittedToQc, "files_submitted", "files"),
        fact("qcInProgress", "QC in progress", t.qcInProgress, "qc_in_progress", "files"),
        fact("qcCompleted", "QC completed", t.qcCompleted, "qc_completed", "files"),
        fact("finalQc", "Final QC (arranged)", t.finalQc, "performance.throughput.finalQc", "files"),
        fact("activeFiles", "Active files", t.activeFiles, "active_files", "files"),
        fact("avgEditMinutes", "Avg edit minutes", timing.avgEditMinutes, "edit_time", "minutes"),
        fact("avgQcMinutes", "Avg QC minutes", timing.avgQcMinutes, "qc_time", "minutes"),
        fact(
          "targetAchievementPercent",
          "Target achievement",
          cm.targets.achievementRatePercent,
          "target_achievement",
          "%"
        ),
        fact("targetEligible", "Target eligible sample", cm.targets.eligibleFiles, "target_achievement", "files"),
        fact("qc2Completed", "QC2 completed", cm.qc2Completed, "qc2_completed", "files"),
        fact("rosterOnDuty", "Roster on duty", report.shiftSummary.roster.onDuty, "performance.roster.onDuty", "people"),
        fact(
          "employeesWithActivity",
          "Employees with activity",
          report.shiftSummary.roster.employeesWithActivity,
          "performance.roster.employeesWithActivity",
          "people"
        ),
        ...employeeFacts,
      ],
      data: {
        window: report.window,
        shiftSummary: report.shiftSummary,
        canonicalMetrics: {
          editTime: cm.editTime,
          qcTime: cm.qcTime,
          targets: cm.targets,
          qc2Completed: cm.qc2Completed,
        },
        employees: options.includeEmployeeRows ? report.employees.slice(0, 15) : undefined,
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_shift_performance",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Performance tool failed",
    });
  }
}
