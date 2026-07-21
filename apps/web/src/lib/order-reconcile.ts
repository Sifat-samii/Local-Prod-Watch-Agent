import fs from "fs/promises";
import path from "path";
import {
  designerKeysMatch,
  getBaseName,
  getExtension,
  getNestedQcFolderFromParts,
  getRelativePathFromOrder,
  isImageFile,
  isNeedCorrectionFolder,
  isNeedQcFolder,
  isOrderRootFile,
  isPipelineRootFolder,
  isReadyToDeliverFolder,
  parseDesignerFolder,
  parseQcFolder,
  qcKeysMatch,
  resolveDesignerLabel,
  isDesignerFilePath,
  isUnderExcludedFolder,
} from "./folder-utils";
import { prisma } from "./db";
import { type FileLocKind } from "./file-location";
import {
  findBestLocationForItem,
  getEffectiveInventoryPath,
} from "./workflow-item-match";
import { getDeliveryDir } from "./qc2-delivery";
import {
  recalculateOrderStatus,
  resetWorkflowItemToNotStarted,
  shouldRevertAtOrderRoot,
} from "./workflow-reset";
import { recordFileRevert } from "./revert-log";
import { NEED_QC_FOLDER_NAME } from "./designer-folders";
import { canPickupNeedCorrectionItem } from "./correction-workflow";
import { processFolderCreated, processFolderDeleted } from "./state-engine";
import { resolveOrderFileImageCategory } from "./client-target-times";
import {
  clearWorkflowItemFlag,
  hasOpenRevertLog,
  markLatestRevertReclaimed,
  markOpenRevertsReclaimed,
} from "./workflow-audit";
import {
  formatWrongFolderDetails,
  isWrongFolderTrackingActive,
  shouldSkipWrongFolderMark,
  WRONG_FOLDER_CLEAR_FIELDS,
} from "./wrong-folder-recovery";
import {
  applyCorrectionPickupTransition,
  applyNeedCorrectionSubmitTransition,
  applyNeedQcSubmitTransition,
  buildCompletedPatch,
  buildInProgressPatch,
  buildNeedQcTouchPatch,
  buildQcInProgressPatch,
  buildQcRevertPatch,
  canSubmitItemToNeedQc,
  computeQcDurationSeconds,
  latestImageFileData,
} from "./workflow-transitions";
import { createFileFlagWithIssue, ensureIssueForFlag } from "./issue-lifecycle";
import { updateWorkflowItemWithFacts } from "./phase2-facts";
import { loadOrderTimePauses } from "./order-time-pause";

type LocKind = FileLocKind;

interface LocatedFile {
  relativePath: string;
  fileName: string;
  baseName: string;
  kind: LocKind;
  rootFolder: string | null;
}

interface FinalDoneFile {
  relativePath: string;
  fileName: string;
  baseName: string;
  fullPath: string;
}

function classifyLocatedFile(
  orderPath: string,
  fullPath: string,
  fileName: string,
  assignedDesignerNames: string[],
  assignedQcNames: string[]
): LocatedFile {
  const relativePath = getRelativePathFromOrder(orderPath, fullPath);
  const baseName = getBaseName(fileName);

  if (isOrderRootFile(orderPath, fullPath)) {
    return { relativePath, fileName, baseName, kind: "root", rootFolder: null };
  }

  const parts = relativePath.split("/").filter(Boolean);
  const root = parts[0] ?? "";
  const nestedQcFolder = getNestedQcFolderFromParts(parts);

  if (nestedQcFolder) {
    return { relativePath, fileName, baseName, kind: "qc", rootFolder: nestedQcFolder };
  }

  const designer = parseDesignerFolder(root);
  const qc = parseQcFolder(root);
  const designerAssigned = !!designer && assignedDesignerNames.some((name) => designerKeysMatch(name, root));
  const qcAssigned = !!qc && assignedQcNames.some((name) => qcKeysMatch(name, root));

  if (qcAssigned && !designerAssigned) {
    return { relativePath, fileName, baseName, kind: "qc", rootFolder: root };
  }
  if (designerAssigned && !qcAssigned) {
    return { relativePath, fileName, baseName, kind: "designer", rootFolder: root };
  }
  if (isNeedQcFolder(root)) {
    return { relativePath, fileName, baseName, kind: "need_qc", rootFolder: root };
  }
  if (isNeedCorrectionFolder(root)) {
    return { relativePath, fileName, baseName, kind: "need_correction", rootFolder: root };
  }
  if (isReadyToDeliverFolder(root)) {
    return { relativePath, fileName, baseName, kind: "ready_to_deliver", rootFolder: root };
  }
  if (designer) {
    return { relativePath, fileName, baseName, kind: "designer", rootFolder: root };
  }
  if (qc) {
    return { relativePath, fileName, baseName, kind: "qc", rootFolder: root };
  }

  if (parts.length >= 2) {
    return { relativePath, fileName, baseName, kind: "inventory", rootFolder: root };
  }

  return { relativePath, fileName, baseName, kind: "unknown", rootFolder: root };
}

/** Scan order root, nested inventory folders, and pipeline folders. */
async function scanAllLocatedFiles(
  orderPath: string,
  assignedDesignerNames: string[],
  assignedQcNames: string[]
): Promise<LocatedFile[]> {
  const results: LocatedFile[] = [];

  async function walkPipeline(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walkPipeline(full);
      } else if (entry.isFile() && isImageFile(entry.name)) {
        results.push(classifyLocatedFile(orderPath, full, entry.name, assignedDesignerNames, assignedQcNames));
      }
    }
  }

  async function walkInventory(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = getRelativePathFromOrder(orderPath, full);
      if (entry.isDirectory()) {
        if (isUnderExcludedFolder(rel + "/")) continue;
        await walkInventory(full);
      } else if (entry.isFile() && isImageFile(entry.name)) {
        if (isUnderExcludedFolder(rel)) continue;
        results.push(classifyLocatedFile(orderPath, full, entry.name, assignedDesignerNames, assignedQcNames));
      }
    }
  }

  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const full = path.join(orderPath, entry.name);
    if (entry.isFile() && isImageFile(entry.name)) {
      results.push(classifyLocatedFile(orderPath, full, entry.name, assignedDesignerNames, assignedQcNames));
    } else if (entry.isDirectory() && isPipelineRootFolder(entry.name)) {
      await walkPipeline(full);
    } else if (entry.isDirectory()) {
      const rel = getRelativePathFromOrder(orderPath, full);
      if (!isUnderExcludedFolder(rel + "/")) {
        await walkInventory(full);
      }
    }
  }

  return results;
}

async function scanFinalDoneFiles(finalDonePath: string): Promise<FinalDoneFile[]> {
  const results: FinalDoneFile[] = [];

  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && isImageFile(entry.name)) {
        results.push({
          relativePath: path.relative(finalDonePath, full).split(path.sep).join("/"),
          fileName: entry.name,
          baseName: getBaseName(entry.name),
          fullPath: full,
        });
      }
    }
  }

  await walk(finalDonePath);
  return results;
}

/**
 * Fast path: scan only the saved Final Done folder and apply `hasFinalQc`.
 * Used for live Final Done watcher events; full reconcile still runs on the
 * safety net and manual paths.
 */
export async function reconcileFinalDoneFromDisk(
  orderId: string,
  options: { recalculate?: boolean } = {}
): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { finalDonePath: true },
  });
  if (!order?.finalDonePath) return false;

  try {
    await fs.access(order.finalDonePath);
  } catch {
    return false;
  }

  const occurredAt = new Date();
  const finalFiles = await scanFinalDoneFiles(order.finalDonePath);
  const finalByBase = new Map<string, FinalDoneFile[]>();
  for (const file of finalFiles) {
    const key = file.baseName.toLowerCase();
    const list = finalByBase.get(key);
    if (list) list.push(file);
    else finalByBase.set(key, [file]);
  }
  const currentItems = await prisma.workflowItem.findMany({ where: { orderId } });
  let changed = false;

  for (const item of currentItems) {
    const candidates = finalByBase.get(item.baseName.toLowerCase());
    if (!candidates || candidates.length === 0) continue;

    // Final QC requires the file to sit in the client's original subfolder.
    const expectedDir = getDeliveryDir(getEffectiveInventoryPath(item)).toLowerCase();
    const matched = candidates.find(
      (file) => getDeliveryDir(file.relativePath).toLowerCase() === expectedDir
    );

    if (item.status !== "completed" && item.status !== "final_qc" && item.status !== "final_qc_completed") {
      // Wrong-folder tracking stops once QC starts; ignore pre-complete files in Final Done.
      continue;
    }

    if (!matched) {
      // Basename is present in Final Done but at the wrong sub-path; do not
      // promote to Final QC. Leave the item as QC Completed.
      continue;
    }

    const needsFinalQcUpdate =
      !item.hasFinalQc ||
      item.status === "final_qc" ||
      item.finalQcFileName !== matched.fileName ||
      item.finalQcRelativePath !== matched.relativePath;
    if (needsFinalQcUpdate) {
      await prisma.workflowItem.update({
        where: { id: item.id },
        data: {
          status: "completed",
          ...(item.status === "final_qc_completed" ? { status: "final_qc_completed" } : {}),
          ...latestImageFileData(matched.fileName),
          completedFileName: item.completedFileName ?? matched.fileName,
          completedAt: item.completedAt ?? occurredAt,
          hasFinalQc: true,
          finalQcAt: item.finalQcAt ?? occurredAt,
          finalQcFileName: matched.fileName,
          finalQcRelativePath: matched.relativePath,
          hasWrongFolderStatus: false,
          wrongFolderDetails: null,
          wrongFolderAt: null,
        },
      });
      changed = true;
    }
  }

  if (changed && options.recalculate !== false) {
    await recalculateOrderStatus(orderId);
  }

  return changed;
}

async function createPersistentFlag(
  orderId: string,
  flagType: string,
  details: string,
  workflowItemId?: string,
  fileName?: string
) {
  const existing = await prisma.fileFlag.findFirst({
    where: {
      orderId,
      flagType,
      workflowItemId: workflowItemId ?? null,
      fileName: fileName ?? null,
    },
  });
  if (existing) {
    await ensureIssueForFlag(existing);
    return;
  }
  await createFileFlagWithIssue({ orderId, flagType, details, workflowItemId, fileName });
}

async function markWrongFolderStatus(
  item: { id: string; status: string; hasFinalQc?: boolean; hasWrongFolderStatus?: boolean },
  fileName: string,
  attemptedFolder: string
) {
  if (!isWrongFolderTrackingActive()) {
    if (item.hasWrongFolderStatus) {
      await prisma.workflowItem.update({
        where: { id: item.id },
        data: WRONG_FOLDER_CLEAR_FIELDS,
      });
    }
    return;
  }
  await prisma.workflowItem.update({
    where: { id: item.id },
    data: {
      hasWrongFolderStatus: true,
      wrongFolderDetails: formatWrongFolderDetails(fileName, item.status, attemptedFolder),
      wrongFolderAt: new Date(),
    },
  });
}

async function syncRootFoldersFromDisk(orderId: string, orderPath: string, occurredAt: Date) {
  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return;
  }

  const dbFolders = await prisma.workflowFolder.findMany({ where: { orderId } });
  const dbRootNames = new Set(
    dbFolders
      .filter((f) => !f.relativePath.includes("/") && !f.relativePath.includes("\\"))
      .map((f) => f.folderName)
  );

  const diskNames = new Set<string>();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    diskNames.add(entry.name);
    if (!dbRootNames.has(entry.name)) {
      await processFolderCreated(orderId, orderPath, entry.name, entry.name, occurredAt);
    }
  }

  for (const folder of dbFolders) {
    const isRootLevel = !folder.relativePath.includes("/") && !folder.relativePath.includes("\\");
    if (isRootLevel && !diskNames.has(folder.folderName)) {
      await processFolderDeleted(orderId, orderPath, folder.relativePath, folder.folderName, occurredAt);
    }
  }

  await syncNestedQcFoldersFromDisk(orderId, orderPath, dbFolders, occurredAt);
}

async function syncNestedQcFoldersFromDisk(
  orderId: string,
  orderPath: string,
  dbFolders: { relativePath: string; folderName: string }[],
  occurredAt: Date
) {
  const needQcPath = path.join(orderPath, NEED_QC_FOLDER_NAME);
  let nestedEntries;
  try {
    nestedEntries = await fs.readdir(needQcPath, { withFileTypes: true });
  } catch {
    return;
  }

  const dbNestedQcPaths = new Set(
    dbFolders
      .filter((f) => {
        const parts = f.relativePath.split(/[/\\]/).filter(Boolean);
        return parts.length === 2 && isNeedQcFolder(parts[0]) && !!parseQcFolder(parts[1]);
      })
      .map((f) => f.relativePath.replace(/\\/g, "/"))
  );

  const diskNestedQcPaths = new Set<string>();
  for (const entry of nestedEntries) {
    if (!entry.isDirectory() || !parseQcFolder(entry.name)) continue;
    const relativePath = `${NEED_QC_FOLDER_NAME}/${entry.name}`;
    diskNestedQcPaths.add(relativePath);
    if (!dbNestedQcPaths.has(relativePath)) {
      await processFolderCreated(orderId, orderPath, relativePath, entry.name, occurredAt);
    }
  }

  for (const folder of dbFolders) {
    const parts = folder.relativePath.split(/[/\\]/).filter(Boolean);
    if (parts.length !== 2 || !isNeedQcFolder(parts[0]) || !parseQcFolder(parts[1])) continue;
    const normalizedPath = folder.relativePath.replace(/\\/g, "/");
    if (!diskNestedQcPaths.has(normalizedPath)) {
      await processFolderDeleted(orderId, orderPath, folder.relativePath, folder.folderName, occurredAt);
    }
  }
}

/**
 * Align workflow items and folders with the actual files on disk.
 * Source of truth for location: filesystem layout.
 */
export async function reconcileOrderFromDisk(orderId: string, orderPath: string): Promise<boolean> {
  let orderPathExists = true;
  try {
    await fs.access(orderPath);
  } catch {
    orderPathExists = false;
  }
  if (!orderPathExists) return false;

  const occurredAt = new Date();
  await syncRootFoldersFromDisk(orderId, orderPath, occurredAt);

  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const assignedQcs = await prisma.orderAssignedQc.findMany({ where: { orderId } });
  const assignedNames = assigned.map((a) => a.designerName);
  const assignedQcNames = assignedQcs.map((a) => a.qcName);
  const located = await scanAllLocatedFiles(orderPath, assignedNames, assignedQcNames);
  const items = await prisma.workflowItem.findMany({ where: { orderId } });
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { imageCategory: true, avgEditMinutes: true, finalDonePath: true },
  });
  const targetEditMinutes = order?.avgEditMinutes ?? null;

  let changed = false;
  const timePauses = await loadOrderTimePauses(orderId);

  const legacyCorrection = items.filter((i) => i.status === "correction_in_progress");
  for (const legacyItem of legacyCorrection) {
    await updateWorkflowItemWithFacts(legacyItem, { status: "in_progress" }, {
      nextStatus: "in_progress",
    });
    legacyItem.status = "in_progress";
    changed = true;
  }

  for (const item of items) {
    if (!isWrongFolderTrackingActive() && item.hasWrongFolderStatus) {
      await prisma.workflowItem.update({
        where: { id: item.id },
        data: WRONG_FOLDER_CLEAR_FIELDS,
      });
      item.hasWrongFolderStatus = false;
      changed = true;
    }

    const loc = findBestLocationForItem(item, located);

    if (!loc) {
      continue;
    }

    if (loc.kind === "root" || loc.kind === "inventory") {
      const imageCategory = resolveOrderFileImageCategory(loc.relativePath, order?.imageCategory);
      if (shouldRevertAtOrderRoot(item, loc.fileName)) {
        await recordFileRevert({
          orderId,
          workflowItemId: item.id,
          fileName: loc.fileName,
          baseName: item.baseName,
          revertedByDesigner: item.designerName,
          previousStatus: item.status,
          filePath: path.join(orderPath, loc.relativePath),
          occurredAt,
        });
        await resetWorkflowItemToNotStarted(orderId, item.id, {
          rawFileName: loc.fileName,
          rawRelativePath: loc.relativePath,
          extension: getExtension(loc.fileName),
          imageCategory,
          targetEditMinutes,
          reverted: true,
        });
        changed = true;
      } else if (item.status === "in_progress") {
        /* active designer work — only revert when extension rules match */
      } else if (item.status !== "not_started" || item.designerName || item.qcName) {
        await resetWorkflowItemToNotStarted(orderId, item.id, {
          rawFileName: loc.fileName,
          rawRelativePath: loc.relativePath,
          extension: getExtension(loc.fileName),
          imageCategory,
          targetEditMinutes,
        });
        changed = true;
      } else if (item.rawFileName !== loc.fileName || item.rawRelativePath !== loc.relativePath || item.hasWrongFolderStatus) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            rawFileName: loc.fileName,
            rawRelativePath: loc.relativePath,
            extension: getExtension(loc.fileName),
            imageCategory,
            targetEditMinutes,
            hasWrongFolderStatus: false,
            wrongFolderDetails: null,
            wrongFolderAt: null,
          },
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "designer" && loc.rootFolder) {
      const designerLabel = resolveDesignerLabel(loc.rootFolder, assignedNames);
      const fullPath = path.join(orderPath, loc.relativePath);

      if (item.status === "need_correction") {
        if (!isDesignerFilePath(orderPath, fullPath)) {
          continue;
        }
        const canPickup = await canPickupNeedCorrectionItem(orderPath, item.baseName, {});
        if (!canPickup) {
          continue;
        }
        const applied = await applyCorrectionPickupTransition(item, {
          fileName: loc.fileName,
          designerLabel,
          occurredAt,
          clearNeedCorrectionInstances: true,
        });
        if (applied) changed = true;
        continue;
      }

      const hasOpenRevert = await hasOpenRevertLog(item.id);

      if (
        (item.status === "not_started" || item.status === "claimed" || hasOpenRevert) &&
        isDesignerFilePath(orderPath, fullPath)
      ) {
        const nextInProgressAt = item.inProgressAt ?? occurredAt;
        const needsUpdate =
          item.status !== "in_progress" ||
          !item.designerName ||
          !designerKeysMatch(item.designerName, designerLabel);

        if (needsUpdate) {
          await updateWorkflowItemWithFacts(
            item,
            buildInProgressPatch({
              fileName: loc.fileName,
              designerLabel,
              occurredAt,
              inProgressAt: nextInProgressAt,
            }),
            { nextStatus: "in_progress" }
          );
          changed = true;
        }
        const logChanged = await markOpenRevertsReclaimed(item.id, designerLabel, occurredAt);
        const flagChanged = await clearWorkflowItemFlag(orderId, item.id, "qc_revert");
        changed = changed || logChanged || flagChanged;
        if (item.hasWrongFolderStatus && shouldSkipWrongFolderMark(item, "designer")) {
          await prisma.workflowItem.update({
            where: { id: item.id },
            data: WRONG_FOLDER_CLEAR_FIELDS,
          });
          changed = true;
        }
        continue;
      }

      if (
        item.status === "in_progress" &&
        item.designerName &&
        designerKeysMatch(item.designerName, designerLabel)
      ) {
        if (item.hasWrongFolderStatus) {
          await prisma.workflowItem.update({
            where: { id: item.id },
            data: WRONG_FOLDER_CLEAR_FIELDS,
          });
          changed = true;
        }
        continue;
      }

      if (item.status !== "not_started" && item.status !== "claimed" && item.status !== "need_correction") {
        if (!shouldSkipWrongFolderMark(item, "designer")) {
          await markWrongFolderStatus(item, loc.fileName, loc.rootFolder);
          changed = true;
        }
        continue;
      }

      continue;
    }

    if (loc.kind === "need_qc") {
      if (item.status === "qc_in_progress") {
        await recordFileRevert({
          orderId,
          workflowItemId: item.id,
          fileName: loc.fileName,
          baseName: item.baseName,
          revertedByDesigner: item.qcName,
          previousStatus: item.status,
          revertType: "qc",
          filePath: path.join(orderPath, loc.relativePath),
          occurredAt,
        });
        await createPersistentFlag(
          orderId,
          "qc_revert",
          `QC reverted "${loc.fileName}" back to Need QC`,
          item.id,
          loc.fileName
        );
        await updateWorkflowItemWithFacts(item, buildQcRevertPatch(loc.fileName), {
          nextStatus: "need_qc",
        });
        changed = true;
        continue;
      }
      if (!["in_progress", "need_qc"].includes(item.status)) {
        if (!shouldSkipWrongFolderMark(item, "need_qc")) {
          await markWrongFolderStatus(item, loc.fileName, "_Need_QC");
          changed = true;
        }
        continue;
      }
      if (item.status === "need_qc" && item.hasWrongFolderStatus) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: WRONG_FOLDER_CLEAR_FIELDS,
        });
        changed = true;
      }
      if (item.status === "in_progress") {
        if (!canSubmitItemToNeedQc(item)) {
          if (!shouldSkipWrongFolderMark(item, "need_qc")) {
            await markWrongFolderStatus(item, loc.fileName, "_Need_QC");
            changed = true;
          }
          continue;
        }
        const applied = await applyNeedQcSubmitTransition(item, {
          fileName: loc.fileName,
          occurredAt,
        });
        if (applied) changed = true;
        continue;
      }
      if (
        item.status === "need_qc" &&
        (item.needQcFileName !== loc.fileName || item.rawFileName !== loc.fileName)
      ) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: buildNeedQcTouchPatch(loc.fileName),
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "qc" && loc.rootFolder) {
      const qcParsed = parseQcFolder(loc.rootFolder);
      const qcName = qcParsed?.folderName ?? loc.rootFolder;
      if (!["need_qc", "qc_in_progress"].includes(item.status)) {
        if (!shouldSkipWrongFolderMark(item, "qc")) {
          await markWrongFolderStatus(item, loc.fileName, loc.rootFolder ?? "QC folder");
          changed = true;
        }
        continue;
      }
      if (item.status === "qc_in_progress" && item.hasWrongFolderStatus) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: WRONG_FOLDER_CLEAR_FIELDS,
        });
        changed = true;
      }
      if (item.status !== "qc_in_progress") {
        await updateWorkflowItemWithFacts(
          item,
          buildQcInProgressPatch({
            fileName: loc.fileName,
            qcName,
            occurredAt,
            inQcAt: item.inQcAt,
            qcInProgressAt: item.qcInProgressAt,
          }),
          { nextStatus: "qc_in_progress" }
        );
        changed = true;
      } else if (item.qcName?.toLowerCase() !== qcName.toLowerCase()) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: { qcName },
        });
        changed = true;
      }
      const logChanged = await markLatestRevertReclaimed(item.id, "qc", qcName, occurredAt);
      const flagChanged = await clearWorkflowItemFlag(orderId, item.id, "qc_revert");
      changed = changed || logChanged || flagChanged;
      continue;
    }

    if (loc.kind === "need_correction") {
      if (item.status !== "qc_in_progress" && item.status !== "need_correction") {
        if (!shouldSkipWrongFolderMark(item, "need_correction")) {
          await markWrongFolderStatus(item, loc.fileName, "_Need_Correction");
          changed = true;
        }
        continue;
      }
      if (item.status === "need_correction" && item.hasWrongFolderStatus) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: WRONG_FOLDER_CLEAR_FIELDS,
        });
        changed = true;
      }
      if (item.status === "qc_in_progress" && item.qcName) {
        const applied = await applyNeedCorrectionSubmitTransition(item, {
          fileName: loc.fileName,
          filePath: path.join(orderPath, loc.relativePath),
          relativePath: loc.relativePath,
          occurredAt,
        });
        if (applied) changed = true;
        continue;
      }
      continue;
    }

    if (loc.kind === "ready_to_deliver") {
      if (item.status === "completed" && item.hasWrongFolderStatus) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: WRONG_FOLDER_CLEAR_FIELDS,
        });
        changed = true;
      }
      if (item.status !== "completed" || item.completedFileName !== loc.fileName) {
        const qcStartAt = item.qcInProgressAt ?? item.inQcAt;
        const qcDurationSeconds = computeQcDurationSeconds(
          qcStartAt,
          item.completedAt ?? occurredAt,
          timePauses
        );
        await updateWorkflowItemWithFacts(
          item,
          buildCompletedPatch({
            fileName: loc.fileName,
            occurredAt,
            completedAt: item.completedAt,
            ...(qcDurationSeconds != null ? { qcDurationSeconds } : {}),
          }),
          { nextStatus: "completed" }
        );
        changed = true;
      }
      const flagChanged = await clearWorkflowItemFlag(orderId, item.id, "qc_revert");
      changed = changed || flagChanged;
    }
  }

  if (order?.finalDonePath) {
    if (await reconcileFinalDoneFromDisk(orderId, { recalculate: false })) {
      changed = true;
    }
  }

  // Registration is the inventory boundary. Unknown source files discovered
  // later are ignored instead of being added into live workflow counts.

  if (changed) {
    await recalculateOrderStatus(orderId);
  }

  return changed;
}

const RECONCILE_CONCURRENCY = 3;

async function reconcileOrderRowsFromDisk(
  orders: Array<{ id: string; folderPath: string }>
): Promise<number> {
  if (orders.length === 0) return 0;

  let synced = 0;
  for (let i = 0; i < orders.length; i += RECONCILE_CONCURRENCY) {
    const batch = orders.slice(i, i + RECONCILE_CONCURRENCY);
    const results = await Promise.all(
      batch.map((order) => reconcileOrderFromDisk(order.id, order.folderPath))
    );
    synced += results.filter(Boolean).length;
  }
  return synced;
}

export async function reconcileOrdersFromDisk(orderIds: string[]): Promise<number> {
  const uniqueOrderIds = [...new Set(orderIds.filter(Boolean))];
  if (uniqueOrderIds.length === 0) return 0;

  const orders = await prisma.order.findMany({
    where: { id: { in: uniqueOrderIds } },
    select: { id: true, folderPath: true },
  });

  return reconcileOrderRowsFromDisk(orders);
}

export async function reconcileAllOrdersFromDisk(): Promise<number> {
  const orders = await prisma.order.findMany({ select: { id: true, folderPath: true } });
  return reconcileOrderRowsFromDisk(orders);
}
