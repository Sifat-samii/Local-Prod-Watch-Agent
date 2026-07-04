import { prisma } from "./db";

export async function deleteOrderById(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
  });

  if (!order) return null;

  await prisma.agentWatch.deleteMany({ where: { orderId } });
  await prisma.hourlyPerformance.deleteMany({ where: { orderId } });
  await prisma.order.delete({ where: { id: orderId } });

  return { folderName: order.folderName };
}
