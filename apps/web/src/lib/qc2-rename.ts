import fs from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { publishEvent } from "./realtime";
import { normalizeDeliveryPath, getDeliveryDir } from "./qc2-delivery";
import { recordAuditEvent } from "./audit-event";

export type Qc2RenameMode = "dry_run" | "execute";

export interface Qc2RenameRequestItem {
  /** WorkflowItem id (preferred). */
  itemId?: string;
  /** Current path relative to the category `_Final Done` folder (from the tree). */
  currentRelativePath?: string;
  /** Desired new file name (with or without extension). */
  newFileName: string;
}

export type Qc2RenameStatus = "renamed" | "skipped" | "failed";

export interface Qc2RenameResultEntry {
  itemId: string | null;
  baseName: string | null;
  fromRelativePath: string;
  toRelativePath: string;
  fromFileName: string;
  toFileName: string;
  status: Qc2RenameStatus;
  reason?: string;
}

export interface Qc2RenameResult {
  ok: boolean;
  mode: Qc2RenameMode;
  error?: string;
  renamed: number;
  skipped: number;
  failed: number;
  files: Qc2RenameResultEntry[];
}

// Characters Windows/most filesystems forbid in a file name.
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED_NAMES = new Set([
  "con", "prn", "aux", "nul",
  "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
  "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
]);

export function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot) : "";
}

/**
 * Validate a proposed delivery file name (single path segment). Returns the
 * trimmed name, never throws.
 */
export function validateDeliveryFileName(name: string): { ok: boolean; error?: string; value?: string } {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return { ok: false, error: "File name cannot be empty" };
  if (trimmed.length > 255) return { ok: false, error: "File name is too long" };
  if (ILLEGAL_FILENAME_CHARS.test(trimmed)) {
    return { ok: false, error: 'File name contains an invalid character (< > : " / \\ | ? *)' };
  }
  if (trimmed === "." || trimmed === "..") return { ok: false, error: "Invalid file name" };
  if (trimmed.endsWith(".") || trimmed.endsWith(" ")) {
    return { ok: false, error: "File name cannot end with a space or a dot" };
  }
  const stem = (trimmed.includes(".") ? trimmed.slice(0, trimmed.indexOf(".")) : trimmed).toLowerCase();
  if (RESERVED_NAMES.has(stem)) return { ok: false, error: "File name is a reserved system name" };
  return { ok: true, value: trimmed };
}

/**
 * Build the rename target from the current relative path and a requested name.
 * Keeps the file in its current subfolder (rename never moves between folders)
 * and preserves the original extension when the requested name omits one.
 */
export function buildRenameTarget(
  currentRelativePath: string,
  requestedName: string
): { ok: boolean; error?: string; fileName?: string; relativePath?: string } {
  const validation = validateDeliveryFileName(requestedName);
  if (!validation.ok || !validation.value) return { ok: false, error: validation.error };

  const normalizedCurrent = normalizeDeliveryPath(currentRelativePath);
  const currentFileName = normalizedCurrent.split("/").pop() ?? normalizedCurrent;
  const dir = getDeliveryDir(normalizedCurrent);

  let fileName = validation.value;
  if (!getFileExtension(fileName)) {
    fileName += getFileExtension(currentFileName);
  }

  const relativePath = dir ? `${dir}/${fileName}` : fileName;
  return { ok: true, fileName, relativePath };
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

type RenameItemRow = {
  id: string;
  baseName: string;
  hasFinalQc: boolean;
  finalQcFileName: string | null;
  finalQcRelativePath: string | null;
};

/**
 * Rename one or more delivered files inside a category `_Final Done` folder.
 *
 * Safety model: `baseName` (the workflow identity used by reconciliation) is
 * never changed, so `hasFinalQc` is preserved. Only the delivery-facing fields
 * (`finalQcFileName`, `finalQcRelativePath`, `deliveryFileName`) move with the
 * physical file. Idempotent and validated per file; one bad entry never aborts
 * the others.
 */
export async function renameFinalDoneFiles(
  orderId: string,
  requests: Qc2RenameRequestItem[],
  options: { mode: Qc2RenameMode; triggeredById?: string | null }
): Promise<Qc2RenameResult> {
  const empty = (error: string): Qc2RenameResult => ({
    ok: false,
    mode: options.mode,
    error,
    renamed: 0,
    skipped: 0,
    failed: 0,
    files: [],
  });

  if (!Array.isArray(requests) || requests.length === 0) {
    return empty("No files provided to rename");
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, finalDonePath: true, mainOrderId: true },
  });
  if (!order) return empty("Order not found");
  if (!order.finalDonePath) return empty("No _Final Done path is configured for this category");

  const finalDonePath = order.finalDonePath;
  if (!(await pathExists(finalDonePath))) {
    return empty("The _Final Done folder does not exist on disk");
  }

  const items = (await prisma.workflowItem.findMany({
    where: { orderId },
    select: {
      id: true,
      baseName: true,
      hasFinalQc: true,
      finalQcFileName: true,
      finalQcRelativePath: true,
    },
  })) as RenameItemRow[];

  const byId = new Map(items.map((item) => [item.id, item]));
  const byRelPath = new Map<string, RenameItemRow>();
  for (const item of items) {
    if (item.finalQcRelativePath) {
      byRelPath.set(normalizeDeliveryPath(item.finalQcRelativePath).toLowerCase(), item);
    }
  }
  const existingRelPaths = new Set(byRelPath.keys());

  const files: Qc2RenameResultEntry[] = [];
  const targetsThisBatch = new Set<string>();

  for (const req of requests) {
    const resolvedItem = req.itemId
      ? byId.get(req.itemId)
      : req.currentRelativePath
        ? byRelPath.get(normalizeDeliveryPath(req.currentRelativePath).toLowerCase())
        : undefined;

    const fromRelativePath = resolvedItem?.finalQcRelativePath
      ? normalizeDeliveryPath(resolvedItem.finalQcRelativePath)
      : normalizeDeliveryPath(req.currentRelativePath ?? "");
    const fromFileName = fromRelativePath.split("/").pop() ?? fromRelativePath;

    const pushFail = (reason: string) =>
      files.push({
        itemId: resolvedItem?.id ?? null,
        baseName: resolvedItem?.baseName ?? null,
        fromRelativePath,
        toRelativePath: fromRelativePath,
        fromFileName,
        toFileName: fromFileName,
        status: "failed",
        reason,
      });

    if (!resolvedItem) {
      pushFail("no_matching_delivered_file");
      continue;
    }
    if (!resolvedItem.hasFinalQc || !resolvedItem.finalQcRelativePath) {
      pushFail("file_not_yet_in_final_done");
      continue;
    }

    const target = buildRenameTarget(fromRelativePath, req.newFileName);
    if (!target.ok || !target.relativePath || !target.fileName) {
      pushFail(target.error ?? "invalid_file_name");
      continue;
    }

    const toRelativePath = target.relativePath;
    const toFileName = target.fileName;
    const toKey = toRelativePath.toLowerCase();
    const fromKey = fromRelativePath.toLowerCase();

    if (toKey === fromKey) {
      files.push({
        itemId: resolvedItem.id,
        baseName: resolvedItem.baseName,
        fromRelativePath,
        toRelativePath,
        fromFileName,
        toFileName,
        status: "skipped",
        reason: "unchanged",
      });
      continue;
    }

    if (targetsThisBatch.has(toKey) || (existingRelPaths.has(toKey) && toKey !== fromKey)) {
      pushFail("target_name_conflict");
      continue;
    }

    const targetFull = path.join(finalDonePath, ...toRelativePath.split("/"));
    if (await pathExists(targetFull)) {
      pushFail("target_exists_on_disk");
      continue;
    }

    targetsThisBatch.add(toKey);
    files.push({
      itemId: resolvedItem.id,
      baseName: resolvedItem.baseName,
      fromRelativePath,
      toRelativePath,
      fromFileName,
      toFileName,
      status: "renamed",
    });
  }

  if (options.mode === "dry_run") {
    const planned = files.filter((f) => f.status === "renamed");
    return {
      ok: files.every((f) => f.status !== "failed"),
      mode: "dry_run",
      renamed: 0,
      skipped: files.filter((f) => f.status === "skipped").length,
      failed: files.filter((f) => f.status === "failed").length,
      files,
      error: planned.length === 0 && files.some((f) => f.status === "failed") ? "No valid renames" : undefined,
    };
  }

  let renamed = 0;
  let skipped = 0;
  let failed = 0;

  for (const entry of files) {
    if (entry.status !== "renamed" || !entry.itemId) {
      if (entry.status === "skipped") skipped++;
      if (entry.status === "failed") failed++;
      continue;
    }

    const sourceFull = path.join(finalDonePath, ...entry.fromRelativePath.split("/"));
    const targetFull = path.join(finalDonePath, ...entry.toRelativePath.split("/"));

    try {
      if (!(await pathExists(sourceFull))) {
        entry.status = "failed";
        entry.reason = "source_missing";
        failed++;
        continue;
      }
      if (await pathExists(targetFull)) {
        entry.status = "failed";
        entry.reason = "target_exists_on_disk";
        failed++;
        continue;
      }

      await fs.rename(sourceFull, targetFull);

      await prisma.$transaction(async (tx) => {
        await tx.workflowItem.update({
          where: { id: entry.itemId! },
          data: {
            finalQcFileName: entry.toFileName,
            finalQcRelativePath: entry.toRelativePath,
            deliveryFileName: entry.toFileName,
          },
        });
        await tx.qc2RenameLog.create({
          data: {
            orderId,
            mainOrderId: order.mainOrderId,
            workflowItemId: entry.itemId,
            triggeredById: options.triggeredById ?? null,
            fromRelativePath: entry.fromRelativePath,
            toRelativePath: entry.toRelativePath,
            fromFileName: entry.fromFileName,
            toFileName: entry.toFileName,
          },
        });
      });

      renamed++;
    } catch (err) {
      entry.status = "failed";
      entry.reason = (err as Error).message;
      failed++;
    }
  }

  if (renamed > 0) {
    await recordAuditEvent(
      {
        eventType: "qc2.rename_executed",
        entityType: "Order",
        entityId: orderId,
        orderId,
        mainOrderId: order.mainOrderId,
        actorUserId: options.triggeredById ?? null,
        source: "qc2.rename",
        result: failed > 0 ? "failed" : "succeeded",
        metadata: {
          mode: "execute",
          renamed,
          skipped,
          failed,
          files,
        },
      },
      { throwOnError: true }
    );

    publishEvent("qc2_renamed", {
      orderId,
      mainOrderId: order.mainOrderId,
      renamed,
      skipped,
      failed,
    });
  }

  return {
    ok: failed === 0,
    mode: "execute",
    error: failed > 0 ? "Some files could not be renamed" : undefined,
    renamed,
    skipped,
    failed,
    files,
  };
}
