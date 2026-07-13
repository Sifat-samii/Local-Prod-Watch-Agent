export const COMMAND_CENTER_DRILLDOWNS = {
  orders: "/admin/orders",
  workflow: "/admin/workflow",
  issues: "/admin/issues",
  qc2: "/admin/qc2",
  employees: "/admin/employees",
  roster: "/admin/roster",
  overtime: "/admin/overtime",
  performance: "/admin/performance",
} as const;

const WORKFLOW_FILTER_STATUSES = new Set([
  "not_started",
  "not_started_reverted",
  "reverted",
  "in_progress",
  "need_qc",
  "qc_in_progress",
  "need_correction",
  "completed",
  "final_qc",
  "final_qc_completed",
  "wrong_folder",
  "error_file_name",
  "critical_error",
]);

export function workflowDrilldownHref(status?: string): string {
  if (!status || !WORKFLOW_FILTER_STATUSES.has(status)) {
    return COMMAND_CENTER_DRILLDOWNS.workflow;
  }
  return `${COMMAND_CENTER_DRILLDOWNS.workflow}?status=${encodeURIComponent(status)}`;
}

export function readWorkflowStatusFilter(searchParams: URLSearchParams): string {
  const status = searchParams.get("status") ?? "";
  return WORKFLOW_FILTER_STATUSES.has(status) ? status : "";
}

