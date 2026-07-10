import { describe, expect, it } from "vitest";
import {
  computeCategoryOrderMilestones,
  computeMainOrderMilestones,
  groupCategoryOrdersIntoMainOrders,
  type CategoryOrderRowLike,
} from "@/lib/shift-dashboard-orders";
import { computeCategoryDisplayStatus } from "@/lib/order-progress";

describe("shift-dashboard-orders", () => {
  it("computes category milestones when QC and QC2 complete", () => {
    const started = new Date("2026-07-07T18:00:00.000Z");
    const qcDone = new Date("2026-07-07T20:00:00.000Z");
    const finalDone = new Date("2026-07-07T22:00:00.000Z");
    const qc2Done = new Date("2026-07-07T22:30:00.000Z");
    const items = [
      {
        status: "final_qc_completed",
        hasFinalQc: true,
        inProgressAt: started,
        completedAt: qcDone,
        finalQcAt: finalDone,
        finalQcCompletedAt: qc2Done,
      },
      {
        status: "final_qc_completed",
        hasFinalQc: true,
        inProgressAt: started,
        completedAt: qcDone,
        finalQcAt: finalDone,
        finalQcCompletedAt: qc2Done,
      },
    ];
    const display = computeCategoryDisplayStatus(items, 2, "final_qc_completed");

    const milestones = computeCategoryOrderMilestones({
      registeredAt: new Date("2026-07-07T15:00:00.000Z"),
      readyToUploadAt: null,
      finalQcArrangedAt: null,
      assignedShiftName: "Shift - B",
      totalImageCount: 2,
      display,
      items,
    });

    expect(milestones.assignedShift).toBe("Shift - B");
    expect(milestones.startedAt).toBe(started.toISOString());
    expect(milestones.qcCompletedAt).toBe(qcDone.toISOString());
    expect(milestones.finalQcCompletedAt).toBe(qc2Done.toISOString());
    expect(milestones.currentStatus).toContain("QC Completed");
  });

  it("groups categories under main orders with aggregated assignments", () => {
    const display = computeCategoryDisplayStatus([], 0, "not_started");
    const baseMilestones = computeCategoryOrderMilestones({
      registeredAt: new Date("2026-07-07T15:00:00.000Z"),
      readyToUploadAt: null,
      finalQcArrangedAt: null,
      assignedShiftName: "Shift - A",
      totalImageCount: 1,
      display,
      items: [],
    });

    const rows: CategoryOrderRowLike[] = [
      {
        orderId: "cat-1",
        folderName: "Client - Retouch",
        mainOrderId: "main-1",
        clientName: "Client A",
        status: "in_progress",
        isPriority: false,
        flagCount: 0,
        hasIssues: false,
        totalImageCount: 10,
        qcProgress: 20,
        statusCounts: { in_progress: 2 },
        assignedDesigners: ["Alice"],
        assignedQcs: ["Bob"],
        milestones: baseMilestones,
        display,
      },
      {
        orderId: "cat-2",
        folderName: "Client - Clipping",
        mainOrderId: "main-1",
        clientName: "Client A",
        status: "not_started",
        isPriority: true,
        flagCount: 1,
        hasIssues: true,
        totalImageCount: 5,
        qcProgress: 0,
        statusCounts: { not_started: 5 },
        assignedDesigners: ["Carol"],
        assignedQcs: ["Bob"],
        milestones: baseMilestones,
        display,
      },
    ];

    const groups = groupCategoryOrdersIntoMainOrders(rows, new Map([
      [
        "main-1",
        {
          mainFolderName: "Client Main",
          clientName: "Client A",
          status: "in_progress",
          registeredAt: new Date("2026-07-07T14:00:00.000Z"),
          readyToUploadAt: null,
          assignedShiftName: "Shift - A",
        },
      ],
    ]));

    expect(groups).toHaveLength(1);
    expect(groups[0]?.categories).toHaveLength(2);
    expect(groups[0]?.assignedDesigners).toEqual(["Alice", "Carol"]);
    expect(groups[0]?.assignedQcs).toEqual(["Bob"]);
    expect(groups[0]?.isPriority).toBe(true);
  });

  it("aggregates main order QC completion timestamp from categories", () => {
    const display = computeCategoryDisplayStatus([], 0, "completed");
    const cat1Done = new Date("2026-07-07T20:00:00.000Z");
    const cat2Done = new Date("2026-07-07T21:00:00.000Z");

    const milestones = computeMainOrderMilestones({
      registeredAt: new Date("2026-07-07T15:00:00.000Z"),
      readyToUploadAt: null,
      mainStatus: "qc_done",
      assignedShiftName: "Shift - C",
      categoryMilestones: [
        {
          assignedShift: "Shift - C",
          registeredAt: "2026-07-07T15:00:00.000Z",
          currentStatus: "QC Completed",
          startedAt: null,
          qcCompletedAt: cat1Done.toISOString(),
          finalQcCompletedAt: null,
          readyToUploadAt: null,
        },
        {
          assignedShift: "Shift - C",
          registeredAt: "2026-07-07T15:30:00.000Z",
          currentStatus: "QC Completed",
          startedAt: null,
          qcCompletedAt: cat2Done.toISOString(),
          finalQcCompletedAt: null,
          readyToUploadAt: null,
        },
      ],
      categoryDisplays: [
        { ...display, qcComplete: true, totalImageCount: 1 },
        { ...display, qcComplete: true, totalImageCount: 1 },
      ],
    });

    expect(milestones.qcCompletedAt).toBe(cat2Done.toISOString());
  });
});
