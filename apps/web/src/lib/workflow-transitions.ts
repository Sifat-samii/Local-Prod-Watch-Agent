import type { Prisma } from "@prisma/client";
import { getExtension, isImageFile } from "./folder-utils";
import { recordCorrectionResubmit } from "./correction-workflow";
import { prisma } from "./db";
import { effectiveElapsedMs, loadOrderTimePauses, type TimePauseInterval } from "./order-time-pause";
import { WRONG_FOLDER_CLEAR_FIELDS } from "./wrong-folder-recovery";
import { updateWorkflowItemWithFacts } from "./phase2-facts";

export { WRONG_FOLDER_CLEAR_FIELDS };

export function latestImageFileData(fileName: string): {
  rawFileName?: string;
  extension?: string;
} {
  return isImageFile(fileName)
    ? {
        rawFileName: fileName,
        extension: getExtension(fileName),
      }
    : {};
}

export function computeEditDurationSeconds(
  inProgressAt: Date | null | undefined,
  claimedAt: Date | null | undefined,
  occurredAt: Date,
  pauses: TimePauseInterval[] = []
): { editDurationSeconds: number | null; durationInferred: boolean } {
  const startedAt = inProgressAt ?? claimedAt;
  if (!startedAt) {
    return { editDurationSeconds: null, durationInferred: true };
  }
  return {
    editDurationSeconds: Math.floor(
      effectiveElapsedMs(startedAt, occurredAt, pauses) / 1000
    ),
    durationInferred: false,
  };
}

export function computeQcDurationSeconds(
  qcInProgressAt: Date | null | undefined,
  completedAt: Date | null | undefined,
  pauses: TimePauseInterval[] = []
): number | null {
  if (!qcInProgressAt || !completedAt) return null;
  return Math.floor(effectiveElapsedMs(qcInProgressAt, completedAt, pauses) / 1000);
}

export async function backfillMissingQcDurationSecondsForOrders(orderIds: string[]): Promise<number> {
  const uniqueOrderIds = [...new Set(orderIds.filter(Boolean))];
  if (uniqueOrderIds.length === 0) return 0;

  const items = await prisma.workflowItem.findMany({
    where: {
      orderId: { in: uniqueOrderIds },
      qcDurationSeconds: null,
      OR: [{ qcInProgressAt: { not: null } }, { inQcAt: { not: null } }],
      AND: [
        {
          OR: [
            { completedAt: { not: null } },
            { finalQcAt: { not: null } },
            { finalQcCompletedAt: { not: null } },
          ],
        },
      ],
    },
    select: {
      id: true,
      qcInProgressAt: true,
      inQcAt: true,
      completedAt: true,
      finalQcAt: true,
      finalQcCompletedAt: true,
    },
  });

  let updated = 0;
  const completedEvents =
    items.length === 0
      ? []
      : await prisma.fileEvent.findMany({
          where: {
            orderId: { in: uniqueOrderIds },
            eventType: "completed",
            workflowItemId: { in: items.map((item) => item.id) },
          },
          select: {
            workflowItemId: true,
            occurredAt: true,
          },
          orderBy: { occurredAt: "asc" },
        });
  const completedEventByItemId = new Map<string, Date>();
  for (const event of completedEvents) {
    if (event.workflowItemId && !completedEventByItemId.has(event.workflowItemId)) {
      completedEventByItemId.set(event.workflowItemId, event.occurredAt);
    }
  }

  for (const item of items) {
    const startedAt = item.qcInProgressAt ?? item.inQcAt;
    const completedAt =
      item.completedAt ??
      completedEventByItemId.get(item.id) ??
      item.finalQcAt ??
      item.finalQcCompletedAt;
    const qcDurationSeconds = computeQcDurationSeconds(startedAt, completedAt);
    if (qcDurationSeconds == null) continue;
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        qcDurationSeconds,
        completedAt,
        // Persist the start stamp when only inQcAt existed.
        ...(item.qcInProgressAt == null && item.inQcAt
          ? { qcInProgressAt: item.inQcAt }
          : {}),
      },
    });
    updated++;
  }
  return updated;
}

export async function backfillMissingQcDurationSecondsForOrder(orderId: string): Promise<number> {
  return backfillMissingQcDurationSecondsForOrders([orderId]);
}

export function buildInProgressPatch(options: {
  fileName: string;
  designerLabel: string;
  occurredAt: Date;
  inProgressAt?: Date | null;
}): Prisma.WorkflowItemUpdateInput {
  return {
    status: "in_progress",
    ...latestImageFileData(options.fileName),
    designerName: options.designerLabel,
    inProgressAt: options.inProgressAt ?? options.occurredAt,
    claimedAt: null,
    isReverted: false,
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

/** need_correction pickup: resume normal in_progress editing with a fresh timer. */
export {
  applyCorrectionPickupTransition,
  applyNeedCorrectionSubmitTransition,
  buildNeedCorrectionPatch,
  buildNeedCorrectionPickupPatch,
  type QcItemForCorrection,
  type WorkflowItemForCorrectionPickup,
} from "./correction-workflow";

export function buildNeedQcSubmitPatch(options: {
  fileName: string;
  occurredAt: Date;
  needQcAt?: Date | null;
  editDurationSeconds?: number | null;
  durationInferred?: boolean;
}): Prisma.WorkflowItemUpdateInput {
  return {
    status: "need_qc",
    ...latestImageFileData(options.fileName),
    needQcAt: options.needQcAt ?? options.occurredAt,
    needQcFileName: options.fileName,
    completedAt: null,
    completedFileName: null,
    qcName: null,
    inQcAt: null,
    qcInProgressAt: null,
    qcDurationSeconds: null,
    ...(options.editDurationSeconds !== undefined
      ? { editDurationSeconds: options.editDurationSeconds, durationInferred: options.durationInferred ?? false }
      : {}),
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

export function buildNeedQcTouchPatch(fileName: string): Prisma.WorkflowItemUpdateInput {
  return {
    ...latestImageFileData(fileName),
    needQcFileName: fileName,
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

export function buildQcRevertPatch(fileName: string): Prisma.WorkflowItemUpdateInput {
  return {
    status: "need_qc",
    ...latestImageFileData(fileName),
    needQcFileName: fileName,
    qcName: null,
    inQcAt: null,
    qcInProgressAt: null,
    qcDurationSeconds: null,
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

export function buildQcInProgressPatch(options: {
  fileName: string;
  qcName: string;
  occurredAt: Date;
  inQcAt?: Date | null;
  qcInProgressAt?: Date | null;
}): Prisma.WorkflowItemUpdateInput {
  return {
    status: "qc_in_progress",
    ...latestImageFileData(options.fileName),
    needQcFileName: options.fileName,
    qcName: options.qcName,
    inQcAt: options.inQcAt ?? options.occurredAt,
    qcInProgressAt: options.qcInProgressAt ?? options.inQcAt ?? options.occurredAt,
    completedAt: null,
    completedFileName: null,
    qcDurationSeconds: null,
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

export function buildCompletedPatch(options: {
  fileName: string;
  occurredAt: Date;
  completedAt?: Date | null;
  qcDurationSeconds?: number | null;
}): Prisma.WorkflowItemUpdateInput {
  return {
    status: "completed",
    ...latestImageFileData(options.fileName),
    completedFileName: options.fileName,
    completedAt: options.completedAt ?? options.occurredAt,
    ...(options.qcDurationSeconds !== undefined ? { qcDurationSeconds: options.qcDurationSeconds } : {}),
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

export type WorkflowItemForTransition = {
  id: string;
  orderId: string;
  baseName: string;
  status: string;
  designerName: string | null;
  inProgressAt?: Date | null;
  claimedAt?: Date | null;
  needQcAt?: Date | null;
};

/** Whether a file in _Need_QC can promote this item to need_qc. */
export function canSubmitItemToNeedQc(item: WorkflowItemForTransition): boolean {
  return item.status === "in_progress";
}

export async function applyNeedQcSubmitTransition(
  item: WorkflowItemForTransition,
  options: { fileName: string; occurredAt: Date }
): Promise<boolean> {
  if (!canSubmitItemToNeedQc(item)) return false;

  await recordCorrectionResubmit(item.id, options.occurredAt);

  const pauses = await loadOrderTimePauses(item.orderId);
  const { editDurationSeconds, durationInferred } = computeEditDurationSeconds(
    item.inProgressAt,
    item.claimedAt,
    options.occurredAt,
    pauses
  );
  await updateWorkflowItemWithFacts(
    item,
    buildNeedQcSubmitPatch({
      fileName: options.fileName,
      occurredAt: options.occurredAt,
      needQcAt: options.occurredAt,
      editDurationSeconds,
      durationInferred,
    }),
    { nextStatus: "need_qc" }
  );
  return true;
}
