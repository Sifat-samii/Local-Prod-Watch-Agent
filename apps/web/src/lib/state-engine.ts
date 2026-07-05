import fs from "fs/promises";
import path from "path";
import type { ScanFileEntry } from "@production-tracker/shared-types";
import {
  classifyRootFolder,
  designerKeysMatch,
  getBaseName,
  getExtension,
  getNestedNeedQcDesignerFolderFromPath,
  getNestedQcFolderFromPath,
  getRelativePathFromOrder,
  getRootSubfolder,
  isDirectNeedQcFilePath,
  isImageFile,
  isNeedCorrectionFolder,
  isNeedQcFolder,
  isOrderRootFile,
  isPipelineRootFolder,
  isReadyToDeliverFolder,
  isUnderExcludedFolder,
  isValidAssignmentFormat,
  parseDesignerFolder,
  parseQcFolder,
  qcKeysMatch,
  resolveDesignerLabel,
} from "./folder-utils";
import { prisma } from "./db";
import { findTargetTime, resolveOrderFileImageCategory } from "./client-target-times";
import { getShiftForTimestamp, type ShiftInfo } from "./performance";
import {
  recalculateOrderStatus,
  resetWorkflowItemToNotStarted,
  shouldRevertAtOrderRoot,
} from "./workflow-reset";
import { recordFileRevert } from "./revert-log";
import { clearWorkflowItemFlag, markLatestRevertReclaimed } from "./workflow-audit";

function latestImageFileData(fileName: string) {
  return isImageFile(fileName)
    ? {
        rawFileName: fileName,
        extension: getExtension(fileName),
      }
    : {};
}

function needQcDesignerMismatch(
  expectedDesigner: string | null,
  nestedDesignerFolder: string | null
): boolean {
  return !!(expectedDesigner && nestedDesignerFolder && !designerKeysMatch(expectedDesigner, nestedDesignerFolder));
}

async function getShifts(): Promise<ShiftInfo[]> {
  const shifts = await prisma.shift.findMany();
  return shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startHour: s.startHour,
    endHour: s.endHour,
  }));
}

export async function scanOrderFolder(orderPath: string): Promise<ScanFileEntry[]> {
  const results: ScanFileEntry[] = [];

  async function walk(dir: string) {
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
        await walk(full);
      } else if (entry.isFile() && isImageFile(entry.name)) {
        if (isUnderExcludedFolder(rel)) continue;
        const stat = await fs.stat(full);
        results.push({
          relativePath: rel,
          fileName: entry.name,
          baseName: getBaseName(entry.name),
          extension: getExtension(entry.name),
          size: stat.size,
          createdAt: stat.birthtime.toISOString(),
          modifiedAt: stat.mtime.toISOString(),
        });
      }
    }
  }

  await walk(orderPath);
  return results;
}

export async function registerOrderInventory(orderId: string, orderPath: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { clientName: true, imageCategory: true },
  });
  const files = await scanOrderFolder(orderPath);
  for (const file of files) {
    const imageCategory = resolveOrderFileImageCategory(file.relativePath, order?.imageCategory);
    const targetTime = order?.clientName
      ? await findTargetTime(prisma, order.clientName, imageCategory)
      : null;

    const item = await prisma.workflowItem.create({
      data: {
        orderId,
        baseName: file.baseName,
        rawFileName: file.fileName,
        rawRelativePath: file.relativePath,
        extension: file.extension,
        imageCategory,
        targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
        status: "not_started",
      },
    });

    if (order?.clientName && !targetTime) {
      await createPersistentFlag(
        orderId,
        "missing_target_time",
        imageCategory
          ? `No target editing time found for client "${order.clientName}" and category "${imageCategory}"`
          : `No category folder found for "${file.fileName}", so no target editing time could be matched for client "${order.clientName}"`,
        item.id,
        file.fileName
      );
    }
  }
  await prisma.order.update({
    where: { id: orderId },
    data: { totalImageCount: files.length },
  });
  return files;
}

async function logEvent(
  orderId: string,
  shiftId: string,
  eventType: string,
  filePath: string,
  fileName: string,
  workflowItemId?: string,
  fromPath?: string,
  toPath?: string,
  metadata?: object
) {
  await prisma.fileEvent.create({
    data: {
      orderId,
      shiftId,
      workflowItemId,
      eventType,
      filePath,
      fileName,
      fromPath,
      toPath,
      metadata: metadata ? JSON.stringify(metadata) : null,
      occurredAt: new Date(),
    },
  });
}

async function createFlag(
  orderId: string,
  flagType: string,
  details: string,
  workflowItemId?: string,
  fileName?: string
) {
  await prisma.fileFlag.create({
    data: { orderId, flagType, details, workflowItemId, fileName },
  });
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
  await createFlag(orderId, flagType, details, workflowItemId, fileName);
}

async function markWrongFolderStatus(
  orderId: string,
  shiftId: string,
  item: { id: string; status: string } | null,
  filePath: string,
  fileName: string,
  attemptedFolder: string,
  expected: string
) {
  if (!item) return;
  const details = `"${fileName}" is ${item.status} and cannot enter ${attemptedFolder}. Expected: ${expected}.`;
  await prisma.workflowItem.update({
    where: { id: item.id },
    data: {
      hasWrongFolderStatus: true,
      wrongFolderDetails: details,
      wrongFolderAt: new Date(),
    },
  });
  await logEvent(orderId, shiftId, "wrong_folder", filePath, fileName, item.id, undefined, filePath, {
    status: item.status,
    attemptedFolder,
    expected,
  });
}

async function clearWrongFolderStatus(itemId: string) {
  await prisma.workflowItem.update({
    where: { id: itemId },
    data: {
      hasWrongFolderStatus: false,
      wrongFolderDetails: null,
      wrongFolderAt: null,
    },
  });
}

async function markLatestCorrectionReclaimed(
  workflowItemId: string,
  reclaimedByDesigner: string,
  reclaimedAt: Date
) {
  const log = await prisma.correctionLog.findFirst({
    where: { workflowItemId, reclaimedAt: null },
    orderBy: { occurredAt: "desc" },
  });
  if (!log) return;

  await prisma.correctionLog.update({
    where: { id: log.id },
    data: {
      reclaimedByDesigner,
      reclaimedAt,
      correctionDurationSeconds: Math.max(0, Math.floor((reclaimedAt.getTime() - log.occurredAt.getTime()) / 1000)),
    },
  });
}

async function checkAssignment(orderId: string, designerName: string) {
  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const isAssigned = assigned.some((a) => designerKeysMatch(a.designerName, designerName));

  if (isAssigned) return;

  const flags = await prisma.fileFlag.findMany({
    where: { orderId, flagType: "unassigned_worker" },
  });
  if (flags.some((f) => f.fileName && designerKeysMatch(f.fileName, designerName))) return;

  await createFlag(
    orderId,
    "unassigned_worker",
    assigned.length === 0
      ? `Designer ${designerName} is working but no designers were assigned to this order`
      : `Designer ${designerName} is working but was not assigned to this order`,
    undefined,
    designerName
  );
}

async function discoverDesigner(orderId: string, folderName: string) {
  const existing = await prisma.orderDiscoveredDesigner.findMany({ where: { orderId } });
  if (existing.some((e) => designerKeysMatch(e.folderName, folderName))) return;

  await prisma.orderDiscoveredDesigner.create({
    data: { orderId, folderName },
  });
}

async function registerQcFolder(orderId: string, shiftId: string, folderName: string) {
  const parsed = parseQcFolder(folderName);
  if (!parsed) return;

  const existing = await prisma.orderAssignedQc.findMany({ where: { orderId } });
  if (existing.some((q) => qcKeysMatch(q.qcName, parsed.folderName))) return;

  await prisma.orderAssignedQc.create({
    data: { orderId, shiftId, qcName: parsed.folderName },
  });
}

export async function resolveEmployeeFolderRole(
  orderId: string,
  folderName: string,
  fileName?: string
): Promise<"designer" | "qc" | null> {
  const designer = parseDesignerFolder(folderName);
  const qc = parseQcFolder(folderName);
  if (!designer && !qc) return null;

  const [assignedDesigners, assignedQcs] = await Promise.all([
    prisma.orderAssignedDesigner.findMany({ where: { orderId } }),
    prisma.orderAssignedQc.findMany({ where: { orderId } }),
  ]);

  const designerAssigned = !!designer && assignedDesigners.some((a) => designerKeysMatch(a.designerName, folderName));
  const qcAssigned = !!qc && assignedQcs.some((a) => qcKeysMatch(a.qcName, folderName));

  if (qcAssigned && !designerAssigned) return "qc";
  if (designerAssigned && !qcAssigned) return "designer";

  const item = fileName ? await findWorkflowItemForFile(orderId, fileName) : null;
  if (qc && (item?.status === "need_qc" || item?.status === "qc_in_progress")) return "qc";
  if (designer) return "designer";
  if (qc) return "qc";
  return null;
}

async function validateOrderCompletion(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { workflowItems: true },
  });
  if (!order) return;

  const completed = order.workflowItems.filter((w) => w.status === "completed").length;
  const total = order.totalImageCount;

  if (completed === total && total > 0) {
    await prisma.order.update({
      where: { id: orderId },
      data: { status: "qc_done", readyToDeliverAt: new Date() },
    });
  }

  const rtdFolder = await prisma.workflowFolder.findFirst({
    where: { orderId, folderType: "qc_done" },
  });
  if (rtdFolder && completed !== total) {
    const existing = await prisma.fileFlag.findFirst({
      where: { orderId, flagType: "count_mismatch" },
    });
    if (!existing) {
      await createFlag(
        orderId,
        "count_mismatch",
        `_QC_Done has ${completed} completed files but order inventory is ${total}`
      );
    }
  }
}

export async function processFolderCreated(
  orderId: string,
  orderPath: string,
  folderRelativePath: string,
  folderName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;

  const isRootLevel = !folderRelativePath.includes("/") && !folderRelativePath.includes("\\");
  const folderParts = folderRelativePath.split(/[/\\]/).filter(Boolean);
  const isNestedQcFolder =
    folderParts.length === 2 && isNeedQcFolder(folderParts[0]) && !!parseQcFolder(folderParts[1]);
  let type = classifyRootFolder(folderName);
  const employeeRole = isRootLevel
    ? await resolveEmployeeFolderRole(orderId, folderName)
    : isNestedQcFolder
      ? "qc"
      : null;
  if (employeeRole) type = employeeRole;

  if (!isRootLevel && type !== "unknown" && !isNestedQcFolder) {
    return;
  }

  await prisma.workflowFolder.upsert({
    where: { orderId_relativePath: { orderId, relativePath: folderRelativePath } },
    create: {
      orderId,
      folderName,
      folderType: type,
      relativePath: folderRelativePath,
      employeeName:
        type === "designer"
          ? parseDesignerFolder(folderName)?.folderName
          : type === "qc"
            ? parseQcFolder(folderName)?.folderName
            : null,
      createdAt: occurredAt,
    },
    update: {},
  });

  if (type === "unknown" && isRootLevel) {
    await createFlag(orderId, "unknown_folder", `Unknown folder created: ${folderName}`);
  }

  if (type === "designer") {
    const parsed = parseDesignerFolder(folderName);
    if (parsed) {
      await discoverDesigner(orderId, parsed.folderName);
      await checkAssignment(orderId, parsed.folderName);
    }
  }

  if (type === "qc") {
    await registerQcFolder(orderId, shiftId, folderName);
  }

  await logEvent(orderId, shiftId, "folder_created", folderRelativePath, folderName, undefined, undefined, undefined, {
    folderType: type,
  });
}

export async function processFolderDeleted(
  orderId: string,
  orderPath: string,
  folderRelativePath: string,
  folderName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;

  const isRootLevel = !folderRelativePath.includes("/") && !folderRelativePath.includes("\\");
  const folderParts = folderRelativePath.split(/[/\\]/).filter(Boolean);
  const isNestedQcFolder =
    folderParts.length === 2 && isNeedQcFolder(folderParts[0]) && !!parseQcFolder(folderParts[1]);
  let type = classifyRootFolder(folderName);
  const employeeRole = isRootLevel
    ? await resolveEmployeeFolderRole(orderId, folderName)
    : isNestedQcFolder
      ? "qc"
      : null;
  if (employeeRole) type = employeeRole;

  await prisma.workflowFolder.deleteMany({
    where: { orderId, relativePath: folderRelativePath },
  });

  if (type === "designer" && isRootLevel) {
    const parsed = parseDesignerFolder(folderName);
    if (parsed) {
      const discovered = await prisma.orderDiscoveredDesigner.findMany({ where: { orderId } });
      const ids = discovered
        .filter((d) => designerKeysMatch(d.folderName, parsed.folderName))
        .map((d) => d.id);
      if (ids.length > 0) {
        await prisma.orderDiscoveredDesigner.deleteMany({ where: { id: { in: ids } } });
      }
    }
  }

  if (type === "qc" && (isRootLevel || isNestedQcFolder)) {
    const parsed = parseQcFolder(folderName);
    if (parsed) {
      const assignments = await prisma.orderAssignedQc.findMany({ where: { orderId } });
      const ids = assignments
        .filter((q) => qcKeysMatch(q.qcName, parsed.folderName))
        .map((q) => q.id);
      if (ids.length > 0) {
        await prisma.orderAssignedQc.deleteMany({ where: { id: { in: ids } } });
      }
    }
  }

  await logEvent(orderId, shiftId, "folder_deleted", folderRelativePath, folderName, undefined, undefined, undefined, {
    folderType: type,
  });
}

async function findImageByBaseNameInDir(dir: string, baseName: string): Promise<boolean> {
  return !!(await findImagePathByBaseNameInDir(dir, baseName));
}

async function findImagePathByBaseNameInDir(dir: string, baseName: string): Promise<string | null> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const baseLower = baseName.toLowerCase();
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await findImagePathByBaseNameInDir(full, baseName);
      if (nested) return nested;
    } else if (entry.isFile() && isImageFile(entry.name) && getBaseName(entry.name).toLowerCase() === baseLower) {
      return full;
    }
  }
  return null;
}

/** True when the same basename also exists in a pipeline folder (designer/QC/etc.). */
async function hasPipelineCopyForBaseName(orderPath: string, baseName: string): Promise<boolean> {
  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return false;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !isPipelineRootFolder(entry.name)) continue;
    if (await findImageByBaseNameInDir(path.join(orderPath, entry.name), baseName)) {
      return true;
    }
  }
  return false;
}

async function syncClaimFromDesignerFolder(
  orderId: string,
  orderPath: string,
  baseName: string,
  occurredAt: Date
) {
  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if ((await resolveEmployeeFolderRole(orderId, entry.name)) !== "designer") continue;
    const filePath = await findImagePathByBaseNameInDir(path.join(orderPath, entry.name), baseName);
    if (!filePath) continue;
    await processFileInDesignerFolder(
      orderId,
      orderPath,
      filePath,
      path.basename(filePath),
      entry.name,
      occurredAt
    );
    return;
  }
}

/** Any image in the order root is inventory-only — always not_started. */
export async function processFileAtOrderRoot(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date,
  options?: { ignorePipelineCopies?: boolean; fromPath?: string }
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const baseName = getBaseName(fileName);
  const extension = getExtension(fileName);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { clientName: true, imageCategory: true },
  });
  const imageCategory = resolveOrderFileImageCategory(rel, order?.imageCategory);
  const targetTime = order?.clientName
    ? await findTargetTime(prisma, order.clientName, imageCategory)
    : null;

  const existing = await findWorkflowItemForFile(orderId, fileName);

  if (existing) {
    if (shouldRevertAtOrderRoot(existing, fileName)) {
      await recordFileRevert({
        orderId,
        workflowItemId: existing.id,
        fileName,
        baseName: existing.baseName,
        revertedByDesigner: existing.designerName,
        previousStatus: existing.status,
        filePath,
        fromPath: options?.fromPath,
        occurredAt,
      });
      await resetWorkflowItemToNotStarted(orderId, existing.id, {
        rawFileName: fileName,
        rawRelativePath: rel,
        extension,
        imageCategory,
        targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
        reverted: true,
      });
      return;
    }

    if (existing.status === "in_progress") {
      return;
    }

    if (existing.status !== "not_started") {
      await resetWorkflowItemToNotStarted(orderId, existing.id, {
        rawFileName: fileName,
        rawRelativePath: rel,
        extension,
        imageCategory,
        targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
      });
      await logEvent(orderId, shiftId, "returned_to_root", filePath, fileName, existing.id, undefined, filePath, {
        resetTo: "not_started",
        previousStatus: existing.status,
      });
      return;
    }

    if (existing.hasWrongFolderStatus) {
      await clearWrongFolderStatus(existing.id);
    }

    if (!options?.ignorePipelineCopies && (await hasPipelineCopyForBaseName(orderPath, baseName))) {
      await syncClaimFromDesignerFolder(orderId, orderPath, baseName, occurredAt);
      return;
    }

    return;
  }

  await prisma.workflowItem.create({
    data: {
      orderId,
      baseName,
      rawFileName: fileName,
      rawRelativePath: rel,
      extension,
      imageCategory,
      targetEditMinutes: targetTime?.targetMinutesPerImage ?? null,
      status: "not_started",
    },
  });

  const added = await prisma.workflowItem.findUnique({
    where: { orderId_baseName: { orderId, baseName } },
  });
  if (added) {
    await createPersistentFlag(
      orderId,
      "newly_added",
      `File "${fileName}" was added to the order root after registration`,
      added.id,
      fileName
    );
    if (order?.clientName && !targetTime) {
      await createPersistentFlag(
        orderId,
        "missing_target_time",
        imageCategory
          ? `No target editing time found for client "${order.clientName}" and category "${imageCategory}"`
          : `No category folder found for "${fileName}", so no target editing time could be matched for client "${order.clientName}"`,
        added.id,
        fileName
      );
    }
    await prisma.order.update({
      where: { id: orderId },
      data: { totalImageCount: { increment: 1 } },
    });
  }

  await logEvent(orderId, shiftId, "file_added_to_root", filePath, fileName, undefined, undefined, undefined, {
    baseName,
    newlyAdded: true,
  });
}

export async function processFileDeleted(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const rootSub = getRootSubfolder(orderPath, filePath);
  const item = await findWorkflowItemForFile(orderId, fileName);
  if (!item) return;
  const nestedQcFolder = getNestedQcFolderFromPath(orderPath, filePath);
  const rootRole = rootSub ? await resolveEmployeeFolderRole(orderId, rootSub, fileName) : null;

  if (isOrderRootFile(orderPath, filePath)) {
    await logEvent(orderId, shiftId, "file_deleted", filePath, fileName, item.id);
    return;
  }

  if (isDirectNeedQcFilePath(orderPath, filePath) && item.status === "need_qc") {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "need_qc" },
    });
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        status: "in_progress",
        needQcAt: null,
        needQcFileName: null,
        editDurationSeconds: null,
        durationInferred: false,
      },
    });
    await logEvent(orderId, shiftId, "reverted_from_need_qc", filePath, fileName, item.id, filePath);
    return;
  }

  if (rootSub && isNeedCorrectionFolder(rootSub) && item.status === "need_correction") {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "need_correction" },
    });
    await logEvent(orderId, shiftId, "removed_from_need_correction", filePath, fileName, item.id, filePath);
    return;
  }

  if ((nestedQcFolder || (rootSub && rootRole === "qc")) && item.status === "qc_in_progress") {
    await recordFileRevert({
      orderId,
      workflowItemId: item.id,
      fileName,
      baseName: item.baseName,
      revertedByDesigner: item.qcName,
      previousStatus: item.status,
      revertType: "qc",
      filePath,
      fromPath: filePath,
      occurredAt,
    });
    await createPersistentFlag(
      orderId,
      "qc_revert",
      `QC reverted "${fileName}" back to Need QC`,
      item.id,
      fileName
    );
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "qc" },
    });
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        status: "need_qc",
        qcName: null,
        inQcAt: null,
        qcInProgressAt: null,
        qcDurationSeconds: null,
      },
    });
    await logEvent(orderId, shiftId, "reverted_from_qc", filePath, fileName, item.id, filePath);
    return;
  }

  if (rootSub && isReadyToDeliverFolder(rootSub) && item.status === "completed") {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "qc_done" },
    });
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        status: "qc_in_progress",
        completedAt: null,
        completedFileName: null,
        qcDurationSeconds: null,
      },
    });
    await recalculateOrderStatus(orderId);
    await logEvent(orderId, shiftId, "reverted_from_qc_done", filePath, fileName, item.id, filePath);
  }
}

function movedFromPipelineFolder(orderPath: string, fromPath: string): boolean {
  const fromSub = getRootSubfolder(orderPath, fromPath);
  return !!(fromSub && isPipelineRootFolder(fromSub));
}

export async function processFileMoved(
  orderId: string,
  orderPath: string,
  fromPath: string,
  toPath: string,
  fileName: string,
  occurredAt: Date
) {
  if (isOrderRootFile(orderPath, toPath)) {
    await processFileAtOrderRoot(orderId, orderPath, toPath, fileName, occurredAt, {
      ignorePipelineCopies: movedFromPipelineFolder(orderPath, fromPath),
      fromPath,
    });
    return;
  }

  const toSub = getRootSubfolder(orderPath, toPath);
  if (!toSub) return;

  const nestedToQcFolder = getNestedQcFolderFromPath(orderPath, toPath);
  if (nestedToQcFolder) {
    await processQcFolderPaste(orderId, orderPath, toPath, fileName, nestedToQcFolder, occurredAt);
    return;
  }

  if (isNeedQcFolder(toSub)) {
    const fromSub = getRootSubfolder(orderPath, fromPath);
    const fromNestedQcFolder = getNestedQcFolderFromPath(orderPath, fromPath);
    const existing = await findWorkflowItemForFile(orderId, fileName);
    const fromRole = fromSub ? await resolveEmployeeFolderRole(orderId, fromSub, fileName) : null;
    if ((fromNestedQcFolder || (fromSub && fromRole === "qc")) && existing?.status === "qc_in_progress") {
      const nestedDesignerFolder = getNestedNeedQcDesignerFolderFromPath(orderPath, toPath);
      const wrongDesigner = needQcDesignerMismatch(existing.designerName, nestedDesignerFolder);
      const shifts = await getShifts();
      const shift = getShiftForTimestamp(occurredAt, shifts);
      const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
      await recordFileRevert({
        orderId,
        workflowItemId: existing.id,
        fileName,
        baseName: existing.baseName,
        revertedByDesigner: existing.qcName,
        previousStatus: existing.status,
        revertType: "qc",
        filePath: toPath,
        fromPath,
        occurredAt,
      });
      await createPersistentFlag(
        orderId,
        "qc_revert",
        `QC reverted "${fileName}" back to Need QC`,
        existing.id,
        fileName
      );
      await prisma.fileInstance.deleteMany({
        where: { workflowItemId: existing.id, folderType: "qc" },
      });
      await prisma.workflowItem.update({
        where: { id: existing.id },
        data: {
          status: "need_qc",
          ...latestImageFileData(fileName),
          needQcFileName: fileName,
          qcName: null,
          inQcAt: null,
          qcInProgressAt: null,
          qcDurationSeconds: null,
          hasWrongFolderStatus: wrongDesigner,
          wrongFolderDetails: wrongDesigner
            ? `"${fileName}" belongs to ${existing.designerName} and cannot enter ${nestedDesignerFolder}. Expected: ${existing.designerName}.`
            : null,
          wrongFolderAt: wrongDesigner ? new Date() : null,
        },
      });
      await prisma.fileInstance.create({
        data: {
          workflowItemId: existing.id,
          fileName,
          relativePath: getRelativePathFromOrder(orderPath, toPath),
          folderType: "need_qc",
          statusAtDetect: "need_qc",
          designerName: existing.designerName,
          detectedAt: occurredAt,
        },
      });
      await logEvent(orderId, shiftId, "reverted_from_qc", toPath, fileName, existing.id, fromPath, toPath);
      return;
    }
    await processNeedQcPaste(orderId, orderPath, toPath, fileName, occurredAt);
    return;
  }

  if (isNeedCorrectionFolder(toSub)) {
    await processNeedCorrectionPaste(orderId, orderPath, toPath, fileName, occurredAt);
    return;
  }

  if (isReadyToDeliverFolder(toSub)) {
    await processReadyToDeliverPaste(orderId, orderPath, toPath, fileName, occurredAt);
    return;
  }

  const employeeRole = await resolveEmployeeFolderRole(orderId, toSub, fileName);
  if (employeeRole === "designer") {
    await processFileInDesignerFolder(orderId, orderPath, toPath, fileName, toSub, occurredAt);
    return;
  }

  if (employeeRole === "qc") {
    await processQcFolderPaste(orderId, orderPath, toPath, fileName, toSub, occurredAt);
  }
}

async function findWorkflowItemForFile(orderId: string, fileName: string) {
  const baseName = getBaseName(fileName);
  const exact = await prisma.workflowItem.findUnique({
    where: { orderId_baseName: { orderId, baseName } },
  });
  if (exact) return exact;

  const items = await prisma.workflowItem.findMany({ where: { orderId } });
  const baseLower = baseName.toLowerCase();
  return (
    items.find((i) => i.baseName.toLowerCase() === baseLower) ??
    items.find((i) => i.rawFileName.toLowerCase() === fileName.toLowerCase()) ??
    null
  );
}

export async function processFileInDesignerFolder(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  designerFolderName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const parsed = parseDesignerFolder(designerFolderName);
  if (!parsed) return;

  const rel = getRelativePathFromOrder(orderPath, filePath);

  const item = await findWorkflowItemForFile(orderId, fileName);

  if (!item) {
    await createFlag(
      orderId,
      "error_file_name",
      `File "${fileName}" in ${parsed.folderName} does not match any inventory basename in this order`,
      undefined,
      fileName
    );
    return;
  }

  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const designerLabel = resolveDesignerLabel(
    parsed.folderName,
    assigned.map((a) => a.designerName)
  );

  if (item.status !== "not_started" && item.status !== "need_correction") {
    if (
      item.designerName &&
      designerKeysMatch(item.designerName, parsed.folderName) &&
      item.status === "in_progress"
    ) {
      if (item.hasWrongFolderStatus) {
        await clearWrongFolderStatus(item.id);
      }
      return;
    }
    await markWrongFolderStatus(
      orderId,
      shiftId,
      item,
      filePath,
      fileName,
      parsed.folderName,
      item.status === "in_progress" ? "_Need_QC" : "the next valid workflow folder"
    );
    return;
  }

  await discoverDesigner(orderId, designerLabel);
  await checkAssignment(orderId, designerLabel);
  const wasCorrection = item.status === "need_correction";

  await prisma.workflowItem.update({
    where: { id: item.id },
    data: {
      status: "in_progress",
      ...latestImageFileData(fileName),
      designerName: designerLabel,
      claimedAt: occurredAt,
      inProgressAt: occurredAt,
      localWorkPath: null,
      openedByProcess: null,
      workstationName: null,
      windowsUsername: null,
      isReverted: false,
      qcName: wasCorrection ? null : item.qcName,
      needQcAt: wasCorrection ? null : item.needQcAt,
      needQcFileName: wasCorrection ? null : item.needQcFileName,
      inQcAt: wasCorrection ? null : item.inQcAt,
      qcInProgressAt: wasCorrection ? null : item.qcInProgressAt,
      completedAt: null,
      completedFileName: null,
      qcDurationSeconds: null,
      hasWrongFolderStatus: false,
      wrongFolderDetails: null,
      wrongFolderAt: null,
    },
  });

  await markLatestRevertReclaimed(item.id, "designer", designerLabel, occurredAt);
  if (wasCorrection) {
    await markLatestCorrectionReclaimed(item.id, designerLabel, occurredAt);
  }

  const existingInstance = await prisma.fileInstance.findFirst({
    where: { workflowItemId: item.id, folderType: "designer", relativePath: rel },
  });
  if (!existingInstance) {
    await prisma.fileInstance.create({
      data: {
        workflowItemId: item.id,
        fileName,
        relativePath: rel,
        folderType: "designer",
        statusAtDetect: "in_progress",
        designerName: designerLabel,
        detectedAt: occurredAt,
      },
    });
  }

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (order?.status === "not_started") {
    await prisma.order.update({ where: { id: orderId }, data: { status: "in_progress" } });
  }

  await logEvent(orderId, shiftId, "in_progress", filePath, fileName, item.id);
}

export async function processFileRemovedFromDesigner(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  designerFolderName: string,
  occurredAt: Date
) {
  const parsed = parseDesignerFolder(designerFolderName);
  if (!parsed) return;

  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const designerLabel = resolveDesignerLabel(
    parsed.folderName,
    assigned.map((a) => a.designerName)
  );

  let item = await findWorkflowItemForFile(orderId, fileName);
  if (!item) return;

  if (item.status === "not_started") {
    await discoverDesigner(orderId, designerLabel);
    await checkAssignment(orderId, designerLabel);
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        status: "in_progress",
        ...latestImageFileData(fileName),
        designerName: designerLabel,
        claimedAt: occurredAt,
        inProgressAt: occurredAt,
        localWorkPath: null,
        openedByProcess: null,
        workstationName: null,
        windowsUsername: null,
        isReverted: false,
        hasWrongFolderStatus: false,
        wrongFolderDetails: null,
        wrongFolderAt: null,
      },
    });
    item = await findWorkflowItemForFile(orderId, fileName);
  }

  if (!item || item.status !== "in_progress") return;
  if (!item.designerName || !designerKeysMatch(item.designerName, designerLabel)) return;
  // Removing from a designer folder does not by itself move the file backward.
}

export async function processNeedQcPaste(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const pasteBase = getBaseName(fileName);
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const nestedDesignerFolder = getNestedNeedQcDesignerFolderFromPath(orderPath, filePath);
  const existing = await findWorkflowItemForFile(orderId, fileName);

  if (existing?.status === "qc_in_progress") {
    await recordFileRevert({
      orderId,
      workflowItemId: existing.id,
      fileName,
      baseName: existing.baseName,
      revertedByDesigner: existing.qcName,
      previousStatus: existing.status,
      revertType: "qc",
      filePath,
      fromPath: filePath,
      occurredAt,
    });
    await createPersistentFlag(
      orderId,
      "qc_revert",
      `QC reverted "${fileName}" back to Need QC`,
      existing.id,
      fileName
    );
    const wrongDesigner = needQcDesignerMismatch(existing.designerName, nestedDesignerFolder);
    await prisma.workflowItem.update({
      where: { id: existing.id },
      data: {
        status: "need_qc",
        ...latestImageFileData(fileName),
        needQcFileName: fileName,
        qcName: null,
        inQcAt: null,
        qcInProgressAt: null,
        qcDurationSeconds: null,
        hasWrongFolderStatus: wrongDesigner,
        wrongFolderDetails: wrongDesigner
          ? `"${fileName}" belongs to ${existing.designerName} and cannot enter ${nestedDesignerFolder}. Expected: ${existing.designerName}.`
          : null,
        wrongFolderAt: wrongDesigner ? new Date() : null,
      },
    });
    await prisma.fileInstance.create({
      data: {
        workflowItemId: existing.id,
        fileName,
        relativePath: rel,
        folderType: "need_qc",
        statusAtDetect: "need_qc",
        designerName: existing.designerName,
        detectedAt: occurredAt,
      },
    });
    await logEvent(orderId, shiftId, "reverted_from_qc", filePath, fileName, existing.id, undefined, filePath);
    return;
  }

  if (existing?.status === "need_qc") {
    const wrongDesigner = needQcDesignerMismatch(existing.designerName, nestedDesignerFolder);
    await prisma.workflowItem.update({
      where: { id: existing.id },
      data: {
        ...latestImageFileData(fileName),
        needQcFileName: fileName,
        hasWrongFolderStatus: wrongDesigner,
        wrongFolderDetails: wrongDesigner
          ? `"${fileName}" belongs to ${existing.designerName} and cannot enter ${nestedDesignerFolder}. Expected: ${existing.designerName}.`
          : null,
        wrongFolderAt: wrongDesigner ? new Date() : null,
      },
    });
    await prisma.fileInstance.create({
      data: {
        workflowItemId: existing.id,
        fileName,
        relativePath: rel,
        folderType: "need_qc",
        statusAtDetect: "need_qc",
        designerName: existing.designerName,
        detectedAt: occurredAt,
      },
    });
    return;
  }

  const inProgressItems = await prisma.workflowItem.findMany({
    where: {
      orderId,
      status: "in_progress",
      designerName: { not: null },
    },
  });

  const match = inProgressItems.find(
    (i) => i.baseName.toLowerCase() === pasteBase.toLowerCase()
  );

  if (!match || !match.designerName) {
    if (existing) {
      await markWrongFolderStatus(
        orderId,
        shiftId,
        existing,
        filePath,
        fileName,
        "_Need_QC",
        "designer folder first, then _Need_QC only from In Progress"
      );
      return;
    }
    await createFlag(
      orderId,
      "error_file_name",
      `Need QC file "${fileName}" has no matching raw file basename`,
      undefined,
      fileName
    );
    return;
  }

  const inProgressAt = match.inProgressAt ?? match.claimedAt;
  let editDurationSeconds: number | null = null;
  let durationInferred = false;
  if (inProgressAt) {
    editDurationSeconds = Math.max(0, Math.floor((occurredAt.getTime() - inProgressAt.getTime()) / 1000));
  } else {
    durationInferred = true;
  }

  const wrongDesigner = needQcDesignerMismatch(match.designerName, nestedDesignerFolder);
  await prisma.workflowItem.update({
    where: { id: match.id },
    data: {
      status: "need_qc",
      ...latestImageFileData(fileName),
      needQcAt: occurredAt,
      needQcFileName: fileName,
      editDurationSeconds,
      durationInferred,
      hasWrongFolderStatus: wrongDesigner,
      wrongFolderDetails: wrongDesigner
        ? `"${fileName}" belongs to ${match.designerName} and cannot enter ${nestedDesignerFolder}. Expected: ${match.designerName}.`
        : null,
      wrongFolderAt: wrongDesigner ? new Date() : null,
    },
  });

  await prisma.fileInstance.create({
    data: {
      workflowItemId: match.id,
      fileName,
      relativePath: rel,
      folderType: "need_qc",
      statusAtDetect: "need_qc",
      designerName: match.designerName,
      detectedAt: occurredAt,
    },
  });

  await logEvent(orderId, shiftId, "need_qc", filePath, fileName, match.id);
}

export async function processQcFolderPaste(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  qcFolderName: string,
  occurredAt: Date
) {
  const parsed = parseQcFolder(qcFolderName);
  if (!parsed) return;

  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const baseName = getBaseName(fileName);
  const rel = getRelativePathFromOrder(orderPath, filePath);

  let item = await prisma.workflowItem.findFirst({
    where: {
      orderId,
      baseName,
      status: "need_qc",
    },
  });

  if (!item) {
    const any = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId, baseName } },
    });
    if (any && any.status === "error_file_name") return;
    if (any && any.status === "qc_in_progress") {
      if (any.hasWrongFolderStatus) {
        await clearWrongFolderStatus(any.id);
      }
      await prisma.workflowItem.update({
        where: { id: any.id },
        data: {
          ...latestImageFileData(fileName),
          needQcFileName: fileName,
        },
      });
      await markLatestRevertReclaimed(any.id, "qc", parsed.folderName, occurredAt);
      await clearWorkflowItemFlag(orderId, any.id, "qc_revert");
      return;
    }
    if (any && any.status === "in_progress") {
      const latestNeedQcEvent = await prisma.fileEvent.findFirst({
        where: { orderId, workflowItemId: any.id, eventType: "need_qc" },
        orderBy: { occurredAt: "desc" },
      });
      if (
        latestNeedQcEvent &&
        getBaseName(latestNeedQcEvent.fileName).toLowerCase() === baseName.toLowerCase() &&
        getExtension(latestNeedQcEvent.fileName) === getExtension(fileName)
      ) {
        item = any;
      }
    }
    if (any) {
      if (!item) {
        await markWrongFolderStatus(
          orderId,
          shiftId,
          any,
          filePath,
          fileName,
          parsed.folderName,
          "_Need_QC first, then QC folder only from Need QC"
        );
        return;
      }
    }
    if (!item) {
      await createFlag(orderId, "critical_error", `QC folder received unknown file: ${fileName}`, undefined, fileName);
      return;
    }
  }

  await prisma.workflowItem.update({
    where: { id: item.id },
    data: {
      status: "qc_in_progress",
      ...latestImageFileData(fileName),
      needQcFileName: fileName,
      qcName: parsed.folderName,
      inQcAt: occurredAt,
      qcInProgressAt: occurredAt,
      hasWrongFolderStatus: false,
      wrongFolderDetails: null,
      wrongFolderAt: null,
    },
  });

  await prisma.fileInstance.create({
    data: {
      workflowItemId: item.id,
      fileName,
      relativePath: rel,
      folderType: "qc",
      statusAtDetect: "qc_in_progress",
      designerName: item.designerName,
      qcName: parsed.folderName,
      detectedAt: occurredAt,
    },
  });

  await logEvent(orderId, shiftId, "qc_in_progress", filePath, fileName, item.id);
  await markLatestRevertReclaimed(item.id, "qc", parsed.folderName, occurredAt);
  await clearWorkflowItemFlag(orderId, item.id, "qc_revert");
}

export async function processNeedCorrectionPaste(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const rel = getRelativePathFromOrder(orderPath, filePath);

  const qcItems = await prisma.workflowItem.findMany({
    where: {
      orderId,
      status: "qc_in_progress",
      qcName: { not: null },
    },
    include: { fileInstances: true },
  });

  let matchItem = qcItems.find((i) => {
    const inst = i.fileInstances.find(
      (fi) => fi.folderType === "qc" && fi.fileName.toLowerCase() === fileName.toLowerCase()
    );
    return !!inst;
  });

  if (!matchItem) {
    matchItem = qcItems.find((i) => {
      const qcFile = i.needQcFileName ?? i.rawFileName;
      return qcFile.toLowerCase() === fileName.toLowerCase() || i.baseName.toLowerCase() === getBaseName(fileName).toLowerCase();
    });
  }

  if (!matchItem || !matchItem.designerName || !matchItem.qcName) {
    const existing = await findWorkflowItemForFile(orderId, fileName);
    if (existing) {
      if (existing.status === "need_correction") {
        if (existing.hasWrongFolderStatus) {
          await clearWrongFolderStatus(existing.id);
        }
        return;
      }
      await markWrongFolderStatus(
        orderId,
        shiftId,
        existing,
        filePath,
        fileName,
        "_Need_Correction",
        "QC folder first, then _Need_Correction only from QC In Progress"
      );
      return;
    }
    await createFlag(
      orderId,
      "critical_error",
      `Need Correction file "${fileName}" could not be matched to a QC In Progress file`,
      undefined,
      fileName
    );
    return;
  }

  const previousCorrections = await prisma.correctionLog.count({
    where: { workflowItemId: matchItem.id },
  });
  const correctionNumber = previousCorrections + 1;

  await prisma.workflowItem.update({
    where: { id: matchItem.id },
    data: {
      status: "need_correction",
      hasWrongFolderStatus: false,
      wrongFolderDetails: null,
      wrongFolderAt: null,
    },
  });

  await prisma.fileInstance.create({
    data: {
      workflowItemId: matchItem.id,
      fileName,
      relativePath: rel,
      folderType: "need_correction",
      statusAtDetect: "need_correction",
      designerName: matchItem.designerName,
      qcName: matchItem.qcName,
      detectedAt: occurredAt,
    },
  });

  await prisma.correctionLog.create({
    data: {
      orderId,
      workflowItemId: matchItem.id,
      fileName,
      baseName: matchItem.baseName,
      correctionNumber,
      designerName: matchItem.designerName,
      qcName: matchItem.qcName,
      filePath,
      occurredAt,
    },
  });

  const existingCorrectionFlag = await prisma.fileFlag.findFirst({
    where: { orderId, workflowItemId: matchItem.id, flagType: "correction" },
    orderBy: { createdAt: "desc" },
  });
  if (existingCorrectionFlag) {
    await prisma.fileFlag.update({
      where: { id: existingCorrectionFlag.id },
      data: { details: `correction x ${correctionNumber}`, fileName },
    });
  } else {
    await createFlag(orderId, "correction", `correction x ${correctionNumber}`, matchItem.id, fileName);
  }

  await logEvent(orderId, shiftId, "need_correction", filePath, fileName, matchItem.id);
}

export async function processReadyToDeliverPaste(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(occurredAt, shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
  const rel = getRelativePathFromOrder(orderPath, filePath);

  const qcItems = await prisma.workflowItem.findMany({
    where: {
      orderId,
      status: "qc_in_progress",
      qcName: { not: null },
    },
    include: { fileInstances: true },
  });

  let matchItem = qcItems.find((i) => {
    const inst = i.fileInstances.find(
      (fi) => fi.folderType === "qc" && fi.fileName.toLowerCase() === fileName.toLowerCase()
    );
    return !!inst;
  });

  if (!matchItem) {
    matchItem = qcItems.find((i) => {
      const qcFile = i.needQcFileName ?? i.rawFileName;
      return qcFile.toLowerCase() === fileName.toLowerCase();
    });
  }

  if (!matchItem || !matchItem.designerName || !matchItem.qcName) {
    const existing = await findWorkflowItemForFile(orderId, fileName);
    if (existing) {
      if (existing.status === "completed") {
        if (existing.hasWrongFolderStatus) {
          await clearWrongFolderStatus(existing.id);
        }
        return;
      }
      await markWrongFolderStatus(
        orderId,
        shiftId,
        existing,
        filePath,
        fileName,
        "_QC_Done",
        "QC folder first, then _QC_Done only from QC In Progress"
      );
      return;
    }
    await createFlag(
      orderId,
      "critical_error",
      `_QC_Done file "${fileName}" could not be matched to QC folder file with tags`,
      undefined,
      fileName
    );
    return;
  }

  const qcInProgressAt = matchItem.qcInProgressAt ?? matchItem.inQcAt;
  let qcDurationSeconds: number | null = null;
  if (qcInProgressAt) {
    qcDurationSeconds = Math.max(0, Math.floor((occurredAt.getTime() - qcInProgressAt.getTime()) / 1000));
  }

  await prisma.workflowItem.update({
    where: { id: matchItem.id },
    data: {
      status: "completed",
      ...latestImageFileData(fileName),
      completedAt: occurredAt,
      completedFileName: fileName,
      qcDurationSeconds,
      hasWrongFolderStatus: false,
      wrongFolderDetails: null,
      wrongFolderAt: null,
    },
  });

  await prisma.fileInstance.create({
    data: {
      workflowItemId: matchItem.id,
      fileName,
      relativePath: rel,
      folderType: "qc_done",
      statusAtDetect: "completed",
      designerName: matchItem.designerName,
      qcName: matchItem.qcName,
      detectedAt: occurredAt,
    },
  });

  await logEvent(orderId, shiftId, "completed", filePath, fileName, matchItem.id);
  await validateOrderCompletion(orderId);
}

export async function validateAssignmentFormats(orderId: string, names: string[]) {
  for (const name of names) {
    if (!isValidAssignmentFormat(name)) {
      await createFlag(
        orderId,
        "invalid_assignment_format",
        `Assigned name "${name}" does not match an approved employee assignment format`
      );
    }
  }
}

export { getExtension } from "./folder-utils";
