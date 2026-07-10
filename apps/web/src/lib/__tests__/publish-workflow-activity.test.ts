import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchLiveCategoryOrderRefresh: vi.fn(),
  fetchLiveMainOrderById: vi.fn(),
  publishEvent: vi.fn(),
}));

vi.mock("../live-orders-query", () => ({
  fetchLiveCategoryOrderRefresh: mocks.fetchLiveCategoryOrderRefresh,
  fetchLiveMainOrderById: mocks.fetchLiveMainOrderById,
}));

vi.mock("../realtime", () => ({
  publishEvent: mocks.publishEvent,
}));

import {
  isWorkflowCategoryRefreshPayload,
  publishWorkflowActivity,
} from "../publish-workflow-activity";

const category = {
  id: "order-1",
  folderName: "Main - Cat",
  folderPath: "D:/Main/Cat",
  clientName: "Client",
  imageCategory: "Retouch",
  status: "in_progress",
  avgEditMinutes: 15,
  totalImageCount: 2,
  assignedDesigners: [],
  assignedQcs: [],
  workflowItems: [],
  fileRevertLogs: [],
  display: {
    primary: "In Progress",
    badges: ["In Progress"],
    qcProgress: 0,
    qcComplete: false,
    finalQcComplete: false,
    finalQcCompleted: false,
    hasFinalQc: false,
  },
};

const mainOrder = {
  id: "main-1",
  mainFolderName: "Main",
  mainFolderPath: "D:/Main",
  clientName: "Client",
  status: "in_progress",
  categories: [category],
  display: {
    primary: "In Progress",
    badges: ["In Progress"],
    qcProgress: 0,
    allQcComplete: false,
    allFinalQcComplete: false,
    allFinalQcCompleted: false,
    hasAnyFinalQc: false,
    readyToUpload: false,
  },
};

describe("publishWorkflowActivity", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("publishes a category refresh payload when the order exists", async () => {
    mocks.fetchLiveCategoryOrderRefresh.mockResolvedValue({
      orderId: "order-1",
      mainOrderId: "main-1",
      orphanMainOrderId: null,
      category,
    });
    mocks.fetchLiveMainOrderById.mockResolvedValue(mainOrder);

    await publishWorkflowActivity("order-1", "instant");

    expect(mocks.fetchLiveMainOrderById).toHaveBeenCalledWith("main-1");
    expect(mocks.publishEvent).toHaveBeenCalledWith(
      "activity_instant",
      expect.objectContaining({
        orderId: "order-1",
        mainOrderId: "main-1",
        orphanMainOrderId: null,
        refresh: "category",
        category: expect.objectContaining({ id: "order-1" }),
        mainOrder: expect.objectContaining({ id: "main-1" }),
      })
    );
  });

  it("publishes a legacy payload when the order no longer exists", async () => {
    mocks.fetchLiveCategoryOrderRefresh.mockResolvedValue(null);

    await publishWorkflowActivity("missing-order", "deferred");

    expect(mocks.fetchLiveMainOrderById).not.toHaveBeenCalled();
    expect(mocks.publishEvent).toHaveBeenCalledWith("activity_deferred", {
      orderId: "missing-order",
    });
  });

  it("preserves reconcile metadata", async () => {
    mocks.fetchLiveCategoryOrderRefresh.mockResolvedValue({
      orderId: "order-1",
      mainOrderId: null,
      orphanMainOrderId: "orphan-order-1",
      category,
    });

    await publishWorkflowActivity("order-1", "instant", { reconciled: 1 });

    expect(mocks.fetchLiveMainOrderById).not.toHaveBeenCalled();
    expect(mocks.publishEvent).toHaveBeenCalledWith(
      "activity_instant",
      expect.objectContaining({
        orderId: "order-1",
        orphanMainOrderId: "orphan-order-1",
        refresh: "category",
        reconciled: 1,
      })
    );
  });
});

describe("isWorkflowCategoryRefreshPayload", () => {
  it("identifies complete category refresh payloads", () => {
    expect(
      isWorkflowCategoryRefreshPayload({
        orderId: "order-1",
        mainOrderId: "main-1",
        orphanMainOrderId: null,
        refresh: "category",
        category,
      })
    ).toBe(true);
  });

  it("rejects incomplete payloads", () => {
    expect(isWorkflowCategoryRefreshPayload({ orderId: "order-1" })).toBe(false);
    expect(
      isWorkflowCategoryRefreshPayload({
        orderId: "order-1",
        mainOrderId: "main-1",
        orphanMainOrderId: null,
        refresh: "category",
        category: {},
      })
    ).toBe(false);
  });
});
