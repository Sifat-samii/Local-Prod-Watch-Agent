import { buildAdminEmployeeDetail } from "@/lib/admin-employee-detail";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";
import type { AssistantFilterContext } from "./resolve-filters";

export async function getEmployeePerformanceTool(
  filterCtx: AssistantFilterContext,
  employeeId: string
): Promise<AssistantToolResult> {
  const { parsed, context } = filterCtx;
  const id = employeeId.trim();
  if (!id) {
    return makeToolResult({
      tool: "get_employee_performance",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: "employeeId is required.",
    });
  }

  try {
    const detail = await buildAdminEmployeeDetail(id, parsed);
    if (!detail?.employee) {
      return makeToolResult({
        tool: "get_employee_performance",
        status: "empty",
        filters: context.filters,
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: `No employee detail for "${id}" in the selected window.`,
      });
    }

    const perf = detail.performance;
    return makeToolResult({
      tool: "get_employee_performance",
      status: "ok",
      filters: {
        workDate: parsed.filters.workDate,
        shiftId: parsed.filters.shiftId,
        windowStart: detail.window.windowStart,
        windowEnd: detail.window.windowEnd,
      },
      metricIds: ["files_started", "files_submitted", "qc_completed"],
      limitations: [
        "Employee metrics come from buildPerformanceReport for the same filters as Admin Employee detail.",
      ],
      facts: [
        fact("employeeId", "Employee ID", detail.employee.employeeId, "employee.employeeId"),
        fact("name", "Name", detail.employee.name, "employee.name"),
        fact("designation", "Designation", detail.employee.designation, "employee.designation"),
        fact("filesStarted", "Files started", perf?.filesStarted ?? 0, "performance.filesStarted", "files"),
        fact("filesSubmitted", "Files submitted", perf?.filesSubmitted ?? 0, "performance.filesSubmitted", "files"),
        fact("filesQcCompleted", "QC completed", perf?.filesQcCompleted ?? 0, "performance.filesQcCompleted", "files"),
        fact("filesActive", "Active files", perf?.filesActive ?? 0, "performance.filesActive", "files"),
        fact("avgEditMinutes", "Avg edit minutes", perf?.avgEditMinutes ?? null, "performance.avgEditMinutes", "minutes"),
        fact("avgQcMinutes", "Avg QC minutes", perf?.avgQcMinutes ?? null, "performance.avgQcMinutes", "minutes"),
        fact("reverts", "Reverts", perf?.reverts ?? 0, "performance.reverts", "events"),
        fact("corrections", "Corrections", perf?.corrections ?? 0, "performance.corrections", "events"),
        fact("overtimeSeconds", "Overtime seconds", perf?.overtimeSeconds ?? 0, "performance.overtimeSeconds", "seconds"),
        fact("paceStatus", "Pace", perf?.paceStatus ?? null, "performance.paceStatus"),
        fact("otSessions", "OT sessions (work date)", detail.overtime.length, "employee.overtime", "sessions"),
      ],
      data: {
        employee: detail.employee,
        performance: perf
          ? {
              ...perf,
              files: undefined, // strip file-level detail from assistant payload
            }
          : null,
        overtime: detail.overtime.slice(0, 10),
        filters: detail.filters,
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_employee_performance",
      status: "error",
      filters: context.filters,
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Employee tool failed",
    });
  }
}
