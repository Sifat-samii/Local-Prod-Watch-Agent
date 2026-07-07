import chokidar, { type FSWatcher } from "chokidar";
import type { Stats } from "fs";
import fs from "fs/promises";
import path from "path";
import type { AgentEventPayload } from "@production-tracker/shared-types";

import type { AgentConfig } from "./config";
import { createEventFactory, type MakeEvent } from "./events";
import { isTrackableImage, largeFileExtraStabilityMs } from "./filters";
import { silentLogger, type Logger } from "./logger";
import { PairingTracker } from "./pairing";
import {
  getRelativePathFromOrder,
  isDesignerRootFolder,
  isUnderOrderTree,
  normalizeOrderPath,
  shouldReportFolderEvent,
} from "./paths";
import type { WatchEntry } from "./types";
import type { WatchListEntry } from "./api";

export type Emit = (payload: AgentEventPayload) => void;

interface OrderWatchState {
  entry: WatchEntry;
  finalDonePath: string | null;
  lastActivityAt: number;
  lastReconcileAt: number;
}

/**
 * Owns chokidar watchers for all active orders and translates raw filesystem
 * events into agent events, which are handed to `emit` (the durable queue).
 */
export class WatchManager {
  private readonly config: AgentConfig;
  private readonly emit: Emit;
  private readonly logger: Logger;
  private readonly makeEvent: MakeEvent;
  private readonly pairing: PairingTracker;

  private readonly states = new Map<string, OrderWatchState>();
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly finalDoneWatchers = new Map<string, FSWatcher>();
  private readonly finalDoneTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Last known size per absolute path, so unlink (which has no stats) can size-check. */
  private readonly knownSizes = new Map<string, number>();

  constructor(config: AgentConfig, emit: Emit, logger: Logger = silentLogger) {
    this.config = config;
    this.emit = emit;
    this.logger = logger;
    this.makeEvent = createEventFactory(config);
    this.pairing = new PairingTracker(
      { movePairMs: config.movePairMs, sizeToleranceRatio: config.sizeToleranceRatio },
      {
        moved: (entry, fromPath, toPath, fileName, fileSize) =>
          this.postFileMoved(entry, fromPath, toPath, fileName, fileSize),
        deleted: (entry, fromPath, fileName) => {
          this.touch(entry.orderId);
          this.emit(
            this.makeEvent(entry, {
              eventType: "file_deleted",
              filePath: fromPath,
              fileName,
              fromPath,
            })
          );
        },
        removedFromDesigner: (entry, fromPath, fileName) => {
          this.touch(entry.orderId);
          this.emit(
            this.makeEvent(entry, {
              eventType: "file_removed_from_designer",
              filePath: fromPath,
              fileName,
              fromPath,
            })
          );
        },
      }
    );
  }

  activeOrderIds(): string[] {
    return [...this.states.keys()];
  }

  private touch(orderId: string, at: number = Date.now()) {
    const state = this.states.get(orderId);
    if (state) state.lastActivityAt = at;
  }

  private cacheSize(filePath: string, stats?: Stats) {
    if (stats && typeof stats.size === "number") {
      this.knownSizes.set(normalizeOrderPath(filePath), stats.size);
    }
  }

  private takeCachedSize(filePath: string): number | undefined {
    const key = normalizeOrderPath(filePath);
    const size = this.knownSizes.get(key);
    this.knownSizes.delete(key);
    return size;
  }

  private postFileCreated(entry: WatchEntry, filePath: string, fileName: string, fileSize?: number) {
    if (!isTrackableImage(fileName)) return;
    this.touch(entry.orderId);
    this.emit(this.makeEvent(entry, { eventType: "file_created", filePath, fileName, fileSize }));
  }

  private postFileMoved(
    entry: WatchEntry,
    fromPath: string,
    toPath: string,
    fileName: string,
    fileSize?: number
  ) {
    if (!isTrackableImage(fileName)) return;
    this.touch(entry.orderId);
    this.emit(
      this.makeEvent(entry, {
        eventType: "file_moved",
        filePath: toPath,
        fileName,
        fromPath,
        toPath,
        fileSize,
      })
    );
  }

  /** Reconcile the watch set against the current active watch list from the API. */
  sync(list: WatchListEntry[]) {
    const activeIds = new Set(list.map((w) => w.orderId));

    for (const orderId of [...this.states.keys()]) {
      if (!activeIds.has(orderId)) this.stopWatch(orderId);
    }

    for (const w of list) {
      const state = this.states.get(w.orderId);
      const normalizedPath = normalizeOrderPath(w.folderPath);
      const finalDonePath = w.finalDonePath ? normalizeOrderPath(w.finalDonePath) : null;

      if (state && normalizeOrderPath(state.entry.orderPath) !== normalizedPath) {
        this.stopWatch(w.orderId);
      }

      if (!this.states.has(w.orderId)) {
        this.startWatch({ orderId: w.orderId, orderPath: w.folderPath }, finalDonePath);
      } else {
        this.syncFinalDoneWatch(w.orderId, finalDonePath);
      }
    }
  }

  startWatch(entry: WatchEntry, finalDonePath: string | null = null) {
    const orderPath = normalizeOrderPath(entry.orderPath);
    this.logger.info("watch_started", { orderId: entry.orderId, orderPath });
    const now = Date.now();
    const normalizedEntry: WatchEntry = { orderId: entry.orderId, orderPath };
    this.states.set(entry.orderId, {
      entry: normalizedEntry,
      finalDonePath: null,
      lastActivityAt: now,
      lastReconcileAt: now,
    });

    const watcher = chokidar.watch(orderPath, {
      persistent: true,
      ignoreInitial: true,
      depth: 99,
      alwaysStat: true,
      usePolling: this.config.isWindows,
      interval: this.config.pollInterval,
      binaryInterval: this.config.binaryInterval,
      awaitWriteFinish: {
        stabilityThreshold: this.config.writeFinishStabilityMs,
        pollInterval: this.config.writeFinishPollMs,
      },
    });

    watcher.on("addDir", (dirPath) => this.onAddDir(normalizedEntry, dirPath));
    watcher.on("unlinkDir", (dirPath) => this.onUnlinkDir(normalizedEntry, dirPath));
    watcher.on("add", (filePath, stats) => this.onAdd(normalizedEntry, filePath, stats));
    watcher.on("change", (filePath, stats) => this.cacheSize(filePath, stats));
    watcher.on("unlink", (filePath) => this.onUnlink(normalizedEntry, filePath));
    watcher.on("error", (err) =>
      this.logger.error("watch_error", { orderPath, error: err instanceof Error ? err.message : String(err) })
    );

    this.watchers.set(entry.orderId, watcher);
    this.syncFinalDoneWatch(entry.orderId, finalDonePath);
    void this.reconcileDesignerFolders(normalizedEntry);
  }

  /** Start/stop/restart the Final Done watcher for an order as its path changes. */
  private syncFinalDoneWatch(orderId: string, finalDonePath: string | null) {
    const state = this.states.get(orderId);
    if (!state) return;

    if (state.finalDonePath === finalDonePath) return;

    const existing = this.finalDoneWatchers.get(orderId);
    if (existing) {
      void existing.close();
      this.finalDoneWatchers.delete(orderId);
    }
    state.finalDonePath = finalDonePath;
    if (!finalDonePath) return;

    this.logger.info("final_done_watch_started", { orderId, finalDonePath });
    const watcher = chokidar.watch(finalDonePath, {
      persistent: true,
      ignoreInitial: true,
      depth: 99,
      usePolling: this.config.isWindows,
      interval: this.config.pollInterval,
      binaryInterval: this.config.binaryInterval,
      awaitWriteFinish: {
        stabilityThreshold: this.config.writeFinishStabilityMs,
        pollInterval: this.config.writeFinishPollMs,
      },
    });

    const onFinalDoneChange = (filePath: string) => {
      if (!isTrackableImage(path.basename(filePath))) return;
      this.scheduleFinalDoneReconcile(orderId);
    };
    watcher.on("add", onFinalDoneChange);
    watcher.on("change", onFinalDoneChange);
    watcher.on("unlink", onFinalDoneChange);
    watcher.on("error", (err) =>
      this.logger.error("final_done_watch_error", {
        finalDonePath,
        error: err instanceof Error ? err.message : String(err),
      })
    );

    this.finalDoneWatchers.set(orderId, watcher);
  }

  /** Coalesce Final Done bursts into a scoped reconcile (Final Done folder only). */
  private scheduleFinalDoneReconcile(orderId: string) {
    const existing = this.finalDoneTimers.get(orderId);
    if (existing) clearTimeout(existing);
    this.finalDoneTimers.set(
      orderId,
      setTimeout(() => {
        this.finalDoneTimers.delete(orderId);
        const state = this.states.get(orderId);
        if (state?.finalDonePath) {
          this.emitReconcile(orderId, Date.now(), "final_done", state.finalDonePath);
        } else {
          // Path not yet known — fall back to full reconcile (same capability as before).
          this.emitReconcile(orderId, Date.now(), "full");
        }
      }, this.config.finalDoneDebounceMs)
    );
  }

  stopWatch(orderId: string) {
    const watcher = this.watchers.get(orderId);
    if (watcher) {
      void watcher.close();
      this.watchers.delete(orderId);
    }
    const finalDoneWatcher = this.finalDoneWatchers.get(orderId);
    if (finalDoneWatcher) {
      void finalDoneWatcher.close();
      this.finalDoneWatchers.delete(orderId);
    }
    const timer = this.finalDoneTimers.get(orderId);
    if (timer) {
      clearTimeout(timer);
      this.finalDoneTimers.delete(orderId);
    }
    this.states.delete(orderId);
    this.pairing.clearOrder(orderId);
    this.logger.info("watch_stopped", { orderId });
  }

  private onAddDir(entry: WatchEntry, dirPath: string) {
    const folderName = path.basename(dirPath);
    const rel = getRelativePathFromOrder(entry.orderPath, dirPath);
    if (!shouldReportFolderEvent(rel)) return;

    this.touch(entry.orderId);
    this.emit(
      this.makeEvent(entry, {
        eventType: "folder_created",
        filePath: dirPath,
        fileName: folderName,
        folderName,
      })
    );

    if (isDesignerRootFolder(folderName)) {
      void this.reconcileDesignerFolders(entry);
      setTimeout(() => void this.reconcileDesignerFolders(entry), 800);
    }
  }

  private onUnlinkDir(entry: WatchEntry, dirPath: string) {
    const folderName = path.basename(dirPath);
    const rel = getRelativePathFromOrder(entry.orderPath, dirPath);
    if (!shouldReportFolderEvent(rel)) return;

    this.touch(entry.orderId);
    this.emit(
      this.makeEvent(entry, {
        eventType: "folder_deleted",
        filePath: dirPath,
        fileName: folderName,
        folderName,
      })
    );
  }

  private onAdd(entry: WatchEntry, filePath: string, stats?: Stats) {
    const fileName = path.basename(filePath);
    if (!isTrackableImage(fileName)) return;
    if (!isUnderOrderTree(entry.orderPath, filePath)) return;

    const size = stats?.size;
    // Ignore zero-byte placeholders; a real image will settle to a non-zero size.
    if (size === 0) return;
    this.cacheSize(filePath, stats);

    if (this.pairing.tryPair(entry, filePath, fileName, size)) return;

    const extraMs = largeFileExtraStabilityMs(
      fileName,
      this.config.writeFinishStabilityMs,
      this.config.largeFileStabilityMs
    );
    if (extraMs > 0) {
      setTimeout(() => void this.finishFileCreated(entry, filePath, fileName), extraMs);
      return;
    }
    this.postFileCreated(entry, filePath, fileName, size);
  }

  /** Re-stat large-format files after an extra stability window (PSD/PSB). */
  private async finishFileCreated(entry: WatchEntry, filePath: string, fileName: string) {
    if (!isTrackableImage(fileName)) return;
    if (!isUnderOrderTree(entry.orderPath, filePath)) return;
    try {
      const stat = await fs.stat(filePath);
      if (stat.size === 0) return;
      this.cacheSize(filePath, stat);
      this.postFileCreated(entry, filePath, fileName, stat.size);
    } catch {
      /* file removed before stability window elapsed */
    }
  }

  private onUnlink(entry: WatchEntry, filePath: string) {
    const fileName = path.basename(filePath);
    if (!isTrackableImage(fileName)) return;
    if (!isUnderOrderTree(entry.orderPath, filePath)) return;
    const size = this.takeCachedSize(filePath);
    this.pairing.scheduleUnlink(entry, filePath, fileName, size);
  }

  private async walkDesignerImages(dir: string): Promise<string[]> {
    const results: string[] = [];
    const walk = async (current: string) => {
      let entries;
      try {
        entries = await fs.readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = path.join(current, e.name);
        if (e.isDirectory()) {
          await walk(full);
        } else if (e.isFile() && isTrackableImage(e.name)) {
          results.push(full);
        }
      }
    };
    await walk(dir);
    return results;
  }

  private async reconcileDesignerFolders(entry: WatchEntry) {
    const orderPath = normalizeOrderPath(entry.orderPath);
    let rootEntries;
    try {
      rootEntries = await fs.readdir(orderPath, { withFileTypes: true });
    } catch {
      return;
    }

    for (const e of rootEntries) {
      if (!e.isDirectory() || !isDesignerRootFolder(e.name)) continue;
      const designerDir = path.join(orderPath, e.name);
      const files = await this.walkDesignerImages(designerDir);
      for (const filePath of files) {
        this.postFileCreated(entry, filePath, path.basename(filePath));
      }
    }
  }

  private emitReconcile(
    orderId: string,
    at: number = Date.now(),
    scope: "full" | "final_done" = "full",
    hintPath?: string
  ) {
    const state = this.states.get(orderId);
    if (!state) return;
    state.lastReconcileAt = at;
    this.emit(
      this.makeEvent(state.entry, {
        eventType: "reconciliation",
        filePath: hintPath ?? state.entry.orderPath,
        fileName: scope === "final_done" ? "final_done" : "sync",
        reconcileScope: scope,
      })
    );
  }

  /** Emit a reconciliation event for every watched order (safety net). */
  reconcileAllOrders() {
    const now = Date.now();
    for (const orderId of this.states.keys()) {
      this.emitReconcile(orderId, now);
    }
  }

  /**
   * Reconcile only orders that have been idle (no file activity and no recent
   * reconcile) for at least `idleMs`. Keeps steady-state disk scanning low.
   */
  reconcileIdleOrders(idleMs: number, now: number = Date.now()) {
    for (const [orderId, state] of this.states) {
      const idleFor = now - state.lastActivityAt;
      const sinceReconcile = now - state.lastReconcileAt;
      if (idleFor >= idleMs && sinceReconcile >= idleMs) {
        this.emitReconcile(orderId, now);
      }
    }
  }

  async closeAll() {
    for (const watcher of this.watchers.values()) await watcher.close();
    for (const watcher of this.finalDoneWatchers.values()) await watcher.close();
    for (const timer of this.finalDoneTimers.values()) clearTimeout(timer);
    this.watchers.clear();
    this.finalDoneWatchers.clear();
    this.finalDoneTimers.clear();
    this.states.clear();
  }
}
