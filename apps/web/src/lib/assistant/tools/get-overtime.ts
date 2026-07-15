import { buildAdminOvertimeReport } from "@/lib/admin-overtime";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import type { AssistantFilterContext } from "./resolve-filters";

export async function getOvertimeSummaryTool(
  filterCtx: AssistantFilterContext
): Promise<AssistantToolResult> {
  const { parsed, context } = filterCtx;
  try {
    const report = await buildAdminOvertimeReport(parsed, "all");
    const k = report.kpis;
    return makeToolResult({
      tool: "get_overtime_summary",
      status: "ok",
      filters: {
        workDate: report.workDate,
        shiftId: context.filters.shiftId,
        windowStart: report.window?.windowStart,
        windowEnd: report.window?.windowEnd,
      },
      metricIds: [],
      limitations: [
        "Overtime KPIs match the Admin Overtime page for the same work date / shift window.",
        "Session list capped at 25 for the assistant.",
      ],
      facts: [
        fact("active", "Active OT sessions", k.active, "overtime.kpis.active", "sessions"),
        fact("ended", "Ended OT sessions", k.ended, "overtime.kpis.ended", "sessions"),
        fact("approved", "Approved OT sessions", k.approved, "overtime.kpis.approved", "sessions"),
        fact(
          "totalOvertimeSeconds",
          "Total overtime seconds",
          k.totalOvertimeSeconds,
          "overtime.kpis.totalOvertimeSeconds",
          "seconds"
        ),
        fact(
          "totalOvertimeMinutes",
          "Total overtime minutes",
          Math.round((k.totalOvertimeSeconds / 60) * 10) / 10,
          "overtime.kpis.totalOvertimeSeconds",
          "minutes"
        ),
      ],
      data: {
        workDate: report.workDate,
        window: report.window,
        kpis: report.kpis,
        sessions: report.sessions.slice(0, 25),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_overtime_summary",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Overtime tool failed",
    });
  }
}
