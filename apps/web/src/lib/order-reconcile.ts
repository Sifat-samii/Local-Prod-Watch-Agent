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
  isDesignerRootFilePath,
} from "./folder-utils";
import { prisma } from "./db";
import { pickAuthoritativeFileLocation, type FileLocKind } from "./file-location";
import {
  recalculateOrderStatus,
  resetWorkflowItemToNotStarted,
  shouldRevertAtOrderRoot,
} from "./workflow-reset";
import { recordFileRevert } from "./revert-log";
import { NEED_QC_FOLDER_NAME } from "./designer-folders";
import { processFolderCreated, processFolderDeleted } from "./state-engine";
import { findTargetTime, resolveOrderFileImageCategory } from "./client-target-times";
import { clearWorkflowItemFlag, markLatestRevertReclaimed } from "./workflow-audit";
import {
  formatWrongFolderDetails,
  shouldSkipWrongFolderMark,
  WRONG_FOLDER_CLEAR_FIELDS,
} from "./wrong-folder-recovery";
import {
  applyCorrectionPickupTransition,
  applyNeedQcSubmitTransition,
  buildCompletedPatch,
  buildInProgressPatch,
  buildNeedCorrectionPatch,
  buildNeedQcTouchPatch,
  buildQcInProgressPatch,
  buildQcRevertPatch,
  canSubmitItemToNeedQc,
  latestImageFileData,
} from "./workflow-transitions";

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

  return { relativePath, fileName, baseName, kind: "unknown", rootFolder: root };
}

/** Scan order root files and pipeline folders only — skip unrelated directories. */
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

function groupByBaseName(files: LocatedFile[]): Map<string, LocatedFile[]> {
  const map = new Map<string, LocatedFile[]>();
  for (const file of files) {
    const key = file.baseName.toLowerCase();
    const list = map.get(key) ?? [];
    list.push(file);
    map.set(key, list);
  }
  return map;
}

function pickLocation(locs: LocatedFile[]): LocatedFile | null {
  return pickAuthoritativeFileLocation(locs);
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
  if (existing) return;
  await prisma.fileFlag.create({
    data: { orderId, flagType, details, workflowItemId, fileName },
  });
}

async function markWrongFolderStatus(
  item: { id: string; status: string },
  fileName: string,
  attemptedFolder: string
) {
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
  const byBase = groupByBaseName(located);
  const items = await prisma.workflowItem.findMany({ where: { orderId } });
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { clientName: true, imageCategory: true, finalDonePath: true },
  });

  let changed = false;

  const legacyCorrection = items.filter((i) => i.status === "correction_in_progress");
  for (const legacyItem of legacyCorrection) {
    await prisma.workflowItem.update({
      where: { id: legacyItem.id },
      data: { status: "in_progress" },
    });
    legacyItem.status = "in_progress";
    changed = true;
  }

  for (const item of items) {
    const locs = byBase.get(item.baseName.toLowerCase()) ?? [];
    const loc = pickLocation(locs);

    if (!loc) {
      continue;
    }

    if (loc.kind === "root") {
      const imageCategory = resolveOrderFileImageCategory(loc.relativePath, order?.imageCategory);
      const targetTime = order?.clientName
        ? await findTargetTime(prisma, order.clientName, imageCategory)
        : null;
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
          targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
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
          targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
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
            targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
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
        if (!isDesignerRootFilePath(orderPath, fullPath)) {
          continue;
        }
        // #region agent log
        fetch('http://127.0.0.1:7699/ingest/a4265211-bb62-40b4-9f0c-a64ddd1ddffa',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'9f399e'},body:JSON.stringify({sessionId:'9f399e',location:'order-reconcile.ts:need_correction:designer',message:'reconcile correction pickup',data:{itemId:item.id,baseName:item.baseName,designerLabel,locKind:loc.kind,fileName:loc.fileName},timestamp:Date.now(),hypothesisId:'H5'})}).catch(()=>{});
        // #endregion
        const applied = await applyCorrectionPickupTransition(item, {
          fileName: loc.fileName,
          designerLabel,
          occurredAt,
          clearNeedCorrectionInstances: true,
        });
        if (applied) changed = true;
        continue;
      }

      if (
        (item.status === "not_started" || item.status === "claimed") &&
        isDesignerRootFilePath(orderPath, fullPath)
      ) {
        const nextInProgressAt = item.inProgressAt ?? occurredAt;
        const needsUpdate =
          !item.designerName ||
          !designerKeysMatch(item.designerName, designerLabel) ||
          item.status === "claimed";

        if (needsUpdate) {
          await prisma.workflowItem.update({
            where: { id: item.id },
            data: buildInProgressPatch({
              fileName: loc.fileName,
              designerLabel,
              occurredAt,
              inProgressAt: nextInProgressAt,
            }),
          });
          changed = true;
        }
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
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: buildQcRevertPatch(loc.fileName),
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
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: buildQcInProgressPatch({
            fileName: loc.fileName,
            qcName,
            occurredAt,
            inQcAt: item.inQcAt,
            qcInProgressAt: item.qcInProgressAt,
          }),
        });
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
      if (item.status === "qc_in_progress") {
        const previousCorrections = await prisma.correctionLog.count({
          where: { workflowItemId: item.id },
        });
        const correctionNumber = previousCorrections + 1;
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: buildNeedCorrectionPatch(),
        });
        await prisma.correctionLog.create({
          data: {
            orderId,
            workflowItemId: item.id,
            fileName: loc.fileName,
            baseName: item.baseName,
            correctionNumber,
            designerName: item.designerName,
            qcName: item.qcName,
            filePath: path.join(orderPath, loc.relativePath),
            occurredAt,
          },
        });
        const existingFlag = await prisma.fileFlag.findFirst({
          where: { orderId, workflowItemId: item.id, flagType: "correction" },
        });
        if (existingFlag) {
          await prisma.fileFlag.update({
            where: { id: existingFlag.id },
            data: { details: `correction x ${correctionNumber}`, fileName: loc.fileName },
          });
        } else {
          await prisma.fileFlag.create({
            data: {
              orderId,
              workflowItemId: item.id,
              flagType: "correction",
              details: `correction x ${correctionNumber}`,
              fileName: loc.fileName,
            },
          });
        }
        changed = true;
      }
      continue;
    }

    if (loc.kind === "ready_to_deliver") {
      if (item.status !== "qc_in_progress" && item.status !== "completed") {
        if (!shouldSkipWrongFolderMark(item, "ready_to_deliver")) {
          await markWrongFolderStatus(item, loc.fileName, "_QC_Done");
          changed = true;
        }
        continue;
      }
      if (item.status === "completed" && item.hasWrongFolderStatus) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: WRONG_FOLDER_CLEAR_FIELDS,
        });
        changed = true;
      }
      if (item.status !== "completed" || item.completedFileName !== loc.fileName) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: buildCompletedPatch({
            fileName: loc.fileName,
            occurredAt,
            completedAt: item.completedAt,
          }),
        });
        changed = true;
      }
    }
  }

  if (order?.finalDonePath) {
    const finalFiles = await scanFinalDoneFiles(order.finalDonePath);
    const finalByBase = new Map(finalFiles.map((file) => [file.baseName.toLowerCase(), file]));
    const currentItems = await prisma.workflowItem.findMany({ where: { orderId } });
    for (const item of currentItems) {
      const finalFile = finalByBase.get(item.baseName.toLowerCase());
      if (!finalFile) continue;

      if (item.status !== "completed" && item.status !== "final_qc") {
        await markWrongFolderStatus(item, finalFile.fileName, "_Final Done");
        changed = true;
        continue;
      }

      const needsFinalQcUpdate =
        !item.hasFinalQc ||
        item.status === "final_qc" ||
        item.finalQcFileName !== finalFile.fileName;
      if (needsFinalQcUpdate) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            status: "completed",
            ...latestImageFileData(finalFile.fileName),
            completedFileName: item.completedFileName ?? finalFile.fileName,
            completedAt: item.completedAt ?? occurredAt,
            hasFinalQc: true,
            finalQcAt: item.finalQcAt ?? occurredAt,
            finalQcFileName: finalFile.fileName,
            hasWrongFolderStatus: false,
            wrongFolderDetails: null,
            wrongFolderAt: null,
          },
        });
        changed = true;
      }
    }
  }

  const knownBases = new Set(items.map((i) => i.baseName.toLowerCase()));
  for (const file of located) {
    if (file.kind !== "root") continue;
    const key = file.baseName.toLowerCase();
    if (knownBases.has(key)) continue;
    const imageCategory = resolveOrderFileImageCategory(file.relativePath, order?.imageCategory);
    const targetTime = order?.clientName
      ? await findTargetTime(prisma, order.clientName, imageCategory)
      : null;

    await prisma.workflowItem.create({
      data: {
        orderId,
        baseName: file.baseName,
        rawFileName: file.fileName,
        rawRelativePath: file.relativePath,
        extension: getExtension(file.fileName),
        imageCategory,
        targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
        status: "not_started",
      },
    });
    const added = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId, baseName: file.baseName } },
    });
    if (added) {
      await createPersistentFlag(
        orderId,
        "newly_added",
        `File "${file.fileName}" was added to the order root after registration`,
        added.id,
        file.fileName
      );
      if (order?.clientName && !targetTime) {
        await createPersistentFlag(
          orderId,
          "missing_target_time",
          imageCategory
            ? `No target editing time found for client "${order.clientName}" and category "${imageCategory}"`
            : `No category folder found for "${file.fileName}", so no target editing time could be matched for client "${order.clientName}"`,
          added.id,
          file.fileName
        );
      }
      await prisma.order.update({
        where: { id: orderId },
        data: { totalImageCount: { increment: 1 } },
      });
    }
    knownBases.add(key);
    changed = true;
  }

  if (changed) {
    await recalculateOrderStatus(orderId);
  }

  return changed;
}

const RECONCILE_CONCURRENCY = 3;

export async function reconcileAllOrdersFromDisk(): Promise<number> {
  const orders = await prisma.order.findMany({ select: { id: true, folderPath: true } });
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
