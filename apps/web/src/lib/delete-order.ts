import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { recalculateMainOrderStatus } from "./main-order";
import { recordAuditEventInTransaction } from "./audit-event";

const DELETE_ORDER_TX_TIMEOUT_MS = 30_000;

export async function deleteOrderById(
  orderId: string,
  audit?: {
    actorUserId: string;
    actorName?: string | null;
    reason: string;
    requestId: string;
  }
) {
  return prisma.$transaction(
    async (tx) => {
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

      const mainOrderId = existingOrder.mainOrderId;
      let mainOrderDeleted = false;
      if (mainOrderId) {
        mainOrderDeleted = await syncParentMainOrderAfterCategoryDelete(tx, mainOrderId);
      }

      // Write audit after FK-backed rows are gone so SetNull cascades cannot wipe
      // the retained mainOrderId when the empty parent is also removed.
      if (audit) {
        await recordAuditEventInTransaction(tx, {
          eventType: "order.deleted",
          entityType: "Order",
          entityId: orderId,
          orderId: null,
          mainOrderId: mainOrderDeleted ? null : mainOrderId,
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
            mainOrderId,
          },
          newState: { deleted: true, mainOrderDeleted },
        });
      }

      return { folderName: existingOrder.folderName, mainOrderId };
    },
    { timeout: DELETE_ORDER_TX_TIMEOUT_MS }
  );
}

async function syncParentMainOrderAfterCategoryDelete(
  tx: Prisma.TransactionClient,
  mainOrderId: string
): Promise<boolean> {
  const remaining = await tx.order.count({ where: { mainOrderId } });
  if (remaining === 0) {
    // Empty mains should not linger. deleteMany avoids throwing when a concurrent
    // delete already removed the row; remaining==0 is the authoritative gate.
    await tx.mainOrder.deleteMany({ where: { id: mainOrderId } });
    return true;
  }
  await recalculateMainOrderStatus(mainOrderId, tx);
  return false;
}
