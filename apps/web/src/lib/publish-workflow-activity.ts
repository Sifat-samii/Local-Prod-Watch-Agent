import {
  fetchLiveCategoryOrderRefresh,
  fetchLiveMainOrderById,
} from "./live-orders-query";
import type {
  LiveWorkflowCategory,
  LiveWorkflowMainOrder,
  WorkflowCategoryRefreshPayload,
} from "./live-workflow-merge";
import { isWorkflowCategoryRefreshPayload } from "./live-workflow-merge";
import { publishEvent } from "./realtime";

export type WorkflowActivityTier = "instant" | "deferred";

export type WorkflowActivityPayload = WorkflowCategoryRefreshPayload & {
  category: LiveWorkflowCategory;
  mainOrder?: LiveWorkflowMainOrder;
};

type WorkflowActivityExtras = {
  reconciled?: number;
};

function eventTypeForTier(tier: WorkflowActivityTier) {
  return tier === "instant" ? "activity_instant" : "activity_deferred";
}

function serializeLiveWorkflowPayload<T>(payload: T): T {
  return JSON.parse(JSON.stringify(payload)) as T;
}

function toLiveWorkflowMainOrder(mainOrder: unknown): LiveWorkflowMainOrder {
  const candidate = mainOrder as LiveWorkflowMainOrder;
  return {
    ...candidate,
    categories: candidate.categories.map((category) => ({
      ...category,
      fileRevertLogs: category.fileRevertLogs ?? [],
    })),
  };
}

export { isWorkflowCategoryRefreshPayload };

export async function publishWorkflowActivity(
  orderId: string,
  tier: WorkflowActivityTier,
  extras: WorkflowActivityExtras = {}
): Promise<void> {
  try {
    const refresh = await fetchLiveCategoryOrderRefresh(orderId);
    const eventType = eventTypeForTier(tier);

    if (!refresh) {
      publishEvent(eventType, { orderId, ...extras });
      return;
    }

    const mainOrder = refresh.mainOrderId
      ? await fetchLiveMainOrderById(refresh.mainOrderId)
      : null;

    const payload: WorkflowActivityPayload = {
      orderId: refresh.orderId,
      mainOrderId: refresh.mainOrderId,
      orphanMainOrderId: refresh.orphanMainOrderId,
      refresh: "category",
      category: refresh.category as LiveWorkflowCategory,
      ...(mainOrder ? { mainOrder: toLiveWorkflowMainOrder(mainOrder) } : {}),
      ...extras,
    };

    publishEvent(eventType, serializeLiveWorkflowPayload(payload));
  } catch (error) {
    console.error("Failed to publish workflow activity", {
      orderId,
      tier,
      error,
    });
  }
}
