import { describe, expect, it } from "vitest";
import {
  attachShiftEmployeePaceStatuses,
  buildAssignmentLabelsByEmployeeKey,
  buildLatestDesignerPaceByLabel,
  buildQcPaceByLabel,
  resolveShiftEmployeePaceStatus,
} from "../shift-employee-pace";
import type { ShiftEmployeeRow } from "../shift-employee-rows";

describe("shift-employee-pace", () => {
  const now = new Date("2026-07-08T03:00:00.000Z");

  it("uses the latest hourly performance per designer label", () => {
    const paceByLabel = buildLatestDesignerPaceByLabel([
      {
        designerName: "Alice_1001",
        status: "active",
        hourStart: new Date("2026-07-08T01:00:00.000Z"),
      },
      {
        designerName: "Alice_1001",
        status: "slow",
        hourStart: new Date("2026-07-08T02:00:00.000Z"),
      },
    ]);

    expect(paceByLabel.get("Alice_1001")).toBe("slow");
  });

  it("resolves QC pace from active QC files", () => {
    const paceByLabel = buildQcPaceByLabel(
      [
        {
          qcMinutesPerImage: 10,
          workflowItems: [
            {
              status: "qc_in_progress",
              designerName: null,
              qcName: "Bob_2002",
              qcInProgressAt: new Date(now.getTime() - 12 * 60_000),
            },
          ],
        },
      ],
      now
    );

    expect(paceByLabel.get("Bob_2002")).toBe("slow");
  });

  it("returns slow or active only for employees with active files", () => {
    const labelsByEmployeeKey = buildAssignmentLabelsByEmployeeKey([
      {
        designers: [{ designerName: "Alice_1001" }],
        qcs: [{ qcName: "Bob_2002" }],
      },
    ]);
    const designerPaceByLabel = new Map([["Alice_1001", "pro_active"]]);
    const qcPaceByLabel = new Map([["Bob_2002", "slow"]]);

    expect(
      resolveShiftEmployeePaceStatus(
        {
          employeeKey: "1001",
          employeeId: "1001",
          role: "designer",
          activeFileCount: 2,
        },
        labelsByEmployeeKey,
        designerPaceByLabel,
        qcPaceByLabel
      )
    ).toBe("active");

    expect(
      resolveShiftEmployeePaceStatus(
        {
          employeeKey: "2002",
          employeeId: "2002",
          role: "qc",
          activeFileCount: 1,
        },
        labelsByEmployeeKey,
        designerPaceByLabel,
        qcPaceByLabel
      )
    ).toBe("slow");

    expect(
      resolveShiftEmployeePaceStatus(
        {
          employeeKey: "1001",
          employeeId: "1001",
          role: "designer",
          activeFileCount: 0,
        },
        labelsByEmployeeKey,
        designerPaceByLabel,
        qcPaceByLabel
      )
    ).toBeNull();
  });

  it("attaches paceStatus to employee rows", () => {
    const rows: ShiftEmployeeRow[] = [
      {
        employeeKey: "1001",
        employeeId: "1001",
        name: "Alice",
        designation: "Designer",
        role: "designer",
        workState: "working",
        paceStatus: null,
        lastActiveAt: null,
        activeFileCount: 1,
        totalFilesWorked: 0,
        totalWorkingSeconds: 0,
        assignedOrderCount: 1,
      },
    ];

    const enriched = attachShiftEmployeePaceStatuses(rows, {
      performances: [
        {
          designerName: "Alice_1001",
          status: "slow",
          hourStart: new Date("2026-07-08T02:00:00.000Z"),
        },
      ],
      categoryOrders: [],
      assignments: [{ designers: [{ designerName: "Alice_1001" }], qcs: [] }],
      now,
    });

    expect(enriched[0]?.paceStatus).toBe("slow");
  });
});
