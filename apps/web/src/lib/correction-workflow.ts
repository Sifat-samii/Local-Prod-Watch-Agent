import { prisma } from "./db";

export async function markCorrectionPickup(
  workflowItemId: string,
  designerLabel: string,
  pickedUpAt: Date
): Promise<void> {
  const log = await prisma.correctionLog.findFirst({
    where: { workflowItemId, reclaimedAt: null },
    orderBy: { occurredAt: "desc" },
  });
  if (!log) return;

  await prisma.correctionLog.update({
    where: { id: log.id },
    data: {
      reclaimedByDesigner: designerLabel,
      reclaimedAt: pickedUpAt,
    },
  });
}

export async function markCorrectionSubmitted(
  workflowItemId: string,
  submittedAt: Date
): Promise<void> {
  const log = await prisma.correctionLog.findFirst({
    where: { workflowItemId, reclaimedAt: { not: null } },
    orderBy: { reclaimedAt: "desc" },
  });
  if (!log?.reclaimedAt || log.correctionDurationSeconds != null) return;

  await prisma.correctionLog.update({
    where: { id: log.id },
    data: {
      correctionDurationSeconds: Math.max(
        0,
        Math.floor((submittedAt.getTime() - log.reclaimedAt.getTime()) / 1000)
      ),
    },
  });
}
