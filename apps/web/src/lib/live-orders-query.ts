import { prisma } from "./db";
import { enrichCategoryOrder, enrichMainOrder } from "./main-order";
import { CLOSED_ORDER_STATUSES } from "./order-status";

export const liveWorkflowItemSelect = {
  id: true,
  baseName: true,
  rawFileName: true,
  needQcFileName: true,
  completedFileName: true,
  finalQcFileName: true,
  rawRelativePath: true,
  inventoryRelativePath: true,
  status: true,
  hasFinalQc: true,
  imageCategory: true,
  targetEditMinutes: true,
  designerName: true,
  qcName: true,
  isReverted: true,
  isReference: true,
  hasWrongFolderStatus: true,
  wrongFolderDetails: true,
  wrongFolderAt: true,
  claimedAt: true,
  inProgressAt: true,
  needQcAt: true,
  qcInProgressAt: true,
  completedAt: true,
  finalQcCompletedAt: true,
  fileFlags: {
    select: {
      id: true,
      flagType: true,
      details: true,
      fileName: true,
      createdAt: true,
    },
  },
  revertLogs: {
    select: {
      revertedByDesigner: true,
      occurredAt: true,
    },
  },
} as const;

export const liveCategoryOrderInclude = {
  shift: { select: { id: true, name: true } },
  assignedDesigners: true,
  assignedQcs: true,
  timePauses: {
    select: { pausedAt: true, resumedAt: true },
    orderBy: { pausedAt: "asc" as const },
  },
  workflowItems: {
    select: liveWorkflowItemSelect,
    orderBy: { baseName: "asc" as const },
  },
  fileRevertLogs: {
    select: { reclaimedAt: true },
    orderBy: { occurredAt: "desc" as const },
  },
} as const;

export function activeOrderStatusWhere() {
  return { status: { notIn: CLOSED_ORDER_STATUSES } };
}

type WorkflowItemQueryRow = {
  fileFlags?: Array<{
    id: string;
    flagType: string;
    details: string;
    fileName: string | null;
    createdAt: Date;
  }>;
  revertLogs?: Array<{
    revertedByDesigner: string | null;
    occurredAt: Date;
  }>;
};

/** Prisma panics on nested orderBy/take at scale; sort in JS instead. */
export function normalizeWorkflowItemRelations<T extends WorkflowItemQueryRow>(item: T): T {
  return {
    ...item,
    fileFlags: item.fileFlags
      ? [...item.fileFlags].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      : item.fileFlags,
    revertLogs: item.revertLogs
      ? [...item.revertLogs]
          .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
          .slice(0, 1)
      : item.revertLogs,
  };
}

export function normalizeCategoryOrderRelations<T extends { workflowItems: WorkflowItemQueryRow[] }>(
  order: T
): T {
  return {
    ...order,
    workflowItems: order.workflowItems.map(normalizeWorkflowItemRelations),
  };
}

export function normalizeMainOrderRelations<
  T extends { categoryOrders: Array<{ workflowItems: WorkflowItemQueryRow[] }> },
>(main: T): T {
  return {
    ...main,
    categoryOrders: main.categoryOrders.map(normalizeCategoryOrderRelations),
  };
}

export async function fetchAllLiveMainOrders() {
  const activeWhere = activeOrderStatusWhere();

  const mainOrdersRaw = await prisma.mainOrder.findMany({
    where: activeWhere,
    include: {
      categoryOrders: {
        where: activeWhere,
        include: liveCategoryOrderInclude,
        orderBy: { orderCategoryName: "asc" },
      },
    },
    orderBy: { registeredAt: "desc" },
  });

  const mainOrders = mainOrdersRaw.map((m) =>
    enrichMainOrder(normalizeMainOrderRelations(m))
  );

  const orphanOrders = await prisma.order.findMany({
    where: {
      mainOrderId: null,
      ...activeWhere,
    },
    include: liveCategoryOrderInclude,
    orderBy: { registeredAt: "desc" },
  });

  const orphanMainOrders = orphanOrders.map((order) => {
    const normalized = normalizeCategoryOrderRelations(order);
    return enrichMainOrder({
      id: `orphan-${order.id}`,
      mainFolderName: order.folderName.split(" - ")[0] ?? order.folderName,
      mainFolderPath: order.folderPath,
      clientName: order.clientName,
      finalDoneRootPath: null,
      status: order.status,
      registeredAt: order.registeredAt,
      readyToUploadAt: order.readyToUploadAt,
      categoryOrders: [normalized],
    });
  });

  return [...mainOrders, ...orphanMainOrders];
}

export async function fetchLiveMainOrderById(mainOrderId: string) {
  const activeWhere = activeOrderStatusWhere();

  const main = await prisma.mainOrder.findFirst({
    where: { id: mainOrderId, ...activeWhere },
    include: {
      categoryOrders: {
        where: activeWhere,
        include: liveCategoryOrderInclude,
        orderBy: { orderCategoryName: "asc" },
      },
    },
  });

  if (!main) return null;
  return enrichMainOrder(normalizeMainOrderRelations(main));
}

export async function fetchLiveCategoryOrderRefresh(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: liveCategoryOrderInclude,
  });

  if (!order) return null;

  const normalized = normalizeCategoryOrderRelations(order);
  const enriched = enrichCategoryOrder(normalized);

  return {
    orderId: order.id,
    mainOrderId: order.mainOrderId,
    orphanMainOrderId: order.mainOrderId ? null : `orphan-${order.id}`,
    category: {
      ...enriched,
      isPriority: order.isPriority,
      fileRevertLogs: order.fileRevertLogs,
    },
  };
}
