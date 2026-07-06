import {
  designerKeysMatch,
  getBaseName,
  getRelativePathFromOrder,
  isPipelineRootFolder,
  parseDesignerFolder,
} from "./folder-utils";
import { prisma } from "./db";
import type { WorkflowItem } from "@prisma/client";
import { pickAuthoritativeFileLocation, type FileLocKind } from "./file-location";

export function normalizeInventoryPath(relativePath: string): string {
  return relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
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

export function isInventorySourcePath(orderPath: string, filePath: string): boolean {
  return resolveInventoryPathFromFileLocation(orderPath, filePath) !== null;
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

  const items = await prisma.workflowItem.findMany({
    where: { orderId, baseName: { equals: baseName, mode: "insensitive" } },
  });
  if (items.length === 0) {
    return prisma.workflowItem.findFirst({
      where: { orderId, rawFileName: { equals: fileName, mode: "insensitive" } },
    });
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
  const inventoryMatches = basenameMatches.filter((loc) =>
    inventoryPathsMatch(effectiveInventoryPath, loc.relativePath, loc.kind)
  );
  if (inventoryMatches.length > 0) {
    return pickAuthoritativeFileLocation(inventoryMatches);
  }

  if (basenameMatches.length === 1) {
    return pickAuthoritativeFileLocation(basenameMatches);
  }

  const stateMatches = basenameMatches.filter((loc) => {
    switch (loc.kind) {
      case "designer":
        return (
          (item.status === "in_progress" ||
            item.status === "need_correction" ||
            item.status === "not_started" ||
            item.status === "claimed") &&
          !!item.designerName &&
          !!loc.rootFolder &&
          designerKeysMatch(loc.rootFolder, item.designerName)
        );
      case "qc":
        return (
          (item.status === "qc_in_progress" || item.status === "need_qc") &&
          !!item.qcName &&
          !!loc.rootFolder &&
          loc.rootFolder.toLowerCase().includes(item.qcName.toLowerCase())
        );
      case "need_qc":
        return item.status === "need_qc" || item.status === "in_progress";
      case "need_correction":
        return item.status === "need_correction" || item.status === "qc_in_progress";
      case "ready_to_deliver":
        return item.status === "completed" || item.status === "final_qc";
      default:
        return false;
    }
  });

  if (stateMatches.length > 0) {
    return pickAuthoritativeFileLocation(stateMatches);
  }

  return pickAuthoritativeFileLocation(basenameMatches);
}
