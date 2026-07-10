import {
  isCategoryQcComplete,
  type WorkflowItemProgressInput,
} from "./order-progress";
import { hasEffectiveWrongFolderStatus } from "./wrong-folder-recovery";

/**
 * QC2 delivery: pure logic for arranging QC-Completed files from `_QC_Done`
 * into the client's original folder layout under `_Final Done/.../Tiff/<category>/`.
 *
 * This module has no filesystem or database side effects so it can be unit
 * tested in isolation. Filesystem orchestration lives in `qc2-arrange.ts`.
 */

export type Qc2ArrangeMode = "dry_run" | "execute";

/** A physical image file discovered inside an order's `_QC_Done` folder. */
export interface QcDoneScanEntry {
  fileName: string;
  baseName: string;
  /** Path relative to the `_QC_Done` root (forward slashes). */
  relativePath: string;
  fullPath: string;
}

/** Minimal workflow item shape needed to plan a delivery move. */
export interface WorkflowItemArrangeInput {
  id: string;
  baseName: string;
  inventoryRelativePath: string | null;
  rawRelativePath: string;
  status: string;
  hasFinalQc: boolean;
  hasWrongFolderStatus: boolean;
  completedFileName: string | null;
  extension: string;
}

export interface Qc2PreflightIssue {
  code: string;
  message: string;
  itemId?: string;
  baseName?: string;
}

export interface Qc2PreflightResult {
  ok: boolean;
  blockers: Qc2PreflightIssue[];
  warnings: Qc2PreflightIssue[];
  totalItems: number;
  completedItems: number;
  alreadyArrangedItems: number;
  pendingItems: number;
}

export interface PlannedMove {
  itemId: string;
  baseName: string;
  sourceRelativePath: string;
  sourceFullPath: string;
  targetRelativePath: string;
}

/** Normalize a relative path to forward slashes without leading `./` or `/`. */
export function normalizeDeliveryPath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

/** Directory portion of a relative path (`""` for root-level files). */
export function getDeliveryDir(relativePath: string): string {
  const normalized = normalizeDeliveryPath(relativePath);
  const idx = normalized.lastIndexOf("/");
  return idx === -1 ? "" : normalized.slice(0, idx);
}

/** The file's original inventory path (falls back to the raw scan path). */
export function getEffectiveDeliveryInventoryPath(item: {
  inventoryRelativePath: string | null;
  rawRelativePath: string;
}): string {
  const chosen = (item.inventoryRelativePath ?? "").trim() || item.rawRelativePath;
  return normalizeDeliveryPath(chosen);
}

/** Unique, sorted list of non-empty folder prefixes across all inventory paths. */
export function extractDeliveryFolderPrefixes(inventoryPaths: string[]): string[] {
  const prefixes = new Set<string>();
  for (const inventoryPath of inventoryPaths) {
    const dir = getDeliveryDir(inventoryPath);
    if (dir) prefixes.add(dir);
  }
  return [...prefixes].sort((a, b) => a.localeCompare(b));
}

/**
 * Target path (relative to `finalDonePath`) for a delivered file. The client's
 * original subfolder is preserved; the delivered filename keeps the extension of
 * the QC-Completed source file.
 */
export function resolveDeliveryTargetRelativePath(
  item: { inventoryRelativePath: string | null; rawRelativePath: string },
  sourceFileName: string
): string {
  const dir = getDeliveryDir(getEffectiveDeliveryInventoryPath(item));
  return dir ? `${dir}/${sourceFileName}` : sourceFileName;
}

/**
 * Resolve the `_QC_Done` file that belongs to a workflow item.
 *
 * - A single basename match is used directly (flat `_QC_Done`).
 * - When basenames collide (identical names in different client subfolders),
 *   the match is disambiguated by the source subfolder structure, falling back
 *   to the recorded completed filename. Ambiguous cases return `null`.
 */
export function matchQcDoneFileToItem(
  item: WorkflowItemArrangeInput,
  qcDoneFiles: QcDoneScanEntry[]
): QcDoneScanEntry | null {
  const baseLower = item.baseName.toLowerCase();
  const baseMatches = qcDoneFiles.filter((file) => file.baseName.toLowerCase() === baseLower);
  if (baseMatches.length === 0) return null;
  if (baseMatches.length === 1) return baseMatches[0];

  const expectedDir = getDeliveryDir(getEffectiveDeliveryInventoryPath(item)).toLowerCase();
  const dirMatches = baseMatches.filter(
    (file) => getDeliveryDir(file.relativePath).toLowerCase() === expectedDir
  );

  if (dirMatches.length === 1) return dirMatches[0];

  if (dirMatches.length > 1 && item.completedFileName) {
    const completedLower = item.completedFileName.toLowerCase();
    const exact = dirMatches.find((file) => file.fileName.toLowerCase() === completedLower);
    if (exact) return exact;
  }

  return null;
}

/**
 * Build the ordered list of file moves for an order. Only items that are QC
 * Completed and not yet at Final QC are included.
 */
export function planDeliveryMoves(
  items: WorkflowItemArrangeInput[],
  qcDoneFiles: QcDoneScanEntry[]
): PlannedMove[] {
  const moves: PlannedMove[] = [];
  for (const item of items) {
    if (!isPendingArrangeItem(item)) continue;
    const source = matchQcDoneFileToItem(item, qcDoneFiles);
    if (!source) continue;
    moves.push({
      itemId: item.id,
      baseName: item.baseName,
      sourceRelativePath: source.relativePath,
      sourceFullPath: source.fullPath,
      targetRelativePath: resolveDeliveryTargetRelativePath(item, source.fileName),
    });
  }
  return moves;
}

/** QC Completed and awaiting delivery to `_Final Done`. */
export function isPendingArrangeItem(item: WorkflowItemArrangeInput): boolean {
  return (
    (item.status === "completed" || item.status === "final_qc") && !item.hasFinalQc
  );
}

/** Already delivered to `_Final Done` (terminal Final QC). */
export function isArrangedItem(item: WorkflowItemArrangeInput): boolean {
  return item.hasFinalQc === true;
}

/**
 * Validate that an order is safe to arrange. Returns all blockers (never throws)
 * so the caller/UI can present every problem at once.
 */
export function buildArrangePreflight(input: {
  items: WorkflowItemArrangeInput[];
  qcDoneFiles: QcDoneScanEntry[];
  finalDonePath: string | null;
  finalDonePathExists: boolean;
  orderStatus: string;
  totalImageCount: number;
}): Qc2PreflightResult {
  const { items, qcDoneFiles, finalDonePath, finalDonePathExists, orderStatus, totalImageCount } = input;
  const blockers: Qc2PreflightIssue[] = [];
  const warnings: Qc2PreflightIssue[] = [];

  const completedItems = items.filter((item) =>
    ["completed", "final_qc", "final_qc_completed"].includes(item.status)
  ).length;
  const alreadyArrangedItems = items.filter(isArrangedItem).length;
  const pending = items.filter(isPendingArrangeItem);

  if (!finalDonePath) {
    blockers.push({
      code: "no_final_done_path",
      message: "This order has no _Final Done path. Re-register the order with a Final Done root.",
    });
  } else if (!finalDonePathExists) {
    blockers.push({
      code: "final_done_missing",
      message: `The _Final Done folder does not exist on disk: ${finalDonePath}`,
    });
  }

  if (orderStatus === "ready_to_upload") {
    blockers.push({
      code: "already_ready_to_upload",
      message: "This order is already marked Ready to Upload.",
    });
  }

  const progressItems: WorkflowItemProgressInput[] = items.map((item) => ({
    status: item.status,
    hasFinalQc: item.hasFinalQc,
  }));
  if (!isCategoryQcComplete(progressItems, totalImageCount)) {
    blockers.push({
      code: "qc_not_complete",
      message: "Every file must reach QC Completed before arranging to Final Done.",
    });
  }

  const claimedFiles = new Map<string, string>();
  for (const item of pending) {
    if (hasEffectiveWrongFolderStatus(item)) {
      blockers.push({
        code: "wrong_folder",
        message: `"${item.baseName}" has a wrong-folder flag. Resolve it before arranging.`,
        itemId: item.id,
        baseName: item.baseName,
      });
      continue;
    }

    const source = matchQcDoneFileToItem(item, qcDoneFiles);
    if (!source) {
      blockers.push({
        code: "missing_source",
        message: `No matching file for "${item.baseName}" was found in _QC_Done.`,
        itemId: item.id,
        baseName: item.baseName,
      });
      continue;
    }

    const claimedBy = claimedFiles.get(source.fullPath.toLowerCase());
    if (claimedBy) {
      blockers.push({
        code: "ambiguous_source",
        message: `Duplicate basename "${item.baseName}" in _QC_Done cannot be mapped uniquely. Keep files in their client subfolders inside _QC_Done, then retry.`,
        itemId: item.id,
        baseName: item.baseName,
      });
      continue;
    }
    claimedFiles.set(source.fullPath.toLowerCase(), item.id);
  }

  if (pending.length === 0 && blockers.length === 0) {
    warnings.push({
      code: "nothing_to_arrange",
      message: "No QC-Completed files are pending arrangement.",
    });
  }

  return {
    ok: blockers.length === 0,
    blockers,
    warnings,
    totalItems: items.length,
    completedItems,
    alreadyArrangedItems,
    pendingItems: pending.length,
  };
}
