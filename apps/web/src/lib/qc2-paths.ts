import fs from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { isClientInventoryRelativePath, shouldIncludeInClientDeliveryTree } from "./folder-utils";

/** Delivery wrapper folder inside the mirrored main-order path under `_Final Done`. */
export const FINAL_DONE_TIFF_FOLDER = "Tiff";

export type DeliveryTreeNode = {
  name: string;
  relativePath: string;
  children: DeliveryTreeNode[];
};

/** Strip production pipeline folders from a captured client delivery tree. */
export function filterClientDeliveryTree(nodes: DeliveryTreeNode[]): DeliveryTreeNode[] {
  const filtered: DeliveryTreeNode[] = [];
  for (const node of nodes) {
    if (!shouldIncludeInClientDeliveryTree(node.name)) continue;
    filtered.push({
      ...node,
      children: filterClientDeliveryTree(node.children ?? []),
    });
  }
  return filtered;
}

/** Normalize a relative folder path to forward slashes without leading/trailing noise. */
export function normalizeRelativeFolderPath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

function isPathInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Mirror the client's main-order location under `_Final Done` using the same
 * drive-relative path (e.g. `2026/ClientA/Main order folder`).
 */
export function resolveMainOrderMirrorRelativePath(
  finalDoneRootPath: string,
  mainFolderPath: string
): string {
  const finalRoot = path.resolve(finalDoneRootPath.trim());
  const mainResolved = path.resolve(mainFolderPath.trim());
  const driveRoot = path.parse(finalRoot).root || path.parse(mainResolved).root;

  if (driveRoot && path.parse(mainResolved).root === driveRoot) {
    const rel = path.relative(driveRoot, mainResolved);
    if (!rel.startsWith("..") && !path.isAbsolute(rel) && rel.length > 0) {
      return normalizeRelativeFolderPath(rel.split(path.sep).join("/"));
    }
  }

  return normalizeRelativeFolderPath(path.basename(mainResolved));
}

/**
 * `_Final Done/.../<mirrored main order folder>/` (without `Tiff`).
 */
export function resolveMainOrderFinalDoneBase(
  finalDoneRootPath: string,
  mainFolderPath: string
): string | null {
  const root = path.resolve(finalDoneRootPath.trim());
  if (!root) return null;

  const mirrorRel = resolveMainOrderMirrorRelativePath(finalDoneRootPath, mainFolderPath);
  const base = mirrorRel
    ? path.resolve(root, ...mirrorRel.split("/"))
    : path.resolve(root, path.basename(mainFolderPath));

  if (!isPathInside(root, base)) return null;
  return base;
}

/** `_Final Done/.../<mirrored main order>/Tiff/`. */
export function resolveTiffRoot(finalDoneRootPath: string, mainFolderPath: string): string | null {
  const base = resolveMainOrderFinalDoneBase(finalDoneRootPath, mainFolderPath);
  if (!base) return null;
  return path.resolve(base, FINAL_DONE_TIFF_FOLDER);
}

/**
 * Path from the main order root to a registered category folder.
 * Example: `folder/Category2` or `Category1`
 */
export function resolveCategoryRelativePath(
  mainFolderPath: string,
  categoryFolderPath: string
): string {
  const rel = path.relative(path.resolve(mainFolderPath), path.resolve(categoryFolderPath));
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Category folder must be inside the main order folder");
  }
  return normalizeRelativeFolderPath(rel.split(path.sep).join("/"));
}

/**
 * Full per-category `_Final Done` folder:
 * `<finalDoneRoot>/<mirrored main>/<Tiff>/<category path under main>/`
 */
export function resolveCategoryFinalDonePath(
  finalDoneRootPath: string,
  mainFolderPath: string,
  categoryRelativePath: string
): string | null {
  const tiffRoot = resolveTiffRoot(finalDoneRootPath, mainFolderPath);
  if (!tiffRoot) return null;

  const categoryRel = normalizeRelativeFolderPath(categoryRelativePath);
  const categoryFolderPath = categoryRel
    ? path.resolve(tiffRoot, ...categoryRel.split("/"))
    : tiffRoot;

  if (!isPathInside(tiffRoot, categoryFolderPath)) return null;
  return categoryFolderPath;
}

/** Create the mirrored main-order folder under `_Final Done` if needed. */
export async function ensureFinalDoneOrderFolder(
  finalDoneRootPath: string,
  mainFolderPath: string
): Promise<string | null> {
  const orderFolderPath = resolveMainOrderFinalDoneBase(finalDoneRootPath, mainFolderPath);
  if (!orderFolderPath) return null;
  await fs.mkdir(orderFolderPath, { recursive: true });
  return orderFolderPath;
}

/** Create the `Tiff` delivery root under the mirrored main-order folder. */
export async function ensureFinalDoneTiffFolder(
  finalDoneRootPath: string,
  mainFolderPath: string
): Promise<string | null> {
  const tiffPath = resolveTiffRoot(finalDoneRootPath, mainFolderPath);
  if (!tiffPath) return null;
  await fs.mkdir(tiffPath, { recursive: true });
  return tiffPath;
}

/** Create the nested category folder under `_Final Done/.../Tiff/...`. */
export async function ensureFinalDoneCategoryFolder(
  finalDoneRootPath: string,
  mainFolderPath: string,
  categoryRelativePath: string
): Promise<string | null> {
  const categoryFolderPath = resolveCategoryFinalDonePath(
    finalDoneRootPath,
    mainFolderPath,
    categoryRelativePath
  );
  if (!categoryFolderPath) return null;

  await fs.mkdir(categoryFolderPath, { recursive: true });
  return categoryFolderPath;
}

/**
 * Mirror the client's main-order directory tree under `_Final Done/.../Tiff/`.
 * Directories only; pipeline folders are excluded via `filterClientDeliveryTree`.
 */
export async function ensureFinalDoneMainOrderTree(
  finalDoneRootPath: string,
  mainFolderPath: string,
  treeNodes: DeliveryTreeNode[]
): Promise<string[]> {
  await ensureFinalDoneOrderFolder(finalDoneRootPath, mainFolderPath);
  const tiffRoot = await ensureFinalDoneTiffFolder(finalDoneRootPath, mainFolderPath);
  if (!tiffRoot) return [];

  const deliveryRoot = tiffRoot;
  const created: string[] = [];

  async function walk(nodes: DeliveryTreeNode[]) {
    for (const node of filterClientDeliveryTree(nodes)) {
      const relative = normalizeRelativeFolderPath(node.relativePath);
      if (!relative || !isClientInventoryRelativePath(relative)) continue;
      const target = path.resolve(deliveryRoot, ...relative.split("/"));
      if (!isPathInside(deliveryRoot, target)) continue;
      await fs.mkdir(target, { recursive: true });
      created.push(relative);
      await walk(node.children ?? []);
    }
  }

  await walk(treeNodes);
  return created;
}

/** Parse `MainOrder.deliveryTreeJson` into tree nodes. */
export function parseDeliveryTreeJson(json: string | null | undefined): DeliveryTreeNode[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as { tree?: DeliveryTreeNode[] };
    return Array.isArray(parsed.tree) ? parsed.tree : [];
  } catch {
    return [];
  }
}

/**
 * Recompute and persist the correct nested `Order.finalDonePath` from registration data.
 * Safe for legacy orders that stored a flat `_Final Done/<main>/<category>` path.
 */
export async function syncOrderFinalDonePath(orderId: string): Promise<string | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      folderPath: true,
      finalDonePath: true,
      mainOrder: {
        select: {
          mainFolderPath: true,
          finalDoneRootPath: true,
          deliveryTreeJson: true,
        },
      },
    },
  });
  if (!order?.mainOrder) {
    return order?.finalDonePath ?? null;
  }

  const { mainOrder } = order;
  if (!mainOrder.finalDoneRootPath) {
    return order.finalDonePath;
  }

  let categoryRelativePath: string;
  try {
    categoryRelativePath = resolveCategoryRelativePath(
      mainOrder.mainFolderPath,
      order.folderPath
    );
  } catch {
    return order.finalDonePath;
  }

  const expectedPath = resolveCategoryFinalDonePath(
    mainOrder.finalDoneRootPath,
    mainOrder.mainFolderPath,
    categoryRelativePath
  );
  if (!expectedPath) return order.finalDonePath;

  const tree = filterClientDeliveryTree(parseDeliveryTreeJson(mainOrder.deliveryTreeJson));
  if (tree.length > 0) {
    await ensureFinalDoneMainOrderTree(
      mainOrder.finalDoneRootPath,
      mainOrder.mainFolderPath,
      tree
    ).catch(() => {});
  }

  if (order.finalDonePath !== expectedPath) {
    await fs.mkdir(expectedPath, { recursive: true });
    await prisma.order.update({
      where: { id: orderId },
      data: { finalDonePath: expectedPath },
    });
  } else {
    await fs.mkdir(expectedPath, { recursive: true }).catch(() => {});
  }

  return expectedPath;
}
