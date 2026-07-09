import path from "path";
import { IMAGE_EXTENSIONS, type FolderType } from "@production-tracker/shared-types";

const NEED_QC_NAMES = new Set(["need qc"]);
const NEED_CORRECTION_NAMES = new Set(["need correction"]);
const QC_DONE_NAMES = new Set(["qc done", "done"]);
const FINAL_DONE_NAMES = new Set(["final done"]);
const CONTENT_IGNORE_FOLDER_NAMES = new Set(["notes", "dont touch", "don't touch"]);

/** Name_ID with optional role suffix, any casing (e.g. Abul Kalam_1474). */
const EMPLOYEE_FOLDER_REGEX = /^(.+?)_(\d+)(?:_(.+))?$/i;
const QC_CHECK_FOLDER_REGEX = /^_CH_(.+?)_(\d+)(?:_QC)?$/i;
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

export function normalizeFolderKey(name: string): string {
  return name.trim().toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

export function isNeedQcFolder(name: string): boolean {
  return NEED_QC_NAMES.has(normalizeFolderKey(name));
}

export function isNeedCorrectionFolder(name: string): boolean {
  return NEED_CORRECTION_NAMES.has(normalizeFolderKey(name));
}

export function isReadyToDeliverFolder(name: string): boolean {
  return QC_DONE_NAMES.has(normalizeFolderKey(name));
}

export function isQcDoneFolder(name: string): boolean {
  return QC_DONE_NAMES.has(normalizeFolderKey(name));
}

export function isFinalDoneFolder(name: string): boolean {
  return FINAL_DONE_NAMES.has(normalizeFolderKey(name));
}

export type ParsedDesignerFolder = {
  name: string;
  id: string;
  designation?: string;
  /** Folder / assignment label as provided (preserves casing). */
  folderName: string;
  /** Employee ID for case-insensitive/spacing-insensitive matching. */
  canonicalKey: string;
};

export function designerCanonicalKey(input: string): string | null {
  const parsed = parseDesignerFolder(input);
  return parsed?.canonicalKey ?? null;
}

export function designerKeysMatch(a: string, b: string): boolean {
  const ka = designerCanonicalKey(a);
  const kb = designerCanonicalKey(b);
  return !!ka && ka === kb;
}

export function qcKeysMatch(a: string, b: string): boolean {
  const ka = parseQcFolder(a)?.canonicalKey;
  const kb = parseQcFolder(b)?.canonicalKey;
  return !!ka && ka === kb;
}

export function parseDesignerFolder(name: string): ParsedDesignerFolder | null {
  const trimmed = name.trim();
  if (/^_CH_/i.test(trimmed)) return null;
  const m = trimmed.match(EMPLOYEE_FOLDER_REGEX);
  if (!m) return null;
  const designation = m[3]?.trim();
  if (designation && !isSpecialAccessSuffix(designation)) return null;
  return {
    name: m[1].trim(),
    id: m[2],
    designation,
    folderName: trimmed,
    canonicalKey: m[2],
  };
}

export function parseQcFolder(name: string): { name: string; id: string; designation: string; folderName: string; canonicalKey: string } | null {
  const trimmed = name.trim();
  const qcCheck = trimmed.match(QC_CHECK_FOLDER_REGEX);
  if (qcCheck) {
    return {
      name: qcCheck[1].trim(),
      id: qcCheck[2],
      designation: "QC",
      folderName: trimmed,
      canonicalKey: qcCheck[2],
    };
  }

  const m = trimmed.match(EMPLOYEE_FOLDER_REGEX);
  if (!m) return null;
  const designation = m[3]?.trim();
  if (!designation) return null;
  const normalizedDesignation = normalizeEmployeeFolderText(designation);
  if (normalizedDesignation !== "qc" && !isSpecialAccessSuffix(designation)) return null;
  return {
    name: m[1].trim(),
    id: m[2],
    designation,
    folderName: trimmed,
    canonicalKey: m[2],
  };
}

export function toQcCheckFolderName(qcName: string): string | null {
  const parsed = parseQcFolder(qcName);
  if (!parsed) return null;
  return `_CH_${parsed.name}_${parsed.id}_QC`;
}

export function classifyRootFolder(folderName: string): FolderType {
  if (isNeedQcFolder(folderName)) return "need_qc";
  if (isNeedCorrectionFolder(folderName)) return "need_correction";
  if (isQcDoneFolder(folderName)) return "qc_done";
  if (isFinalDoneFolder(folderName)) return "final_qc";
  const qcFolder = parseQcFolder(folderName);
  if (qcFolder && normalizeEmployeeFolderText(qcFolder.designation) === "qc") return "qc";
  if (parseDesignerFolder(folderName)) return "designer";
  if (qcFolder) return "qc";
  return "unknown";
}

/** Root-level pipeline folder (designer, QC, Need QC, RTD). */
export function isPipelineRootFolder(folderName: string): boolean {
  return classifyRootFolder(folderName) !== "unknown";
}

export function shouldIncludeInClientDeliveryTree(folderName: string): boolean {
  const key = normalizeFolderKey(folderName);
  return !CONTENT_IGNORE_FOLDER_NAMES.has(key) && !isPipelineRootFolder(folderName);
}

export function isClientInventoryRelativePath(relativePath: string): boolean {
  const parts = relativePath.split(/[/\\]/).filter(Boolean);
  return parts.length > 0 && parts.every(shouldIncludeInClientDeliveryTree);
}

export function isValidAssignmentFormat(name: string): boolean {
  return !!parseDesignerFolder(name);
}

export function isValidQcAssignmentFormat(name: string): boolean {
  return !!parseQcFolder(name);
}

export function getBaseName(fileName: string): string {
  return path.parse(fileName).name;
}

export function getExtension(fileName: string): string {
  return path.parse(fileName).ext.replace(/^\./, "").toLowerCase();
}

export function isImageFile(fileName: string): boolean {
  return IMAGE_EXTENSIONS.has(getExtension(fileName));
}

export function fullFileNameMatch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function baseNameMatch(a: string, b: string): boolean {
  return getBaseName(a).toLowerCase() === getBaseName(b).toLowerCase();
}

export function isUnderExcludedFolder(relativePath: string): boolean {
  const parts = relativePath.split(/[/\\]/);
  for (const part of parts.slice(0, -1)) {
    if (CONTENT_IGNORE_FOLDER_NAMES.has(normalizeFolderKey(part))) return true;
    const type = classifyRootFolder(part);
    if (type !== "unknown") return true;
    if (parseDesignerFolder(part) || parseQcFolder(part)) return true;
  }
  return false;
}

export function getRelativePathFromOrder(orderPath: string, fullPath: string): string {
  const rel = path.relative(path.resolve(orderPath), path.resolve(fullPath));
  return rel.split(path.sep).join("/");
}

export function getRelativePathPartsFromOrder(orderPath: string, fullPath: string): string[] {
  return getRelativePathFromOrder(orderPath, fullPath).split("/").filter(Boolean);
}

export function getNestedQcFolderFromParts(parts: string[]): string | null {
  if (parts.length < 3) return null;
  if (!isNeedQcFolder(parts[0])) return null;
  return parseQcFolder(parts[1])?.folderName ?? null;
}

export function getNestedQcFolderFromPath(orderPath: string, filePath: string): string | null {
  return getNestedQcFolderFromParts(getRelativePathPartsFromOrder(orderPath, filePath));
}

export function isDirectNeedQcFilePath(orderPath: string, filePath: string): boolean {
  const parts = getRelativePathPartsFromOrder(orderPath, filePath);
  return parts.length === 2 && isNeedQcFolder(parts[0]);
}

export function getFolderNameFromPath(filePath: string): string {
  return path.basename(path.dirname(filePath));
}

export function isDirectChildOfOrder(orderPath: string, filePath: string): boolean {
  return isOrderRootFile(orderPath, filePath);
}

/** Image file sitting directly in the order root (not inside any subfolder). */
export function isOrderRootFile(orderPath: string, filePath: string): boolean {
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const parts = rel.split("/").filter(Boolean);
  return parts.length === 1;
}

export function getRootSubfolder(orderPath: string, filePath: string): string | null {
  const parts = getRelativePathPartsFromOrder(orderPath, filePath);
  if (parts.length < 2) return null;
  return parts[0];
}

/** File path is inside a designer folder under the order root. */
export function isDesignerFilePath(orderPath: string, filePath: string): boolean {
  const rootSub = getRootSubfolder(orderPath, filePath);
  return !!(rootSub && parseDesignerFolder(rootSub));
}

/** Image file sitting directly in a designer folder root (not in a subfolder). */
export function isDesignerRootFilePath(orderPath: string, filePath: string): boolean {
  const parts = getRelativePathPartsFromOrder(orderPath, filePath);
  return parts.length === 2 && !!parseDesignerFolder(parts[0] ?? "");
}

export function getDesignerFolderFromPath(orderPath: string, filePath: string): string | null {
  const parts = getRelativePathPartsFromOrder(orderPath, filePath);
  if (parts.length < 2) return null;
  return parseDesignerFolder(parts[0] ?? "") ? parts[0]! : null;
}

/** Prefer assigned spelling when folder casing differs. */
export function resolveDesignerLabel(
  folderOrInput: string,
  assignedNames: string[]
): string {
  const match = assignedNames.find((a) => designerKeysMatch(a, folderOrInput));
  return match ?? parseDesignerFolder(folderOrInput)?.folderName ?? folderOrInput.trim();
}
