import { describe, expect, it } from "vitest";
import {
  filterOrdersForDashboard,
  resolveEmployeeWorkState,
  summarizeEmployeeWorkStates,
} from "../shift-employee-rows";
import type { ShiftEmployeeRow } from "../shift-employee-rows";

describe("filterOrdersForDashboard", () => {
  const orders = [
    {
      orderId: "a",
      registeredThisShift: true,
      isCarryover: false,
      isPriority: false,
      hasIssues: false,
      statusCounts: { in_progress: 2 } as Record<string, number>,
    },
    {
      orderId: "b",
      registeredThisShift: false,
      isCarryover: true,
      isPriority: true,
      hasIssues: true,
      statusCounts: { completed: 5 } as Record<string, number>,
    },
    {
      orderId: "c",
      registeredThisShift: true,
      isCarryover: false,
      isPriority: false,
      hasIssues: false,
      statusCounts: { not_started: 10 } as Record<string, number>,
    },
  ];

  it("returns all orders for all filter", () => {
    expect(filterOrdersForDashboard(orders, "all")).toHaveLength(3);
  });

  it("filters registered this shift", () => {
    expect(filterOrdersForDashboard(orders, "registered_this_shift").map((o) => o.orderId)).toEqual([
      "a",
      "c",
    ]);
  });

  it("filters active orders with live workflow files", () => {
    expect(filterOrdersForDashboard(orders, "active").map((o) => o.orderId)).toEqual(["a"]);
  });

  it("filters priority and issues", () => {
    expect(filterOrdersForDashboard(orders, "priority").map((o) => o.orderId)).toEqual(["b"]);
    expect(filterOrdersForDashboard(orders, "has_issues").map((o) => o.orderId)).toEqual(["b"]);
  });
});

describe("resolveEmployeeWorkState", () => {
  const now = new Date("2026-07-08T03:00:00.000Z");

  it("returns unassigned when not on any order", () => {
    expect(resolveEmployeeWorkState(0, null, 0, now)).toBe("unassigned");
    expect(resolveEmployeeWorkState(2, null, 0, now)).toBe("unassigned");
  });

  it("returns working when assigned and active files exist", () => {
    expect(resolveEmployeeWorkState(1, null, 2, now)).toBe("working");
  });

  it("returns idle when assigned but inactive beyond grace", () => {
    const lastActive = new Date(now.getTime() - 120_000);
    expect(resolveEmployeeWorkState(0, lastActive, 1, now)).toBe("idle");
  });

  it("returns working within one minute grace after last activity", () => {
    const lastActive = new Date(now.getTime() - 30_000);
    expect(resolveEmployeeWorkState(0, lastActive, 1, now)).toBe("working");
  });
});

describe("summarizeEmployeeWorkStates", () => {
  const rows: ShiftEmployeeRow[] = [
    {
      employeeKey: "1",
      employeeId: "1",
      name: "Designer A",
      designation: "Designer",
      role: "designer",
      workState: "working",
      paceStatus: null,
      lastActiveAt: null,
      activeFileCount: 2,
      totalFilesWorked: 1,
      totalWorkingSeconds: 100,
      assignedOrderCount: 1,
    },
    {
      employeeKey: "2",
      employeeId: "2",
      name: "Designer B",
      designation: "Designer",
      role: "designer",
      workState: "idle",
      paceStatus: null,
      lastActiveAt: null,
      activeFileCount: 0,
      totalFilesWorked: 0,
      totalWorkingSeconds: 0,
      assignedOrderCount: 1,
    },
    {
      employeeKey: "4",
      employeeId: "4",
      name: "Designer C",
      designation: "Designer",
      role: "designer",
      workState: "unassigned",
      paceStatus: null,
      lastActiveAt: null,
      activeFileCount: 0,
      totalFilesWorked: 0,
      totalWorkingSeconds: 0,
      assignedOrderCount: 0,
    },
    {
      employeeKey: "3",
      employeeId: "3",
      name: "QC A",
      designation: "QC",
      role: "qc",
      workState: "working",
      paceStatus: null,
      lastActiveAt: null,
      activeFileCount: 1,
      totalFilesWorked: 2,
      totalWorkingSeconds: 200,
      assignedOrderCount: 2,
    },
  ];

  it("counts working, idle, and unassigned by role", () => {
    expect(summarizeEmployeeWorkStates(rows)).toEqual({
      designerWorking: 1,
      designerIdle: 1,
      designerUnassigned: 1,
      qcWorking: 1,
      qcIdle: 0,
      qcUnassigned: 0,
    });
  });
});
