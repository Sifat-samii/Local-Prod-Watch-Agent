import fs from "fs/promises";
import path from "path";
import type { Prisma } from "@prisma/client";
import { NEED_CORRECTION_FOLDER_NAME } from "./designer-folders";
import { getExtension, getBaseName, getRootSubfolder, isImageFile, isNeedCorrectionFolder } from "./folder-utils";
import { prisma } from "./db";
import { createIssueForFlag } from "./issue-lifecycle";
import { recordWorkflowTransitionFact, updateWorkflowItemWithFacts } from "./phase2-facts";
import { WRONG_FOLDER_CLEAR_FIELDS } from "./wrong-folder-recovery";

function latestImageFileData(fileName: string): {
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

export function computeCorrectionElapsedSeconds(
  startedAt: Date | null | undefined,
  endedAt: Date | null | undefined
): number | null {
  if (!startedAt || !endedAt) return null;
  return Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));
}

async function hasNeedCorrectionCopyOnDisk(orderPath: string, baseName: string): Promise<boolean> {
  const correctionRoot = path.join(path.resolve(orderPath), NEED_CORRECTION_FOLDER_NAME);
  const target = baseName.toLowerCase();

  async function walk(dir: string): Promise<boolean> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return false;
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (await walk(full)) return true;
      } else if (
        entry.isFile() &&
        isImageFile(entry.name) &&
        getBaseName(entry.name).toLowerCase() === target
      ) {
        return true;
      }
    }
    return false;
  }

  return walk(correctionRoot);
}

/** Pickup is allowed only after a move out of `_Need_Correction`, not while a correction copy remains. */
export async function canPickupNeedCorrectionItem(
  orderPath: string,
  baseName: string,
  options: { fromPath?: string }
): Promise<boolean> {
  if (options.fromPath) {
    const fromSub = getRootSubfolder(orderPath, options.fromPath);
    if (fromSub && isNeedCorrectionFolder(fromSub)) return true;
  }

  return !(await hasNeedCorrectionCopyOnDisk(orderPath, baseName));
}

export function buildNeedCorrectionPatch(occurredAt: Date): Prisma.WorkflowItemUpdateInput {
  return {
    status: "need_correction",
    correctionInProgressAt: occurredAt,
    completedAt: null,
    completedFileName: null,
    qcDurationSeconds: null,
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

/** need_correction pickup: resume normal in_progress editing with a fresh timer. */
export function buildNeedCorrectionPickupPatch(options: {
  fileName: string;
  designerLabel: string;
  occurredAt: Date;
}): Prisma.WorkflowItemUpdateInput {
  return {
    status: "in_progress",
    ...latestImageFileData(options.fileName),
    designerName: options.designerLabel,
    inProgressAt: options.occurredAt,
    claimedAt: null,
    isReverted: false,
    correctionInProgressAt: null,
    qcName: null,
    needQcAt: null,
    needQcFileName: null,
    inQcAt: null,
    qcInProgressAt: null,
    completedAt: null,
    completedFileName: null,
    editDurationSeconds: null,
    qcDurationSeconds: null,
    durationInferred: false,
    ...WRONG_FOLDER_CLEAR_FIELDS,
  };
}

export type QcItemForCorrection = {
  id: string;
  orderId: string;
  baseName: string;
  status: string;
  designerName: string | null;
  qcName: string | null;
};

export type WorkflowItemForCorrectionPickup = {
  id: string;
  orderId: string;
  baseName: string;
  status: string;
  designerName: string | null;
};

async function findOpenCorrectionLog(workflowItemId: string) {
  return prisma.correctionLog.findFirst({
    where: { workflowItemId, reclaimedAt: null },
    orderBy: { occurredAt: "desc" },
  });
}

async function findCorrectionLogAwaitingResubmit(workflowItemId: string) {
  return prisma.correctionLog.findFirst({
    where: {
      workflowItemId,
      reclaimedAt: { not: null },
      correctionDurationSeconds: null,
    },
    orderBy: { reclaimedAt: "desc" },
  });
}

export async function recordCorrectionPickup(
  workflowItemId: string,
  designerLabel: string,
  pickedUpAt: Date
): Promise<void> {
  const log = await findOpenCorrectionLog(workflowItemId);
  if (!log) return;

  await prisma.correctionLog.update({
    where: { id: log.id },
    data: {
      reclaimedByDesigner: designerLabel,
      reclaimedAt: pickedUpAt,
      correctionFolderDurationSeconds:
        log.correctionFolderDurationSeconds ??
        computeCorrectionElapsedSeconds(log.occurredAt, pickedUpAt),
    },
  });
}

export async function recordCorrectionResubmit(
  workflowItemId: string,
  submittedAt: Date
): Promise<void> {
  const log = await findCorrectionLogAwaitingResubmit(workflowItemId);
  if (!log?.reclaimedAt) return;

  await prisma.correctionLog.update({
    where: { id: log.id },
    data: {
      correctionDurationSeconds:
        log.correctionDurationSeconds ??
        computeCorrectionElapsedSeconds(log.reclaimedAt, submittedAt),
    },
  });
}

/** QC reject: qc_in_progress -> need_correction with log, flag, and file instance. */
export async function applyNeedCorrectionSubmitTransition(
  item: QcItemForCorrection,
  options: {
    fileName: string;
    filePath: string;
    relativePath: string;
    occurredAt: Date;
  }
): Promise<boolean> {
  if (item.status !== "qc_in_progress" || !item.qcName) return false;

  const applied = await prisma.$transaction(async (tx) => {
    const statusUpdate = await tx.workflowItem.updateMany({
      where: { id: item.id, status: item.status },
      data: buildNeedCorrectionPatch(options.occurredAt) as Prisma.WorkflowItemUpdateManyMutationInput,
    });
    if (statusUpdate.count === 0) return false;

    await tx.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "qc" },
    });

    const previousCorrections = await tx.correctionLog.count({
      where: { workflowItemId: item.id },
    });
    const correctionNumber = previousCorrections + 1;
    const correction = await tx.correctionLog.create({
      data: {
        orderId: item.orderId,
        workflowItemId: item.id,
        fileName: options.fileName,
        baseName: item.baseName,
        correctionNumber,
        designerName: item.designerName,
        qcName: item.qcName,
        filePath: options.filePath,
        occurredAt: options.occurredAt,
      },
    });

    await recordWorkflowTransitionFact(tx, {
      item,
      nextStatus: "need_correction",
      attemptNumber: correctionNumber,
      correctionLogId: correction.id,
    });

    await tx.fileInstance.create({
      data: {
        workflowItemId: item.id,
        fileName: options.fileName,
        relativePath: options.relativePath,
        folderType: "need_correction",
        statusAtDetect: "need_correction",
        designerName: item.designerName,
        qcName: item.qcName,
        detectedAt: options.occurredAt,
      },
    });

    const existingCorrectionFlag = await tx.fileFlag.findFirst({
      where: { orderId: item.orderId, workflowItemId: item.id, flagType: "correction" },
      orderBy: { createdAt: "desc" },
    });
    if (existingCorrectionFlag) {
      await createIssueForFlag(tx, existingCorrectionFlag);
      await tx.fileFlag.update({
        where: { id: existingCorrectionFlag.id },
        data: { details: `correction x ${correctionNumber}`, fileName: options.fileName },
      });
    } else {
      const flag = await tx.fileFlag.create({
        data: {
          orderId: item.orderId,
          workflowItemId: item.id,
          flagType: "correction",
          details: `correction x ${correctionNumber}`,
          fileName: options.fileName,
        },
      });
      await createIssueForFlag(tx, flag);
    }
    return true;
  });

  return applied;
}

export async function applyCorrectionPickupTransition(
  item: WorkflowItemForCorrectionPickup,
  options: {
    fileName: string;
    designerLabel: string;
    occurredAt: Date;
    clearNeedCorrectionInstances?: boolean;
  }
): Promise<boolean> {
  if (item.status !== "need_correction") return false;

  if (options.clearNeedCorrectionInstances) {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "need_correction" },
    });
  }

  await updateWorkflowItemWithFacts(
    item,
    buildNeedCorrectionPickupPatch({
      fileName: options.fileName,
      designerLabel: options.designerLabel,
      occurredAt: options.occurredAt,
    }),
    { nextStatus: "in_progress" }
  );
  await recordCorrectionPickup(item.id, options.designerLabel, options.occurredAt);
  return true;
}

export type CorrectionLogHistoryRow = {
  workflowItemId: string | null;
  designerName: string | null;
  correctionNumber: number;
  occurredAt: Date;
  reclaimedAt: Date | null;
  correctionFolderDurationSeconds: number | null;
  correctionDurationSeconds: number | null;
};

export type EnrichedCorrectionLog<T extends CorrectionLogHistoryRow> = T & {
  firstEditByDesigner: string | null;
  correctionFolderDurationSeconds: number | null;
};

export function resolveCorrectionFolderDurationSeconds(
  log: Pick<CorrectionLogHistoryRow, "occurredAt" | "reclaimedAt" | "correctionFolderDurationSeconds">
): number | null {
  if (log.correctionFolderDurationSeconds != null) return log.correctionFolderDurationSeconds;
  return computeCorrectionElapsedSeconds(log.occurredAt, log.reclaimedAt);
}

export function enrichCorrectionLogsWithFirstEditBy<
  T extends {
    workflowItemId: string | null;
    designerName: string | null;
    correctionNumber: number;
  },
>(logs: T[]): Array<T & { firstEditByDesigner: string | null }> {
  const firstByItem = new Map<string, string>();
  for (const log of [...logs].sort((a, b) => a.correctionNumber - b.correctionNumber)) {
    if (log.workflowItemId && log.designerName && !firstByItem.has(log.workflowItemId)) {
      firstByItem.set(log.workflowItemId, log.designerName);
    }
  }

  return logs.map((log) => ({
    ...log,
    firstEditByDesigner: log.workflowItemId
      ? (firstByItem.get(log.workflowItemId) ?? log.designerName)
      : log.designerName,
  }));
}

/** API/UI history rows with first-edit attribution and resolved folder duration. */
export function enrichCorrectionLogsForHistory<T extends CorrectionLogHistoryRow>(
  logs: T[]
): EnrichedCorrectionLog<T>[] {
  return enrichCorrectionLogsWithFirstEditBy(logs).map((log) => ({
    ...log,
    correctionFolderDurationSeconds: resolveCorrectionFolderDurationSeconds(log),
  }));
}

/** @deprecated Use recordCorrectionPickup */
export const markCorrectionPickup = recordCorrectionPickup;

/** @deprecated Use recordCorrectionResubmit */
export const markCorrectionSubmitted = recordCorrectionResubmit;
