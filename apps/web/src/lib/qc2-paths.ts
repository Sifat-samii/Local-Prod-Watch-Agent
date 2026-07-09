import fs from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { isClientInventoryRelativePath, shouldIncludeInClientDeliveryTree } from "./folder-utils";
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
 * Path from the main order root to a registered category folder.
 * Example: `ClientA/Season2026/Category1`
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
 * `<finalDoneRoot>/<main order name>/<category path under main>/`
 */
export function resolveCategoryFinalDonePath(
  finalDoneRootPath: string,
  mainFolderName: string,
  categoryRelativePath: string
): string | null {
  const root = path.resolve(finalDoneRootPath.trim());
  const mainName = mainFolderName.trim();
  if (!root || !mainName) return null;

  const mainFolderPath = path.resolve(root, mainName);
  if (path.dirname(mainFolderPath) !== root) return null;

  const categoryRel = normalizeRelativeFolderPath(categoryRelativePath);
  const categoryFolderPath = categoryRel
    ? path.resolve(mainFolderPath, ...categoryRel.split("/"))
    : mainFolderPath;

  if (!isPathInside(mainFolderPath, categoryFolderPath)) return null;
  return categoryFolderPath;
}

/** Create `_Final Done/<main order name>/` if needed. */
export async function ensureFinalDoneOrderFolder(
  finalDoneRootPath: string,
  mainOrderName: string
): Promise<string | null> {
  const root = path.resolve(finalDoneRootPath.trim());
  const name = mainOrderName.trim();
  if (!root || !name) return null;

  const orderFolderPath = path.resolve(root, name);
  if (path.dirname(orderFolderPath) !== root) return null;
  await fs.mkdir(orderFolderPath, { recursive: true });
  return orderFolderPath;
}

/** Create the nested category folder under `_Final Done/<main>/...`. */
export async function ensureFinalDoneCategoryFolder(
  finalDoneRootPath: string,
  mainOrderName: string,
  categoryRelativePath: string
): Promise<string | null> {
  const categoryFolderPath = resolveCategoryFinalDonePath(
    finalDoneRootPath,
    mainOrderName,
    categoryRelativePath
  );
  if (!categoryFolderPath) return null;

  await fs.mkdir(categoryFolderPath, { recursive: true });
  return categoryFolderPath;
}

/**
 * Mirror the client's main-order directory tree under `_Final Done/<main>/`.
 * Directories only; category workflow folders (`_Need_QC`, etc.) are excluded at capture time.
 */
export async function ensureFinalDoneMainOrderTree(
  finalDoneRootPath: string,
  mainFolderName: string,
  treeNodes: DeliveryTreeNode[]
): Promise<string[]> {
  const mainFolderPath = await ensureFinalDoneOrderFolder(finalDoneRootPath, mainFolderName);
  if (!mainFolderPath) return [];

  const finalDoneMainPath = mainFolderPath;
  const created: string[] = [];

  async function walk(nodes: DeliveryTreeNode[]) {
    for (const node of filterClientDeliveryTree(nodes)) {
      const relative = normalizeRelativeFolderPath(node.relativePath);
      if (!relative || !isClientInventoryRelativePath(relative)) continue;
      const target = path.resolve(finalDoneMainPath, ...relative.split("/"));
      if (!isPathInside(finalDoneMainPath, target)) continue;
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
          mainFolderName: true,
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
  const finalDoneRootPath = mainOrder.finalDoneRootPath;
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
    finalDoneRootPath,
    mainOrder.mainFolderName,
    categoryRelativePath
  );
  if (!expectedPath) return order.finalDonePath;

  const tree = filterClientDeliveryTree(parseDeliveryTreeJson(mainOrder.deliveryTreeJson));
  if (tree.length > 0) {
    await ensureFinalDoneMainOrderTree(
      finalDoneRootPath,
      mainOrder.mainFolderName,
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
