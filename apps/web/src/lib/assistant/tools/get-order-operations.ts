import { listOrderOperations } from "@/lib/operations/orders-repository";
import { getWorkflowOperationsTrace } from "@/lib/operations/workflow-trace";
import type { OrderOperationsFilters } from "@/lib/operations/contracts";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";

const ASSISTANT_OPS_PAGE_SIZE = 15;

export async function lookupOrderOperationsTool(input: {
  search?: string;
  status?: string;
  client?: string;
}): Promise<AssistantToolResult> {
  const filters: OrderOperationsFilters = {
    search: input.search?.trim() ?? "",
    client: input.client?.trim() ?? "",
    category: "",
    status: input.status?.trim() ?? "",
    priority: "all",
    issueStatus: "",
    deliveryState: "",
    sort: "registered_desc",
    cursor: null,
    pageSize: ASSISTANT_OPS_PAGE_SIZE,
  };

  try {
    const result = await listOrderOperations(filters, { includeOptions: false });
    return makeToolResult({
      tool: "lookup_order_operations",
      status: "ok",
      generatedAt: result.generatedAt,
      filters: {},
      metricIds: [],
      limitations: [
        "Order operations list is not shift-windowed.",
        `Row-capped at ${ASSISTANT_OPS_PAGE_SIZE}; hasMore=${result.page.hasMore}.`,
      ],
      facts: [
        fact("total", "Matching main/orphan orders", result.page.total, "orderOperations.page.total", "orders"),
        fact("returned", "Rows returned", result.rows.length, "orderOperations.rows.length", "orders"),
        fact("hasMore", "More pages available", result.page.hasMore, "orderOperations.page.hasMore"),
      ],
      data: {
        filters: result.filters,
        page: result.page,
        rows: result.rows.map((row) => ({
          id: row.id,
          mainOrderName: row.mainOrderName,
          clientName: row.clientName,
          status: row.status,
          totalImages: row.totalImages,
          qcCompleted: row.qcCompleted,
          qc2Completed: row.qc2Completed,
          progress: row.progress,
          categoryCount: row.categoryCount,
        })),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "lookup_order_operations",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Order operations tool failed",
    });
  }
}

export async function lookupWorkflowTraceTool(
  workflowItemId: string
): Promise<AssistantToolResult> {
  const id = workflowItemId.trim();
  if (!id) {
    return makeToolResult({
      tool: "lookup_workflow_trace",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: "workflowItemId is required.",
    });
  }

  try {
    const trace = await getWorkflowOperationsTrace(id);
    if (!trace) {
      return makeToolResult({
        tool: "lookup_workflow_trace",
        status: "empty",
        filters: {},
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: `No workflow item "${id}".`,
      });
    }

    const current = trace.current;
    return makeToolResult({
      tool: "lookup_workflow_trace",
      status: "ok",
      generatedAt: trace.generatedAt,
      filters: {},
      metricIds: [],
      limitations: [
        "Workflow trace is capped by the operations module (transitions/events truncated when completeness flags say so).",
        trace.completeness.truncated.transitions || trace.completeness.truncated.fileEvents
          ? "Some history arrays are truncated."
          : "History arrays not truncated at the module page size.",
      ],
      facts: [
        fact("workflowItemId", "Workflow item", current.id, "workflowTrace.current.id"),
        fact("baseName", "Base name", current.baseName, "workflowTrace.current.baseName"),
        fact("status", "Status", current.status, "workflowTrace.current.status"),
        fact("hasFinalQc", "Has Final QC", current.hasFinalQc, "workflowTrace.current.hasFinalQc"),
      ],
      data: {
        current,
        completeness: trace.completeness,
        timelinePreview: Array.isArray(trace.timeline) ? trace.timeline.slice(0, 20) : undefined,
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "lookup_workflow_trace",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Workflow trace tool failed",
    });
  }
}
