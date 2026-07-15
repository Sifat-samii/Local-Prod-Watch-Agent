import type { AssistantFilterInput } from "../tools/resolve-filters";

/**
 * Canonical admin deep links for analyze actions.
 * Only real dashboard routes; append workDate/shiftId when present so the
 * destination matches the assistant filter context.
 */

const ADMIN_PATHS = {
  overview: "/admin/overview",
  issues: "/admin/issues",
  performance: "/admin/performance",
  overtime: "/admin/overtime",
  roster: "/admin/roster",
  qc2: "/admin/qc2",
  orders: "/admin/orders",
  workflow: "/admin/workflow",
  shiftDashboard: "/admin/shift-dashboard",
  employees: "/admin/employees",
  clients: "/admin/clients",
} as const;

export type AdminDeepLinkKey = keyof typeof ADMIN_PATHS;

export function buildAdminHref(
  key: AdminDeepLinkKey,
  filters?: AssistantFilterInput
): string {
  const path = ADMIN_PATHS[key];
  const params = new URLSearchParams();
  if (filters?.workDate) params.set("workDate", filters.workDate);
  if (filters?.shiftId) params.set("shiftId", filters.shiftId);
  if (filters?.fromDate) params.set("fromDate", filters.fromDate);
  if (filters?.toDate) params.set("toDate", filters.toDate);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export type AssistantAction = {
  label: string;
  href: string;
};

export function actionsForTools(
  toolNames: string[],
  filters?: AssistantFilterInput
): AssistantAction[] {
  const actions: AssistantAction[] = [];
  const add = (key: AdminDeepLinkKey, label: string) => {
    const href = buildAdminHref(key, filters);
    if (!actions.some((a) => a.href === href)) actions.push({ label, href });
  };

  for (const tool of toolNames) {
    switch (tool) {
      case "get_admin_overview":
        add("overview", "Open Overview");
        break;
      case "get_issue_summary":
        add("issues", "Open Issues");
        break;
      case "get_shift_performance":
        add("performance", "Open Performance");
        break;
      case "get_overtime_summary":
        add("overtime", "Open Overtime");
        break;
      case "get_roster_comparison":
        add("roster", "Open Roster");
        break;
      case "get_qc2_summary":
        add("qc2", "Open QC2");
        break;
      case "get_shift_dashboard":
        add("shiftDashboard", "Open Shift Dashboard");
        break;
      case "lookup_order_operations":
        add("orders", "Open Orders");
        break;
      case "get_employee_performance":
        add("employees", "Open Employees");
        break;
      case "get_client_category_analytics":
        add("clients", "Open Clients");
        break;
      case "get_agent_health":
        add("overview", "Open Overview (agent strip)");
        break;
      default:
        break;
    }
  }

  if (actions.length === 0) add("overview", "Open Overview");
  return actions.slice(0, 6);
}
