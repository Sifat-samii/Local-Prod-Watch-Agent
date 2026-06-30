import path from "path";
import { IMAGE_EXTENSIONS, type FolderType } from "@production-tracker/shared-types";

const NEED_QC_NAMES = new Set(["need qc", "need_qc"]);
const READY_NAMES = new Set(["ready to deliver"]);

/** Name_ID — letters and digits, any casing (e.g. asif_2312, ASIF_2312). */
const DESIGNER_REGEX = /^([A-Za-z]+)_(\d+)$/i;
const QC_REGEX = /^([A-Za-z]+)_(\d+)_QC$/i;

export function normalizeFolderKey(name: string): string {
  return name.trim().toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ");
}

export function isNeedQcFolder(name: string): boolean {
  return NEED_QC_NAMES.has(normalizeFolderKey(name));
}

export function isReadyToDeliverFolder(name: string): boolean {
  return READY_NAMES.has(normalizeFolderKey(name));
}

export type ParsedDesignerFolder = {
  name: string;
  id: string;
  /** Folder / assignment label as provided (preserves casing). */
  folderName: string;
  /** Lowercase name_id for case-insensitive matching. */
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

export function parseDesignerFolder(name: string): ParsedDesignerFolder | null {
  const trimmed = name.trim();
  const m = trimmed.match(DESIGNER_REGEX);
  if (!m) return null;
  return {
    name: m[1],
    id: m[2],
    folderName: trimmed,
    canonicalKey: `${m[1].toLowerCase()}_${m[2]}`,
  };
}

export function parseQcFolder(name: string): { name: string; id: string; folderName: string; canonicalKey: string } | null {
  const trimmed = name.trim();
  const m = trimmed.match(QC_REGEX);
  if (!m) return null;
  return {
    name: m[1],
    id: m[2],
    folderName: trimmed,
    canonicalKey: `${m[1].toLowerCase()}_${m[2]}`,
  };
}

export function classifyRootFolder(folderName: string): FolderType {
  if (isNeedQcFolder(folderName)) return "need_qc";
  if (isReadyToDeliverFolder(folderName)) return "ready_to_deliver";
  if (parseQcFolder(folderName)) return "qc";
  if (parseDesignerFolder(folderName)) return "designer";
  return "unknown";
}

/** Root-level pipeline folder (designer, QC, Need QC, RTD). */
export function isPipelineRootFolder(folderName: string): boolean {
  return classifyRootFolder(folderName) !== "unknown";
}

export function isValidAssignmentFormat(name: string): boolean {
  return DESIGNER_REGEX.test(name.trim());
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
  const rel = getRelativePathFromOrder(orderPath, filePath);
  const parts = rel.split("/");
  if (parts.length < 2) return null;
  return parts[0];
}

/** File path is inside a designer folder under the order root. */
export function isDesignerFilePath(orderPath: string, filePath: string): boolean {
  const rootSub = getRootSubfolder(orderPath, filePath);
  return !!(rootSub && parseDesignerFolder(rootSub));
}

/** Prefer assigned spelling when folder casing differs. */
export function resolveDesignerLabel(
  folderOrInput: string,
  assignedNames: string[]
): string {
  const match = assignedNames.find((a) => designerKeysMatch(a, folderOrInput));
  return match ?? parseDesignerFolder(folderOrInput)?.folderName ?? folderOrInput.trim();
}
