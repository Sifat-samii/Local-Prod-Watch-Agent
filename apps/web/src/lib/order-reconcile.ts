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
  isReadyToDeliverFolder,
  parseDesignerFolder,
  parseQcFolder,
  resolveDesignerLabel,
} from "./folder-utils";
import { prisma } from "./db";
import { recalculateOrderStatus, resetWorkflowItemToNotStarted } from "./workflow-reset";
import { processFolderCreated, processFolderDeleted } from "./state-engine";

type LocKind = "root" | "designer" | "need_qc" | "qc" | "ready_to_deliver" | "unknown";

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

async function scanAllLocatedFiles(orderPath: string): Promise<LocatedFile[]> {
  const results: LocatedFile[] = [];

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
        results.push(classifyLocatedFile(orderPath, full, entry.name));
      }
    }
  }

  await walk(orderPath);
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
  if (locs.length === 0) return null;
  const root = locs.find((l) => l.kind === "root");
  if (root) return root;

  const priority: LocKind[] = ["ready_to_deliver", "qc", "need_qc", "designer", "unknown"];
  for (const kind of priority) {
    const match = locs.find((l) => l.kind === kind);
    if (match) return match;
  }
  return locs[0] ?? null;
}

async function syncRootFoldersFromDisk(orderId: string, orderPath: string, occurredAt: Date) {
  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return;
  }

  const diskNames = new Set<string>();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    diskNames.add(entry.name);
    const folderPath = path.join(orderPath, entry.name);
    await processFolderCreated(orderId, orderPath, entry.name, entry.name, occurredAt);
    void folderPath;
  }

  const dbFolders = await prisma.workflowFolder.findMany({ where: { orderId } });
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
      if (item.status === "claimed") {
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: { status: "in_progress", inProgressAt: item.inProgressAt ?? occurredAt },
        });
        changed = true;
      }
      continue;
    }

    if (loc.kind === "root") {
      if (item.status !== "not_started" || item.designerName || item.qcName) {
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
      const nextStatus = item.status === "in_progress" ? "in_progress" : "claimed";
      const needsUpdate =
        item.status !== nextStatus ||
        !item.designerName ||
        !designerKeysMatch(item.designerName, designerLabel);

      if (needsUpdate) {
        await prisma.fileInstance.deleteMany({ where: { workflowItemId: item.id } });
        await prisma.workflowItem.update({
          where: { id: item.id },
          data: {
            status: nextStatus,
            designerName: designerLabel,
            qcName: null,
            claimedAt: item.claimedAt ?? occurredAt,
            inProgressAt: nextStatus === "in_progress" ? item.inProgressAt ?? occurredAt : null,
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
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    const count = await prisma.workflowItem.count({ where: { orderId } });
    if (order && order.totalImageCount !== count) {
      await prisma.order.update({
        where: { id: orderId },
        data: { totalImageCount: count },
      });
    }
    await recalculateOrderStatus(orderId);
  }

  return changed;
}

export async function reconcileAllOrdersFromDisk(): Promise<number> {
  const orders = await prisma.order.findMany({ select: { id: true, folderPath: true } });
  let synced = 0;
  for (const order of orders) {
    const changed = await reconcileOrderFromDisk(order.id, order.folderPath);
    if (changed) synced += 1;
  }
  return synced;
}
