import { describe, expect, it } from "vitest";
import {
  isWorkflowCategoryRefreshPayload,
  mergeLiveCategoryOrder,
  mergeLiveMainOrder,
  removeLiveCategoryOrder,
} from "../live-workflow-merge";

const baseMain = {
  id: "main-1",
  mainFolderName: "Main A",
  mainFolderPath: "D:/Main A",
  clientName: "Client",
  status: "in_progress",
  registrationShift: null,
  display: {
    primary: "in_progress",
    badges: ["In Progress"],
    qcProgress: 10,
    allQcComplete: false,
    allFinalQcComplete: false,
    allFinalQcCompleted: false,
    hasAnyFinalQc: false,
    readyToUpload: false,
  },
};

const categoryA = {
  id: "cat-a",
  folderName: "Main A - Cat A",
  folderPath: "D:/Main A/Cat A",
  clientName: "Client",
  imageCategory: "Retouch",
  status: "in_progress",
  avgEditMinutes: 15,
  totalImageCount: 10,
  assignedDesigners: [],
  assignedQcs: [],
  workflowItems: [{ id: "f1", status: "in_progress", hasFinalQc: false }],
  fileRevertLogs: [],
  display: {
    primary: "in_progress",
    badges: [],
    qcProgress: 0,
    qcComplete: false,
    finalQcComplete: false,
    finalQcCompleted: false,
    hasFinalQc: false,
  },
};

const categoryB = {
  ...categoryA,
  id: "cat-b",
  folderName: "Main A - Cat B",
  folderPath: "D:/Main A/Cat B",
};

describe("live-workflow-merge", () => {
  it("merges an updated category into its main order", () => {
    const mainOrders = [{ ...baseMain, categories: [categoryA, categoryB] }];
    const updatedCategory = {
      ...categoryA,
      workflowItems: [{ id: "f1", status: "need_qc", hasFinalQc: false }],
      display: {
        ...categoryA.display!,
        qcProgress: 0,
      },
    };

    const next = mergeLiveCategoryOrder(mainOrders, {
      mainOrderId: "main-1",
      orphanMainOrderId: null,
      category: updatedCategory,
    });

    expect(next[0]?.categories[0]?.workflowItems[0]).toMatchObject({ status: "need_qc" });
    expect(next[0]?.categories).toHaveLength(2);
  });

  it("replaces a main order wholesale", () => {
    const mainOrders = [{ ...baseMain, categories: [categoryA] }];
    const updated = {
      ...baseMain,
      status: "qc_done",
      categories: [{ ...categoryA, status: "qc_done" }],
      display: { ...baseMain.display, primary: "qc_done", allQcComplete: true },
    };

    const next = mergeLiveMainOrder(mainOrders, updated);
    expect(next[0]?.status).toBe("qc_done");
  });

  it("removes a deleted category order", () => {
    const mainOrders = [{ ...baseMain, categories: [categoryA, categoryB] }];
    const next = removeLiveCategoryOrder(mainOrders, "cat-a");
    expect(next[0]?.categories).toHaveLength(1);
    expect(next[0]?.categories[0]?.id).toBe("cat-b");
  });

  it("recognizes complete category refresh payloads", () => {
    expect(
      isWorkflowCategoryRefreshPayload({
        orderId: "cat-a",
        mainOrderId: "main-1",
        orphanMainOrderId: null,
        refresh: "category",
        category: categoryA,
      })
    ).toBe(true);

    expect(isWorkflowCategoryRefreshPayload({ orderId: "cat-a" })).toBe(false);
    expect(
      isWorkflowCategoryRefreshPayload({
        orderId: "cat-a",
        mainOrderId: "main-1",
        orphanMainOrderId: null,
        refresh: "mainOrder",
        category: categoryA,
      })
    ).toBe(false);
  });

  it("recomputes main order display when category display changes", () => {
    const mainOrders = [{ ...baseMain, categories: [categoryA] }];
    const updatedCategory = {
      ...categoryA,
      status: "qc_done",
      display: {
        primary: "QC Completed",
        badges: ["QC Completed"],
        qcProgress: 100,
        qcComplete: true,
        finalQcComplete: false,
        finalQcCompleted: false,
        hasFinalQc: false,
      },
    };

    const next = mergeLiveCategoryOrder(mainOrders, {
      mainOrderId: "main-1",
      orphanMainOrderId: null,
      category: updatedCategory,
    });

    expect(next[0]?.display.qcProgress).toBe(100);
    expect(next[0]?.display.allQcComplete).toBe(true);
  });
});
