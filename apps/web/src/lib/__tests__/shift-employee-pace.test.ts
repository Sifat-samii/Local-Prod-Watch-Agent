import { describe, expect, it } from "vitest";
import {
  attachShiftEmployeePaceStatuses,
  buildAssignmentLabelsByEmployeeKey,
  buildLiveDesignerPaceByLabel,
  buildQcPaceByLabel,
  resolveShiftEmployeePaceStatus,
} from "../shift-employee-pace";
import type { ShiftEmployeeRow } from "../shift-employee-rows";

describe("shift-employee-pace", () => {
  const now = new Date("2026-07-08T03:00:00.000Z");

  it("resolves designer pace from active production files", () => {
    const paceByLabel = buildLiveDesignerPaceByLabel(
      [
        {
          avgEditMinutes: 10,
          qcMinutesPerImage: null,
          workflowItems: [
            {
              status: "in_progress",
              designerName: "Alice_1001",
              qcName: null,
              inProgressAt: new Date(now.getTime() - 12 * 60_000),
              qcInProgressAt: null,
              targetEditMinutes: null,
            },
          ],
        },
      ],
      now
    );

    expect(paceByLabel.get("Alice_1001")).toBe("slow");
  });

  it("resolves QC pace from active QC files", () => {
    const paceByLabel = buildQcPaceByLabel(
      [
        {
          avgEditMinutes: null,
          qcMinutesPerImage: 10,
          workflowItems: [
            {
              status: "qc_in_progress",
              designerName: null,
              qcName: "Bob_2002",
              inProgressAt: null,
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
          designation: "Designer",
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
          designation: "QC",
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
          designation: "Designer",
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
      categoryOrders: [
        {
          avgEditMinutes: 10,
          qcMinutesPerImage: null,
          workflowItems: [
            {
              status: "in_progress",
              designerName: "Alice_1001",
              qcName: null,
              inProgressAt: new Date(now.getTime() - 12 * 60_000),
              qcInProgressAt: null,
              targetEditMinutes: null,
            },
          ],
        },
      ],
      assignments: [{ designers: [{ designerName: "Alice_1001" }], qcs: [] }],
      now,
    });

    expect(enriched[0]?.paceStatus).toBe("slow");
  });

  it("resolves pace for shift leads from both designer and QC labels", () => {
    const labelsByEmployeeKey = buildAssignmentLabelsByEmployeeKey([
      {
        designers: [{ designerName: "Lead_1429_Team Leader" }],
        qcs: [{ qcName: "Lead_1429_Team Leader" }],
      },
    ]);
    const designerPaceByLabel = new Map([["Lead_1429_Team Leader", "pro_active"]]);
    const qcPaceByLabel = new Map([["Lead_1429_Team Leader", "slow"]]);

    expect(
      resolveShiftEmployeePaceStatus(
        {
          employeeKey: "1429",
          employeeId: "1429",
          role: "designer",
          activeFileCount: 2,
          designation: "Team Leader",
        },
        labelsByEmployeeKey,
        designerPaceByLabel,
        qcPaceByLabel
      )
    ).toBe("slow");
  });
});
