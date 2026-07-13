import { prisma } from "./db";
import { resolveIssuesForFlags } from "./issue-lifecycle";

export async function clearWorkflowItemFlag(
  orderId: string,
  workflowItemId: string,
  flagType: string
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const flags = await tx.fileFlag.findMany({
      where: { orderId, workflowItemId, flagType },
      select: { id: true },
    });
    await resolveIssuesForFlags(
      tx,
      flags.map((flag) => flag.id),
      "Source workflow marker cleared by verified workflow transition"
    );
    const result = await tx.fileFlag.deleteMany({
      where: { orderId, workflowItemId, flagType },
    });
    return result.count > 0;
  });
}

export async function markLatestRevertReclaimed(
  workflowItemId: string,
  revertType: "designer" | "qc",
  reclaimedBy: string,
  reclaimedAt: Date
): Promise<boolean> {
  const log = await prisma.fileRevertLog.findFirst({
    where: { workflowItemId, revertType, reclaimedAt: null },
    orderBy: { occurredAt: "desc" },
  });
  if (!log) return false;

  await prisma.fileRevertLog.update({
    where: { id: log.id },
    data: {
      reclaimedBy,
      reclaimedAt,
      revertDurationSeconds: Math.max(0, Math.floor((reclaimedAt.getTime() - log.occurredAt.getTime()) / 1000)),
    },
  });
  return true;
}

export async function hasOpenRevertLog(workflowItemId: string): Promise<boolean> {
  const log = await prisma.fileRevertLog.findFirst({
    where: { workflowItemId, reclaimedAt: null },
    select: { id: true },
  });
  return !!log;
}

export async function markOpenRevertsReclaimed(
  workflowItemId: string,
  reclaimedBy: string,
  reclaimedAt: Date
): Promise<boolean> {
  const logs = await prisma.fileRevertLog.findMany({
    where: { workflowItemId, reclaimedAt: null },
    select: { id: true, occurredAt: true },
    orderBy: { occurredAt: "desc" },
  });
  if (logs.length === 0) return false;

  for (const log of logs) {
    await prisma.fileRevertLog.update({
      where: { id: log.id },
      data: {
        reclaimedBy,
        reclaimedAt,
        revertDurationSeconds: Math.max(0, Math.floor((reclaimedAt.getTime() - log.occurredAt.getTime()) / 1000)),
      },
    });
  }
  return true;
}
