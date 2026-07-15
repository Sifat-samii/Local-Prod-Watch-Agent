import { prisma } from "../db";
import { resolveMainOrderRegistrationShift } from "../main-order";

export async function getOrderOperationsDetail(rawId: string, tab: string) {
  const orphan = rawId.startsWith("orphan-");
  const id = orphan ? rawId.slice(7) : rawId;
  const orders = await prisma.order.findMany({
    where: orphan ? { id } : { mainOrderId: id },
    select: {
      id: true,
      folderName: true,
      clientName: true,
      orderCategoryName: true,
      imageCategory: true,
      status: true,
      totalImageCount: true,
      isPriority: true,
      registeredAt: true,
      shiftId: true,
      shift: { select: { id: true, name: true } },
      assignedDesigners: { select: { designerName: true } },
      assignedQcs: { select: { qcName: true } },
      _count: { select: { workflowItems: true } },
    },
    orderBy: [{ registeredAt: "asc" }, { folderName: "asc" }],
  });
  if (orders.length === 0) return null;
  const orderIds = orders.map((row) => row.id);
  const registrationShift = resolveMainOrderRegistrationShift(orders);
  const common = { id: rawId, tab, orders, registrationShift };

  if (tab === "issues") {
    return {
      ...common,
      data: await prisma.issueOccurrence.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { openedAt: "desc" },
        take: 100,
      }),
    };
  }
  if (tab === "timeline" || tab === "audit") {
    return {
      ...common,
      data: await prisma.auditEvent.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { occurredAt: "desc" },
        take: 100,
      }),
    };
  }
  if (tab === "attempts") {
    return {
      ...common,
      data: await prisma.qualityReviewAttempt.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { resolvedAt: "desc" },
        take: 100,
      }),
    };
  }
  if (tab === "corrections") {
    return {
      ...common,
      data: await prisma.correctionLog.findMany({
        where: { workflowItem: { orderId: { in: orderIds } } },
        orderBy: { occurredAt: "desc" },
        take: 100,
      }),
    };
  }
  if (tab === "files") {
    return {
      ...common,
      data: await prisma.workflowItem.findMany({
        where: { orderId: { in: orderIds } },
        select: {
          id: true,
          baseName: true,
          rawFileName: true,
          completedFileName: true,
          finalQcFileName: true,
          status: true,
          isReference: true,
          designerName: true,
          qcName: true,
          hasFinalQc: true,
          orderId: true,
        },
        orderBy: { id: "desc" },
        take: 100,
      }),
    };
  }
  if (tab === "delivery") {
    return {
      ...common,
      data: await prisma.qc2ArrangeRun.findMany({
        where: { orderId: { in: orderIds } },
        orderBy: { startedAt: "desc" },
        take: 50,
      }),
    };
  }
  return { ...common, data: orders };
}
