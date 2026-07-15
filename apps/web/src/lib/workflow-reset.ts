import { prisma } from "./db";
import { getExtension } from "./folder-utils";
import {
  isCategoryFinalQcCompleted,
  isCategoryFinalQcComplete,
  isCategoryQcComplete,
  type WorkflowItemProgressInput,
} from "./order-progress";
import { recalculateMainOrderStatus } from "./main-order";
import { recordWorkflowTransitionFact } from "./phase2-facts";
export const RESET_WORKFLOW_ITEM = {
  status: "not_started",
  designerName: null,
  qcName: null,
  claimedAt: null,
  inProgressAt: null,
  needQcAt: null,
  inQcAt: null,
  qcInProgressAt: null,
  completedAt: null,
  editDurationSeconds: null,
  qcDurationSeconds: null,
  needQcFileName: null,
  completedFileName: null,
  hasFinalQc: false,
  finalQcAt: null,
  finalQcCompletedAt: null,
  finalQcFileName: null,
  finalQcRelativePath: null,
  deliveryFileName: null,
  durationInferred: false,
  isReverted: false,
  hasWrongFolderStatus: false,
  wrongFolderDetails: null,
  wrongFolderAt: null,
  localWorkPath: null,
  openedByProcess: null,
  workstationName: null,
  windowsUsername: null,
} as const;

const REVERTED_FROM_DESIGNER_STATUSES = new Set(["in_progress"]);

export function shouldMarkRevertedFromDesignerWorkflow(status: string): boolean {
  return REVERTED_FROM_DESIGNER_STATUSES.has(status);
}

/**
 * Order-root revert rules:
 * - in_progress: matching file extension required.
 * - other designer workflow: always revert.
 */
export function shouldRevertAtOrderRoot(
  item: { status: string; extension: string },
  fileName: string
): boolean {
  const extMatch = getExtension(fileName).toLowerCase() === item.extension.toLowerCase();

  if (item.status === "in_progress") {
    return extMatch;
  }

  return shouldMarkRevertedFromDesignerWorkflow(item.status);
}

export async function recalculateOrderStatus(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
          workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } },
    },
  });
  if (!order) return;

  const items = order.workflowItems as WorkflowItemProgressInput[];
  const total = order.totalImageCount;
  const qcComplete = isCategoryQcComplete(items, total);
  const finalQcComplete = isCategoryFinalQcComplete(items, total);
  const finalQcCompleted =
    isCategoryFinalQcCompleted(items, total) ||
    ((order.status === "final_qc_completed" || !!order.finalQcCompletedAt) && finalQcComplete);
  const anyActive = items.some((w) => w.status !== "not_started");

  let status = order.status;
  if (order.status === "ready_to_upload") {
    status = "ready_to_upload";
  } else if (finalQcCompleted) {
    status = "final_qc_completed";
  } else if (finalQcComplete) {
    status = "final_qc";
  } else if (qcComplete) {
    status = "qc_done";
  } else if (anyActive) {
    status = "in_progress";
  } else {
    status = "not_started";
  }

  const keepsReadyToDeliverAt =
    status === "qc_done" ||
    status === "final_qc" ||
    status === "final_qc_completed" ||
    status === "ready_to_upload";
  await prisma.order.update({
    where: { id: orderId },
    data: {
      status,
      readyToDeliverAt: keepsReadyToDeliverAt ? order.readyToDeliverAt ?? new Date() : null,
      ...(order.status === "ready_to_upload" || finalQcComplete
        ? {}
        : { finalQcArrangedAt: null, finalQcArrangedById: null }),
      ...(order.status === "ready_to_upload" || finalQcCompleted
        ? {}
        : { finalQcCompletedAt: null, finalQcCompletedById: null }),
    },
  });

  if (order.mainOrderId) {
    await recalculateMainOrderStatus(order.mainOrderId);
  }
}

export async function resetWorkflowItemToNotStarted(
  orderId: string,
  itemId: string,
  options?: {
    rawFileName?: string;
    rawRelativePath?: string;
    extension?: string;
    imageCategory?: string | null;
    targetEditMinutes?: number | null;
    reverted?: boolean;
    revertedStatus?: "not_started_reverted";
    deferStatusRecalculation?: boolean;
  }
) {
  await prisma.$transaction(async (tx) => {
    const item = await tx.workflowItem.findUnique({ where: { id: itemId } });
    if (!item) return;
    const nextStatus = options?.revertedStatus ?? "not_started";

    await tx.fileInstance.deleteMany({ where: { workflowItemId: itemId } });
    await tx.workflowItem.update({
      where: { id: itemId },
      data: {
        ...RESET_WORKFLOW_ITEM,
        ...(options?.revertedStatus ? { status: options.revertedStatus } : {}),
        ...(options?.rawFileName ? { rawFileName: options.rawFileName } : {}),
        ...(options?.rawRelativePath ? { rawRelativePath: options.rawRelativePath } : {}),
        ...(options?.extension ? { extension: options.extension } : {}),
        ...(options && "imageCategory" in options ? { imageCategory: options.imageCategory } : {}),
        ...(options && "targetEditMinutes" in options
          ? { targetEditMinutes: options.targetEditMinutes }
          : {}),
        isReverted: options?.reverted ?? false,
      },
    });
    await recordWorkflowTransitionFact(tx, {
      item,
      nextStatus,
      outcome: options?.reverted ? "returned" : null,
    });
  });
  if (!options?.deferStatusRecalculation) {
    await recalculateOrderStatus(orderId);
  }
}
