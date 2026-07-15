import { buildIssuesReport } from "@/lib/issues-analytics";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import type { AssistantFilterContext } from "./resolve-filters";

export async function getIssueSummaryTool(
  filterCtx: AssistantFilterContext,
  typeFilter?: string | null
): Promise<AssistantToolResult> {
  const { parsed, context } = filterCtx;
  try {
    const report = await buildIssuesReport(parsed, { typeFilter, now: context.now });
    if (!report) {
      return makeToolResult({
        tool: "get_issue_summary",
        status: "empty",
        filters: context.filters,
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: "Unable to build issues report for the selected filters.",
      });
    }

    const k = report.kpis;
    return makeToolResult({
      tool: "get_issue_summary",
      status: "ok",
      generatedAt: report.generatedAt,
      filters: {
        workDate: report.filters.workDate,
        shiftId: report.filters.shiftId,
        windowStart: report.filters.windowStart,
        windowEnd: report.filters.windowEnd,
        isLive: report.filters.isLive,
      },
      metricIds: [],
      limitations: [
        "Issue KPIs follow the issues admin page for the same shift window.",
        "Items list is capped for the assistant (top 25 by age/severity ordering from the report).",
      ],
      facts: [
        fact("reverts", "Reverts", k.reverts, "issues.kpis.reverts", "events"),
        fact("corrections", "Corrections", k.corrections, "issues.kpis.corrections", "events"),
        fact("wrongFolder", "Wrong folder", k.wrongFolder, "issues.kpis.wrongFolder", "events"),
        fact("unreviewedReverts", "Unreviewed reverts", k.unreviewedReverts, "issues.kpis.unreviewedReverts", "events"),
        fact("openFlags", "Open flags", k.openFlags, "issues.kpis.openFlags", "flags"),
        fact("total", "Total issue events", k.total, "issues.kpis.total", "events"),
      ],
      data: {
        filters: report.filters,
        kpis: report.kpis,
        items: report.items.slice(0, 25),
        reviewQueue: report.reviewQueue.slice(0, 15),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_issue_summary",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Issues tool failed",
    });
  }
}
