import type { AgentEventPayload } from "@production-tracker/shared-types";

import {

  getRelativePathFromOrder,

  getNestedQcFolderFromPath,

  getRootSubfolder,

  isImageFile,

  isNeedCorrectionFolder,

  isNeedQcFolder,

  isOrderRootFile,

  isReadyToDeliverFolder,

  parseDesignerFolder,

  parseQcFolder,

} from "./folder-utils";

import { isInventorySourcePath } from "./workflow-item-match";

import {
  processFileAtOrderRoot,

  processFileDeleted,

  processFileInDesignerFolder,

  processFileMoved,

  processFileRemovedFromDesigner,

  processFolderCreated,

  processFolderDeleted,

  processNeedQcPaste,

  processNeedCorrectionPaste,

  processQcFolderPaste,

  processReadyToDeliverPaste,

  resolveEmployeeFolderRole,

} from "./state-engine";

import { reconcileOrderFromDisk, reconcileFinalDoneFromDisk } from "./order-reconcile";

import { prisma } from "./db";
import { isClosedOrderStatus } from "./order-status";
import { NoShiftConfiguredError } from "./shift-resolve";
import { withWorkflowFactContext } from "./workflow-fact-context";
import { runTrackedReconciliation } from "./reconciliation-history";



export type RefreshTier = "instant" | "deferred" | "none";

export interface RouteAgentEventResult {
  ok: boolean;
  error?: string;
  skipped?: boolean;
  refreshTier: RefreshTier;
  orderId?: string;
  reason?: string;
}

export type AgentEventOrder = {
  id: string;
  folderPath: string;
};

export type AgentEventRoutingOptions = {
  deferStatusRecalculation?: boolean;
};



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



  if (payload.eventType === "file_removed_from_designer" || payload.eventType === "file_deleted") {

    const pathForRoot = payload.fromPath ?? payload.filePath;

    const rootSub = getRootSubfolder(orderPath, pathForRoot);

    if (getNestedQcFolderFromPath(orderPath, pathForRoot)) return "deferred";
    if (rootSub && parseQcFolder(rootSub)) return "deferred";

    return "instant";

  }



  if (payload.eventType === "file_created" || payload.eventType === "file_moved") {

    const destPath = payload.toPath ?? payload.filePath;

    if (isOrderRootFile(orderPath, destPath)) return "instant";



    const rootSub = getRootSubfolder(orderPath, destPath);

    if (!rootSub) return "none";

    if (getNestedQcFolderFromPath(orderPath, destPath)) return "deferred";
    if (isNeedQcFolder(rootSub)) return "deferred";

    if (isNeedCorrectionFolder(rootSub)) return "deferred";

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

  occurredAt: Date,
  options: AgentEventRoutingOptions = {}

): Promise<RefreshTier | null> {

  if (isOrderRootFile(orderPath, filePath)) {

    return null;

  }



  const rootSub = getRootSubfolder(orderPath, filePath);

  if (!rootSub) return null;

  const nestedQcFolder = getNestedQcFolderFromPath(orderPath, filePath);
  if (nestedQcFolder) {

    await processQcFolderPaste(orderId, orderPath, filePath, fileName, nestedQcFolder, occurredAt);

    return "deferred";

  }



  const employeeRole = await resolveEmployeeFolderRole(orderId, rootSub, fileName);

  if (employeeRole === "designer") {

    await processFileInDesignerFolder(
      orderId,
      orderPath,
      filePath,
      fileName,
      rootSub,
      occurredAt,
      options
    );

    return "instant";

  }

  if (isNeedQcFolder(rootSub)) {

    await processNeedQcPaste(orderId, orderPath, filePath, fileName, occurredAt);

    return "deferred";

  }

  if (isNeedCorrectionFolder(rootSub)) {

    await processNeedCorrectionPaste(orderId, orderPath, filePath, fileName, occurredAt, options);

    return "deferred";

  }

  if (employeeRole === "qc") {

    await processQcFolderPaste(orderId, orderPath, filePath, fileName, rootSub, occurredAt);

    return "deferred";

  }

  if (isReadyToDeliverFolder(rootSub)) {

    await processReadyToDeliverPaste(orderId, orderPath, filePath, fileName, occurredAt, options);

    return "deferred";

  }

  return null;

}



export async function routeAgentEvent(
  payload: AgentEventPayload,
  prefetchedOrder?: AgentEventOrder | null,
  options: AgentEventRoutingOptions = {}
): Promise<RouteAgentEventResult> {
  if (!payload.orderId) {
    return { ok: false, error: "Order id required", refreshTier: "none" as RefreshTier };
  }

  try {
    const receivedAt = new Date();
    return await withWorkflowFactContext(
      {
        source: payload.eventType === "reconciliation" ? "reconciliation" : "file_event",
        eventId: payload.eventId ?? null,
        correlationId: payload.eventId ?? null,
        occurredAt: new Date(payload.occurredAt),
        receivedAt,
        processedAt: new Date(),
        reason:
          payload.eventType === "reconciliation"
            ? "Agent-requested filesystem reconciliation"
            : null,
      },
      () => routeAgentEventInner(payload, prefetchedOrder, options)
    );
  } catch (error) {
    if (error instanceof NoShiftConfiguredError) {
      return { ok: false, error: "No shift configured in database", refreshTier: "none" as RefreshTier };
    }
    throw error;
  }
}

async function routeAgentEventInner(
  payload: AgentEventPayload,
  prefetchedOrder?: AgentEventOrder | null,
  options: AgentEventRoutingOptions = {}
): Promise<RouteAgentEventResult> {
  if (!payload.orderId) {
    return { ok: false, error: "Order id required", refreshTier: "none" as RefreshTier };
  }

  const order =
    prefetchedOrder === undefined
      ? await prisma.order.findUnique({
          where: { id: payload.orderId },
          select: { id: true, folderPath: true },
        })
      : prefetchedOrder;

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
    await runTrackedReconciliation({
      orderIds: [order.id],
      scope: payload.reconcileScope === "final_done" ? "final_done" : "order",
      source: "agent",
      reason: "Agent-requested filesystem reconciliation",
      correlationId: payload.eventId ?? null,
      operation: async () => {
        if (payload.reconcileScope === "final_done") {
          return reconcileFinalDoneFromDisk(order.id);
        }
        return reconcileOrderFromDisk(order.id, orderPath);
      },
    });

    return { ok: true, refreshTier: "instant" as RefreshTier };

  }



  const imageRequired = payload.eventType !== "file_removed_from_designer";



  if (!isImageFile(fileName) && imageRequired) {

    return { ok: true, skipped: true, refreshTier: "none" as RefreshTier };

  }



  if (

    imageRequired &&

    payload.fileSize === 0 &&

    (payload.eventType === "file_created" || payload.eventType === "file_moved")

  ) {

    return { ok: true, skipped: true, refreshTier: "none" as RefreshTier, reason: "zero_byte" };

  }



  if (payload.eventType === "file_removed_from_designer") {

    const fromPath = payload.fromPath ?? filePath;

    const designerFolder = getRootSubfolder(orderPath, fromPath);

    const employeeRole = designerFolder
      ? await resolveEmployeeFolderRole(order.id, designerFolder, fileName)
      : null;

    if (designerFolder && employeeRole === "designer" && isImageFile(fileName)) {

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

    await processFileDeleted(order.id, orderPath, deletedPath, fileName, occurredAt, options);

    return { ok: true, refreshTier: "instant" as RefreshTier };

  }



  if (payload.eventType === "file_moved" && payload.fromPath && payload.toPath) {

    await processFileMoved(

      order.id,

      orderPath,

      payload.fromPath,

      payload.toPath,

      fileName,

      occurredAt,
      options

    );

    const refreshTier = classifyAgentEventRefreshTier(payload, orderPath);

    return { ok: true, refreshTier };

  }



  const destPath = payload.toPath ?? filePath;


  if (payload.eventType === "file_created") {

    if (isOrderRootFile(orderPath, destPath) || isInventorySourcePath(orderPath, destPath)) {

      await processFileAtOrderRoot(order.id, orderPath, destPath, fileName, occurredAt, options);

      return { ok: true, refreshTier: "instant" as RefreshTier };

    }



    const tier = await routeFileAtDestination(
      order.id,
      orderPath,
      destPath,
      fileName,
      occurredAt,
      options
    );

    if (tier) {

      return { ok: true, refreshTier: tier };

    }

  }



  return { ok: true, skipped: true, refreshTier: "none" as RefreshTier };

}



export async function getActiveWatches() {

  const watches = await prisma.agentWatch.findMany({ where: { active: true } });

  if (watches.length === 0) return [];

  const orders = await prisma.order.findMany({

    where: { id: { in: watches.map((w) => w.orderId) } },

    select: { id: true, finalDonePath: true },

  });

  const finalDoneById = new Map(orders.map((o) => [o.id, o.finalDonePath]));

  return watches.map((w) => ({

    orderId: w.orderId,

    folderPath: w.folderPath,

    finalDonePath: finalDoneById.get(w.orderId) ?? null,

  }));

}



export async function registerWatch(orderId: string, folderPath: string) {

  await prisma.agentWatch.upsert({

    where: { orderId },

    create: { orderId, folderPath, active: true },

    update: { folderPath, active: true },

  });

}

/** Deactivate agent watch for one category order (idempotent). */
export async function disableAgentWatchForOrder(orderId: string): Promise<void> {
  await prisma.agentWatch.updateMany({
    where: { orderId, active: true },
    data: { active: false },
  });
}

/** Deactivate watches for all category orders under a main order. */
export async function disableAgentWatchesForMainOrder(mainOrderId: string): Promise<void> {
  const orders = await prisma.order.findMany({
    where: { mainOrderId },
    select: { id: true },
  });
  if (orders.length === 0) return;

  await prisma.agentWatch.updateMany({
    where: { orderId: { in: orders.map((order) => order.id) }, active: true },
    data: { active: false },
  });
}

/** Central helper: disable watch when order reaches a closed status. */
export async function disableAgentWatchForClosedOrder(
  orderId: string,
  status: string
): Promise<void> {
  if (!isClosedOrderStatus(status)) return;
  await disableAgentWatchForOrder(orderId);
}


