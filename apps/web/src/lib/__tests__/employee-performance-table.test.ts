import { describe, expect, it } from "vitest";
import {
  aggregateEmployeePerformanceRows,
  filterEmployeePerformanceRows,
  mapWorkflowItemsToCompletions,
  mapWorkflowItemsToFileStarts,
  type EmployeePerformanceAggregateInput,
} from "@/lib/employee-performance-table";

const windowStart = new Date("2026-07-13T01:00:00.000Z");
const windowEnd = new Date("2026-07-13T09:00:00.000Z");

function baseInput(
  overrides: Partial<EmployeePerformanceAggregateInput> = {}
): EmployeePerformanceAggregateInput {
  return {
    windowStart,
    windowEnd,
    employees: [
      {
        employeeId: "2061",
        name: "Alice Designer",
        designation: "Senior Designer",
        isActive: true,
      },
      {
        employeeId: "3001",
        name: "Bob QC",
        designation: "QC",
        isActive: true,
      },
      {
        employeeId: "9999",
        name: "Inactive",
        designation: "Designer",
        isActive: false,
      },
    ],
    assignments: [
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_Designer_2061",
        assignedAt: new Date("2026-07-13T02:00:00.000Z"),
      },
      {
        orderId: "ord-2",
        role: "qc",
        assignmentLabel: "Bob_QC_3001_QC",
        assignedAt: new Date("2026-07-13T03:00:00.000Z"),
      },
    ],
    completions: [
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_Designer_2061",
        completedAt: new Date("2026-07-13T04:00:00.000Z"),
        durationSeconds: 600,
        targetMinutes: 8,
      },
      {
        orderId: "ord-2",
        role: "qc",
        assignmentLabel: "Bob_QC_3001_QC",
        completedAt: new Date("2026-07-13T05:00:00.000Z"),
        durationSeconds: 300,
        targetMinutes: 4,
      },
    ],
    fileStarts: [
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_Designer_2061",
        startedAt: new Date("2026-07-13T03:00:00.000Z"),
      },
      {
        orderId: "ord-2",
        role: "qc",
        assignmentLabel: "Bob_QC_3001_QC",
        startedAt: new Date("2026-07-13T04:30:00.000Z"),
      },
    ],
    ...overrides,
  };
}

describe("aggregateEmployeePerformanceRows", () => {
  it("lists every active employee with zeros when idle", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({ assignments: [], completions: [], fileStarts: [] })
    );
    expect(rows.map((r) => r.employeeId).sort()).toEqual(["2061", "3001"]);
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice).toMatchObject({
      name: "Alice Designer",
      designation: "Senior Designer",
      ordersAssigned: 0,
      filesAssigned: 0,
      filesCompleted: 0,
      workingTimeSeconds: 0,
      standardTargetSeconds: 0,
      totalGapSeconds: 0,
    });
  });

  it("sums designer and QC completions, working time, gap, and net", () => {
    const rows = aggregateEmployeePerformanceRows(baseInput());
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice.ordersAssigned).toBe(1);
    expect(alice.filesAssigned).toBe(1);
    expect(alice.filesCompleted).toBe(1);
    expect(alice.workingTimeSeconds).toBe(600);
    expect(alice.standardTargetSeconds).toBe(480);
    expect(alice.totalGapSeconds).toBe(120);

    const bob = rows.find((r) => r.employeeId === "3001")!;
    expect(bob.ordersAssigned).toBe(1);
    expect(bob.filesAssigned).toBe(1);
    expect(bob.filesCompleted).toBe(1);
    expect(bob.workingTimeSeconds).toBe(300);
    expect(bob.standardTargetSeconds).toBe(240);
    expect(bob.totalGapSeconds).toBe(60);
  });

  it("counts assigned files from starts even when not yet completed", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        completions: [],
        fileStarts: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            startedAt: new Date("2026-07-13T03:00:00.000Z"),
          },
          {
            orderId: "ord-1b",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            startedAt: new Date("2026-07-13T03:30:00.000Z"),
          },
        ],
      })
    );
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice.filesAssigned).toBe(2);
    expect(alice.filesCompleted).toBe(0);
  });

  it("sorts employees by working time descending (most first)", () => {
    const rows = aggregateEmployeePerformanceRows(baseInput());
    expect(rows.map((r) => r.employeeId)).toEqual(["2061", "3001"]);
    expect(rows[0]!.workingTimeSeconds).toBeGreaterThanOrEqual(rows[1]!.workingTimeSeconds);
  });

  it("combines designer + QC metrics for dual-role employees", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        employees: [
          {
            employeeId: "2061",
            name: "Alice",
            designation: "Designer",
            isActive: true,
          },
        ],
        assignments: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_2061",
            assignedAt: new Date("2026-07-13T02:00:00.000Z"),
          },
          {
            orderId: "ord-2",
            role: "qc",
            assignmentLabel: "Alice_2061_QC",
            assignedAt: new Date("2026-07-13T02:30:00.000Z"),
          },
        ],
        completions: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_2061",
            completedAt: new Date("2026-07-13T04:00:00.000Z"),
            durationSeconds: 600,
            targetMinutes: 10,
          },
          {
            orderId: "ord-2",
            role: "qc",
            assignmentLabel: "Alice_2061_QC",
            completedAt: new Date("2026-07-13T05:00:00.000Z"),
            durationSeconds: 120,
            targetMinutes: 2,
          },
        ],
        fileStarts: [],
      })
    );
    const alice = rows[0]!;
    expect(alice.ordersAssigned).toBe(2);
    expect(alice.filesAssigned).toBe(0);
    expect(alice.filesCompleted).toBe(2);
    expect(alice.workingTimeSeconds).toBe(720);
    expect(alice.standardTargetSeconds).toBe(720);
    expect(alice.totalGapSeconds).toBe(0);
  });

  it("ignores completions, starts, and assignments outside the window", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        assignments: [
          {
            orderId: "ord-old",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            assignedAt: new Date("2026-07-12T02:00:00.000Z"),
          },
        ],
        completions: [
          {
            orderId: "ord-old",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            completedAt: new Date("2026-07-12T04:00:00.000Z"),
            durationSeconds: 999,
            targetMinutes: 1,
          },
        ],
        fileStarts: [
          {
            orderId: "ord-old",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            startedAt: new Date("2026-07-12T03:00:00.000Z"),
          },
        ],
      })
    );
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice.ordersAssigned).toBe(0);
    expect(alice.filesAssigned).toBe(0);
    expect(alice.filesCompleted).toBe(0);
    expect(alice.workingTimeSeconds).toBe(0);
  });

  it("treats missing targets as zero gap contribution", () => {
    const rows = aggregateEmployeePerformanceRows(
      baseInput({
        completions: [
          {
            orderId: "ord-1",
            role: "designer",
            assignmentLabel: "Alice_Designer_2061",
            completedAt: new Date("2026-07-13T04:00:00.000Z"),
            durationSeconds: 600,
            targetMinutes: null,
          },
        ],
        assignments: [],
      })
    );
    const alice = rows.find((r) => r.employeeId === "2061")!;
    expect(alice.workingTimeSeconds).toBe(600);
    expect(alice.standardTargetSeconds).toBe(0);
    expect(alice.totalGapSeconds).toBe(0);
  });
});

describe("filterEmployeePerformanceRows", () => {
  it("filters by name or employee id substring", () => {
    const rows = aggregateEmployeePerformanceRows(baseInput());
    expect(filterEmployeePerformanceRows(rows, "3001")).toHaveLength(1);
    expect(filterEmployeePerformanceRows(rows, "alice")).toHaveLength(1);
    expect(filterEmployeePerformanceRows(rows, "")).toHaveLength(2);
  });
});

describe("mapWorkflowItemsToCompletions", () => {
  it("maps designer needQcAt to completion with edit duration and production target", () => {
    const completions = mapWorkflowItemsToCompletions(
      [
        {
          designerName: "Alice_2061",
          qcName: null,
          needQcAt: new Date("2026-07-13T04:00:00.000Z"),
          completedAt: null,
          editDurationSeconds: 600,
          qcDurationSeconds: null,
          status: "need_qc",
          hasFinalQc: false,
          targetEditMinutes: null,
          order: {
            id: "ord-1",
            avgEditMinutes: null,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 5,
          },
        },
      ],
      { windowStart, windowEnd }
    );
    expect(completions).toEqual([
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_2061",
        completedAt: new Date("2026-07-13T04:00:00.000Z"),
        durationSeconds: 600,
        targetMinutes: 10,
      },
    ]);
  });

  it("maps QC completedAt with qc duration and qc target", () => {
    const completions = mapWorkflowItemsToCompletions(
      [
        {
          designerName: null,
          qcName: "Bob_3001_QC",
          needQcAt: null,
          completedAt: new Date("2026-07-13T05:00:00.000Z"),
          editDurationSeconds: null,
          qcDurationSeconds: 300,
          status: "completed",
          hasFinalQc: false,
          targetEditMinutes: null,
          order: {
            id: "ord-2",
            avgEditMinutes: null,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 4,
          },
        },
      ],
      { windowStart, windowEnd }
    );
    expect(completions[0]).toMatchObject({
      role: "qc",
      durationSeconds: 300,
      targetMinutes: 4,
    });
  });
});

describe("mapWorkflowItemsToFileStarts", () => {
  it("maps designer inProgressAt and QC qcInProgressAt (or inQcAt fallback)", () => {
    const starts = mapWorkflowItemsToFileStarts(
      [
        {
          designerName: "Alice_2061",
          qcName: null,
          inProgressAt: new Date("2026-07-13T03:00:00.000Z"),
          qcInProgressAt: null,
          inQcAt: null,
          needQcAt: null,
          completedAt: null,
          editDurationSeconds: null,
          qcDurationSeconds: null,
          status: "in_progress",
          hasFinalQc: false,
          targetEditMinutes: null,
          order: { id: "ord-1", avgEditMinutes: null },
        },
        {
          designerName: null,
          qcName: "Bob_3001_QC",
          inProgressAt: null,
          qcInProgressAt: null,
          inQcAt: new Date("2026-07-13T04:00:00.000Z"),
          needQcAt: null,
          completedAt: null,
          editDurationSeconds: null,
          qcDurationSeconds: null,
          status: "qc_in_progress",
          hasFinalQc: false,
          targetEditMinutes: null,
          order: { id: "ord-2", avgEditMinutes: null },
        },
      ],
      { windowStart, windowEnd }
    );
    expect(starts).toEqual([
      {
        orderId: "ord-1",
        role: "designer",
        assignmentLabel: "Alice_2061",
        startedAt: new Date("2026-07-13T03:00:00.000Z"),
      },
      {
        orderId: "ord-2",
        role: "qc",
        assignmentLabel: "Bob_3001_QC",
        startedAt: new Date("2026-07-13T04:00:00.000Z"),
      },
    ]);
  });
});
