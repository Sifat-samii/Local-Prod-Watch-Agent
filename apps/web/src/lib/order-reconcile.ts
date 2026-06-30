import fs from "fs/promises";
import path from "path";
import {
  designerKeysMatch,
  getBaseName,
  getExtension,
  getRelativePathFromOrder,
  isImageFile,
  isNeedQcFolder,
  isOrderRootFile,
  isPipelineRootFolder,
  isReadyToDeliverFolder,
  parseDesignerFolder,
  parseQcFolder,
  resolveDesignerLabel,
} from "./folder-utils";
import { prisma } from "./db";
import { pickAuthoritativeFileLocation, type FileLocKind } from "./file-location";
import {
  recalculateOrderStatus,
  resetWorkflowItemToNotStarted,
  shouldRevertAtOrderRoot,
} from "./workflow-reset";
import { recordFileRevert } from "./revert-log";
import { processFolderCreated, processFolderDeleted } from "./state-engine";

type LocKind = FileLocKind;

interface LocatedFile {
  relativePath: string;
  fileName: string;
  baseName: string;
  kind: LocKind;
  rootFolder: string | null;
}

function classifyLocatedFile(orderPath: string, fullPath: string, fileName: string): LocatedFile {
  const relativePath = getRelativePathFromOrder(orderPath, fullPath);
  const baseName = getBaseName(fileName);

  if (isOrderRootFile(orderPath, fullPath)) {
    return { relativePath, fileName, baseName, kind: "root", rootFolder: null };
  }

  const parts = relativePath.split("/").filter(Boolean);
  const root = parts[0] ?? "";

  if (parseDesignerFolder(root)) {
    return { relativePath, fileName, baseName, kind: "designer", rootFolder: root };
  }
  if (isNeedQcFolder(root)) {
    return { relativePath, fileName, baseName, kind: "need_qc", rootFolder: root };
  }
  if (parseQcFolder(root)) {
    return { relativePath, fileName, baseName, kind: "qc", rootFolder: root };
  }
  if (isReadyToDeliverFolder(root)) {
    return { relativePath, fileName, baseName, kind: "ready_to_deliver", rootFolder: root };
  }

  return { relativePath, fileName, baseName, kind: "unknown", rootFolder: root };
}

/** Scan order root files and pipeline folders only — skip unrelated directories. */
async function scanAllLocatedFiles(orderPath: string): Promise<LocatedFile[]> {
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
        results.push(classifyLocatedFile(orderPath, full, entry.name));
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
      results.push(classifyLocatedFile(orderPath, full, entry.name));
    } else if (entry.isDirectory() && isPipelineRootFolder(entry.name)) {
      await walkPipeline(full);
    }
  }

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

  const located = await scanAllLocatedFiles(orderPath);
  const byBase = groupByBaseName(located);
  const items = await prisma.workflowItem.findMany({ where: { orderId } });
  const assigned = await prisma.orderAssignedDesigner.findMany({ where: { orderId } });
  const assignedNames = assigned.map((a) => a.designerName);

  let changed = false;

  for (const item of items) {
    const locs = byBase.get(item.baseName.toLowerCase()) ?? [];
    const loc = pickLocation(locs);

    if (!loc) {
      continue;
    }

    if (loc.kind === "root") {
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
          reverted: true,
        });
        changed = true;
      } else if (item.status === "claimed" || item.status === "in_progress") {
        /* active designer work — only revert when extension rules match */
      } else if (item.status !== "not_started" || item.designerName || item.qcName) {
        await resetWorkflowItemToNotStarted(orderId, item.id, {
          rawFileName: loc.fileName,
          rawRelativePath: loc.relativePath,
          extension: getExtension(loc.fileName),
        });
        changed = true;
      } else if (item.rawFileName !== loc.fileName || item.rawRelativePath !== loc.relativePath) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            rawFileName: loc.fileName,
            rawRelativePath: loc.relativePath,
            extension: getExtension(loc.fileName),
          },
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "designer" && loc.rootFolder) {
      const designerLabel = resolveDesignerLabel(loc.rootFolder, assignedNames);

      // Reconcile never promotes claimed -> in_progress. Work-start is event-driven
      // when a designer copies a file out of their folder.
      let nextStatus: "claimed" | "in_progress" = "claimed";
      let nextInProgressAt: Date | null = null;

      if (item.status === "in_progress" && item.inProgressAt) {
        nextStatus = "in_progress";
        nextInProgressAt = item.inProgressAt;
      }

      const needsUpdate =
        item.status !== nextStatus ||
        !item.designerName ||
        !designerKeysMatch(item.designerName, designerLabel) ||
        (nextStatus === "claimed" && item.inProgressAt !== null) ||
        (nextStatus === "in_progress" && item.inProgressAt?.getTime() !== nextInProgressAt?.getTime());

      if (needsUpdate) {
        await prisma.fileInstance.deleteMany({ where: { workflowItemId: item.id } });
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            status: nextStatus,
            designerName: designerLabel,
            qcName: null,
            claimedAt: item.claimedAt ?? occurredAt,
            inProgressAt: nextInProgressAt,
            isReverted: false,
            needQcAt: null,
            needQcFileName: null,
            inQcAt: null,
            qcInProgressAt: null,
            completedAt: null,
            completedFileName: null,
            editDurationSeconds: null,
            qcDurationSeconds: null,
            durationInferred: false,
          },
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "need_qc") {
      if (item.status !== "need_qc" || item.needQcFileName !== loc.fileName) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            status: "need_qc",
            needQcFileName: loc.fileName,
            needQcAt: item.needQcAt ?? occurredAt,
            completedAt: null,
            completedFileName: null,
            qcName: null,
            inQcAt: null,
            qcInProgressAt: null,
            qcDurationSeconds: null,
          },
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "qc" && loc.rootFolder) {
      const qcParsed = parseQcFolder(loc.rootFolder);
      const qcName = qcParsed?.folderName ?? loc.rootFolder;
      if (item.status !== "in_qc" && item.status !== "qc_in_progress") {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            status: "in_qc",
            qcName,
            inQcAt: item.inQcAt ?? occurredAt,
            completedAt: null,
            completedFileName: null,
            qcInProgressAt: null,
            qcDurationSeconds: null,
          },
        });
        changed = true;
      } else if (item.qcName?.toLowerCase() !== qcName.toLowerCase()) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: { qcName },
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "ready_to_deliver") {
      if (item.status !== "completed" || item.completedFileName !== loc.fileName) {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            status: "completed",
            completedFileName: loc.fileName,
            completedAt: item.completedAt ?? occurredAt,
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

    await prisma.workflowItem.create({
      data: {
        orderId,
        baseName: file.baseName,
        rawFileName: file.fileName,
        rawRelativePath: file.relativePath,
        extension: getExtension(file.fileName),
        status: "not_started",
      },
    });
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
