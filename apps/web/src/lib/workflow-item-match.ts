import {
  baseNameMatch,
  designerKeysMatch,
  getBaseName,
  getNestedQcFolderFromParts,
  getRelativePathFromOrder,
  isNeedCorrectionFolder,
  isNeedQcFolder,
  isOrderRootFile,
  isPipelineRootFolder,
  isReadyToDeliverFolder,
  parseDesignerFolder,
  parseQcFolder,
  qcKeysMatch,
} from "./folder-utils";
import { prisma } from "./db";
import type { FileInstance, WorkflowItem } from "@prisma/client";
import { pickAuthoritativeFileLocation, type FileLocKind } from "./file-location";

export function normalizeInventoryPath(relativePath: string): string {
  return relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Inventory suffix nested under `_Need_QC` (and optional `_CH_*` QC folder). */
export function getNeedQcNestedInventorySuffix(orderPath: string, filePath: string): string | null {
  const rel = normalizeInventoryPath(getRelativePathFromOrder(orderPath, filePath));
  const parts = rel.split("/").filter(Boolean);
  if (parts.length < 2 || !isNeedQcFolder(parts[0] ?? "")) return null;

  let start = 1;
  if (parts[start] && parseQcFolder(parts[start])) start++;
  if (start >= parts.length) return null;
  return parts.slice(start).join("/");
}

/** Resolve a QC In Progress item for a file moved or copied into `_Need_Correction`. */
export async function findQcItemForCorrectionPaste(
  orderId: string,
  fileName: string,
  options?: { orderPath?: string; filePath?: string; fromPath?: string }
): Promise<WorkflowItem | null> {
  const fileLower = fileName.toLowerCase();
  const baseLower = getBaseName(fileName).toLowerCase();

  const qcItems = await prisma.workflowItem.findMany({
    where: { orderId, status: "qc_in_progress", qcName: { not: null } },
    include: { fileInstances: true },
  });
  if (qcItems.length === 0) return null;

  const byInstance = qcItems.find((item) =>
    item.fileInstances.some(
      (inst) => inst.folderType === "qc" && inst.fileName.toLowerCase() === fileLower
    )
  );
  if (byInstance) return byInstance;

  if (options?.orderPath) {
    for (const pathKey of ["fromPath", "filePath"] as const) {
      const locatedPath = options[pathKey];
      if (!locatedPath) continue;

      const invSuffix = getNeedQcNestedInventorySuffix(options.orderPath, locatedPath);
      if (invSuffix) {
        const byInv = await prisma.workflowItem.findUnique({
          where: { orderId_inventoryRelativePath: { orderId, inventoryRelativePath: invSuffix } },
        });
        if (byInv?.status === "qc_in_progress") return byInv;
      }

      const byLookup = await findWorkflowItemForFile(orderId, fileName, {
        orderPath: options.orderPath,
        filePath: locatedPath,
        status: "qc_in_progress",
      });
      if (byLookup?.status === "qc_in_progress") return byLookup;
    }
  }

  const byQcFileName = qcItems.find((item) => {
    const qcFile = item.needQcFileName ?? item.rawFileName;
    return qcFile.toLowerCase() === fileLower;
  });
  if (byQcFileName) return byQcFileName;

  const baseMatches = qcItems.filter((item) => item.baseName.toLowerCase() === baseLower);
  if (baseMatches.length === 1) return baseMatches[0]!;

  return null;
}

export type QcDonePasteMatch = {
  item: WorkflowItem;
  qcName: string | null;
  qcInProgressAt: Date | null;
  recoveredFromRevert: boolean;
};

type WorkflowItemWithInstances = WorkflowItem & { fileInstances: FileInstance[] };

function buildQcDonePasteMatch(
  item: WorkflowItemWithInstances | WorkflowItem,
  recoveredFromRevert = false,
  fallbackQcName: string | null = null
): QcDonePasteMatch {
  const instances = "fileInstances" in item ? item.fileInstances : [];
  const latestQcInstance = instances.find((inst) => inst.folderType === "qc" && inst.qcName);
  return {
    item,
    qcName: item.qcName ?? latestQcInstance?.qcName ?? fallbackQcName,
    qcInProgressAt: item.qcInProgressAt ?? item.inQcAt,
    recoveredFromRevert,
  };
}

function uniqueQcDoneCandidate(
  items: WorkflowItemWithInstances[],
  predicate: (item: WorkflowItemWithInstances) => boolean
): WorkflowItemWithInstances | null {
  const matches = items.filter(predicate);
  return matches.length === 1 ? matches[0]! : null;
}

/** Resolve the workflow item for a file landing in `_QC_Done`. */
export async function findQcItemForQcDonePaste(
  orderId: string,
  fileName: string,
  options?: { orderPath?: string; filePath?: string; fromPath?: string }
): Promise<QcDonePasteMatch | null> {
  const fileLower = fileName.toLowerCase();
  const baseLower = getBaseName(fileName).toLowerCase();

  const items = await prisma.workflowItem.findMany({
    where: { orderId },
    include: { fileInstances: true },
  });

  if (options?.orderPath && options.fromPath) {
    const fromRel = normalizeInventoryPath(getRelativePathFromOrder(options.orderPath, options.fromPath));
    const byFromInstance = items.find((item) =>
      item.fileInstances.some(
        (inst) => inst.folderType === "qc" && inst.relativePath === fromRel
      )
    );
    if (byFromInstance) {
      return buildQcDonePasteMatch(byFromInstance);
    }
  }

  if (options?.orderPath) {
    for (const pathKey of ["filePath", "fromPath"] as const) {
      const locatedPath = options[pathKey];
      if (!locatedPath) continue;

      const invPath = resolveItemInventoryPathFromLocatedFile(options.orderPath, locatedPath);
      if (!invPath) continue;

      const byInv = items.find((item) =>
        inventoryPathRefersToSameFile(getEffectiveInventoryPath(item), invPath)
      );
      if (byInv) return buildQcDonePasteMatch(byInv);
    }
  }

  const byQcDoneInstance = uniqueQcDoneCandidate(items, (item) =>
    item.fileInstances.some(
      (inst) => inst.folderType === "qc_done" && inst.fileName.toLowerCase() === fileLower
    )
  );
  if (byQcDoneInstance) return buildQcDonePasteMatch(byQcDoneInstance);

  const byInstance = uniqueQcDoneCandidate(items, (item) =>
    item.fileInstances.some(
      (inst) => inst.folderType === "qc" && inst.fileName.toLowerCase() === fileLower
    )
  );
  if (byInstance) return buildQcDonePasteMatch(byInstance);

  const byQcFolderBaseName = uniqueQcDoneCandidate(items, (item) =>
    item.fileInstances.some(
      (inst) => inst.folderType === "qc" && getBaseName(inst.fileName).toLowerCase() === baseLower
    )
  );
  if (byQcFolderBaseName) return buildQcDonePasteMatch(byQcFolderBaseName);

  const byKnownFileName = uniqueQcDoneCandidate(items, (item) => {
    const knownNames = [
      item.needQcFileName,
      item.completedFileName,
      item.finalQcFileName,
      item.deliveryFileName,
      item.rawFileName,
    ].filter(Boolean);
    return knownNames.some((known) => known!.toLowerCase() === fileLower);
  });
  if (byKnownFileName) return buildQcDonePasteMatch(byKnownFileName);

  const byQcFileBaseName = uniqueQcDoneCandidate(items, (item) => {
    const qcFile = item.needQcFileName ?? item.rawFileName;
    return getBaseName(qcFile).toLowerCase() === baseLower;
  });
  if (byQcFileBaseName) return buildQcDonePasteMatch(byQcFileBaseName);

  if (options?.orderPath) {
    for (const pathKey of ["fromPath", "filePath"] as const) {
      const locatedPath = options[pathKey];
      if (!locatedPath) continue;

      const invSuffix = getNeedQcNestedInventorySuffix(options.orderPath, locatedPath);
      if (invSuffix) {
        const byInv = await prisma.workflowItem.findUnique({
          where: { orderId_inventoryRelativePath: { orderId, inventoryRelativePath: invSuffix } },
        });
        if (byInv) return buildQcDonePasteMatch(byInv);
      }

    }
  }

  const baseMatch = uniqueQcDoneCandidate(items, (item) => item.baseName.toLowerCase() === baseLower);
  if (baseMatch) return buildQcDonePasteMatch(baseMatch);

  const needQcCandidates = await prisma.workflowItem.findMany({
    where: { orderId, status: "need_qc", baseName: getBaseName(fileName) },
  });
  for (const candidate of needQcCandidates) {
    const revertFlag = await prisma.fileFlag.findFirst({
      where: { orderId, workflowItemId: candidate.id, flagType: "qc_revert" },
    });
    if (!revertFlag || !candidate.designerName) continue;

    const revertLog = await prisma.fileRevertLog.findFirst({
      where: { workflowItemId: candidate.id, revertType: "qc" },
      orderBy: { occurredAt: "desc" },
    });
    const qcName = revertLog?.revertedByDesigner;
    if (!qcName) continue;

    return buildQcDonePasteMatch(candidate, true, qcName);
  }

  return null;
}


/** Path segments after the designer root folder, e.g. `Batch A/photo.jpg`. */
export function getDesignerInventorySuffix(relativePath: string): string | null {
  const parts = normalizeInventoryPath(relativePath).split("/").filter(Boolean);
  if (parts.length < 2) return null;
  if (!parseDesignerFolder(parts[0] ?? "")) return null;
  return parts.slice(1).join("/");
}

/** Inventory path for a file at its current location (source tree or designer subfolder copy). */
export function resolveInventoryPathFromFileLocation(
  orderPath: string,
  filePath: string
): string | null {
  const rel = normalizeInventoryPath(getRelativePathFromOrder(orderPath, filePath));
  const designerSuffix = getDesignerInventorySuffix(rel);
  if (designerSuffix) return designerSuffix;

  const parts = rel.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const root = parts[0] ?? "";
  if (isPipelineRootFolder(root) || parseDesignerFolder(root)) return null;
  return rel;
}

/** True when the file sits in the order root or a non-pipeline source subfolder. */
export function isInventorySourcePath(orderPath: string, filePath: string): boolean {
  if (isOrderRootFile(orderPath, filePath)) return true;

  const rel = normalizeInventoryPath(getRelativePathFromOrder(orderPath, filePath));
  const parts = rel.split("/").filter(Boolean);
  if (parts.length < 2) return false;

  const root = parts[0] ?? "";
  if (isPipelineRootFolder(root) || parseDesignerFolder(root)) return false;
  return true;
}

export function getEffectiveInventoryPath(item: {
  inventoryRelativePath: string;
  rawRelativePath: string;
}): string {
  const path = item.inventoryRelativePath?.trim() || item.rawRelativePath;
  return normalizeInventoryPath(path);
}

/** Compare inventory paths, allowing extension differences on the filename. */
export function inventoryPathRefersToSameFile(a: string, b: string): boolean {
  const normA = normalizeInventoryPath(a);
  const normB = normalizeInventoryPath(b);
  if (normA === normB) return true;

  const fileA = normA.split("/").pop() ?? normA;
  const fileB = normB.split("/").pop() ?? normB;
  if (!baseNameMatch(fileA, fileB)) return false;

  const dirA = normA.includes("/") ? normA.slice(0, normA.lastIndexOf("/")) : "";
  const dirB = normB.includes("/") ? normB.slice(0, normB.lastIndexOf("/")) : "";
  return dirA === dirB;
}

/** Map a pipeline or inventory file location back to its inventory-relative path. */
export function extractInventoryRelativePath(relativePath: string, kind: FileLocKind): string | null {
  const normalized = normalizeInventoryPath(relativePath);
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length === 0) return null;

  switch (kind) {
    case "root":
    case "inventory":
      return normalized;
    case "designer":
      return getDesignerInventorySuffix(normalized);
    case "need_qc": {
      if (!isNeedQcFolder(parts[0] ?? "")) return null;
      let idx = 1;
      if (parts[idx] && parseQcFolder(parts[idx]!)) idx++;
      if (idx >= parts.length) return null;
      return parts.slice(idx).join("/");
    }
    case "qc": {
      const nestedQcFolder = getNestedQcFolderFromParts(parts);
      if (!nestedQcFolder || !isNeedQcFolder(parts[0] ?? "")) return null;
      const qcIdx = parts.indexOf(nestedQcFolder);
      if (qcIdx < 0 || qcIdx + 1 >= parts.length) return null;
      return parts.slice(qcIdx + 1).join("/");
    }
    case "need_correction": {
      if (!isNeedCorrectionFolder(parts[0] ?? "")) return null;
      if (parts.length < 2) return null;
      return parts.slice(1).join("/");
    }
    case "ready_to_deliver": {
      if (!isReadyToDeliverFolder(parts[0] ?? "")) return null;
      if (parts.length < 2) return null;
      return parts.slice(1).join("/");
    }
    default:
      return null;
  }
}

/** Resolve the inventory path for a file at its current on-disk location. */
export function resolveItemInventoryPathFromLocatedFile(
  orderPath: string,
  filePath: string
): string | null {
  const fromSource = resolveInventoryPathFromFileLocation(orderPath, filePath);
  if (fromSource) return fromSource;

  const rel = normalizeInventoryPath(getRelativePathFromOrder(orderPath, filePath));
  const parts = rel.split("/").filter(Boolean);
  const root = parts[0] ?? "";

  const needQcSuffix = getNeedQcNestedInventorySuffix(orderPath, filePath);
  if (needQcSuffix) return needQcSuffix;

  if (getNestedQcFolderFromParts(parts)) {
    return extractInventoryRelativePath(rel, "qc");
  }
  if (isNeedQcFolder(root)) {
    return extractInventoryRelativePath(rel, "need_qc");
  }
  if (isNeedCorrectionFolder(root)) {
    return extractInventoryRelativePath(rel, "need_correction");
  }
  if (isReadyToDeliverFolder(root)) {
    return extractInventoryRelativePath(rel, "ready_to_deliver");
  }

  return null;
}

export function inventoryPathsMatch(
  itemInventoryPath: string,
  locatedRelativePath: string,
  locatedKind: FileLocKind
): boolean {
  const locatedInventoryPath = extractInventoryRelativePath(locatedRelativePath, locatedKind);
  if (!locatedInventoryPath) return false;
  return inventoryPathRefersToSameFile(itemInventoryPath, locatedInventoryPath);
}

export type FindWorkflowItemOptions = {
  orderPath?: string;
  filePath?: string;
  fromPath?: string;
  designerName?: string | null;
  status?: string | string[];
};

async function findItemsByBaseName(orderId: string, baseName: string) {
  const baseLower = baseName.toLowerCase();
  const items = await prisma.workflowItem.findMany({ where: { orderId } });
  return items.filter((item) => item.baseName.toLowerCase() === baseLower);
}

export async function countItemsByBaseName(orderId: string, baseName: string) {
  return findItemsByBaseName(orderId, baseName).then((items) => items.length);
}

export async function findWorkflowItemForFile(
  orderId: string,
  fileName: string,
  options?: FindWorkflowItemOptions
): Promise<WorkflowItem | null> {
  const baseName = getBaseName(fileName);

  for (const pathKey of ["filePath", "fromPath"] as const) {
    const locatedPath = options?.[pathKey];
    if (options?.orderPath && locatedPath) {
      const invPath = resolveItemInventoryPathFromLocatedFile(options.orderPath, locatedPath);
      if (invPath) {
        const byInv = await prisma.workflowItem.findUnique({
          where: { orderId_inventoryRelativePath: { orderId, inventoryRelativePath: invPath } },
        });
        if (byInv) return byInv;

        const items = await prisma.workflowItem.findMany({ where: { orderId } });
        const match = items.find((item) =>
          inventoryPathRefersToSameFile(getEffectiveInventoryPath(item), invPath)
        );
        if (match) return match;
      }
    }
  }

  const items = await findItemsByBaseName(orderId, baseName);
  if (items.length === 0) {
    const fileLower = fileName.toLowerCase();
    return (
      (await prisma.workflowItem.findMany({ where: { orderId } })).find(
        (item) => item.rawFileName.toLowerCase() === fileLower
      ) ?? null
    );
  }
  if (items.length === 1) return items[0]!;

  if (options?.designerName) {
    const match = items.find(
      (i) => i.designerName && designerKeysMatch(i.designerName, options.designerName!)
    );
    if (match) return match;
  }

  if (options?.status) {
    const statuses = Array.isArray(options.status) ? options.status : [options.status];
    const match = items.find((i) => statuses.includes(i.status));
    if (match) return match;
  }

  if (items.length > 1 && options?.orderPath) {
    for (const pathKey of ["filePath", "fromPath"] as const) {
      const locatedPath = options[pathKey];
      if (!locatedPath) continue;
      const invPath = resolveItemInventoryPathFromLocatedFile(options.orderPath, locatedPath);
      if (!invPath) continue;
      const match = items.find((item) =>
        inventoryPathRefersToSameFile(getEffectiveInventoryPath(item), invPath)
      );
      if (match) return match;
    }
  }

  return items[0] ?? null;
}

export interface LocatedFileLike {
  relativePath: string;
  fileName: string;
  baseName: string;
  kind: FileLocKind;
  rootFolder: string | null;
}

function pipelineLocationBelongsToItem(
  item: Pick<WorkflowItem, "status" | "designerName" | "qcName">,
  loc: LocatedFileLike
): boolean {
  switch (loc.kind) {
    case "designer":
      return (
        !!item.designerName &&
        !!loc.rootFolder &&
        designerKeysMatch(loc.rootFolder, item.designerName) &&
        (item.status === "in_progress" ||
          item.status === "need_correction" ||
          item.status === "not_started" ||
          item.status === "claimed")
      );
    case "need_qc":
      return (
        item.status === "need_qc" ||
        item.status === "in_progress" ||
        item.status === "qc_in_progress"
      );
    case "qc":
      if (!(item.status === "qc_in_progress" || item.status === "need_qc")) return false;
      if (!loc.rootFolder) return false;
      if (!item.qcName) return true;
      return qcKeysMatch(loc.rootFolder, item.qcName);
    case "need_correction":
      return item.status === "need_correction" || item.status === "qc_in_progress";
    case "ready_to_deliver":
      return true;
    default:
      return false;
  }
}

/** When a correction item exists in both _Need_Correction and a designer folder, prefer designer for pickup. */
function pickBestLocationForItem(
  item: Pick<WorkflowItem, "status">,
  locs: LocatedFileLike[]
): LocatedFileLike | null {
  if (locs.length === 0) return null;
  if (item.status === "need_correction") {
    const hasNeedCorrection = locs.some((loc) => loc.kind === "need_correction");
    const designerLoc = locs.find((loc) => loc.kind === "designer");
    if (hasNeedCorrection && designerLoc) return designerLoc;
  }
  return pickAuthoritativeFileLocation(locs);
}

export function findBestLocationForItem(
  item: Pick<
    WorkflowItem,
    "baseName" | "inventoryRelativePath" | "rawRelativePath" | "status" | "designerName" | "qcName"
  >,
  located: LocatedFileLike[]
): LocatedFileLike | null {
  const baseLower = item.baseName.toLowerCase();
  const basenameMatches = located.filter((loc) => loc.baseName.toLowerCase() === baseLower);
  if (basenameMatches.length === 0) return null;

  const effectiveInventoryPath = getEffectiveInventoryPath(item);

  const pipelineBelonging = basenameMatches.filter((loc) =>
    pipelineLocationBelongsToItem(item, loc)
  );
  if (pipelineBelonging.length > 0) {
    const pipelineInventoryMatches = pipelineBelonging.filter((loc) =>
      inventoryPathsMatch(effectiveInventoryPath, loc.relativePath, loc.kind)
    );
    if (pipelineInventoryMatches.length > 0) {
      return pickBestLocationForItem(item, pipelineInventoryMatches);
    }
    if (pipelineBelonging.length === 1) {
      return pickBestLocationForItem(item, pipelineBelonging);
    }
  }

  const inventoryMatches = basenameMatches.filter((loc) =>
    inventoryPathsMatch(effectiveInventoryPath, loc.relativePath, loc.kind)
  );
  if (inventoryMatches.length > 0) {
    return pickBestLocationForItem(item, inventoryMatches);
  }

  const itemCandidates = basenameMatches.filter(
    (loc) =>
      inventoryPathsMatch(effectiveInventoryPath, loc.relativePath, loc.kind) ||
      pipelineLocationBelongsToItem(item, loc)
  );

  if (itemCandidates.length > 0) {
    return pickBestLocationForItem(item, itemCandidates);
  }

  if (basenameMatches.length === 1) {
    const sole = basenameMatches[0]!;
    if (
      item.status === "not_started" &&
      sole.kind !== "root" &&
      sole.kind !== "inventory"
    ) {
      return null;
    }
    return pickBestLocationForItem(item, basenameMatches);
  }

  if (item.designerName) {
    const designerMatches = basenameMatches.filter(
      (loc) =>
        loc.kind === "designer" &&
        loc.rootFolder &&
        designerKeysMatch(item.designerName!, loc.rootFolder)
    );
    if (designerMatches.length === 1) {
      return pickBestLocationForItem(item, designerMatches);
    }
  }

  if (item.qcName) {
    const qcMatches = basenameMatches.filter(
      (loc) => loc.kind === "qc" && loc.rootFolder && qcKeysMatch(item.qcName!, loc.rootFolder)
    );
    if (qcMatches.length === 1) {
      return pickBestLocationForItem(item, qcMatches);
    }
  }

  return null;
}
