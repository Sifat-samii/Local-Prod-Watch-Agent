import { prisma } from "./db";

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
  durationInferred: false,
} as const;

export async function recalculateOrderStatus(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { workflowItems: { select: { status: true } } },
  });
  if (!order) return;

  const total = order.totalImageCount;
  const completed = order.workflowItems.filter((w) => w.status === "completed").length;
  const anyActive = order.workflowItems.some((w) => w.status !== "not_started");

  let status = order.status;
  if (completed === total && total > 0) {
    status = "ready_to_deliver";
  } else if (anyActive) {
    status = "in_progress";
  } else {
    status = "not_started";
  }

  await prisma.order.update({
    where: { id: orderId },
    data: {
      status,
      readyToDeliverAt: status === "ready_to_deliver" ? order.readyToDeliverAt ?? new Date() : null,
    },
  });
}

export async function resetWorkflowItemToNotStarted(
  orderId: string,
  itemId: string,
  options?: { rawFileName?: string; rawRelativePath?: string; extension?: string }
) {
  await prisma.fileInstance.deleteMany({ where: { workflowItemId: itemId } });
  await prisma.workflowItem.update({
    where: { id: itemId },
    data: {
      ...RESET_WORKFLOW_ITEM,
      ...(options?.rawFileName ? { rawFileName: options.rawFileName } : {}),
      ...(options?.rawRelativePath ? { rawRelativePath: options.rawRelativePath } : {}),
      ...(options?.extension ? { extension: options.extension } : {}),
    },
  });
  await recalculateOrderStatus(orderId);
}
