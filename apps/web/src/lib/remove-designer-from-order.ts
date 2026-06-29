import { designerKeysMatch } from "./folder-utils";
import { prisma } from "./db";
import { recomputeHourlyPerformance } from "./state-engine";
import { getShiftForTimestamp, type ShiftInfo } from "./performance";
import { recalculateOrderStatus, RESET_WORKFLOW_ITEM } from "./workflow-reset";

/**
 * Removes a designer from an order entirely: assignments, discovered record,
 * folders, file instances, events, flags, and resets affected workflow items.
 */
export async function purgeDesignerFromOrder(orderId: string, designerName: string) {
  const name = designerName.trim();

  const allItems = await prisma.workflowItem.findMany({ where: { orderId } });
  const items = allItems.filter((i) => i.designerName && designerKeysMatch(i.designerName, name));
  const itemIds = items.map((i) => i.id);

  const recomputeSlots: { at: Date; shiftId: string }[] = [];
  const shifts = await prisma.shift.findMany();
  const shiftInfos: ShiftInfo[] = shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));

  for (const item of items) {
    if (item.needQcAt) {
      const shift = getShiftForTimestamp(item.needQcAt, shiftInfos);
      if (shift) recomputeSlots.push({ at: item.needQcAt, shiftId: shift.id });
    }
  }

  if (itemIds.length > 0) {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: { in: itemIds } },
    });
    await prisma.fileEvent.deleteMany({
      where: { orderId, workflowItemId: { in: itemIds } },
    });
    await prisma.fileFlag.deleteMany({
      where: { orderId, workflowItemId: { in: itemIds } },
    });
    await prisma.workflowItem.updateMany({
      where: { id: { in: itemIds } },
      data: { ...RESET_WORKFLOW_ITEM },
    });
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
    await prisma.fileFlag.deleteMany({ where: { id: { in: flagIds } } });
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

  await recalculateOrderStatus(orderId);

  const seen = new Set<string>();
  for (const slot of recomputeSlots) {
    const key = `${slot.shiftId}:${name}:${slot.at.toISOString().slice(0, 13)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await recomputeHourlyPerformance(slot.shiftId, name, slot.at);
  }

  return { designerName: name, resetFileCount: itemIds.length };
}
