import { describe, expect, it } from "vitest";
import {
  ADMIN_NAVIGATION_GROUPS,
  SHIFT_INCHARGE_LINKS,
  getAdminNavigationGroups,
  getNavLinks,
  getShiftInchargeNavLinks,
  isAdminNavItemActive,
  pathMatchesNavigationTarget,
} from "@/lib/navigation";

const CURRENT_ADMIN_ROUTES = [
  "/admin/overview",
  "/admin/shift-dashboard",
  "/admin/workflow",
  "/admin/orders",
  "/admin/issues",
  "/admin/qc2",
  "/admin/performance",
  "/admin/employees",
  "/admin/roster",
  "/admin/overtime",
  "/admin/clients",
  "/admin/time-tracking",
];

describe("Admin navigation manifest", () => {
  it("contains every current Admin destination exactly once and no future pages", () => {
    const routes = getAdminNavigationGroups("admin").flatMap((group) =>
      group.items.map((item) => item.href)
    );

    expect(routes).toEqual(CURRENT_ADMIN_ROUTES);
    expect(new Set(routes).size).toBe(routes.length);
  });

  it("keeps group and item identifiers unique", () => {
    const groups = getAdminNavigationGroups("admin");
    const groupIds = groups.map((group) => group.id);
    const itemIds = groups.flatMap((group) => group.items.map((item) => item.id));

    expect(new Set(groupIds).size).toBe(groupIds.length);
    expect(new Set(itemIds).size).toBe(itemIds.length);
  });

  it("exposes only current items with permission metadata", () => {
    const items = ADMIN_NAVIGATION_GROUPS.flatMap((group) => group.items);

    expect(items.every((item) => item.visibility === "current")).toBe(true);
    expect(items.every((item) => item.permission.startsWith("admin."))).toBe(true);
    expect(items.every((item) => item.activeMatch === "prefix" || item.activeMatch === "exact")).toBe(true);
  });

  it("does not expose Admin groups to Shift Incharge", () => {
    expect(getAdminNavigationGroups("shift_incharge")).toEqual([]);
  });

  it("matches nested routes and exact legacy aliases without false positives", () => {
    const items = getAdminNavigationGroups("admin").flatMap((group) => group.items);
    const overview = items.find((item) => item.id === "overview")!;
    const staff = items.find((item) => item.id === "staff")!;
    const performance = items.find((item) => item.id === "performance")!;

    expect(isAdminNavItemActive("/admin", overview)).toBe(true);
    expect(isAdminNavItemActive("/admin/overview", overview)).toBe(true);
    expect(isAdminNavItemActive("/admin/orders", overview)).toBe(false);
    expect(isAdminNavItemActive("/admin/employees/1074", staff)).toBe(true);
    expect(isAdminNavItemActive("/admin/shifts", performance)).toBe(true);
    expect(isAdminNavItemActive("/admin/shifts/history", performance)).toBe(false);
  });

  it("normalizes trailing slashes while respecting exact and prefix matching", () => {
    expect(pathMatchesNavigationTarget("/admin/orders/", "/admin/orders", "exact")).toBe(true);
    expect(pathMatchesNavigationTarget("/admin/orders/abc", "/admin/orders", "prefix")).toBe(true);
    expect(pathMatchesNavigationTarget("/admin/orders-old", "/admin/orders", "prefix")).toBe(false);
  });

  it("keeps the backward-compatible flat Admin accessor ordered by groups", () => {
    expect(getNavLinks("admin").map((item) => item.href)).toEqual(CURRENT_ADMIN_ROUTES);
  });
});

describe("Shift Incharge navigation contract", () => {
  it("preserves the existing flat routes, labels, icons, and order", () => {
    const expected = [
      { href: "/shift-incharge/shift-dashboard", label: "Dashboard", icon: "layoutDashboard" },
      { href: "/shift-incharge/production", label: "Workflow", icon: "clipboardList" },
      { href: "/shift-incharge/orders", label: "Orders", icon: "package" },
      { href: "/shift-incharge/qc2", label: "QC2", icon: "packageCheck" },
      { href: "/shift-incharge/clients", label: "Clients", icon: "building2" },
      { href: "/shift-incharge/time-tracking", label: "Time", icon: "timer" },
      { href: "/shift-incharge/hourly", label: "Performance", icon: "clock" },
    ];

    expect(SHIFT_INCHARGE_LINKS).toEqual(expected);
    expect(getShiftInchargeNavLinks()).toEqual(expected);
    expect(getNavLinks("shift_incharge")).toEqual(expected);
  });
});
