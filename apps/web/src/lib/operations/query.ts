import {
  OPERATIONS_DEFAULT_PAGE_SIZE,
  OPERATIONS_MAX_PAGE_SIZE,
  type IssueOperationsFilters,
  type IssueSort,
  type OrderOperationsFilters,
  type OrderSort,
  type WorkflowOperationsFilters,
  type WorkflowSort,
} from "./contracts";

function value(params: URLSearchParams, key: string): string {
  return params.get(key)?.trim() ?? "";
}

function pageSize(params: URLSearchParams): number {
  const parsed = Number(params.get("pageSize") ?? OPERATIONS_DEFAULT_PAGE_SIZE);
  if (!Number.isInteger(parsed) || parsed <= 0) return OPERATIONS_DEFAULT_PAGE_SIZE;
  return Math.min(parsed, OPERATIONS_MAX_PAGE_SIZE);
}

function enumValue<T extends string>(
  candidate: string,
  allowed: readonly T[],
  fallback: T
): T {
  return allowed.includes(candidate as T) ? (candidate as T) : fallback;
}

export function parseWorkflowOperationsFilters(
  params: URLSearchParams
): WorkflowOperationsFilters {
  return {
    search: value(params, "search"),
    client: value(params, "client"),
    mainOrderId: value(params, "mainOrderId"),
    orderId: value(params, "orderId"),
    category: value(params, "category"),
    status: value(params, "status"),
    designer: value(params, "designer"),
    qc: value(params, "qc"),
    priority: enumValue(value(params, "priority"), ["all", "true", "false"], "all"),
    issueStatus: value(params, "issueStatus"),
    filename: value(params, "filename"),
    sort: enumValue<WorkflowSort>(
      value(params, "sort"),
      ["activity_desc", "filename_asc", "status_asc", "client_asc"],
      "activity_desc"
    ),
    cursor: value(params, "cursor") || null,
    pageSize: pageSize(params),
  };
}

export function parseOrderOperationsFilters(
  params: URLSearchParams
): OrderOperationsFilters {
  return {
    search: value(params, "search"),
    client: value(params, "client"),
    category: value(params, "category"),
    status: value(params, "status"),
    priority: enumValue(value(params, "priority"), ["all", "true", "false"], "all"),
    issueStatus: value(params, "issueStatus"),
    deliveryState: value(params, "deliveryState"),
    sort: enumValue<OrderSort>(
      value(params, "sort"),
      ["registered_desc", "activity_desc", "client_asc", "progress_desc"],
      "activity_desc"
    ),
    cursor: value(params, "cursor") || null,
    pageSize: pageSize(params),
  };
}

export function parseIssueOperationsFilters(
  params: URLSearchParams,
  defaults: { workDate: string; shiftId: string }
): IssueOperationsFilters {
  return {
    status: enumValue(
      value(params, "status"),
      ["all", "open", "acknowledged", "resolved", "ignored", "legacy"],
      "open"
    ),
    severity: value(params, "severity"),
    type: value(params, "type"),
    client: value(params, "client"),
    orderId: value(params, "orderId"),
    owner: value(params, "owner"),
    age: value(params, "age"),
    workDate: value(params, "workDate") || defaults.workDate,
    shiftId: value(params, "shiftId") || defaults.shiftId,
    sort: enumValue<IssueSort>(
      value(params, "sort"),
      ["opened_desc", "severity_desc", "status_asc"],
      "opened_desc"
    ),
    cursor: value(params, "cursor") || null,
    pageSize: pageSize(params),
  };
}

export function setOperationsUrlFilter(
  current: URLSearchParams,
  updates: Record<string, string | null | undefined>
): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [key, nextValue] of Object.entries(updates)) {
    if (nextValue == null || nextValue === "" || nextValue === "all") next.delete(key);
    else next.set(key, nextValue);
  }
  next.delete("cursor");
  return next;
}
