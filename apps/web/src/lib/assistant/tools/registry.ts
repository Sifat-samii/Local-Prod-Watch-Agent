import type { SessionUser } from "@/lib/session-types";
import type { AssistantToolResult } from "./envelope";
import type { AssistantFilterInput, AssistantFilterContext } from "./resolve-filters";
import { resolveAssistantFilters } from "./resolve-filters";
import { getMetricDefinitionTool } from "./get-metric-definition";
import { getAdminOverviewTool } from "./get-admin-overview";
import { getIssueSummaryTool } from "./get-issues";
import { getShiftPerformanceTool } from "./get-performance";
import { getOvertimeSummaryTool } from "./get-overtime";
import { getAgentHealthTool } from "./get-agent-health";
import { getShiftDashboardTool } from "./get-shift-dashboard";
import { getQc2SummaryTool } from "./get-qc2-summary";
import { getEmployeePerformanceTool } from "./get-employee-detail";
import { getClientCategoryAnalyticsTool } from "./get-client-analytics";
import { getRosterComparisonTool } from "./get-roster";
import {
  lookupOrderOperationsTool,
  lookupWorkflowTraceTool,
} from "./get-order-operations";

export const ASSISTANT_TOOL_NAMES = [
  "get_metric_definition",
  "get_admin_overview",
  "get_issue_summary",
  "get_shift_performance",
  "get_overtime_summary",
  "get_agent_health",
  "get_shift_dashboard",
  "get_qc2_summary",
  "get_employee_performance",
  "get_client_category_analytics",
  "get_roster_comparison",
  "lookup_order_operations",
  "lookup_workflow_trace",
] as const;

export type AssistantToolName = (typeof ASSISTANT_TOOL_NAMES)[number];

export type ToolCallRequest = {
  tool: AssistantToolName;
  args?: Record<string, string | boolean | undefined>;
};

const TOOL_NEEDS_FILTERS = new Set<AssistantToolName>([
  "get_admin_overview",
  "get_issue_summary",
  "get_shift_performance",
  "get_overtime_summary",
  "get_employee_performance",
  "get_roster_comparison",
]);

/**
 * Execute one or more read-only tools. Filter context is resolved once and
 * shared by windowed tools so numbers stay consistent.
 */
export async function runAssistantTools(
  user: SessionUser,
  calls: ToolCallRequest[],
  filters?: AssistantFilterInput
): Promise<{
  results: AssistantToolResult[];
  filterError?: string;
  workDate?: string;
  shiftId?: string;
}> {
  const uniqueCalls = dedupeCalls(calls);
  if (uniqueCalls.length === 0) {
    return { results: [] };
  }

  const needsFilters = uniqueCalls.some((call) => TOOL_NEEDS_FILTERS.has(call.tool));
  let filterContext: AssistantFilterContext | undefined;
  if (needsFilters) {
    const resolved = await resolveAssistantFilters(user, filters);
    if (!resolved.ok) {
      return { results: [], filterError: resolved.error };
    }
    filterContext = resolved.value;
  }

  const results = await Promise.all(uniqueCalls.map((call) => executeOne(call, filterContext)));

  return {
    results,
    workDate: filterContext?.context.filters.workDate,
    shiftId: filterContext?.context.filters.shiftId,
  };
}

function dedupeCalls(calls: ToolCallRequest[]): ToolCallRequest[] {
  const seen = new Set<string>();
  const out: ToolCallRequest[] = [];
  for (const call of calls) {
    const key = `${call.tool}:${JSON.stringify(call.args ?? {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(call);
  }
  return out.slice(0, 4);
}

async function executeOne(
  call: ToolCallRequest,
  filterContext: AssistantFilterContext | undefined
): Promise<AssistantToolResult> {
  const needFilters = TOOL_NEEDS_FILTERS.has(call.tool);
  if (needFilters && !filterContext) {
    return {
      tool: call.tool,
      status: "error",
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Dhaka",
      contractVersion: "1.0.0",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: "Filter context required for this tool.",
    };
  }

  switch (call.tool) {
    case "get_metric_definition":
      return getMetricDefinitionTool({
        metricId: typeof call.args?.metricId === "string" ? call.args.metricId : undefined,
        query: typeof call.args?.query === "string" ? call.args.query : undefined,
      });
    case "get_admin_overview":
      return getAdminOverviewTool(filterContext!);
    case "get_issue_summary":
      return getIssueSummaryTool(
        filterContext!,
        typeof call.args?.typeFilter === "string" ? call.args.typeFilter : null
      );
    case "get_shift_performance":
      return getShiftPerformanceTool(filterContext!, {
        includeEmployeeRows: call.args?.includeEmployeeRows === true,
      });
    case "get_overtime_summary":
      return getOvertimeSummaryTool(filterContext!);
    case "get_agent_health":
      return getAgentHealthTool();
    case "get_shift_dashboard":
      return getShiftDashboardTool();
    case "get_qc2_summary":
      return getQc2SummaryTool();
    case "get_employee_performance":
      return getEmployeePerformanceTool(
        filterContext!,
        typeof call.args?.employeeId === "string" ? call.args.employeeId : ""
      );
    case "get_client_category_analytics":
      return getClientCategoryAnalyticsTool(
        typeof call.args?.clientId === "string" ? call.args.clientId : ""
      );
    case "get_roster_comparison":
      return getRosterComparisonTool(filterContext!);
    case "lookup_order_operations":
      return lookupOrderOperationsTool({
        search: typeof call.args?.search === "string" ? call.args.search : undefined,
        status: typeof call.args?.status === "string" ? call.args.status : undefined,
        client: typeof call.args?.client === "string" ? call.args.client : undefined,
      });
    case "lookup_workflow_trace":
      return lookupWorkflowTraceTool(
        typeof call.args?.workflowItemId === "string" ? call.args.workflowItemId : ""
      );
    default: {
      const _exhaustive: never = call.tool;
      return _exhaustive;
    }
  }
}
