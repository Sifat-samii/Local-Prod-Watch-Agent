import type { AgentEventPayload } from "@production-tracker/shared-types";

import {

  getRelativePathFromOrder,

  getRootSubfolder,

  isImageFile,

  isNeedQcFolder,

  isOrderRootFile,

  isReadyToDeliverFolder,

  parseDesignerFolder,

  parseQcFolder,

} from "./folder-utils";

import {

  processFileAccessChanged,

  processFileAtOrderRoot,

  processFileDeleted,

  processFileInDesignerFolder,

  processFileMoved,

  processFileRemovedFromDesigner,

  processFolderCreated,

  processFolderDeleted,

  processNeedQcPaste,

  processQcFolderPaste,

  processReadyToDeliverPaste,

} from "./state-engine";

import { reconcileOrderFromDisk } from "./order-reconcile";

export function isDesignerCopyReadEvent(orderPath: string, payload: AgentEventPayload): boolean {
  if (payload.eventType !== "file_access_changed" || payload.accessKind !== "read") return false;
  const rootSub = getRootSubfolder(orderPath, payload.filePath);
  return !!(rootSub && parseDesignerFolder(rootSub));
}

import { prisma } from "./db";



export type RefreshTier = "instant" | "deferred" | "none";



export function classifyAgentEventRefreshTier(

  payload: AgentEventPayload,

  orderPath: string,

  skipped = false

): RefreshTier {

  if (skipped) return "none";



  if (payload.eventType === "folder_created" || payload.eventType === "folder_deleted") {

    return "instant";

  }



  if (payload.eventType === "reconciliation") {

    return "instant";

  }



  if (

    payload.eventType === "file_access_changed" ||

    payload.eventType === "file_removed_from_designer" ||

    payload.eventType === "file_deleted"

  ) {

    const pathForRoot = payload.fromPath ?? payload.filePath;

    const rootSub = getRootSubfolder(orderPath, pathForRoot);

    if (rootSub && parseQcFolder(rootSub)) return "deferred";

    return "instant";

  }



  if (payload.eventType === "file_created" || payload.eventType === "file_moved") {

    const destPath = payload.toPath ?? payload.filePath;

    if (isOrderRootFile(orderPath, destPath)) return "instant";



    const rootSub = getRootSubfolder(orderPath, destPath);

    if (!rootSub) return "none";

    if (isNeedQcFolder(rootSub)) return "deferred";

    if (parseQcFolder(rootSub)) return "deferred";

    if (isReadyToDeliverFolder(rootSub)) return "deferred";

    if (parseDesignerFolder(rootSub)) return "instant";

  }



  return "none";

}



async function routeFileAtDestination(

  orderId: string,

  orderPath: string,

  filePath: string,

  fileName: string,

  occurredAt: Date

): Promise<RefreshTier | null> {

  if (isOrderRootFile(orderPath, filePath)) {

    return null;

  }



  const rootSub = getRootSubfolder(orderPath, filePath);

  if (!rootSub) return null;



  if (parseDesignerFolder(rootSub)) {

    await processFileInDesignerFolder(orderId, orderPath, filePath, fileName, rootSub, occurredAt);

    return "instant";

  }

  if (isNeedQcFolder(rootSub)) {

    await processNeedQcPaste(orderId, orderPath, filePath, fileName, occurredAt);

    return "deferred";

  }

  if (parseQcFolder(rootSub)) {

    await processQcFolderPaste(orderId, orderPath, filePath, fileName, rootSub, occurredAt);

    return "deferred";

  }

  if (isReadyToDeliverFolder(rootSub)) {

    await processReadyToDeliverPaste(orderId, orderPath, filePath, fileName, occurredAt);

    return "deferred";

  }

  return null;

}



export async function routeAgentEvent(payload: AgentEventPayload) {

  const order = await prisma.order.findUnique({ where: { id: payload.orderId } });

  if (!order) return { ok: false, error: "Order not found", refreshTier: "none" as RefreshTier };



  const orderPath = order.folderPath;

  const filePath = payload.filePath;

  const fileName = payload.fileName;

  const occurredAt = new Date(payload.occurredAt);



  if (payload.eventType === "folder_created" && payload.folderName) {

    const folderRelativePath = filePath

      ? getRelativePathFromOrder(orderPath, filePath)

      : payload.folderName;

    await processFolderCreated(order.id, orderPath, folderRelativePath, payload.folderName, occurredAt);

    return { ok: true, refreshTier: "instant" as RefreshTier };

  }



  if (payload.eventType === "folder_deleted" && payload.folderName) {

    const folderRelativePath = filePath

      ? getRelativePathFromOrder(orderPath, filePath)

      : payload.folderName;

    await processFolderDeleted(order.id, orderPath, folderRelativePath, payload.folderName, occurredAt);

    return { ok: true, refreshTier: "instant" as RefreshTier };

  }



  if (payload.eventType === "reconciliation") {

    await reconcileOrderFromDisk(order.id, orderPath);

    return { ok: true, refreshTier: "instant" as RefreshTier };

  }



  const imageRequired =

    payload.eventType !== "file_access_changed" &&

    payload.eventType !== "file_removed_from_designer";



  if (!isImageFile(fileName) && imageRequired) {

    return { ok: true, skipped: true, refreshTier: "none" as RefreshTier };

  }



  if (payload.eventType === "file_removed_from_designer") {

    const fromPath = payload.fromPath ?? filePath;

    const designerFolder = getRootSubfolder(orderPath, fromPath);

    if (designerFolder && parseDesignerFolder(designerFolder) && isImageFile(fileName)) {

      await processFileRemovedFromDesigner(

        order.id,

        orderPath,

        fromPath,

        fileName,

        designerFolder,

        occurredAt

      );

      return { ok: true, refreshTier: "instant" as RefreshTier };

    }

    return { ok: true, skipped: true, refreshTier: "none" as RefreshTier };

  }



  if (payload.eventType === "file_deleted") {

    const deletedPath = payload.fromPath ?? filePath;

    await processFileDeleted(order.id, orderPath, deletedPath, fileName, occurredAt);

    return { ok: true, refreshTier: "instant" as RefreshTier };

  }



  if (payload.eventType === "file_moved" && payload.fromPath && payload.toPath) {

    await processFileMoved(

      order.id,

      orderPath,

      payload.fromPath,

      payload.toPath,

      fileName,

      occurredAt

    );

    const refreshTier = classifyAgentEventRefreshTier(payload, orderPath);

    return { ok: true, refreshTier };

  }



  const destPath = payload.toPath ?? filePath;

  const rootSub = getRootSubfolder(orderPath, destPath);



  if (payload.eventType === "file_access_changed" && rootSub) {

    const designer = parseDesignerFolder(rootSub);

    const qc = parseQcFolder(rootSub);

    if (designer) {

      await processFileAccessChanged(

        order.id,

        orderPath,

        destPath,

        fileName,

        "designer",

        rootSub,

        occurredAt,

        payload.accessKind

      );

    } else if (qc) {

      await processFileAccessChanged(

        order.id,

        orderPath,

        destPath,

        fileName,

        "qc",

        rootSub,

        occurredAt,

        payload.accessKind

      );

    }

    const refreshTier = classifyAgentEventRefreshTier(payload, orderPath);

    return { ok: true, refreshTier };

  }



  if (payload.eventType === "file_created") {

    if (isOrderRootFile(orderPath, destPath)) {

      await processFileAtOrderRoot(order.id, orderPath, destPath, fileName, occurredAt);

      return { ok: true, refreshTier: "instant" as RefreshTier };

    }



    const tier = await routeFileAtDestination(order.id, orderPath, destPath, fileName, occurredAt);

    if (tier) {

      return { ok: true, refreshTier: tier };

    }

  }



  return { ok: true, skipped: true, refreshTier: "none" as RefreshTier };

}



export async function getActiveWatches() {

  return prisma.agentWatch.findMany({ where: { active: true } });

}



export async function registerWatch(orderId: string, folderPath: string) {

  await prisma.agentWatch.upsert({

    where: { orderId },

    create: { orderId, folderPath, active: true },

    update: { folderPath, active: true },

  });

}


