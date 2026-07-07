import {
  designerKeysMatch,
  getBaseName,
  getRelativePathFromOrder,
  isNeedQcFolder,
  isOrderRootFile,
  isPipelineRootFolder,
  parseDesignerFolder,
  parseQcFolder,
  qcKeysMatch,
} from "./folder-utils";
import { prisma } from "./db";
import type { WorkflowItem } from "@prisma/client";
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

export function inventoryPathsMatch(
  itemInventoryPath: string,
  locatedRelativePath: string,
  locatedKind: FileLocKind
): boolean {
  const normalizedItem = normalizeInventoryPath(itemInventoryPath);
  const normalizedLoc = normalizeInventoryPath(locatedRelativePath);
  if (normalizedLoc === normalizedItem) return true;
  if (locatedKind === "designer") {
    return getDesignerInventorySuffix(normalizedLoc) === normalizedItem;
  }
  return false;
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
      const invPath = resolveInventoryPathFromFileLocation(options.orderPath, locatedPath);
      if (invPath) {
        const byInv = await prisma.workflowItem.findUnique({
          where: { orderId_inventoryRelativePath: { orderId, inventoryRelativePath: invPath } },
        });
        if (byInv) return byInv;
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
      return (
        item.status === "completed" ||
        item.status === "final_qc" ||
        item.status === "qc_in_progress"
      );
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
  const itemCandidates = basenameMatches.filter(
    (loc) =>
      inventoryPathsMatch(effectiveInventoryPath, loc.relativePath, loc.kind) ||
      pipelineLocationBelongsToItem(item, loc)
  );

  if (itemCandidates.length > 0) {
    return pickBestLocationForItem(item, itemCandidates);
  }

  if (basenameMatches.length === 1) {
    return pickBestLocationForItem(item, basenameMatches);
  }

  return null;
}
