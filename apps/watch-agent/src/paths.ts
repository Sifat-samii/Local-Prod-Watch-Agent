import path from "path";

/** Normalize paths before comparing (Windows drive letter / slash differences). */
export function normalizeOrderPath(p: string): string {
  return path.resolve(p.trim());
}

export function getRelativePathFromOrder(orderPath: string, fullPath: string): string {
  const rel = path.relative(normalizeOrderPath(orderPath), normalizeOrderPath(fullPath));
  if (rel.startsWith("..")) return rel.split(path.sep).join("/");
  return rel.split(path.sep).join("/");
}

export function getRootSubfolder(orderPath: string, filePath: string): string | null {
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const parts = rel.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  return parts[0] ?? null;
}

const DESIGNER_FOLDER = /^[A-Za-z]+_\d+$/i;

export function isDesignerRootFolder(folderName: string): boolean {
  return DESIGNER_FOLDER.test(folderName.trim());
}

export function isDesignerFilePath(filePath: string, orderPath: string): boolean {
  const rel = path
    .relative(normalizeOrderPath(orderPath), normalizeOrderPath(filePath))
    .split(path.sep)
    .filter(Boolean);
  if (rel.length < 2) return false;
  return isDesignerRootFolder(rel[0] ?? "");
}

export function isQcRootFolder(folderName: string): boolean {
  return /^[A-Za-z]+_\d+_QC$/i.test(folderName.trim());
}

export function isOrderRootFile(orderPath: string, filePath: string): boolean {
  const rel = getRelativePathFromOrder(orderPath, filePath).split("/").filter(Boolean);
  return rel.length === 1;
}

export function isUnderOrderTree(orderPath: string, filePath: string): boolean {
  const rel = path.relative(normalizeOrderPath(orderPath), normalizeOrderPath(filePath));
  return !rel.startsWith("..") && rel.length > 0;
}
