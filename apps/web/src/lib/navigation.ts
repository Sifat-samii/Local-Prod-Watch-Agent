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

const SHIFT_INCHARGE_LINKS: AppNavLink[] = [
  { href: "/shift-incharge/shift-dashboard", label: "Dashboard", icon: "layoutDashboard" },
  { href: "/shift-incharge/production", label: "Workflow", icon: "clipboardList" },
  { href: "/shift-incharge/orders", label: "Orders", icon: "package" },
  { href: "/shift-incharge/qc2", label: "QC2", icon: "packageCheck" },
  { href: "/shift-incharge/clients", label: "Clients", icon: "building2" },
  { href: "/shift-incharge/time-tracking", label: "Time", icon: "timer" },
  { href: "/shift-incharge/hourly", label: "Performance", icon: "clock" },
];

const ADMIN_LINKS: AppNavLink[] = [
  { href: "/admin/overview", label: "Overview", icon: "barChart3" },
  { href: "/admin/workflow", label: "Workflow", icon: "clipboardList" },
  { href: "/admin/performance", label: "Performance", icon: "clock" },
  { href: "/admin/shift-dashboard", label: "Dashboard", icon: "layoutDashboard" },
  { href: "/admin/orders", label: "Orders", icon: "package" },
  { href: "/admin/qc2", label: "QC2", icon: "packageCheck" },
  { href: "/admin/issues", label: "Issues", icon: "alertTriangle" },
  { href: "/admin/overtime", label: "Overtime", icon: "alarmClock" },
  { href: "/admin/roster", label: "Roster", icon: "calendarDays" },
  { href: "/admin/employees", label: "Staff", icon: "users" },
  { href: "/admin/clients", label: "Clients", icon: "building2" },
  { href: "/admin/time-tracking", label: "Time", icon: "timer" },
];

export function getNavLinks(role: UserRole): AppNavLink[] {
  return role === "admin" ? ADMIN_LINKS : SHIFT_INCHARGE_LINKS;
}

