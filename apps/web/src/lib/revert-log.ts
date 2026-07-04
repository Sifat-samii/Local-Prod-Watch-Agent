import { prisma } from "./db";
import { getShiftForTimestamp, type ShiftInfo } from "./performance";

async function getShifts(): Promise<ShiftInfo[]> {
  const shifts = await prisma.shift.findMany();
  return shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));
}

export type RecordFileRevertInput = {
  orderId: string;
  workflowItemId: string;
  fileName: string;
  baseName: string;
  revertedByDesigner: string | null;
  previousStatus: string;
  revertType?: "designer" | "qc";
  filePath: string;
  fromPath?: string | null;
  occurredAt: Date;
};

/** Persist a revert for later review and append a file_reverted audit event. */
export async function recordFileRevert(input: RecordFileRevertInput) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(input.occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;

  await prisma.fileRevertLog.create({
    data: {
      orderId: input.orderId,
      workflowItemId: input.workflowItemId,
      fileName: input.fileName,
      baseName: input.baseName,
      revertedByDesigner: input.revertedByDesigner,
      previousStatus: input.previousStatus,
      revertType: input.revertType ?? "designer",
      filePath: input.filePath,
      fromPath: input.fromPath ?? null,
      occurredAt: input.occurredAt,
    },
  });

  await prisma.fileEvent.create({
    data: {
      orderId: input.orderId,
      shiftId,
      workflowItemId: input.workflowItemId,
      eventType: "file_reverted",
      filePath: input.filePath,
      fileName: input.fileName,
      fromPath: input.fromPath ?? null,
      toPath: input.filePath,
      metadata: JSON.stringify({
        revertedByDesigner: input.revertedByDesigner,
        previousStatus: input.previousStatus,
        revertType: input.revertType ?? "designer",
        baseName: input.baseName,
      }),
      occurredAt: input.occurredAt,
    },
  });
}
