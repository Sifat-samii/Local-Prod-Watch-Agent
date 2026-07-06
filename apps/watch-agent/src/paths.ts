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

const EMPLOYEE_FOLDER = /^(.+?)_(\d+)(?:_(.+))?$/i;
const SPECIAL_ACCESS_DESIGNATIONS = new Set([
  "team leader",
  "shift incharge",
  "shift operation manager",
]);

function normalizeEmployeeFolderText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_\-.()]/g, " ")
    .replace(/\s+/g, " ");
}

function isSpecialAccessSuffix(value: string | undefined): boolean {
  return !!value && SPECIAL_ACCESS_DESIGNATIONS.has(normalizeEmployeeFolderText(value));
}

export function isDesignerRootFolder(folderName: string): boolean {
  const match = folderName.trim().match(EMPLOYEE_FOLDER);
  if (!match) return false;
  const designation = match[3]?.trim();
  return !designation || isSpecialAccessSuffix(designation);
}

export function isDesignerFilePath(filePath: string, orderPath: string): boolean {
  const rel = path
    .relative(normalizeOrderPath(orderPath), normalizeOrderPath(filePath))
    .split(path.sep)
    .filter(Boolean);
  if (rel.length < 2) return false;
  return isDesignerRootFolder(rel[0] ?? "");
}

export function isOrderRootFile(orderPath: string, filePath: string): boolean {
  const rel = getRelativePathFromOrder(orderPath, filePath).split("/").filter(Boolean);
  return rel.length === 1;
}

export function isUnderOrderTree(orderPath: string, filePath: string): boolean {
  const rel = path.relative(normalizeOrderPath(orderPath), normalizeOrderPath(filePath));
  return !rel.startsWith("..") && rel.length > 0;
}

const QC_CHECK_FOLDER_REGEX = /^_CH_(.+?)_(\d+)(?:_QC)?$/i;

function normalizeFolderKey(name: string): string {
  return name.trim().toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

export function isNeedQcFolderName(name: string): boolean {
  return normalizeFolderKey(name) === "need qc";
}

export function isQcCheckFolderName(name: string): boolean {
  return QC_CHECK_FOLDER_REGEX.test(name.trim());
}

/** Root pipeline folders and nested QC check folders under _Need_QC. */
export function shouldReportFolderEvent(relativePath: string): boolean {
  if (!relativePath.includes("/")) return true;

  const parts = relativePath.split("/").filter(Boolean);
  if (parts.length === 2 && isNeedQcFolderName(parts[0] ?? "") && isQcCheckFolderName(parts[1] ?? "")) {
    return true;
  }

  return false;
}

