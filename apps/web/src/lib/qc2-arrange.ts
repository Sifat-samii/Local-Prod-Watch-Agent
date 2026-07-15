import fs from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { getBaseName, isImageFile, isQcDoneFolder } from "./folder-utils";
import { reconcileFinalDoneFromDisk } from "./order-reconcile";
import { recalculateOrderStatus } from "./workflow-reset";
import { publishEvent } from "./realtime";
import { recordAuditEventInTransaction } from "./audit-event";
import {
  buildArrangePreflight,
  planDeliveryMoves,
  type Qc2ArrangeMode,
  type Qc2PreflightResult,
  type QcDoneScanEntry,
  type WorkflowItemArrangeInput,
} from "./qc2-delivery";
import { syncOrderFinalDonePath } from "./qc2-paths";

const ARRANGE_ITEM_SELECT = {
  id: true,
  baseName: true,
  inventoryRelativePath: true,
  rawRelativePath: true,
  status: true,
  hasFinalQc: true,
  hasWrongFolderStatus: true,
  completedFileName: true,
  extension: true,
} as const;

export type Qc2ArrangeFileStatus = "moved" | "skipped" | "failed";

export interface Qc2ArrangeFileResult {
  itemId: string;
  baseName: string;
  sourceRelativePath: string;
  targetRelativePath: string;
  status: Qc2ArrangeFileStatus;
  reason?: string;
}

export interface Qc2ArrangeResult {
  ok: boolean;
  mode: Qc2ArrangeMode;
  error?: string;
  runId?: string;
  moved: number;
  skipped: number;
  failed: number;
  orderStatus?: string;
  preflight: Qc2PreflightResult;
  files: Qc2ArrangeFileResult[];
}

interface ArrangeContext {
  order: {
    id: string;
    folderPath: string;
    finalDonePath: string | null;
    status: string;
    totalImageCount: number;
    mainOrderId: string | null;
  };
  items: WorkflowItemArrangeInput[];
  qcDoneFiles: QcDoneScanEntry[];
  finalDonePathExists: boolean;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

/** Move a file, falling back to copy+unlink across volumes (network shares). */
async function moveFile(source: string, dest: string): Promise<void> {
  try {
    await fs.rename(source, dest);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EXDEV") {
      await fs.copyFile(source, dest);
      await fs.unlink(source);
      return;
    }
    throw err;
  }
}

/** Locate the `_QC_Done` (or legacy `_Done`) folder at the order root. */
async function findQcDoneRoot(orderPath: string): Promise<string | null> {
  let entries;
  try {
    entries = await fs.readdir(orderPath, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && isQcDoneFolder(entry.name)) {
      return path.join(orderPath, entry.name);
    }
  }
  return null;
}

async function scanQcDoneFiles(qcDoneRoot: string): Promise<QcDoneScanEntry[]> {
  const results: QcDoneScanEntry[] = [];

  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && isImageFile(entry.name)) {
        results.push({
          fileName: entry.name,
          baseName: getBaseName(entry.name),
          relativePath: path.relative(qcDoneRoot, full).split(path.sep).join("/"),
          fullPath: full,
        });
      }
    }
  }

  await walk(qcDoneRoot);
  return results;
}

async function loadArrangeContext(orderId: string): Promise<ArrangeContext | null> {
  await syncOrderFinalDonePath(orderId).catch(() => {});

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      folderPath: true,
      finalDonePath: true,
      status: true,
      totalImageCount: true,
      mainOrderId: true,
    },
  });
  if (!order) return null;

  // Sync existing Final Done placements first so already-arranged files are not
  // treated as pending / missing sources.
  if (order.finalDonePath) {
    await reconcileFinalDoneFromDisk(orderId).catch(() => {});
  }

  const items = (await prisma.workflowItem.findMany({
    where: { orderId, isReference: false },
    select: ARRANGE_ITEM_SELECT,
    orderBy: { inventoryRelativePath: "asc" },
  })) as WorkflowItemArrangeInput[];

  const qcDoneRoot = await findQcDoneRoot(order.folderPath);
  const qcDoneFiles = qcDoneRoot ? await scanQcDoneFiles(qcDoneRoot) : [];
  const finalDonePathExists = order.finalDonePath ? await pathExists(order.finalDonePath) : false;

  return { order, items, qcDoneFiles, finalDonePathExists };
}

function buildPreflightFromContext(ctx: ArrangeContext): Qc2PreflightResult {
  return buildArrangePreflight({
    items: ctx.items,
    qcDoneFiles: ctx.qcDoneFiles,
    finalDonePath: ctx.order.finalDonePath,
    finalDonePathExists: ctx.finalDonePathExists,
    orderStatus: ctx.order.status,
    totalImageCount: ctx.order.totalImageCount,
  });
}

/** Read-only preflight report for the QC2 panel. */
export async function getQc2Preflight(
  orderId: string
): Promise<{ ok: boolean; error?: string; preflight?: Qc2PreflightResult }> {
  const ctx = await loadArrangeContext(orderId);
  if (!ctx) return { ok: false, error: "Order not found" };
  return { ok: true, preflight: buildPreflightFromContext(ctx) };
}

/**
 * Arrange an order's QC-Completed files into `_Final Done`, preserving the
 * client's original folder layout. Idempotent and safe to re-run.
 */
export async function arrangeOrderToFinalDone(
  orderId: string,
  options: { mode: Qc2ArrangeMode; triggeredById?: string | null }
): Promise<Qc2ArrangeResult> {
  const ctx = await loadArrangeContext(orderId);
  if (!ctx) {
    return {
      ok: false,
      mode: options.mode,
      error: "Order not found",
      moved: 0,
      skipped: 0,
      failed: 0,
      preflight: emptyPreflight(),
      files: [],
    };
  }

  const preflight = buildPreflightFromContext(ctx);
  const moves = planDeliveryMoves(ctx.items, ctx.qcDoneFiles);

  if (!preflight.ok) {
    return {
      ok: false,
      mode: options.mode,
      error: "Preflight checks failed",
      moved: 0,
      skipped: 0,
      failed: 0,
      preflight,
      files: [],
    };
  }

  const finalDonePath = ctx.order.finalDonePath!;

  if (options.mode === "dry_run") {
    return {
      ok: true,
      mode: "dry_run",
      moved: 0,
      skipped: 0,
      failed: 0,
      orderStatus: ctx.order.status,
      preflight,
      files: moves.map((move) => ({
        itemId: move.itemId,
        baseName: move.baseName,
        sourceRelativePath: move.sourceRelativePath,
        targetRelativePath: move.targetRelativePath,
        status: "moved" as const,
      })),
    };
  }

  const files: Qc2ArrangeFileResult[] = [];
  let moved = 0;
  let skipped = 0;
  let failed = 0;

  for (const move of moves) {
    const targetFull = path.join(finalDonePath, ...move.targetRelativePath.split("/"));
    try {
      if (await pathExists(targetFull)) {
        files.push({ ...toFileResult(move, "skipped"), reason: "target_exists" });
        skipped++;
        continue;
      }
      if (!(await pathExists(move.sourceFullPath))) {
        files.push({ ...toFileResult(move, "failed"), reason: "source_missing" });
        failed++;
        continue;
      }
      await fs.mkdir(path.dirname(targetFull), { recursive: true });
      await moveFile(move.sourceFullPath, targetFull);
      files.push(toFileResult(move, "moved"));
      moved++;
    } catch (err) {
      files.push({ ...toFileResult(move, "failed"), reason: (err as Error).message });
      failed++;
    }
  }

  // Reconcile from disk so Final QC flags reflect the moved files, then refresh
  // the aggregated order/main-order status.
  await reconcileFinalDoneFromDisk(orderId, { recalculate: false }).catch(() => {});
  await recalculateOrderStatus(orderId);

  const runStatus = failed > 0 ? (moved > 0 ? "partial" : "failed") : "completed";

  const committed = await prisma.$transaction(async (tx) => {
    const run = await tx.qc2ArrangeRun.create({
      data: {
        orderId,
        mainOrderId: ctx.order.mainOrderId,
        triggeredById: options.triggeredById ?? null,
        mode: "execute",
        status: runStatus,
        movedCount: moved,
        skippedCount: skipped,
        failedCount: failed,
        detailsJson: JSON.stringify(files),
        completedAt: new Date(),
      },
    });
    if (moved > 0) {
      await tx.order.update({
        where: { id: orderId },
        data: {
          finalQcArrangedAt: new Date(),
          finalQcArrangedById: options.triggeredById ?? null,
        },
      });
    }
    const refreshed = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    await recordAuditEventInTransaction(tx, {
      eventType: "qc2.arrange_executed",
      entityType: "Order",
      entityId: orderId,
      orderId,
      mainOrderId: ctx.order.mainOrderId,
      actorUserId: options.triggeredById ?? null,
      source: "qc2.arrange",
      previousStatus: ctx.order.status,
      newStatus: refreshed?.status ?? ctx.order.status,
      correlationId: run.id,
      requestId: run.id,
      previousState: { status: ctx.order.status },
      newState: { status: refreshed?.status ?? ctx.order.status },
      metadata: {
        runId: run.id,
        mode: "execute",
        status: runStatus,
        moved,
        skipped,
        failed,
        files,
      },
    });
    return { run, refreshed };
  });
  const { run, refreshed } = committed;

  publishEvent("qc2_arranged", {
    orderId,
    mainOrderId: ctx.order.mainOrderId,
    moved,
    skipped,
    failed,
    status: runStatus,
  });

  return {
    ok: failed === 0,
    mode: "execute",
    error: failed > 0 ? "Some files could not be moved" : undefined,
    runId: run.id,
    moved,
    skipped,
    failed,
    orderStatus: refreshed?.status ?? ctx.order.status,
    preflight,
    files,
  };
}

function toFileResult(
  move: { itemId: string; baseName: string; sourceRelativePath: string; targetRelativePath: string },
  status: Qc2ArrangeFileStatus
): Qc2ArrangeFileResult {
  return {
    itemId: move.itemId,
    baseName: move.baseName,
    sourceRelativePath: move.sourceRelativePath,
    targetRelativePath: move.targetRelativePath,
    status,
  };
}

function emptyPreflight(): Qc2PreflightResult {
  return {
    ok: false,
    blockers: [],
    warnings: [],
    totalItems: 0,
    completedItems: 0,
    alreadyArrangedItems: 0,
    pendingItems: 0,
  };
}
