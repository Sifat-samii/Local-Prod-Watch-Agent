import { buildRosterComparisonReport } from "@/lib/roster-analytics";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import type { AssistantFilterContext } from "./resolve-filters";

export async function getRosterComparisonTool(
  filterCtx: AssistantFilterContext
): Promise<AssistantToolResult> {
  const { parsed, context } = filterCtx;
  try {
    const report = await buildRosterComparisonReport(parsed);
    if (!report) {
      return makeToolResult({
        tool: "get_roster_comparison",
        status: "empty",
        filters: context.filters,
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: "Unable to build roster comparison for the selected filters.",
      });
    }

    return makeToolResult({
      tool: "get_roster_comparison",
      status: "ok",
      filters: {
        workDate: report.workDate,
        shiftId: context.filters.shiftId,
        windowStart: report.window.windowStart,
        windowEnd: report.window.windowEnd,
      },
      metricIds: [],
      limitations: [
        "Roster comparison matches the Admin Roster page for the same filters.",
        "Mismatch rows capped at 40 for the assistant.",
      ],
      facts: [
        fact("scheduled", "Scheduled", report.kpis.scheduled, "roster.kpis.scheduled", "people"),
        fact("active", "Active (had activity)", report.kpis.active, "roster.kpis.active", "people"),
        fact("absent", "Absent", report.kpis.absent, "roster.kpis.absent", "people"),
        fact("unexpected", "Unexpected", report.kpis.unexpected, "roster.kpis.unexpected", "people"),
      ],
      data: {
        workDate: report.workDate,
        shift: report.shift,
        kpis: report.kpis,
        rows: report.rows
          .filter((row) => row.mismatch != null || !row.hadActivity)
          .slice(0, 40),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_roster_comparison",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Roster tool failed",
    });
  }
}
