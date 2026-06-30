import fs from "fs/promises";
import path from "path";
import type { AgentEventPayload, FileAccessKind, ScanFileEntry } from "@production-tracker/shared-types";
import {
  classifyRootFolder,
  designerKeysMatch,
  getBaseName,
  getExtension,
  getRelativePathFromOrder,
  getRootSubfolder,
  isImageFile,
  isNeedQcFolder,
  isOrderRootFile,
  isPipelineRootFolder,
  isReadyToDeliverFolder,
  isUnderExcludedFolder,
  isValidAssignmentFormat,
  parseDesignerFolder,
  parseQcFolder,
  resolveDesignerLabel,
} from "./folder-utils";
import { prisma } from "./db";
import { evaluateHourlyStatus, getShiftForTimestamp, perFileArrow, type ShiftInfo } from "./performance";
import {
  recalculateOrderStatus,
  resetWorkflowItemToNotStarted,
  shouldRevertAtOrderRoot,
} from "./workflow-reset";
import { recordFileRevert } from "./revert-log";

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
  const files = await scanOrderFolder(orderPath);
  for (const file of files) {
    await prisma.workflowItem.create({
      data: {
        orderId,
        baseName: file.baseName,
        rawFileName: file.fileName,
        rawRelativePath: file.relativePath,
        extension: file.extension,
        status: "not_started",
      },
    });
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
      data: { status: "ready_to_deliver", readyToDeliverAt: new Date() },
    });
  }

  const rtdFolder = await prisma.workflowFolder.findFirst({
    where: { orderId, folderType: "ready_to_deliver" },
  });
  if (rtdFolder && completed !== total) {
    const existing = await prisma.fileFlag.findFirst({
      where: { orderId, flagType: "count_mismatch" },
    });
    if (!existing) {
      await createFlag(
        orderId,
        "count_mismatch",
        `Ready to Deliver has ${completed} completed files but order inventory is ${total}`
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

  const type = classifyRootFolder(folderName);
  const isRootLevel = !folderRelativePath.includes("/") && !folderRelativePath.includes("\\");

  if (!isRootLevel && type !== "unknown") {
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

  const type = classifyRootFolder(folderName);
  const isRootLevel = !folderRelativePath.includes("/") && !folderRelativePath.includes("\\");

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
    if (!entry.isDirectory() || !parseDesignerFolder(entry.name)) continue;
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
        reverted: true,
      });
      return;
    }

    if (existing.status === "claimed" || existing.status === "in_progress") {
      return;
    }

    if (existing.status !== "not_started") {
      await resetWorkflowItemToNotStarted(orderId, existing.id, {
        rawFileName: fileName,
        rawRelativePath: rel,
        extension,
      });
      await logEvent(orderId, shiftId, "returned_to_root", filePath, fileName, existing.id, undefined, filePath, {
        resetTo: "not_started",
        previousStatus: existing.status,
      });
      return;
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
      status: "not_started",
    },
  });

  await logEvent(orderId, shiftId, "file_added_to_root", filePath, fileName, undefined, undefined, undefined, {
    baseName,
    inventoryFrozen: true,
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

  if (isOrderRootFile(orderPath, filePath)) {
    await logEvent(orderId, shiftId, "file_deleted", filePath, fileName, item.id);
    return;
  }

  if (rootSub && isNeedQcFolder(rootSub) && item.status === "need_qc") {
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

  if (rootSub && parseQcFolder(rootSub) && (item.status === "in_qc" || item.status === "qc_in_progress")) {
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
      where: { workflowItemId: item.id, folderType: "ready_to_deliver" },
    });
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        status: item.qcInProgressAt || item.qcName ? "qc_in_progress" : "in_qc",
        completedAt: null,
        completedFileName: null,
        qcDurationSeconds: null,
      },
    });
    await recalculateOrderStatus(orderId);
    await logEvent(orderId, shiftId, "reverted_from_rtd", filePath, fileName, item.id, filePath);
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

  if (parseDesignerFolder(toSub)) {
    await processFileInDesignerFolder(orderId, orderPath, toPath, fileName, toSub, occurredAt);
    return;
  }

  if (isNeedQcFolder(toSub)) {
    await processNeedQcPaste(orderId, orderPath, toPath, fileName, occurredAt);
    return;
  }

  if (parseQcFolder(toSub)) {
    await processQcFolderPaste(orderId, orderPath, toPath, fileName, toSub, occurredAt);
    return;
  }

  if (isReadyToDeliverFolder(toSub)) {
    await processReadyToDeliverPaste(orderId, orderPath, toPath, fileName, occurredAt);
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

async function promoteClaimedToInProgress(
  orderId: string,
  shiftId: string,
  itemId: string,
  filePath: string,
  fileName: string,
  occurredAt: Date
) {
  const item = await prisma.workflowItem.findUnique({ where: { id: itemId } });
  if (!item || item.status !== "claimed" || !item.claimedAt) return;

  await prisma.workflowItem.update({
    where: { id: itemId },
    data: { status: "in_progress", inProgressAt: occurredAt },
  });
  await logEvent(orderId, shiftId, "in_progress", filePath, fileName, itemId, undefined, undefined, {
    reason: "copied_from_designer",
  });
}

/** Promote every claimed designer file in one batch (multi-select Ctrl+C). */
export async function processDesignerCopyReadBatch(
  orderId: string,
  orderPath: string,
  payloads: AgentEventPayload[]
): Promise<{ promoted: number }> {
  if (payloads.length === 0) return { promoted: 0 };

  const shifts = await getShifts();
  const shift = getShiftForTimestamp(new Date(payloads[0]!.occurredAt), shifts);
  const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;

  const toPromote: Array<{
    id: string;
    filePath: string;
    fileName: string;
    occurredAt: Date;
  }> = [];
  const seenItemIds = new Set<string>();

  for (const payload of payloads) {
    const filePath = payload.filePath;
    const fileName = payload.fileName;
    const occurredAt = new Date(payload.occurredAt);
    const rootSub = getRootSubfolder(orderPath, filePath);
    if (!rootSub) continue;
    const parsed = parseDesignerFolder(rootSub);
    if (!parsed) continue;

    const item = await findWorkflowItemForFile(orderId, fileName);
    if (!item || item.status !== "claimed" || !item.claimedAt) continue;
    if (!item.designerName || !designerKeysMatch(item.designerName, parsed.folderName)) continue;
    if (seenItemIds.has(item.id)) continue;
    seenItemIds.add(item.id);

    toPromote.push({ id: item.id, filePath, fileName, occurredAt });
  }

  if (toPromote.length === 0) return { promoted: 0 };

  await prisma.$transaction(async (tx) => {
    for (const p of toPromote) {
      const item = await tx.workflowItem.findUnique({ where: { id: p.id } });
      if (!item || item.status !== "claimed" || !item.claimedAt) continue;
      await tx.workflowItem.update({
        where: { id: p.id },
        data: { status: "in_progress", inProgressAt: p.occurredAt },
      });
    }
  });

  for (const p of toPromote) {
    await logEvent(orderId, shiftId, "in_progress", p.filePath, p.fileName, p.id, undefined, undefined, {
      reason: "copied_from_designer",
    });
  }

  return { promoted: toPromote.length };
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

  if (item.status !== "not_started") {
    if (
      item.designerName &&
      designerKeysMatch(item.designerName, parsed.folderName) &&
      (item.status === "claimed" || item.status === "in_progress")
    ) {
      return;
    }
    return;
  }

  await discoverDesigner(orderId, designerLabel);
  await checkAssignment(orderId, designerLabel);

  await prisma.workflowItem.update({
    where: { id: item.id },
    data: {
      status: "claimed",
      designerName: designerLabel,
      claimedAt: occurredAt,
      inProgressAt: null,
      isReverted: false,
    },
  });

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
        statusAtDetect: "claimed",
        designerName: designerLabel,
        detectedAt: occurredAt,
      },
    });
  }

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (order?.status === "not_started") {
    await prisma.order.update({ where: { id: orderId }, data: { status: "in_progress" } });
  }

  await logEvent(orderId, shiftId, "file_claimed", filePath, fileName, item.id);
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

  let item = await findWorkflowItemForFile(orderId, fileName);
  if (!item || item.status === "in_progress") return;

  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const designerLabel = resolveDesignerLabel(
    parsed.folderName,
    assigned.map((a) => a.designerName)
  );

  if (item.status === "not_started") {
    await discoverDesigner(orderId, designerLabel);
    await checkAssignment(orderId, designerLabel);
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: {
        status: "claimed",
        designerName: designerLabel,
        claimedAt: occurredAt,
        inProgressAt: null,
        isReverted: false,
      },
    });
    item = await findWorkflowItemForFile(orderId, fileName);
  }

  if (!item || item.status !== "claimed") return;
  if (!item.designerName || !designerKeysMatch(item.designerName, designerLabel)) return;
  // Cut/remove from designer folder does not start work — copy-only via file_access_changed read.
}

export async function processFileAccessChanged(
  orderId: string,
  orderPath: string,
  filePath: string,
  fileName: string,
  folderType: "designer" | "qc",
  folderName: string,
  occurredAt: Date,
  accessKind?: FileAccessKind
) {
  const item = await findWorkflowItemForFile(orderId, fileName);
  if (!item) return;

  if (folderType === "designer" && item.status === "claimed" && accessKind === "read") {
    const parsed = parseDesignerFolder(folderName);
    if (!parsed || !item.designerName || !designerKeysMatch(item.designerName, parsed.folderName)) {
      return;
    }
    const shifts = await getShifts();
    const shift = getShiftForTimestamp(occurredAt, shifts);
    const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
    await promoteClaimedToInProgress(orderId, shiftId, item.id, filePath, fileName, occurredAt);
    return;
  }

  if (folderType === "designer" && item.status === "claimed") {
    return;
  }

  if (folderType === "designer" && item.status === "not_started" && accessKind !== "modify") {
    await processFileInDesignerFolder(orderId, orderPath, filePath, fileName, folderName, occurredAt);
    return;
  }

  if (folderType === "qc" && (item.status === "in_qc" || item.status === "qc_in_progress")) {
    const shifts = await getShifts();
    const shift = getShiftForTimestamp(occurredAt, shifts);
    const shiftId = shift?.id ?? (await prisma.shift.findFirst())!.id;
    if (item.status === "in_qc") {
      await prisma.workflowItem.update({
        where: { id: item.id },
        data: { status: "qc_in_progress", qcInProgressAt: occurredAt },
      });
      await logEvent(orderId, shiftId, "qc_in_progress", filePath, fileName, item.id);
    }
  }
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

  const claimedItems = await prisma.workflowItem.findMany({
    where: {
      orderId,
      status: { in: ["claimed", "in_progress"] },
      designerName: { not: null },
    },
  });

  const match = claimedItems.find(
    (i) => i.baseName.toLowerCase() === pasteBase.toLowerCase()
  );

  if (!match || !match.designerName) {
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

  await prisma.workflowItem.update({
    where: { id: match.id },
    data: {
      status: "need_qc",
      needQcAt: occurredAt,
      needQcFileName: fileName,
      editDurationSeconds,
      durationInferred,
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
  await recomputeHourlyPerformance(shiftId, match.designerName!, occurredAt);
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

  const item = await prisma.workflowItem.findFirst({
    where: { orderId, baseName, status: "need_qc" },
  });

  if (!item) {
    const any = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId, baseName } },
    });
    if (any && any.status === "error_file_name") return;
    await createFlag(orderId, "critical_error", `QC folder received unknown file: ${fileName}`, undefined, fileName);
    return;
  }

  const needExt = item.needQcFileName ? getExtension(item.needQcFileName) : getExtension(fileName);
  const fileExt = getExtension(fileName);
  if (needExt && fileExt !== needExt) {
    await createFlag(
      orderId,
      "critical_error",
      `Extension changed in QC folder: expected .${needExt}, got .${fileExt}`,
      item.id,
      fileName
    );
    await prisma.workflowItem.update({
      where: { id: item.id },
      data: { status: "critical_error" },
    });
    return;
  }

  await prisma.workflowItem.update({
    where: { id: item.id },
    data: {
      status: "in_qc",
      qcName: parsed.folderName,
      inQcAt: occurredAt,
    },
  });

  await prisma.fileInstance.create({
    data: {
      workflowItemId: item.id,
      fileName,
      relativePath: rel,
      folderType: "qc",
      statusAtDetect: "in_qc",
      designerName: item.designerName,
      qcName: parsed.folderName,
      detectedAt: occurredAt,
    },
  });

  await logEvent(orderId, shiftId, "in_qc", filePath, fileName, item.id);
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
      status: { in: ["in_qc", "qc_in_progress"] },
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
    await createFlag(
      orderId,
      "critical_error",
      `Ready to Deliver file "${fileName}" could not be matched to QC folder file with tags`,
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
      completedAt: occurredAt,
      completedFileName: fileName,
      qcDurationSeconds,
    },
  });

  await prisma.fileInstance.create({
    data: {
      workflowItemId: matchItem.id,
      fileName,
      relativePath: rel,
      folderType: "ready_to_deliver",
      statusAtDetect: "completed",
      designerName: matchItem.designerName,
      qcName: matchItem.qcName,
      detectedAt: occurredAt,
    },
  });

  await logEvent(orderId, shiftId, "completed", filePath, fileName, matchItem.id);
  await validateOrderCompletion(orderId);
}

export async function recomputeHourlyPerformance(
  shiftId: string,
  designerName: string,
  around: Date
) {
  const shift = await prisma.shift.findUnique({ where: { id: shiftId } });
  if (!shift) return;

  const hourStart = new Date(around);
  hourStart.setMinutes(0, 0, 0);
  const hourEnd = new Date(hourStart);
  hourEnd.setHours(hourEnd.getHours() + 1);

  const completedItems = await prisma.workflowItem.findMany({
    where: {
      designerName,
      status: "need_qc",
      needQcAt: { gte: hourStart, lt: hourEnd },
    },
    include: { order: true },
  });

  const activeItems = await prisma.workflowItem.findMany({
    where: {
      designerName,
      status: { in: ["claimed", "in_progress"] },
    },
    include: { order: true },
  });

  if (completedItems.length === 0 && activeItems.length === 0) return;

  let totalAvg = 0;
  let totalInProgress = 0;
  const fileDetails: object[] = [];
  const nowMs = around.getTime();

  for (const item of completedItems) {
    const avg = item.order.avgEditMinutes;
    const inProgMin = (item.editDurationSeconds ?? 0) / 60;
    totalAvg += avg;
    totalInProgress += inProgMin;
    fileDetails.push({
      fileName: item.needQcFileName ?? item.rawFileName,
      baseName: item.baseName,
      orderId: item.orderId,
      avgMinutes: avg,
      inProgressMinutes: inProgMin,
      arrow: perFileArrow(avg, inProgMin),
      active: false,
    });
  }

  for (const item of activeItems) {
    const avg = item.order.avgEditMinutes;
    const startAt = item.inProgressAt ?? item.claimedAt;
    const inProgMin = startAt ? Math.max(0, (nowMs - startAt.getTime()) / 60000) : 0;
    totalAvg += avg;
    totalInProgress += inProgMin;
    fileDetails.push({
      fileName: item.rawFileName,
      baseName: item.baseName,
      orderId: item.orderId,
      avgMinutes: avg,
      inProgressMinutes: inProgMin,
      arrow: perFileArrow(avg, inProgMin),
      active: true,
    });
  }

  const status = evaluateHourlyStatus(totalAvg, totalInProgress);

  const errorCount = await prisma.fileFlag.count({
    where: {
      flagType: "error_file_name",
      createdAt: { gte: hourStart, lt: hourEnd },
      order: { assignedDesigners: { some: { designerName } } },
    },
  });

  await prisma.hourlyPerformance.upsert({
    where: {
      shiftId_designerName_hourStart: { shiftId, designerName, hourStart },
    },
    create: {
      shiftId,
      designerName,
      hourStart,
      filesCompleted: completedItems.length,
      totalAvgMinutes: totalAvg,
      totalInProgressMin: totalInProgress,
      status,
      fileDetails: JSON.stringify(fileDetails),
      errorCount,
    },
    update: {
      filesCompleted: completedItems.length,
      totalAvgMinutes: totalAvg,
      totalInProgressMin: totalInProgress,
      status,
      fileDetails: JSON.stringify(fileDetails),
      errorCount,
      computedAt: new Date(),
    },
  });
}

export async function refreshDesignerHourlyPerformance(
  _orderId: string,
  designerName: string,
  around: Date
) {
  const shifts = await getShifts();
  const shift = getShiftForTimestamp(around, shifts);
  if (!shift) return;
  await recomputeHourlyPerformance(shift.id, designerName, around);
}

export async function validateAssignmentFormats(orderId: string, names: string[]) {
  for (const name of names) {
    if (!isValidAssignmentFormat(name)) {
      await createFlag(
        orderId,
        "invalid_assignment_format",
        `Assigned name "${name}" does not match Name_ID format`
      );
    }
  }
}

export { getExtension } from "./folder-utils";
