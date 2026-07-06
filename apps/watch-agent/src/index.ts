import { IMAGE_EXTENSIONS } from "@production-tracker/shared-types";

import chokidar, { type FSWatcher } from "chokidar";

import fs from "fs/promises";
import path from "path";
import type { AgentEventPayload } from "@production-tracker/shared-types";

import {
  getRelativePathFromOrder,
  isDesignerFilePath,
  isDesignerRootFolder,
  isUnderOrderTree,
  normalizeOrderPath,
  shouldReportFolderEvent,
} from "./paths";

const API_URL = process.env.API_URL ?? "http://localhost:3000";
const AGENT_KEY = process.env.AGENT_API_KEY ?? "dev-agent-key";
const SYNC_MS = 3_000;
const RECONCILE_MS = 10_000;
const MOVE_PAIR_MS = 800;
const IS_WINDOWS = process.platform === "win32";
const INSECURE_AGENT_KEYS = new Set(["dev-agent-key", "change-me"]);

if (process.env.NODE_ENV === "production") {
  const key = process.env.AGENT_API_KEY?.trim();
  if (!key || INSECURE_AGENT_KEYS.has(key)) {
    console.error("AGENT_API_KEY must be set to a unique production value");
    process.exit(1);
  }
}

interface WatchEntry {
  orderId: string;
  orderPath: string;
}

interface PendingUnlink {
  fromPath: string;
  fileName: string;
  orderId: string;
  isDesigner: boolean;
}

const watchEntries = new Map<string, WatchEntry>();
const watchers = new Map<string, FSWatcher>();
const pendingUnlinks = new Map<string, PendingUnlink>();
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

function pendingKey(orderId: string, fileName: string): string {
  return `${orderId}:${fileName.toLowerCase()}`;
}

function isImageFile(fileName: string): boolean {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

async function postEvents(events: AgentEventPayload[]) {
  if (events.length === 0) return true;
  const ingestUrl = `${API_URL}/api/events/ingest`;
  try {
    const res = await fetch(ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-agent-key": AGENT_KEY,
      },
      body: JSON.stringify({ events }),
    });
    const responseText = await res.text();
    if (!res.ok) {
      console.error("Ingest failed:", responseText);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Ingest error:", e);
    return false;
  }
}

function makeEvent(
  entry: WatchEntry,
  partial: Partial<AgentEventPayload> & Pick<AgentEventPayload, "eventType" | "filePath" | "fileName">
): AgentEventPayload {
  return {
    orderId: entry.orderId,
    orderPath: entry.orderPath,
    occurredAt: new Date().toISOString(),
    ...partial,
  };
}

function clearPendingUnlink(key: string) {
  const timer = pendingTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    pendingTimers.delete(key);
  }
  pendingUnlinks.delete(key);
}

function clearPendingUnlinksForOrder(orderId: string) {
  for (const [key, pending] of pendingUnlinks) {
    if (pending.orderId === orderId) {
      clearPendingUnlink(key);
    }
  }
}

function postFileCreated(entry: WatchEntry, filePath: string, fileName: string) {
  if (!isImageFile(fileName)) return;
  postEvents([
    makeEvent(entry, {
      eventType: "file_created",
      filePath,
      fileName,
    }),
  ]);
}

function postFileMoved(entry: WatchEntry, fromPath: string, toPath: string, fileName: string) {
  if (!isImageFile(fileName)) return;
  postEvents([
    makeEvent(entry, {
      eventType: "file_moved",
      filePath: toPath,
      fileName,
      fromPath,
      toPath,
    }),
  ]);
}

function flushPendingUnlink(entry: WatchEntry, key: string) {
  const pending = pendingUnlinks.get(key);
  if (!pending || pending.orderId !== entry.orderId) return;

  clearPendingUnlink(key);

  if (pending.isDesigner) {
    postEvents([
      makeEvent(entry, {
        eventType: "file_removed_from_designer",
        filePath: pending.fromPath,
        fileName: pending.fileName,
        fromPath: pending.fromPath,
      }),
    ]);
    return;
  }

  if (isUnderOrderTree(entry.orderPath, pending.fromPath)) {
    postEvents([
      makeEvent(entry, {
        eventType: "file_deleted",
        filePath: pending.fromPath,
        fileName: pending.fileName,
        fromPath: pending.fromPath,
      }),
    ]);
  }
}

function schedulePendingUnlink(entry: WatchEntry, filePath: string, fileName: string) {
  const key = pendingKey(entry.orderId, fileName);
  clearPendingUnlink(key);

  pendingUnlinks.set(key, {
    fromPath: filePath,
    fileName,
    orderId: entry.orderId,
    isDesigner: isDesignerFilePath(filePath, entry.orderPath),
  });

  pendingTimers.set(
    key,
    setTimeout(() => flushPendingUnlink(entry, key), MOVE_PAIR_MS)
  );
}

function tryPairMove(entry: WatchEntry, filePath: string, fileName: string): boolean {
  const key = pendingKey(entry.orderId, fileName);
  const pending = pendingUnlinks.get(key);
  if (!pending || pending.orderId !== entry.orderId) return false;

  clearPendingUnlink(key);
  postFileMoved(entry, pending.fromPath, filePath, fileName);
  return true;
}

async function walkDesignerImages(dir: string): Promise<string[]> {
  const results: string[] = [];
  async function walk(current: string) {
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
      } else if (e.isFile() && isImageFile(e.name)) {
        results.push(full);
      }
    }
  }
  await walk(dir);
  return results;
}

async function reconcileDesignerFolders(entry: WatchEntry) {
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
    const files = await walkDesignerImages(designerDir);
    for (const filePath of files) {
      const fileName = path.basename(filePath);
      postFileCreated(entry, filePath, fileName);
    }
  }
}

function stopWatch(orderId: string) {
  const watcher = watchers.get(orderId);
  if (watcher) {
    void watcher.close();
    watchers.delete(orderId);
  }
  watchEntries.delete(orderId);
  clearPendingUnlinksForOrder(orderId);
  console.log("Stopped watching order:", orderId);
}

async function syncWatches() {
  const res = await fetch(`${API_URL}/api/events/ingest`, {
    headers: { "x-agent-key": AGENT_KEY },
  });
  if (!res.ok) return;

  const { watches: list } = (await res.json()) as { watches: { orderId: string; folderPath: string }[] };
  const activeIds = new Set(list.map((w) => w.orderId));

  for (const orderId of [...watchEntries.keys()]) {
    if (!activeIds.has(orderId)) {
      stopWatch(orderId);
    }
  }

  for (const w of list) {
    const existing = watchEntries.get(w.orderId);
    const normalizedPath = normalizeOrderPath(w.folderPath);
    if (existing && normalizeOrderPath(existing.orderPath) !== normalizedPath) {
      stopWatch(w.orderId);
    }
    if (!watchEntries.has(w.orderId)) {
      startWatch({ orderId: w.orderId, orderPath: w.folderPath });
    }
  }
}

function startWatch(entry: WatchEntry) {
  const orderPath = normalizeOrderPath(entry.orderPath);
  console.log("Watching:", orderPath);
  watchEntries.set(entry.orderId, { orderId: entry.orderId, orderPath });

  const watcher = chokidar.watch(orderPath, {
    persistent: true,
    ignoreInitial: true,
    depth: 99,
    usePolling: IS_WINDOWS,
    interval: 750,
    binaryInterval: 1000,
    awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 300 },
  });

  watcher.on("addDir", (dirPath) => {
    const folderName = path.basename(dirPath);
    const rel = getRelativePathFromOrder(orderPath, dirPath);
    if (!shouldReportFolderEvent(rel)) return;

    postEvents([
      makeEvent(entry, {
        eventType: "folder_created",
        filePath: dirPath,
        fileName: folderName,
        folderName,
      }),
    ]);

    if (isDesignerRootFolder(folderName)) {
      void reconcileDesignerFolders(entry);
      setTimeout(() => void reconcileDesignerFolders(entry), 800);
    }
  });

  watcher.on("unlinkDir", (dirPath) => {
    const folderName = path.basename(dirPath);
    const rel = getRelativePathFromOrder(orderPath, dirPath);
    if (!shouldReportFolderEvent(rel)) return;

    postEvents([
      makeEvent(entry, {
        eventType: "folder_deleted",
        filePath: dirPath,
        fileName: folderName,
        folderName,
      }),
    ]);
  });

  watcher.on("add", (filePath) => {
    const fileName = path.basename(filePath);
    if (!isImageFile(fileName)) return;
    if (!isUnderOrderTree(orderPath, filePath)) return;
    if (tryPairMove(entry, filePath, fileName)) return;
    postFileCreated(entry, filePath, fileName);
  });

  watcher.on("unlink", (filePath) => {
    const fileName = path.basename(filePath);
    if (!isImageFile(fileName)) return;
    if (!isUnderOrderTree(orderPath, filePath)) return;
    schedulePendingUnlink(entry, filePath, fileName);
  });

  watchers.set(entry.orderId, watcher);
  void reconcileDesignerFolders(entry);
}

async function reconcileAllOrders() {
  for (const entry of watchEntries.values()) {
    postEvents([
      makeEvent(entry, {
        eventType: "reconciliation",
        filePath: entry.orderPath,
        fileName: "sync",
      }),
    ]);
  }
}

console.log("Production Tracker Watch Agent");
console.log("API:", API_URL);
console.log("Windows polling:", IS_WINDOWS);
console.log("Workflow detection: folder events + reconciliation");

syncWatches();
setInterval(syncWatches, SYNC_MS);
setInterval(reconcileAllOrders, RECONCILE_MS);
