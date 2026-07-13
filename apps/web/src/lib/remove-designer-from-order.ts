import { designerKeysMatch } from "./folder-utils";
import { prisma } from "./db";
import { recalculateOrderStatus, RESET_WORKFLOW_ITEM } from "./workflow-reset";
import { deleteDesignerFolder } from "./designer-folders";
import { updateWorkflowItemWithFacts } from "./phase2-facts";
import { resolveIssuesForFlags } from "./issue-lifecycle";

/**
 * Removes a designer from an order entirely: assignments, discovered record,
 * folders, file instances, events, flags, and resets affected workflow items.
 */
export async function purgeDesignerFromOrder(orderId: string, designerName: string) {
  const name = designerName.trim();
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { folderPath: true },
  });
  if (!order) throw new Error("Order not found");

  const allItems = await prisma.workflowItem.findMany({ where: { orderId } });
  const items = allItems.filter((i) => i.designerName && designerKeysMatch(i.designerName, name));
  const itemIds = items.map((i) => i.id);

  if (itemIds.length > 0) {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: { in: itemIds } },
    });
    await prisma.fileEvent.deleteMany({
      where: { orderId, workflowItemId: { in: itemIds } },
    });
    await prisma.$transaction(async (tx) => {
      const flags = await tx.fileFlag.findMany({
        where: { orderId, workflowItemId: { in: itemIds } },
        select: { id: true },
      });
      await resolveIssuesForFlags(
        tx,
        flags.map((flag) => flag.id),
        "Designer assignment removed"
      );
      await tx.fileFlag.deleteMany({
        where: { orderId, workflowItemId: { in: itemIds } },
      });
    });
    for (const item of items) {
      await updateWorkflowItemWithFacts(item, { ...RESET_WORKFLOW_ITEM }, {
        nextStatus: "not_started",
        outcome: "returned",
      });
    }
  }

  const allInstances = await prisma.fileInstance.findMany({
    where: { workflowItem: { orderId } },
  });
  const instanceIds = allInstances
    .filter((fi) => fi.designerName && designerKeysMatch(fi.designerName, name))
    .map((fi) => fi.id);
  if (instanceIds.length > 0) {
    await prisma.fileInstance.deleteMany({ where: { id: { in: instanceIds } } });
  }

  const flags = await prisma.fileFlag.findMany({ where: { orderId } });
  const flagIds = flags
    .filter(
      (f) =>
        (f.fileName && designerKeysMatch(f.fileName, name)) ||
        f.details.toLowerCase().includes(name.toLowerCase())
    )
    .map((f) => f.id);
  if (flagIds.length > 0) {
    await prisma.$transaction(async (tx) => {
      await resolveIssuesForFlags(tx, flagIds, "Designer assignment removed");
      await tx.fileFlag.deleteMany({ where: { id: { in: flagIds } } });
    });
  }

  const folders = await prisma.workflowFolder.findMany({
    where: { orderId, folderType: "designer" },
  });
  const folderIds = folders
    .filter(
      (f) =>
        designerKeysMatch(f.folderName, name) ||
        (f.employeeName && designerKeysMatch(f.employeeName, name))
    )
    .map((f) => f.id);
  if (folderIds.length > 0) {
    await prisma.workflowFolder.deleteMany({ where: { id: { in: folderIds } } });
  }

  const discovered = await prisma.orderDiscoveredDesigner.findMany({ where: { orderId } });
  const discoveredIds = discovered
    .filter((d) => designerKeysMatch(d.folderName, name))
    .map((d) => d.id);
  if (discoveredIds.length > 0) {
    await prisma.orderDiscoveredDesigner.deleteMany({ where: { id: { in: discoveredIds } } });
  }

  const assignments = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const assignmentIds = assignments
    .filter((a) => designerKeysMatch(a.designerName, name))
    .map((a) => a.id);
  if (assignmentIds.length > 0) {
    await prisma.orderAssignedDesigner.deleteMany({ where: { id: { in: assignmentIds } } });
  }

  const folderDeleted = await deleteDesignerFolder(order.folderPath, name);

  await recalculateOrderStatus(orderId);

  return { designerName: name, resetFileCount: itemIds.length, folderDeleted };
}
