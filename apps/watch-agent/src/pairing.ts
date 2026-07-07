import { isDesignerFilePath, isUnderOrderTree } from "./paths";
import type { PendingUnlink, WatchEntry } from "./types";

export interface PairingEmitter {
  moved(entry: WatchEntry, fromPath: string, toPath: string, fileName: string, fileSize?: number): void;
  deleted(entry: WatchEntry, fromPath: string, fileName: string): void;
  removedFromDesigner(entry: WatchEntry, fromPath: string, fileName: string): void;
}

export interface PairingOptions {
  movePairMs: number;
  /** Max relative size difference for two same-named files to still count as a move. */
  sizeToleranceRatio: number;
}

function pendingKey(orderId: string, fileName: string): string {
  return `${orderId}:${fileName.toLowerCase()}`;
}

/** Two sizes are "compatible" (same underlying file) within the tolerance ratio. */
function sizesCompatible(a: number, b: number, toleranceRatio: number): boolean {
  const max = Math.max(a, b);
  if (max === 0) return true;
  return Math.abs(a - b) / max <= toleranceRatio;
}

/**
 * Tracks unlink events briefly so a following `add` of the same file can be
 * reported as a single `file_moved`. Windows commonly reports a move as
 * unlink + add rather than a native rename.
 *
 * When both the unlink and add sizes are known, a size check guards against
 * false pairings: two unrelated files that happen to share a name are treated
 * as a separate delete + create instead of a move.
 */
export class PairingTracker {
  private readonly movePairMs: number;
  private readonly sizeToleranceRatio: number;
  private readonly emitter: PairingEmitter;
  private readonly pending = new Map<string, PendingUnlink>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(options: PairingOptions, emitter: PairingEmitter) {
    this.movePairMs = options.movePairMs;
    this.sizeToleranceRatio = options.sizeToleranceRatio;
    this.emitter = emitter;
  }

  private clear(key: string) {
    const timer = this.timers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
    this.pending.delete(key);
  }

  /** Cancel all pending unlinks for an order (used when a watch stops). */
  clearOrder(orderId: string) {
    for (const [key, pending] of this.pending) {
      if (pending.orderId === orderId) this.clear(key);
    }
  }

  /** Record an unlink and schedule its flush as delete/removal if unpaired. */
  scheduleUnlink(entry: WatchEntry, filePath: string, fileName: string, fileSize?: number) {
    const key = pendingKey(entry.orderId, fileName);
    this.clear(key);

    this.pending.set(key, {
      fromPath: filePath,
      fileName,
      orderId: entry.orderId,
      isDesigner: isDesignerFilePath(filePath, entry.orderPath),
      fileSize,
    });

    this.timers.set(
      key,
      setTimeout(() => this.flush(entry, key), this.movePairMs)
    );
  }

  /**
   * If an add matches a pending unlink, emit a move and consume it. Returns
   * false when there is no pending unlink, or when a size mismatch indicates
   * the two files are unrelated (in which case the add should be treated as a
   * new file and the pending unlink will later flush as a delete).
   */
  tryPair(entry: WatchEntry, filePath: string, fileName: string, fileSize?: number): boolean {
    const key = pendingKey(entry.orderId, fileName);
    const pending = this.pending.get(key);
    if (!pending || pending.orderId !== entry.orderId) return false;

    if (
      pending.fileSize !== undefined &&
      fileSize !== undefined &&
      !sizesCompatible(pending.fileSize, fileSize, this.sizeToleranceRatio)
    ) {
      console.warn(
        `Ambiguous move for "${fileName}" in order ${entry.orderId}: size ` +
          `${pending.fileSize} -> ${fileSize} exceeds tolerance; treating as delete + create`
      );
      return false;
    }

    this.clear(key);
    this.emitter.moved(entry, pending.fromPath, filePath, fileName, fileSize);
    return true;
  }

  private flush(entry: WatchEntry, key: string) {
    const pending = this.pending.get(key);
    if (!pending || pending.orderId !== entry.orderId) return;

    this.clear(key);

    if (pending.isDesigner) {
      this.emitter.removedFromDesigner(entry, pending.fromPath, pending.fileName);
      return;
    }

    if (isUnderOrderTree(entry.orderPath, pending.fromPath)) {
      this.emitter.deleted(entry, pending.fromPath, pending.fileName);
    }
  }
}
