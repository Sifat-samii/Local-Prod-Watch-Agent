import { IMAGE_EXTENSIONS } from "@production-tracker/shared-types";

import chokidar from "chokidar";

import fs from "fs/promises";

import path from "path";

import type { AgentEventPayload, FileAccessKind } from "@production-tracker/shared-types";

import {

  getRelativePathFromOrder,

  isDesignerFilePath,

  isDesignerRootFolder,

  isQcRootFolder,

  isUnderOrderTree,

  normalizeOrderPath,

} from "./paths";



const API_URL = process.env.API_URL ?? "http://localhost:3000";

const AGENT_KEY = process.env.AGENT_API_KEY ?? "dev-agent-key";

const ACCESS_POLL_MS = 10_000;

const SYNC_MS = 5_000;

const RECONCILE_MS = 15_000;

const MOVE_PAIR_MS = 1_500;

const IS_WINDOWS = process.platform === "win32";



interface WatchEntry {

  orderId: string;

  orderPath: string;

}



interface FileStatCache {

  atimeMs: number;

  mtimeMs: number;

}



interface PendingUnlink {

  fromPath: string;

  fileName: string;

  orderId: string;

  isDesigner: boolean;

}



const accessCache = new Map<string, FileStatCache>();

const watchEntries = new Map<string, WatchEntry>();

const watchers = new Map<string, chokidar.FSWatcher>();

const pendingUnlinks = new Map<string, PendingUnlink>();

const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();



function pendingKey(orderId: string, fileName: string): string {

  return `${orderId}:${fileName.toLowerCase()}`;

}



function isImageFile(fileName: string): boolean {

  const ext = path.extname(fileName).slice(1).toLowerCase();

  return IMAGE_EXTENSIONS.has(ext);

}



function isWorkflowFile(filePath: string, orderPath: string): boolean {

  const rel = path.relative(normalizeOrderPath(orderPath), normalizeOrderPath(filePath)).split(path.sep);

  if (rel.length < 2) return false;

  const root = rel[0] ?? "";

  return isDesignerRootFolder(root) || isQcRootFolder(root);

}



async function postEvents(events: AgentEventPayload[]) {

  if (events.length === 0) return;

  try {

    const res = await fetch(`${API_URL}/api/events/ingest`, {

      method: "POST",

      headers: {

        "Content-Type": "application/json",

        "x-agent-key": AGENT_KEY,

      },

      body: JSON.stringify({ events }),

    });

    if (!res.ok) console.error("Ingest failed:", await res.text());

  } catch (e) {

    console.error("Ingest error:", e);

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



function postFileAccess(

  entry: WatchEntry,

  filePath: string,

  fileName: string,

  accessKind: FileAccessKind

) {

  if (!isImageFile(fileName)) return;

  postEvents([

    makeEvent(entry, {

      eventType: "file_access_changed",

      filePath,

      fileName,

      accessKind,

    }),

  ]);

}



function flushPendingUnlink(entry: WatchEntry, key: string) {

  const pending = pendingUnlinks.get(key);

  if (!pending || pending.orderId !== entry.orderId) return;

  clearPendingUnlink(key);

  accessCache.delete(pending.fromPath);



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

  accessCache.delete(pending.fromPath);

  postFileMoved(entry, pending.fromPath, filePath, fileName);

  return true;

}



function detectAccessKind(prev: FileStatCache | undefined, atimeMs: number, mtimeMs: number): FileAccessKind | null {

  if (!prev) return null;

  const atimeUp = atimeMs > prev.atimeMs + 500;

  const mtimeUp = mtimeMs > prev.mtimeMs + 500;

  if (atimeUp) return "read";

  if (mtimeUp) return "modify";

  return null;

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



async function syncWatches() {

  const res = await fetch(`${API_URL}/api/events/ingest`, {

    headers: { "x-agent-key": AGENT_KEY },

  });

  if (!res.ok) return;

  const { watches: list } = (await res.json()) as { watches: { orderId: string; folderPath: string }[] };



  for (const w of list) {

    if (watchEntries.has(w.orderId)) continue;

    startWatch({ orderId: w.orderId, orderPath: w.folderPath });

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

    interval: 1000,

    binaryInterval: 1500,

    awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 500 },

  });



  watcher.on("addDir", (dirPath) => {

    const folderName = path.basename(dirPath);

    const rel = getRelativePathFromOrder(orderPath, dirPath);

    if (rel.includes("/")) return;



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

      setTimeout(() => void reconcileDesignerFolders(entry), 2000);

    }

  });



  watcher.on("unlinkDir", (dirPath) => {

    const folderName = path.basename(dirPath);

    const rel = getRelativePathFromOrder(orderPath, dirPath);

    if (rel.includes("/")) return;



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



  watcher.on("change", (filePath) => {

    const fileName = path.basename(filePath);

    if (!isWorkflowFile(filePath, orderPath)) return;

    postFileAccess(entry, filePath, fileName, "modify");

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



async function pollAccessTimes() {

  for (const entry of watchEntries.values()) {

    await walkForAccess(entry);

  }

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



async function walkForAccess(entry: WatchEntry) {

  const orderPath = normalizeOrderPath(entry.orderPath);

  async function walk(dir: string) {

    let entries;

    try {

      entries = await fs.readdir(dir, { withFileTypes: true });

    } catch {

      return;

    }

    for (const e of entries) {

      const full = path.join(dir, e.name);

      if (e.isDirectory()) {

        await walk(full);

      } else if (e.isFile() && isImageFile(e.name)) {

        if (!isWorkflowFile(full, orderPath)) continue;

        try {

          const stat = await fs.stat(full);

          const key = full;

          const prev = accessCache.get(key);

          const kind = detectAccessKind(prev, stat.atimeMs, stat.mtimeMs);

          if (kind) {

            await postEvents([

              makeEvent(entry, {

                eventType: "file_access_changed",

                filePath: full,

                fileName: e.name,

                lastAccessTime: new Date(Math.max(stat.atimeMs, stat.mtimeMs)).toISOString(),

                accessKind: kind,

              }),

            ]);

          }

          accessCache.set(key, { atimeMs: stat.atimeMs, mtimeMs: stat.mtimeMs });

        } catch {

          /* ignore */

        }

      }

    }

  }

  await walk(orderPath);

}



console.log("Production Tracker Watch Agent");

console.log("API:", API_URL);

console.log("Windows polling:", IS_WINDOWS);



syncWatches();

setInterval(syncWatches, SYNC_MS);

setInterval(pollAccessTimes, ACCESS_POLL_MS);

setInterval(reconcileAllOrders, RECONCILE_MS);


