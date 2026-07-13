import { describe, expect, it } from "vitest";
import {
  filterOrdersForDashboard,
  resolveEmployeeWorkState,
  shiftEmployeeRowsTestUtils,
  sortShiftDashboardEmployeeRows,
  summarizeEmployeeWorkStates,
} from "../shift-employee-rows";
import type { ShiftEmployeeRow } from "../shift-employee-rows";
import { compareShiftDashboardEmployees } from "../employee-directory";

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
  });

  it("returns working when active files exist even without assigned orders", () => {
    expect(resolveEmployeeWorkState(2, null, 0, now)).toBe("working");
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

describe("shift employee shift metrics", () => {
  const { addDesignerIntervals, addQcIntervals, mergeEmployeeAccumulators, createAccumulator } =
    shiftEmployeeRowsTestUtils;
  const windowStart = new Date("2026-07-13T06:00:00.000Z");
  const windowEnd = new Date("2026-07-13T14:00:00.000Z");
  const now = new Date("2026-07-13T10:00:00.000Z");

  it("counts designer active files only for in_progress", () => {
    const acc = createAccumulator("designer");
    addDesignerIntervals(
      acc,
      {
        id: "1",
        status: "in_progress",
        hasFinalQc: false,
        designerName: "Alice_1001",
        qcName: null,
        inProgressAt: new Date("2026-07-13T08:00:00.000Z"),
        needQcAt: null,
        completedAt: null,
        qcInProgressAt: null,
      },
      "Alice_1001",
      windowStart,
      windowEnd,
      now
    );
    expect(acc.activeFileCount).toBe(1);
    expect(acc.totalFilesWorked).toBe(0);
  });

  it("counts production done when submitted during the shift window", () => {
    const acc = createAccumulator("designer");
    addDesignerIntervals(
      acc,
      {
        id: "1",
        status: "need_qc",
        hasFinalQc: false,
        designerName: "Alice_1001",
        qcName: null,
        inProgressAt: new Date("2026-07-13T08:00:00.000Z"),
        needQcAt: new Date("2026-07-13T09:00:00.000Z"),
        completedAt: null,
        qcInProgressAt: null,
      },
      "Alice_1001",
      windowStart,
      windowEnd,
      now
    );
    expect(acc.activeFileCount).toBe(0);
    expect(acc.totalFilesWorked).toBe(1);
  });

  it("does not count production done before the shift window", () => {
    const acc = createAccumulator("designer");
    addDesignerIntervals(
      acc,
      {
        id: "1",
        status: "need_qc",
        hasFinalQc: false,
        designerName: "Alice_1001",
        qcName: null,
        inProgressAt: new Date("2026-07-13T04:00:00.000Z"),
        needQcAt: new Date("2026-07-13T05:00:00.000Z"),
        completedAt: null,
        qcInProgressAt: null,
      },
      "Alice_1001",
      windowStart,
      windowEnd,
      now
    );
    expect(acc.totalFilesWorked).toBe(0);
  });

  it("counts QC active files only for qc_in_progress", () => {
    const acc = createAccumulator("qc", "2002", "2002");
    addQcIntervals(
      acc,
      {
        id: "1",
        status: "qc_in_progress",
        hasFinalQc: false,
        designerName: null,
        qcName: "Bob_2002_QC",
        inProgressAt: null,
        needQcAt: null,
        completedAt: null,
        qcInProgressAt: new Date("2026-07-13T08:30:00.000Z"),
      },
      "Bob_2002_QC",
      windowStart,
      windowEnd,
      now,
      new Map()
    );
    expect(acc.activeFileCount).toBe(1);
    expect(acc.totalFilesWorked).toBe(0);
  });

  it("counts QC done when completed during the shift window", () => {
    const acc = createAccumulator("qc", "2002", "2002");
    addQcIntervals(
      acc,
      {
        id: "1",
        status: "completed",
        hasFinalQc: false,
        designerName: null,
        qcName: "Bob_2002_QC",
        inProgressAt: null,
        needQcAt: null,
        completedAt: new Date("2026-07-13T09:30:00.000Z"),
        qcInProgressAt: new Date("2026-07-13T09:00:00.000Z"),
      },
      "Bob_2002_QC",
      windowStart,
      windowEnd,
      now,
      new Map()
    );
    expect(acc.activeFileCount).toBe(0);
    expect(acc.totalFilesWorked).toBe(1);
  });

  it("merges team leader designer and QC accumulators", () => {
    const designerAcc = createAccumulator("designer", "1429", "1429");
    designerAcc.activeFileCount = 2;
    designerAcc.totalFilesWorked = 3;
    const qcAcc = createAccumulator("qc", "1429", "1429");
    qcAcc.activeFileCount = 1;
    qcAcc.totalFilesWorked = 4;

    mergeEmployeeAccumulators(designerAcc, qcAcc);

    expect(designerAcc.activeFileCount).toBe(3);
    expect(designerAcc.totalFilesWorked).toBe(7);
  });
});

describe("sortShiftDashboardEmployeeRows", () => {
  const baseRow = (
    overrides: Partial<ShiftEmployeeRow> & Pick<ShiftEmployeeRow, "employeeId" | "name" | "designation">
  ): ShiftEmployeeRow => ({
    employeeKey: overrides.employeeId ?? "0",
    employeeId: overrides.employeeId,
    name: overrides.name,
    designation: overrides.designation,
    role: overrides.role ?? "designer",
    workState: overrides.workState ?? "unassigned",
    paceStatus: null,
    lastActiveAt: null,
    activeFileCount: 0,
    totalFilesWorked: 0,
    totalWorkingSeconds: 0,
    assignedOrderCount: 0,
    ...overrides,
  });

  it("orders sections QC, designers, unknown, team leaders, then management", () => {
    const rows = sortShiftDashboardEmployeeRows([
      baseRow({ employeeId: "2001", name: "Incharge", designation: "Shift Incharge" }),
      baseRow({ employeeId: "3001", name: "Leader", designation: "Team Leader" }),
      baseRow({ employeeId: "4001", name: "Unknown", designation: "Production Trainer" }),
      baseRow({ employeeId: "1002", name: "Designer B", designation: "Graphic Designer" }),
      baseRow({ employeeId: "1001", name: "QC A", designation: "QC", role: "qc" }),
    ]);

    expect(rows.map((row) => row.designation)).toEqual([
      "QC",
      "Graphic Designer",
      "Production Trainer",
      "Team Leader",
      "Shift Incharge",
    ]);
  });

  it("sorts within a section by employee id", () => {
    expect(
      compareShiftDashboardEmployees(
        { employeeId: "1002", name: "B", designation: "QC" },
        { employeeId: "1001", name: "A", designation: "QC" }
      )
    ).toBeGreaterThan(0);
  });
});
