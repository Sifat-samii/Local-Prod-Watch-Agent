import type { UserRole } from "./session-types";

export type NavIconKey =
  | "alarmClock"
  | "alertTriangle"
  | "barChart3"
  | "building2"
  | "calendarDays"
  | "clipboardList"
  | "clock"
  | "layoutDashboard"
  | "package"
  | "packageCheck"
  | "timer"
  | "users";

export type AppNavLink = {
  href: string;
  label: string;
  icon: NavIconKey;
};

export type AdminNavigationPermission =
  | "admin.command.view"
  | "admin.operations.view"
  | "admin.delivery.manage"
  | "admin.people.view"
  | "admin.people.manage"
  | "admin.clients.manage"
  | "admin.analytics.view";

export type NavMatchStrategy = "exact" | "prefix";

export type AdminNavAlias = {
  href: string;
  match: NavMatchStrategy;
};

export type AdminNavItem = AppNavLink & {
  id: string;
  permission: AdminNavigationPermission;
  aliases: readonly AdminNavAlias[];
  activeMatch: NavMatchStrategy;
  /** `hidden` keeps the route/page available but out of the sidebar for now. */
  visibility: "current" | "hidden";
};

export type AdminNavGroup = {
  id: "command" | "operations" | "people" | "clients";
  label: string;
  items: readonly AdminNavItem[];
};

/**
 * Shift Incharge navigation is intentionally unchanged by the Admin Phase 0
 * shell work. Keep this list flat because the existing production navbar is a
 * separate, stable experience.
 */
export const SHIFT_INCHARGE_LINKS: readonly AppNavLink[] = [
  { href: "/shift-incharge/shift-dashboard", label: "Dashboard", icon: "layoutDashboard" },
  { href: "/shift-incharge/production", label: "Workflow", icon: "clipboardList" },
  { href: "/shift-incharge/orders", label: "Orders", icon: "package" },
  { href: "/shift-incharge/qc2", label: "QC2", icon: "packageCheck" },
  { href: "/shift-incharge/clients", label: "Clients", icon: "building2" },
  { href: "/shift-incharge/time-tracking", label: "Time", icon: "timer" },
  { href: "/shift-incharge/performance", label: "Performance", icon: "clock" },
];

/** Accounts: SI surfaces minus SI Orders/QC2, plus view-only Admin Orders. */
export const ACCOUNTS_LINKS: readonly AppNavLink[] = [
  { href: "/shift-incharge/shift-dashboard", label: "Dashboard", icon: "layoutDashboard" },
  { href: "/shift-incharge/production", label: "Workflow", icon: "clipboardList" },
  { href: "/admin/orders", label: "Orders", icon: "package" },
  { href: "/shift-incharge/clients", label: "Clients", icon: "building2" },
  { href: "/shift-incharge/time-tracking", label: "Time", icon: "timer" },
  { href: "/shift-incharge/performance", label: "Performance", icon: "clock" },
];

export const EMPLOYEE_NAV_LINKS: readonly AppNavLink[] = [
  { href: "/employee/dashboard", label: "Dashboard", icon: "layoutDashboard" },
  { href: "/employee/tasks", label: "Tasks", icon: "clipboardList" },
  { href: "/employee/profile", label: "Profile", icon: "users" },
];

/**
 * Current Admin destinations only. Future audit routes are deliberately absent
 * until their data, permissions, and pages exist.
 *
 * Permission keys are Phase 0 architecture vocabulary. Existing middleware and
 * server role checks remain the authorization source of truth in this phase.
 */
export const ADMIN_NAVIGATION_GROUPS: readonly AdminNavGroup[] = [
  {
    id: "command",
    label: "Command",
    items: [
      {
        id: "overview",
        href: "/admin/overview",
        label: "Overview",
        icon: "barChart3",
        permission: "admin.command.view",
        aliases: [{ href: "/admin", match: "exact" }],
        activeMatch: "prefix",
        visibility: "current",
      },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    items: [
      {
        id: "shift-dashboard",
        href: "/admin/shift-dashboard",
        label: "Shift Dashboard",
        icon: "layoutDashboard",
        permission: "admin.operations.view",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
      {
        id: "workflow",
        href: "/admin/workflow",
        label: "Workflow",
        icon: "clipboardList",
        permission: "admin.operations.view",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
      {
        id: "orders",
        href: "/admin/orders",
        label: "Orders",
        icon: "package",
        permission: "admin.operations.view",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
      {
        id: "issues",
        href: "/admin/issues",
        label: "Issues",
        icon: "alertTriangle",
        permission: "admin.operations.view",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
    ],
  },
  {
    id: "people",
    label: "People",
    items: [
      {
        id: "performance",
        href: "/admin/performance",
        label: "Performance",
        icon: "clock",
        permission: "admin.people.view",
        aliases: [{ href: "/admin/shifts", match: "exact" }],
        activeMatch: "prefix",
        visibility: "current",
      },
      {
        id: "staff",
        href: "/admin/employees",
        label: "Staff",
        icon: "users",
        permission: "admin.people.view",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
      {
        id: "roster",
        href: "/admin/roster",
        label: "Roster",
        icon: "calendarDays",
        permission: "admin.people.manage",
        aliases: [],
        activeMatch: "prefix",
        visibility: "hidden",
      },
      {
        id: "overtime",
        href: "/admin/overtime",
        label: "Overtime",
        icon: "alarmClock",
        permission: "admin.people.manage",
        aliases: [],
        activeMatch: "prefix",
        visibility: "hidden",
      },
    ],
  },
  {
    id: "clients",
    label: "Clients & Timing",
    items: [
      {
        id: "clients",
        href: "/admin/clients",
        label: "Clients",
        icon: "building2",
        permission: "admin.clients.manage",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
      {
        id: "time-tracking",
        href: "/admin/time-tracking",
        label: "Time Tracking",
        icon: "timer",
        permission: "admin.analytics.view",
        aliases: [],
        activeMatch: "prefix",
        visibility: "current",
      },
    ],
  },
];

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

export function pathMatchesNavigationTarget(
  pathname: string,
  href: string,
  strategy: NavMatchStrategy
): boolean {
  const current = normalizePathname(pathname);
  const target = normalizePathname(href);
  if (strategy === "exact") return current === target;
  return current === target || current.startsWith(`${target}/`);
}

export function isAdminNavItemActive(pathname: string, item: AdminNavItem): boolean {
  if (pathMatchesNavigationTarget(pathname, item.href, item.activeMatch)) return true;
  return item.aliases.some((alias) =>
    pathMatchesNavigationTarget(pathname, alias.href, alias.match)
  );
}

export function getAdminNavigationGroups(role: UserRole): readonly AdminNavGroup[] {
  if (role !== "admin") return [];
  return ADMIN_NAVIGATION_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.visibility === "current"),
  })).filter((group) => group.items.length > 0);
}

export function getShiftInchargeNavLinks(): readonly AppNavLink[] {
  return SHIFT_INCHARGE_LINKS;
}

export function getAccountsNavLinks(): readonly AppNavLink[] {
  // Defensive: Accounts must never see QC2 in nav.
  return ACCOUNTS_LINKS.filter(
    (link) => !/qc2/i.test(link.href) && !/^qc2$/i.test(link.label)
  );
}

export function getEmployeeNavLinks(): readonly AppNavLink[] {
  return EMPLOYEE_NAV_LINKS;
}

/** Backward-compatible flat accessor for callers that do not render groups. */
export function getNavLinks(role: UserRole): readonly AppNavLink[] {
  if (role === "admin") {
    return getAdminNavigationGroups(role).flatMap((group) => group.items);
  }
  if (role === "employee") {
    return EMPLOYEE_NAV_LINKS;
  }
  if (role === "accounts") {
    return getAccountsNavLinks();
  }
  return SHIFT_INCHARGE_LINKS;
}
