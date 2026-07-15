import { buildShiftDashboard } from "@/lib/shift-dashboard";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";

/**
 * Live shift dashboard — current clock shift only (same as /api/shift-dashboard).
 * Historical workDate filters are intentionally ignored.
 */
export async function getShiftDashboardTool(): Promise<AssistantToolResult> {
  try {
    const result = await buildShiftDashboard("all");
    if ("error" in result) {
      return makeToolResult({
        tool: "get_shift_dashboard",
        status: "empty",
        filters: {},
        metricIds: [],
        limitations: ["Uses the current live shift only; historical filters are ignored."],
        facts: [],
        data: null,
        error: result.error,
      });
    }

    const dash = result;
    const fileKpi = dash.kpiGroups.fileStatus;
    const orderKpi = dash.kpiGroups.orders;
    const empKpi = dash.kpiGroups.employees;

    // Prefer KPI values that the dashboard already computed — do not recompute.
    const fileFacts = Object.entries(fileKpi).map(([key, value]) =>
      fact(`file.${key}`, `Files: ${key}`, typeof value === "number" ? value : String(value), `shiftDashboard.kpiGroups.fileStatus.${key}`)
    );
    const orderFacts = Object.entries(orderKpi).map(([key, value]) =>
      fact(`order.${key}`, `Orders: ${key}`, typeof value === "number" ? value : String(value), `shiftDashboard.kpiGroups.orders.${key}`)
    );
    const empFacts = Object.entries(empKpi).map(([key, value]) =>
      fact(`emp.${key}`, `Employees: ${key}`, typeof value === "number" ? value : String(value), `shiftDashboard.kpiGroups.employees.${key}`)
    );

    return makeToolResult({
      tool: "get_shift_dashboard",
      status: "ok",
      generatedAt: dash.generatedAt,
      filters: {
        workDate: dash.shift.workDate,
        shiftId: dash.shift.id,
        windowStart: dash.shift.windowStart,
        windowEnd: dash.shift.windowEnd,
        isLive: true,
      },
      metricIds: [],
      limitations: [
        "Live current-shift snapshot only — matches Shift Dashboard, not historical overview filters.",
        "Order and employee lists are omitted; use KPIs for accuracy.",
      ],
      facts: [...fileFacts, ...orderFacts, ...empFacts].slice(0, 40),
      data: {
        shift: dash.shift,
        kpiGroups: dash.kpiGroups,
        overtimeSummary: dash.overtimeSummary,
        issueCount: Array.isArray(dash.issues) ? dash.issues.length : undefined,
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_shift_dashboard",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Shift dashboard tool failed",
    });
  }
}
