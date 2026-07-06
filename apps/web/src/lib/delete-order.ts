import { prisma } from "./db";
import { recalculateMainOrderStatus } from "./main-order";

export async function deleteOrderById(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) return null;

  const mainOrderId = order.mainOrderId;

  await prisma.agentWatch.deleteMany({ where: { orderId } });
  await prisma.hourlyPerformance.deleteMany({ where: { orderId } });
  await prisma.order.delete({ where: { id: orderId } });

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
