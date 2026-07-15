import { prisma } from "./db";
import { canMainOrderReadyToUpload, recalculateMainOrderStatus } from "./main-order";
import { computeCategoryDisplayStatus, isCategoryFinalQcComplete } from "./order-progress";
import { publishEvent } from "./realtime";
import { recordAuditEventInTransaction } from "./audit-event";
import { recordWorkflowTransitionFact } from "./phase2-facts";

export type Qc2CompleteResult =
  | {
      ok: true;
      orderId: string;
      mainOrderId: string | null;
      completedAt: string;
      orderStatus: string;
      mainOrderStatus: string | null;
      readyToUploadEnabled: boolean;
      completedFiles: number;
    }
  | {
      ok: false;
      error: string;
    };

export async function completeOrderQc2(
  orderId: string,
  options: { triggeredById?: string | null } = {}
): Promise<Qc2CompleteResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      workflowItems: {
        select: {
          id: true,
          status: true,
          hasFinalQc: true,
          finalQcAt: true,
          finalQcCompletedAt: true,
        },
      },
    },
  });

  if (!order) return { ok: false, error: "Order not found" };
  if (order.status === "ready_to_upload") {
    return { ok: false, error: "This order is already marked Ready to Upload." };
  }
  if (!order.finalQcArrangedAt) {
    return { ok: false, error: "Arrange to Final Done must be completed before QC2 can be completed." };
  }

  const finalQcComplete = isCategoryFinalQcComplete(order.workflowItems, order.totalImageCount);
  if (!finalQcComplete) {
    return { ok: false, error: "All files must be arranged into Final Done before QC2 can be completed." };
  }

  const completedAt = order.finalQcCompletedAt ?? new Date();

  await prisma.$transaction(async (tx) => {
    const itemUpdate = await tx.workflowItem.updateMany({
      where: {
        orderId,
        status: { not: "final_qc_completed" },
        OR: [{ hasFinalQc: true }, { status: "final_qc" }, { status: "final_qc_completed" }],
      },
      data: {
        status: "final_qc_completed",
        finalQcCompletedAt: completedAt,
      },
    });

    for (const item of itemUpdate.count > 0 ? order.workflowItems : []) {
      if (
        item.status === "final_qc_completed" ||
        (!item.hasFinalQc && item.status !== "final_qc")
      ) {
        continue;
      }
      await recordWorkflowTransitionFact(tx, {
        item: { id: item.id, orderId, status: item.status },
        nextStatus: "final_qc_completed",
        context: {
          source: "qc2",
          actorUserId: options.triggeredById ?? null,
          correlationId:
            "qc2-complete:" + orderId + ":" + completedAt.toISOString(),
          occurredAt: completedAt,
          processedAt: new Date(),
        },
      });
    }

    await tx.order.update({
      where: { id: orderId },
      data: {
        status: "final_qc_completed",
        finalQcCompletedAt: completedAt,
        finalQcCompletedById: options.triggeredById ?? null,
      },
    });
    await recordAuditEventInTransaction(tx, {
      eventType: "qc2.completed",
      entityType: "Order",
      entityId: orderId,
      orderId,
      mainOrderId: order.mainOrderId,
      actorUserId: options.triggeredById ?? null,
      source: "qc2.complete",
      previousStatus: order.status,
      newStatus: "final_qc_completed",
      correlationId: "qc2-complete:" + orderId + ":" + completedAt.toISOString(),
      idempotencyKey: "qc2-complete:" + orderId,
      requestId: "qc2-complete:" + orderId + ":" + completedAt.toISOString(),
      previousState: { status: order.status },
      newState: {
        status: "final_qc_completed",
        completedAt: completedAt.toISOString(),
      },
      metadata: {
        completedAt: completedAt.toISOString(),
        completedFiles: order.workflowItems.length,
      },
    });
  });

  if (order.mainOrderId) {
    await recalculateMainOrderStatus(order.mainOrderId);
  }

  const [updatedOrder, mainOrder] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        finalQcCompletedAt: true,
        workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } },
      },
    }),
    order.mainOrderId
      ? prisma.mainOrder.findUnique({
          where: { id: order.mainOrderId },
          include: {
            categoryOrders: {
              include: { workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } } },
            },
          },
        })
      : Promise.resolve(null),
  ]);

  const categories = mainOrder
    ? mainOrder.categoryOrders.map((category) =>
        computeCategoryDisplayStatus(category.workflowItems, category.totalImageCount, category.status)
      )
    : [];

  publishEvent("qc2_completed", {
    orderId,
    mainOrderId: order.mainOrderId,
    completedAt: completedAt.toISOString(),
  });

  return {
    ok: true,
    orderId,
    mainOrderId: order.mainOrderId,
    completedAt: (updatedOrder?.finalQcCompletedAt ?? completedAt).toISOString(),
    orderStatus: updatedOrder?.status ?? "final_qc_completed",
    mainOrderStatus: mainOrder?.status ?? null,
    readyToUploadEnabled: mainOrder ? canMainOrderReadyToUpload(categories) : true,
    completedFiles: updatedOrder?.workflowItems.length ?? order.workflowItems.length,
  };
}
