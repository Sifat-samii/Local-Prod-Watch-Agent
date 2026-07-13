import { prisma } from "./db";
import { recalculateMainOrderStatus } from "./main-order";
import { recordAuditEventInTransaction } from "./audit-event";

export async function deleteOrderById(
  orderId: string,
  audit?: {
    actorUserId: string;
    actorName?: string | null;
    reason: string;
    requestId: string;
  }
) {
  const order = await prisma.$transaction(async (tx) => {
    const existingOrder = await tx.order.findUnique({
      where: { id: orderId },
    });

    if (!existingOrder) return null;

    const overtimeSessionIds = (
      await tx.overtimeActivity.findMany({
        where: { orderId },
        select: { overtimeSessionId: true },
        distinct: ["overtimeSessionId"],
      })
    ).map((activity) => activity.overtimeSessionId);

    // Overtime activities intentionally use ON DELETE RESTRICT so they cannot
    // disappear accidentally. An explicitly confirmed order deletion owns the
    // cleanup, and the transaction prevents a partially deleted order.
    await tx.overtimeActivity.deleteMany({ where: { orderId } });
    await tx.agentWatch.deleteMany({ where: { orderId } });
    if (audit) {
      await recordAuditEventInTransaction(tx, {
        eventType: "order.deleted",
        entityType: "Order",
        entityId: orderId,
        orderId,
        mainOrderId: existingOrder.mainOrderId,
        actorUserId: audit.actorUserId,
        actorName: audit.actorName,
        source: "api.orders",
        correlationId: audit.requestId,
        requestId: audit.requestId,
        reason: audit.reason,
        previousState: {
          folderName: existingOrder.folderName,
          status: existingOrder.status,
          totalImageCount: existingOrder.totalImageCount,
        },
        newState: { deleted: true },
      });
    }
    await tx.order.delete({ where: { id: orderId } });

    // Session totals are denormalized, so keep them in sync when an order's
    // activities are removed. Live activities do not contribute to totals.
    for (const overtimeSessionId of overtimeSessionIds) {
      const totals = await tx.overtimeActivity.groupBy({
        by: ["activityType"],
        where: { overtimeSessionId, isLive: false },
        _sum: { durationSeconds: true },
      });
      const productionSeconds =
        totals.find((row) => row.activityType === "production")?._sum.durationSeconds ?? 0;
      const qcSeconds =
        totals.find((row) => row.activityType === "qc")?._sum.durationSeconds ?? 0;

      await tx.overtimeSession.update({
        where: { id: overtimeSessionId },
        data: {
          totalProductionSeconds: productionSeconds,
          totalQcSeconds: qcSeconds,
          totalOvertimeSeconds: productionSeconds + qcSeconds,
        },
      });
    }

    return existingOrder;
  });

  if (!order) return null;

  const mainOrderId = order.mainOrderId;

  if (mainOrderId) {
    const remaining = await prisma.order.count({ where: { mainOrderId } });
    if (remaining === 0) {
      await prisma.mainOrder.delete({ where: { id: mainOrderId } }).catch(() => {});
    } else {
      await recalculateMainOrderStatus(mainOrderId);
    }
  }

  return { folderName: order.folderName };
}
