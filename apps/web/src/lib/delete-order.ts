import { prisma } from "./db";
import { recomputeHourlyPerformance } from "./state-engine";
import { getShiftForTimestamp, type ShiftInfo } from "./performance";

export async function deleteOrderById(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      assignedDesigners: true,
      workflowItems: { where: { needQcAt: { not: null } } },
    },
  });

  if (!order) return null;

  const shifts = await prisma.shift.findMany();
  const shiftInfos: ShiftInfo[] = shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));

  const recomputeJobs: { shiftId: string; designerName: string; at: Date }[] = [];

  for (const item of order.workflowItems) {
    if (item.needQcAt && item.designerName) {
      const shift = getShiftForTimestamp(item.needQcAt, shiftInfos);
      if (shift) {
        recomputeJobs.push({
          shiftId: shift.id,
          designerName: item.designerName,
          at: item.needQcAt,
        });
      }
    }
  }

  await prisma.agentWatch.deleteMany({ where: { orderId } });
  await prisma.hourlyPerformance.deleteMany({ where: { orderId } });
  await prisma.order.delete({ where: { id: orderId } });

  const seen = new Set<string>();
  for (const job of recomputeJobs) {
    const key = `${job.shiftId}:${job.designerName}:${job.at.toISOString().slice(0, 13)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await recomputeHourlyPerformance(job.shiftId, job.designerName, job.at);
  }

  return { folderName: order.folderName };
}
