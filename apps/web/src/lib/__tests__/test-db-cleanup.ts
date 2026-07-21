import { prisma } from "@/lib/db";

/**
 * Delete test order rows in FK-safe order. Throws on failure so teardown issues
 * are visible instead of leaving orphan rows that block later tests.
 */
export async function deleteTestOrderById(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { mainOrderId: true },
  });
  if (!order) return;

  const mainOrderId = order.mainOrderId;
  const overtimeSessionIds = (
    await prisma.overtimeActivity.findMany({
      where: { orderId },
      select: { overtimeSessionId: true },
      distinct: ["overtimeSessionId"],
    })
  ).map((activity) => activity.overtimeSessionId);

  await prisma.overtimeActivity.deleteMany({ where: { orderId } });
  for (const sessionId of overtimeSessionIds) {
    const remainingActivities = await prisma.overtimeActivity.count({
      where: { overtimeSessionId: sessionId },
    });
    if (remainingActivities === 0) {
      await prisma.overtimeSession.deleteMany({ where: { id: sessionId } });
    }
  }
  await prisma.qc2ArrangeRun.deleteMany({ where: { orderId } });
  await prisma.qc2RenameLog.deleteMany({ where: { orderId } });
  await prisma.hourlyPerformance.deleteMany({ where: { orderId } });
  await prisma.processedAgentEvent.deleteMany({ where: { orderId } });
  await prisma.agentWatch.deleteMany({ where: { orderId } });
  await prisma.fileEvent.deleteMany({ where: { orderId } });
  await prisma.issueOccurrence.deleteMany({ where: { orderId } });
  await prisma.fileFlag.deleteMany({ where: { orderId } });
  await prisma.fileInstance.deleteMany({ where: { workflowItem: { orderId } } });
  await prisma.fileRevertLog.deleteMany({ where: { orderId } });
  await prisma.correctionLog.deleteMany({ where: { orderId } });
  await prisma.workflowFolder.deleteMany({ where: { orderId } });
  await prisma.workflowItem.deleteMany({ where: { orderId } });
  await prisma.orderAssignedDesigner.deleteMany({ where: { orderId } });
  await prisma.orderAssignedQc.deleteMany({ where: { orderId } });
  await prisma.orderDiscoveredDesigner.deleteMany({ where: { orderId } });
  await prisma.orderTimePause.deleteMany({ where: { orderId } });
  await prisma.order.delete({ where: { id: orderId } });

  if (mainOrderId) {
    await deleteTestMainOrderIfEmpty(mainOrderId);
  }
}

export async function deleteTestOrdersByIds(orderIds: string[]): Promise<void> {
  for (const orderId of orderIds) {
    await deleteTestOrderById(orderId);
  }
}

/** Delete all category orders for a main order, then the main order row. */
export async function deleteTestMainOrderById(mainOrderId: string): Promise<void> {
  const orders = await prisma.order.findMany({
    where: { mainOrderId },
    select: { id: true },
  });
  for (const { id } of orders) {
    await deleteTestOrderById(id);
  }
  await prisma.mainOrder.deleteMany({ where: { id: mainOrderId } });
}

/** Remove overtime sessions created during tests after their activities are gone. */
export async function deleteTestOvertimeSessionsByIds(sessionIds: string[]): Promise<void> {
  for (const sessionId of sessionIds) {
    await prisma.overtimeActivity.deleteMany({ where: { overtimeSessionId: sessionId } });
    await prisma.overtimeSession.deleteMany({ where: { id: sessionId } });
  }
}

async function deleteTestMainOrderIfEmpty(mainOrderId: string): Promise<void> {
  const remaining = await prisma.order.count({ where: { mainOrderId } });
  if (remaining === 0) {
    await prisma.mainOrder.deleteMany({ where: { id: mainOrderId } });
  }
}
