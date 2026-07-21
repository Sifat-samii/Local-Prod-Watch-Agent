import fs from "fs/promises";
import path from "path";
import type { ScanFileEntry } from "@production-tracker/shared-types";
import {
  classifyRootFolder,
  designerKeysMatch,
  getBaseName,
  getExtension,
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
  isDesignerFilePath,
  isUnderExcludedFolder,
  isValidAssignmentFormat,
  parseDesignerFolder,
  parseQcFolder,
  qcKeysMatch,
  resolveDesignerLabel,
} from "./folder-utils";
import { prisma } from "./db";
import { resolveOrderFileImageCategory } from "./client-target-times";
import { requireShiftIdForTimestamp } from "./shift-resolve";
import {
  recalculateOrderStatus,
  resetWorkflowItemToNotStarted,
  shouldRevertAtOrderRoot,
} from "./workflow-reset";

type StatusRecalculationOptions = {
  deferStatusRecalculation?: boolean;
  fromPath?: string;
};

/** Reference files stay visible with designer location only — no production status transitions. */
async function syncReferenceDesignerLocation(
  item: { id: string; designerName: string | null },
  designerLabel: string,
  fileName: string,
  relativePath: string,
  occurredAt: Date
) {
  if (!item.designerName || !designerKeysMatch(item.designerName, designerLabel)) {
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: { designerName: designerLabel },
    });
  }
  const existingInstance = await prisma.fileInstance.findFirst({
    where: { workflowItemId: item.id, folderType: "designer", relativePath },
  });
  if (!existingInstance) {
    await prisma.fileInstance.create({
      data: {
        workflowItemId: item.id,
        fileName,
        relativePath,
        folderType: "designer",
        statusAtDetect: "reference",
        designerName: designerLabel,
        detectedAt: occurredAt,
      },
    });
  }
}
import { recordFileRevert } from "./revert-log";
import {
  clearWorkflowItemFlag,
  hasOpenRevertLog,
  markLatestRevertReclaimed,
  markOpenRevertsReclaimed,
} from "./workflow-audit";
import {
  findWorkflowItemForFile,
  findQcItemForCorrectionPaste,
  findQcItemForQcDonePaste,
  getEffectiveInventoryPath,
  inventoryPathRefersToSameFile,
  isInventorySourcePath,
  normalizeInventoryPath,
  resolveInventoryPathFromFileLocation,
  resolveItemInventoryPathFromLocatedFile,
} from "./workflow-item-match";
import {
  formatWrongFolderDetails,
  isWrongFolderRecoveryDestination,
  isWrongFolderTrackingActive,
  shouldSkipWrongFolderMark,
} from "./wrong-folder-recovery";
import { canPickupNeedCorrectionItem } from "./correction-workflow";
import {
  applyCorrectionPickupTransition,
  applyNeedCorrectionSubmitTransition,
  applyNeedQcSubmitTransition,
  buildCompletedPatch,
  buildInProgressPatch,
  buildNeedQcTouchPatch,
  buildQcInProgressPatch,
  buildQcRevertPatch,
  computeQcDurationSeconds,
  latestImageFileData,
} from "./workflow-transitions";
import { loadOrderTimePauses } from "./order-time-pause";
import { ensureFinalDoneDeliveryFolders } from "./designer-folders";
import { createFileFlagWithIssue, ensureIssueForFlag } from "./issue-lifecycle";
import { updateWorkflowItemWithFacts } from "./phase2-facts";
import { shouldIncludeInClientDeliveryTree } from "./folder-utils";
import { extractDeliveryFolderPrefixes } from "./qc2-delivery";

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
    select: { imageCategory: true, avgEditMinutes: true, finalDonePath: true, mainOrderId: true },
  });
  const targetEditMinutes = order?.avgEditMinutes ?? null;
  const files = await scanOrderFolder(orderPath);
  const baseNameCounts = new Map<string, number>();
  for (const file of files) {
    const key = file.baseName.toLowerCase();
    baseNameCounts.set(key, (baseNameCounts.get(key) ?? 0) + 1);
  }

  for (const file of files) {
    const inventoryRelativePath = normalizeInventoryPath(file.relativePath);
    const imageCategory = resolveOrderFileImageCategory(file.relativePath, order?.imageCategory);

    const item = await prisma.workflowItem.create({
      data: {
        orderId,
        baseName: file.baseName,
        inventoryRelativePath,
        rawFileName: file.fileName,
        rawRelativePath: file.relativePath,
        extension: file.extension,
        imageCategory,
        targetEditMinutes,
        status: "not_started",
      },
    });

    if ((baseNameCounts.get(file.baseName.toLowerCase()) ?? 0) > 1) {
      await createPersistentFlag(
        orderId,
        "duplicate_file_name",
        `Identical file name existing: "${file.fileName}" also appears in another inventory folder (${inventoryRelativePath})`,
        item.id,
        file.fileName
      );
    }
  }
  const deliveryPrefixes = extractDeliveryFolderPrefixes(
    files.map((file) => normalizeInventoryPath(file.relativePath))
  );
  await prisma.order.update({
    where: { id: orderId },
    data: {
      totalImageCount: files.length,
      deliveryFolderMapJson: JSON.stringify({
        prefixes: deliveryPrefixes,
        fileCount: files.length,
        capturedAt: new Date().toISOString(),
      }),
    },
  });

  if (order?.finalDonePath) {
    try {
      await ensureFinalDoneDeliveryFolders(order.finalDonePath, deliveryPrefixes);
    } catch {
      // Folder pre-creation is best-effort; QC2 arrange also creates folders on demand.
    }
  }

  if (order?.mainOrderId) {
    await captureMainOrderDeliveryTree(order.mainOrderId).catch(() => {});
  }

  return files;
}

/**
 * Snapshot the client's original folder structure under the main order folder
 * (directories only, excluding `_` system folders) for QC2 delivery reference.
 * Best-effort and only captured once per main order.
 */
export async function captureMainOrderDeliveryTree(mainOrderId: string): Promise<void> {
  const main = await prisma.mainOrder.findUnique({
    where: { id: mainOrderId },
    select: { mainFolderPath: true, deliveryTreeJson: true },
  });
  if (!main || main.deliveryTreeJson) return;

  async function walk(dir: string, depth: number): Promise<Array<{ name: string; relativePath: string; children: unknown[] }>> {
    if (depth > 6) return [];
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const nodes = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
      if (!shouldIncludeInClientDeliveryTree(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const relativePath = path.relative(main!.mainFolderPath, full).split(path.sep).join("/");
      nodes.push({ name: entry.name, relativePath, children: await walk(full, depth + 1) });
    }
    return nodes;
  }

  const tree = await walk(main.mainFolderPath, 0);
  await prisma.mainOrder.update({
    where: { id: mainOrderId },
    data: {
      deliveryTreeJson: JSON.stringify({ tree, capturedAt: new Date().toISOString() }),
      deliveryTreeCapturedAt: new Date(),
    },
  });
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

async function ensureFileInstance(data: {
  workflowItemId: string;
  fileName: string;
  relativePath: string;
  folderType: string;
  statusAtDetect: string;
  designerName?: string | null;
  qcName?: string | null;
  detectedAt: Date;
}) {
  const existing = await prisma.fileInstance.findFirst({
    where: {
      workflowItemId: data.workflowItemId,
      folderType: data.folderType,
      relativePath: data.relativePath,
    },
  });
  if (existing) return existing;
  return prisma.fileInstance.create({ data });
}

async function createFlag(
  orderId: string,
  flagType: string,
  details: string,
  workflowItemId?: string,
  fileName?: string
) {
  await createFileFlagWithIssue({ orderId, flagType, details, workflowItemId, fileName });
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
  await createFlag(orderId, flagType, details, workflowItemId, fileName);
}

async function markWrongFolderStatus(
  orderId: string,
  shiftId: string,
  item: { id: string; status: string; hasFinalQc?: boolean } | null,
  filePath: string,
  fileName: string,
  attemptedFolder: string
) {
  if (!item) return;
  if (!isWrongFolderTrackingActive()) {
    await clearWrongFolderStatus(item.id);
    return;
  }
  const details = formatWrongFolderDetails(fileName, item.status, attemptedFolder);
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
    recoveryHint: details,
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

  await prisma.orderDiscoveredDesigner.createMany({
    data: [{ orderId, folderName }],
    skipDuplicates: true,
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
  await recalculateOrderStatus(orderId);
}

export async function processFolderCreated(
  orderId: string,
  orderPath: string,
  folderRelativePath: string,
  folderName: string,
  occurredAt: Date
) {
  const shiftId = await requireShiftIdForTimestamp(occurredAt);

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
  const shiftId = await requireShiftIdForTimestamp(occurredAt);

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
      await createPersistentFlag(
        orderId,
        "qc_folder_removed",
        `QC folder "${parsed.folderName}" was removed from disk; assignment retained for review`,
        undefined,
        parsed.folderName
      );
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

async function syncInProgressFromDesignerFolder(
  orderId: string,
  orderPath: string,
  baseName: string,
  occurredAt: Date
) {
  const items = await prisma.workflowItem.findMany({
    where: {
      orderId,
      status: { in: ["not_started", "claimed"] },
    },
  });
  const candidates = items.filter((entry) => entry.baseName.toLowerCase() === baseName.toLowerCase());
  if (candidates.length === 0) return;

  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return;
  }

  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const assignedNames = assigned.map((a) => a.designerName);
  const shiftId = await requireShiftIdForTimestamp(occurredAt);

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if ((await resolveEmployeeFolderRole(orderId, entry.name)) !== "designer") continue;

    const designerDir = path.join(orderPath, entry.name);
    const imagePath = await findImagePathByBaseNameInDir(designerDir, baseName);
    if (!imagePath || !isDesignerFilePath(orderPath, imagePath)) continue;

    const invPath = resolveInventoryPathFromFileLocation(orderPath, imagePath);
    const item =
      candidates.length === 1
        ? candidates[0]!
        : candidates.find((candidate) => getEffectiveInventoryPath(candidate) === invPath) ??
          candidates[0]!;

    const designerLabel = resolveDesignerLabel(entry.name, assignedNames);
    const rel = getRelativePathFromOrder(orderPath, imagePath);
    const fileName = path.basename(imagePath);
    await promoteItemToDesignerInProgress(
      orderId,
      shiftId,
      item,
      designerLabel,
      imagePath,
      fileName,
      rel,
      occurredAt
    );
    return;
  }
}

async function promoteItemToDesignerInProgress(
  orderId: string,
  shiftId: string,
  item: {
    id: string;
    status: string;
    inProgressAt: Date | null;
    designerName: string | null;
    hasWrongFolderStatus: boolean;
  },
  designerLabel: string,
  filePath: string,
  fileName: string,
  rel: string,
  occurredAt: Date,
  options: StatusRecalculationOptions = {}
): Promise<boolean> {
  const nextInProgressAt = item.inProgressAt ?? occurredAt;
  const needsStatusUpdate =
    item.status !== "in_progress" ||
    !item.designerName ||
    !designerKeysMatch(item.designerName, designerLabel);

  if (!needsStatusUpdate && !item.hasWrongFolderStatus) return false;

  await updateWorkflowItemWithFacts(
    { ...item, orderId },
    buildInProgressPatch({
      fileName,
      designerLabel,
      occurredAt,
      inProgressAt: nextInProgressAt,
    }),
    { nextStatus: "in_progress" }
  );

  const existingInstance = await prisma.fileInstance.findFirst({
    where: { workflowItemId: item.id, relativePath: rel },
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

  if (item.status !== "in_progress") {
    await logEvent(orderId, shiftId, "in_progress", filePath, fileName, item.id);
  }
  await markOpenRevertsReclaimed(item.id, designerLabel, occurredAt);
  await clearWorkflowItemFlag(orderId, item.id, "qc_revert");
  if (!options.deferStatusRecalculation) {
    await recalculateOrderStatus(orderId);
  }
  return true;
}

/** Inventory location (order root or nested source subfolder) — always not_started until picked up. */
export async function processFileAtOrderRoot(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date,
  options?: {
    ignorePipelineCopies?: boolean;
    fromPath?: string;
    deferStatusRecalculation?: boolean;
  }
) {
  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const inventoryRelativePath = normalizeInventoryPath(rel);
  const baseName = getBaseName(fileName);
  const extension = getExtension(fileName);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { imageCategory: true, avgEditMinutes: true },
  });
  const imageCategory = resolveOrderFileImageCategory(rel, order?.imageCategory);
  const targetEditMinutes = order?.avgEditMinutes ?? null;

  const existing = await findWorkflowItemForFile(orderId, fileName, { orderPath, filePath });

  if (existing?.isReference) {
    return;
  }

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
        targetEditMinutes,
        reverted: true,
        deferStatusRecalculation: options?.deferStatusRecalculation,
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
        targetEditMinutes,
        deferStatusRecalculation: options?.deferStatusRecalculation,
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
      await syncInProgressFromDesignerFolder(orderId, orderPath, baseName, occurredAt);
      return;
    }

    return;
  }

  await logEvent(orderId, shiftId, "unregistered_inventory_file_ignored", filePath, fileName, undefined, undefined, undefined, {
    baseName,
    inventoryRelativePath,
  });
}

export async function processFileDeleted(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date,
  _options: StatusRecalculationOptions = {}
) {
  void _options;
  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  const rootSub = getRootSubfolder(orderPath, filePath);
  const item = await findWorkflowItemForFile(orderId, fileName, { orderPath, filePath });
  if (!item || item.isReference) return;

  if (isOrderRootFile(orderPath, filePath) || isInventorySourcePath(orderPath, filePath)) {
    await logEvent(orderId, shiftId, "file_deleted", filePath, fileName, item.id);
    return;
  }

  if (isDirectNeedQcFilePath(orderPath, filePath) && item.status === "need_qc") {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "need_qc" },
    });
    await updateWorkflowItemWithFacts(
      item,
      {
        status: "in_progress",
        needQcAt: null,
        needQcFileName: null,
        editDurationSeconds: null,
        durationInferred: false,
      },
      { nextStatus: "in_progress", outcome: "returned" }
    );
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

  if (rootSub && isReadyToDeliverFolder(rootSub) && item.status === "completed") {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: item.id, folderType: "qc_done" },
    });
    await logEvent(orderId, shiftId, "file_deleted", filePath, fileName, item.id, filePath);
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
  occurredAt: Date,
  options: StatusRecalculationOptions = {}
) {
  if (isOrderRootFile(orderPath, toPath) || isInventorySourcePath(orderPath, toPath)) {
    await processFileAtOrderRoot(orderId, orderPath, toPath, fileName, occurredAt, {
      ignorePipelineCopies: movedFromPipelineFolder(orderPath, fromPath),
      fromPath,
      deferStatusRecalculation: options.deferStatusRecalculation,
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
    const existing = await findWorkflowItemForFile(orderId, fileName, {
      orderPath,
      filePath: toPath,
      fromPath,
    });
    if (existing?.isReference) return;
    const fromRole = fromSub ? await resolveEmployeeFolderRole(orderId, fromSub, fileName) : null;
    if ((fromNestedQcFolder || (fromSub && fromRole === "qc")) && existing?.status === "qc_in_progress") {
      const shiftId = await requireShiftIdForTimestamp(occurredAt);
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
      await updateWorkflowItemWithFacts(
        existing,
        {
          status: "need_qc",
          ...latestImageFileData(fileName),
          needQcFileName: fileName,
          qcName: null,
          inQcAt: null,
          qcInProgressAt: null,
          qcDurationSeconds: null,
          hasWrongFolderStatus: false,
          wrongFolderDetails: null,
          wrongFolderAt: null,
        },
        { nextStatus: "need_qc", outcome: "reverted" }
      );
      await ensureFileInstance({
        workflowItemId: existing.id,
        fileName,
        relativePath: getRelativePathFromOrder(orderPath, toPath),
        folderType: "need_qc",
        statusAtDetect: "need_qc",
        designerName: existing.designerName,
        detectedAt: occurredAt,
      });
      await logEvent(orderId, shiftId, "reverted_from_qc", toPath, fileName, existing.id, fromPath, toPath);
      return;
    }
    await processNeedQcPaste(orderId, orderPath, toPath, fileName, occurredAt, { fromPath });
    return;
  }

  if (isNeedCorrectionFolder(toSub)) {
    await processNeedCorrectionPaste(orderId, orderPath, toPath, fileName, occurredAt, {
      fromPath,
      deferStatusRecalculation: options.deferStatusRecalculation,
    });
    return;
  }

  if (isReadyToDeliverFolder(toSub)) {
    await processReadyToDeliverPaste(orderId, orderPath, toPath, fileName, occurredAt, {
      fromPath,
      deferStatusRecalculation: options.deferStatusRecalculation,
    });
    return;
  }

  const employeeRole = await resolveEmployeeFolderRole(orderId, toSub, fileName);
  if (employeeRole === "designer") {
    await processFileInDesignerFolder(
      orderId,
      orderPath,
      toPath,
      fileName,
      toSub,
      occurredAt,
      { ...options, fromPath }
    );
    return;
  }

  if (employeeRole === "qc") {
    await processQcFolderPaste(orderId, orderPath, toPath, fileName, toSub, occurredAt);
  }
}

export async function processFileInDesignerFolder(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  designerFolderName: string,
  occurredAt: Date,
  options: StatusRecalculationOptions = {}
) {
  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  const parsed = parseDesignerFolder(designerFolderName);
  if (!parsed) return;

  if (!isDesignerFilePath(orderPath, filePath)) return;

  const rel = getRelativePathFromOrder(orderPath, filePath);
  const item = await findWorkflowItemForFile(orderId, fileName, { orderPath, filePath });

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

  if (item.isReference) {
    await syncReferenceDesignerLocation(item, designerLabel, fileName, rel, occurredAt);
    return;
  }

  if (item.status === "need_correction") {
    const canPickup = await canPickupNeedCorrectionItem(orderPath, item.baseName, {
      fromPath: options.fromPath,
    });
    if (!canPickup) return;

    await discoverDesigner(orderId, designerLabel);
    await checkAssignment(orderId, designerLabel);
    const applied = await applyCorrectionPickupTransition(item, {
      fileName,
      designerLabel,
      occurredAt,
      clearNeedCorrectionInstances: true,
    });
    if (!applied) return;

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
    if (!options.deferStatusRecalculation) {
      await recalculateOrderStatus(orderId);
    }
    await logEvent(orderId, shiftId, "in_progress", filePath, fileName, item.id);
    return;
  }

  if (item.status === "in_progress") {
    if (item.designerName && designerKeysMatch(item.designerName, parsed.folderName)) {
      if (item.hasWrongFolderStatus) {
        await clearWrongFolderStatus(item.id);
      }
      return;
    }
    if (await hasOpenRevertLog(item.id)) {
      await discoverDesigner(orderId, designerLabel);
      await checkAssignment(orderId, designerLabel);
      await promoteItemToDesignerInProgress(
        orderId,
        shiftId,
        item,
        designerLabel,
        filePath,
        fileName,
        rel,
        occurredAt,
        options
      );
      return;
    }
    await markWrongFolderStatus(
      orderId,
      shiftId,
      item,
      filePath,
      fileName,
      parsed.folderName
    );
    return;
  }

  if (item.status !== "not_started" && item.status !== "claimed") {
    if (await hasOpenRevertLog(item.id)) {
      await discoverDesigner(orderId, designerLabel);
      await checkAssignment(orderId, designerLabel);
      await promoteItemToDesignerInProgress(
        orderId,
        shiftId,
        item,
        designerLabel,
        filePath,
        fileName,
        rel,
        occurredAt,
        options
      );
      return;
    }
    await markWrongFolderStatus(
      orderId,
      shiftId,
      item,
      filePath,
      fileName,
      parsed.folderName
    );
    return;
  }

  await discoverDesigner(orderId, designerLabel);
  await checkAssignment(orderId, designerLabel);

  if (item.hasWrongFolderStatus && isWrongFolderRecoveryDestination(item.status, "designer")) {
    await clearWrongFolderStatus(item.id);
  }

  await promoteItemToDesignerInProgress(
    orderId,
    shiftId,
    item,
    designerLabel,
    filePath,
    fileName,
    rel,
    occurredAt,
    options
  );
}

export async function processFileRemovedFromDesigner(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  designerFolderName: string,
  occurredAt: Date
) {
  if (!isDesignerFilePath(orderPath, filePath)) return;

  const parsed = parseDesignerFolder(designerFolderName);
  if (!parsed) return;

  const item = await findWorkflowItemForFile(orderId, fileName, { orderPath, filePath });
  if (!item || item.isReference) return;

  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  await logEvent(orderId, shiftId, "file_removed_from_designer", filePath, fileName, item.id);
}

export async function processNeedQcPaste(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date,
  options?: { fromPath?: string }
) {
  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  const pasteBase = getBaseName(fileName);
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const existing = await findWorkflowItemForFile(orderId, fileName, {
    orderPath,
    filePath,
    fromPath: options?.fromPath,
  });

  if (existing?.isReference) return;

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
    await updateWorkflowItemWithFacts(existing, buildQcRevertPatch(fileName), {
      nextStatus: "need_qc",
    });
    await ensureFileInstance({
      workflowItemId: existing.id,
      fileName,
      relativePath: rel,
      folderType: "need_qc",
      statusAtDetect: "need_qc",
      designerName: existing.designerName,
      detectedAt: occurredAt,
    });
    await logEvent(orderId, shiftId, "reverted_from_qc", filePath, fileName, existing.id, undefined, filePath);
    return;
  }

  if (existing?.status === "need_qc") {
    await prisma.workflowItem.update({
      where: { id: existing.id },
      data: buildNeedQcTouchPatch(fileName),
    });
    await ensureFileInstance({
      workflowItemId: existing.id,
      fileName,
      relativePath: rel,
      folderType: "need_qc",
      statusAtDetect: "need_qc",
      designerName: existing.designerName,
      detectedAt: occurredAt,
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

  const inProgressMatches = inProgressItems.filter(
    (i) => i.baseName.toLowerCase() === pasteBase.toLowerCase()
  );
  let match = inProgressMatches.length === 1 ? inProgressMatches[0]! : null;
  for (const pathKey of ["fromPath", "filePath"] as const) {
    const locatedPath = pathKey === "fromPath" ? options?.fromPath : filePath;
    if (!locatedPath) continue;
    const invPath = resolveItemInventoryPathFromLocatedFile(orderPath, locatedPath);
    if (!invPath) continue;
    match =
      inProgressMatches.find((i) =>
        inventoryPathRefersToSameFile(getEffectiveInventoryPath(i), invPath)
      ) ??
      inProgressItems.find((i) =>
        inventoryPathRefersToSameFile(getEffectiveInventoryPath(i), invPath)
      ) ??
      match;
    if (match) break;
  }
  if (!match && inProgressMatches.length === 1) {
    match = inProgressMatches[0]!;
  }

  if (!match || !match.designerName) {
    if (existing && !shouldSkipWrongFolderMark(existing, "need_qc")) {
      await markWrongFolderStatus(
        orderId,
        shiftId,
        existing,
        filePath,
        fileName,
        "_Need_QC"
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

  const submitted = await applyNeedQcSubmitTransition(match, {
    fileName,
    occurredAt,
  });
  if (!submitted) {
    await createFlag(
      orderId,
      "error_file_name",
      `Need QC file "${fileName}" has no matching raw file basename`,
      undefined,
      fileName
    );
    return;
  }

  await ensureFileInstance({
    workflowItemId: match.id,
    fileName,
    relativePath: rel,
    folderType: "need_qc",
    statusAtDetect: "need_qc",
    designerName: match.designerName,
    detectedAt: occurredAt,
  });

  await logEvent(orderId, shiftId, "need_qc", filePath, fileName, match.id);
  try {
    const { processOvertimeForWorkflowItem } = await import("./overtime-tracking");
    await processOvertimeForWorkflowItem(match.id);
  } catch {
    /* OT tracking is best-effort */
  }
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

  const shiftId = await requireShiftIdForTimestamp(occurredAt);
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
    const candidates = await prisma.workflowItem.findMany({ where: { orderId } });
    const any =
      candidates.find((candidate) => candidate.baseName.toLowerCase() === baseName.toLowerCase() && candidate.status === "need_qc") ??
      (candidates.filter((candidate) => candidate.baseName.toLowerCase() === baseName.toLowerCase()).length === 1
        ? candidates.find((candidate) => candidate.baseName.toLowerCase() === baseName.toLowerCase())
        : null);
    if (any?.isReference) return;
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
      if (!item && !shouldSkipWrongFolderMark(any, "qc")) {
        await markWrongFolderStatus(
          orderId,
          shiftId,
          any,
          filePath,
          fileName,
          parsed.folderName
        );
        return;
      }
    }
    if (!item) {
      await createFlag(orderId, "critical_error", `QC folder received unknown file: ${fileName}`, undefined, fileName);
      return;
    }
  }

  if (item.isReference) return;

  await updateWorkflowItemWithFacts(
    item,
    buildQcInProgressPatch({
      fileName,
      qcName: parsed.folderName,
      occurredAt,
    }),
    { nextStatus: "qc_in_progress" }
  );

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
  occurredAt: Date,
  options?: { fromPath?: string; deferStatusRecalculation?: boolean }
) {
  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  const rel = getRelativePathFromOrder(orderPath, filePath);

  const matchItem = await findQcItemForCorrectionPaste(orderId, fileName, {
    orderPath,
    filePath,
    fromPath: options?.fromPath,
  });

  if (matchItem?.status === "qc_in_progress" && matchItem.qcName) {
    const applied = await applyNeedCorrectionSubmitTransition(matchItem, {
      fileName,
      filePath,
      relativePath: rel,
      occurredAt,
    });
    if (applied) {
      if (!options?.deferStatusRecalculation) {
        await recalculateOrderStatus(orderId);
      }
      await logEvent(orderId, shiftId, "need_correction", filePath, fileName, matchItem.id);
    }
    return;
  }

  const existing = await findWorkflowItemForFile(orderId, fileName, {
    orderPath,
    filePath,
    fromPath: options?.fromPath,
  });

  if (existing?.isReference) return;

  if (existing?.status === "need_correction") {
    if (existing.hasWrongFolderStatus) {
      await clearWrongFolderStatus(existing.id);
    }
    return;
  }

  if (existing?.status === "qc_in_progress" && existing.qcName) {
    const applied = await applyNeedCorrectionSubmitTransition(existing, {
      fileName,
      filePath,
      relativePath: rel,
      occurredAt,
    });
    if (applied) {
      if (!options?.deferStatusRecalculation) {
        await recalculateOrderStatus(orderId);
      }
      await logEvent(orderId, shiftId, "need_correction", filePath, fileName, existing.id);
    }
    return;
  }

  if (existing) {
    if (!shouldSkipWrongFolderMark(existing, "need_correction")) {
      await markWrongFolderStatus(
        orderId,
        shiftId,
        existing,
        filePath,
        fileName,
        "_Need_Correction"
      );
    }
    return;
  }

  await createFlag(
    orderId,
    "critical_error",
    `Need Correction file "${fileName}" could not be matched to a QC In Progress file`,
    undefined,
    fileName
  );
}

export async function processReadyToDeliverPaste(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  occurredAt: Date,
  options?: { fromPath?: string; deferStatusRecalculation?: boolean }
) {
  const shiftId = await requireShiftIdForTimestamp(occurredAt);
  const rel = getRelativePathFromOrder(orderPath, filePath);

  const match = await findQcItemForQcDonePaste(orderId, fileName, {
    orderPath,
    filePath,
    fromPath: options?.fromPath,
  });

  if (!match) {
    const existing = await findWorkflowItemForFile(orderId, fileName, {
      orderPath,
      filePath,
      fromPath: options?.fromPath,
    });
    if (existing?.isReference) return;
    if (existing) {
      if (!isWrongFolderTrackingActive()) {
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
        "_QC_Done"
      );
      return;
    }
    await createFlag(
      orderId,
      "critical_error",
      `_QC_Done file "${fileName}" could not be matched to a QC In Progress file`,
      undefined,
      fileName
    );
    return;
  }

  const { item: matchItem, qcName, qcInProgressAt, recoveredFromRevert } = match;
  if (matchItem.isReference) return;
  const qcStartAt = qcInProgressAt ?? matchItem.qcInProgressAt ?? matchItem.inQcAt;
  const pauses = await loadOrderTimePauses(orderId);
  const qcDurationSeconds = computeQcDurationSeconds(qcStartAt, occurredAt, pauses);

  await updateWorkflowItemWithFacts(
    matchItem,
    buildCompletedPatch({
      fileName,
      occurredAt,
      ...(qcDurationSeconds != null ? { qcDurationSeconds } : {}),
    }),
    { nextStatus: "completed" }
  );

  if (recoveredFromRevert) {
    await prisma.fileInstance.deleteMany({
      where: { workflowItemId: matchItem.id, folderType: { in: ["qc", "need_qc"] } },
    });
    await clearWorkflowItemFlag(orderId, matchItem.id, "qc_revert");
  }

  const existingInstance = await prisma.fileInstance.findFirst({
    where: { workflowItemId: matchItem.id, folderType: "qc_done", relativePath: rel },
  });
  if (!existingInstance) {
    await prisma.fileInstance.create({
      data: {
        workflowItemId: matchItem.id,
        fileName,
        relativePath: rel,
        folderType: "qc_done",
        statusAtDetect: "completed",
        designerName: matchItem.designerName,
        qcName,
        detectedAt: occurredAt,
      },
    });
  }

  await logEvent(orderId, shiftId, "completed", filePath, fileName, matchItem.id);
  if (!options?.deferStatusRecalculation) {
    await validateOrderCompletion(orderId);
  }
  try {
    const { processOvertimeForWorkflowItem } = await import("./overtime-tracking");
    await processOvertimeForWorkflowItem(matchItem.id);
  } catch {
    /* OT tracking is best-effort */
  }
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
