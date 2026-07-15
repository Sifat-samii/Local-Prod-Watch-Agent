import type { PrismaClient } from "@prisma/client";
import { prisma } from "./db";
import { enrichCategoryOrder, enrichMainOrder } from "./main-order";
import type { WorkflowItemProgressInput } from "./order-progress";
import { hasEffectiveWrongFolderStatus } from "./wrong-folder-recovery";

export type IssueSummary = {
  wrongFolder: number;
  qcRevert: number;
  correction: number;
  correctionLogs: number;
  unreclaimedReverts: number;
  total: number;
};

export type StatusCounts = Record<string, number>;

type WorkflowItemFlag = { flagType: string };

type WorkflowItemOverviewInput = WorkflowItemProgressInput & {
  id: string;
  rawFileName: string;
  designerName: string | null;
  qcName: string | null;
  hasWrongFolderStatus?: boolean;
  targetEditMinutes?: number | null;
  fileFlags?: WorkflowItemFlag[];
};

type RevertLogInput = {
  reclaimedAt: Date | null;
};

export function computeStatusCounts(items: WorkflowItemOverviewInput[]): StatusCounts {
  const counts: StatusCounts = {};
  for (const item of items) {
    if (item.isReference) {
      counts.reference = (counts.reference ?? 0) + 1;
      continue;
    }
    const key =
      item.status === "final_qc_completed"
        ? "final_qc_completed"
        : item.hasFinalQc || item.status === "final_qc"
        ? "final_qc"
        : item.status === "completed"
          ? "completed"
          : item.status;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export function countReferenceFiles(items: { isReference?: boolean }[]): number {
  return items.filter((item) => item.isReference === true).length;
}

export function computeIssueSummary(
  items: WorkflowItemOverviewInput[],
  revertLogs: RevertLogInput[] = [],
  correctionLogCount = 0
): IssueSummary {
  let wrongFolder = 0;
  let qcRevert = 0;
  let correction = 0;

  for (const item of items) {
    if (hasEffectiveWrongFolderStatus({
      status: item.status,
      hasFinalQc: item.hasFinalQc,
      hasWrongFolderStatus: item.hasWrongFolderStatus ?? false,
    })) {
      wrongFolder++;
    }
    for (const flag of item.fileFlags ?? []) {
      if (flag.flagType === "qc_revert") qcRevert++;
      else if (flag.flagType === "correction") correction++;
    }
  }

  const unreclaimedReverts = revertLogs.filter((log) => !log.reclaimedAt).length;
  const total =
    wrongFolder +
    qcRevert +
    correction +
    unreclaimedReverts +
    correctionLogCount;

  return {
    wrongFolder,
    qcRevert,
    correction,
    correctionLogs: correctionLogCount,
    unreclaimedReverts,
    total,
  };
}

function aggregateStatusCounts(categories: { statusCounts: StatusCounts }[]): StatusCounts {
  const merged: StatusCounts = {};
  for (const category of categories) {
    for (const [status, count] of Object.entries(category.statusCounts)) {
      merged[status] = (merged[status] ?? 0) + count;
    }
  }
  return merged;
}

const categoryOverviewInclude = {
  shift: { select: { id: true, name: true } },
  assignedDesigners: { select: { id: true, designerName: true, assignedAt: true } },
  assignedQcs: { select: { id: true, qcName: true, assignedAt: true } },
  workflowItems: {
    select: {
      id: true,
      baseName: true,
      rawFileName: true,
      status: true,
      hasFinalQc: true,
      isReference: true,
      designerName: true,
      qcName: true,
      hasWrongFolderStatus: true,
      targetEditMinutes: true,
      fileFlags: { select: { flagType: true, details: true, fileName: true } },
    },
    orderBy: { baseName: "asc" as const },
  },
  fileRevertLogs: {
    select: { id: true, reclaimedAt: true },
  },
  _count: { select: { correctionLogs: true } },
} as const;

const categoryDetailInclude = {
  shift: { select: { id: true, name: true } },
  assignedDesigners: true,
  assignedQcs: true,
  discoveredDesigners: true,
  workflowFolders: { orderBy: { createdAt: "asc" as const } },
  workflowItems: {
    orderBy: { baseName: "asc" as const },
    include: {
      fileFlags: { orderBy: { createdAt: "desc" as const } },
    },
  },
  fileFlags: { orderBy: { createdAt: "desc" as const }, take: 20 },
  fileRevertLogs: { orderBy: { occurredAt: "desc" as const }, take: 10 },
  correctionLogs: { orderBy: { occurredAt: "desc" as const }, take: 10 },
  mainOrder: {
    select: {
      id: true,
      mainFolderName: true,
      mainFolderPath: true,
      clientName: true,
      status: true,
      readyToUploadAt: true,
      finalDoneRootPath: true,
      registeredAt: true,
    },
  },
} as const;

function serializeCategorySummary(order: {
  id: string;
  folderName: string;
  folderPath: string;
  orderCategoryName: string | null;
  imageCategory: string | null;
  clientName: string | null;
  isPriority: boolean;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  registeredAt: Date;
  readyToUploadAt: Date | null;
  finalDonePath: string | null;
  shift: { id: string; name: string } | null;
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: WorkflowItemOverviewInput[];
  fileRevertLogs: RevertLogInput[];
  _count: { correctionLogs: number };
}) {
  const display = enrichCategoryOrder({
    id: order.id,
    folderName: order.folderName,
    folderPath: order.folderPath,
    clientName: order.clientName,
    imageCategory: order.imageCategory,
    orderCategoryName: order.orderCategoryName,
    status: order.status,
    avgEditMinutes: order.avgEditMinutes,
    totalImageCount: order.totalImageCount,
    finalDonePath: order.finalDonePath,
    assignedDesigners: order.assignedDesigners,
    assignedQcs: order.assignedQcs,
    workflowItems: order.workflowItems,
  });

  const statusCounts = computeStatusCounts(order.workflowItems);
  const referenceCount = countReferenceFiles(order.workflowItems);
  const issues = computeIssueSummary(
    order.workflowItems,
    order.fileRevertLogs,
    order._count.correctionLogs
  );

  return {
    id: order.id,
    folderName: order.folderName,
    folderPath: order.folderPath,
    orderCategoryName: order.orderCategoryName,
    imageCategory: order.imageCategory,
    clientName: order.clientName,
    isPriority: order.isPriority,
    status: order.status,
    avgEditMinutes: order.avgEditMinutes,
    totalImageCount: order.totalImageCount,
    referenceCount,
    registeredAt: order.registeredAt.toISOString(),
    readyToUploadAt: order.readyToUploadAt?.toISOString() ?? null,
    finalDonePath: order.finalDonePath,
    shift: order.shift,
    assignedDesigners: order.assignedDesigners,
    assignedQcs: order.assignedQcs,
    display,
    statusCounts,
    issues,
  };
}

export async function getOrdersOverview(db: PrismaClient = prisma) {
  const mainOrdersRaw = await db.mainOrder.findMany({
    orderBy: { registeredAt: "desc" },
    include: {
      categoryOrders: {
        include: categoryOverviewInclude,
        orderBy: { orderCategoryName: "asc" },
      },
    },
  });

  const orphanOrders = await db.order.findMany({
    where: { mainOrderId: null },
    include: categoryOverviewInclude,
    orderBy: { registeredAt: "desc" },
  });

  const mainOrders = [
    ...mainOrdersRaw.map((main) => {
      const categories = main.categoryOrders.map(serializeCategorySummary);
      const enriched = enrichMainOrder({
        id: main.id,
        mainFolderName: main.mainFolderName,
        mainFolderPath: main.mainFolderPath,
        clientName: main.clientName,
        finalDoneRootPath: main.finalDoneRootPath,
        status: main.status,
        readyToUploadAt: main.readyToUploadAt,
        categoryOrders: main.categoryOrders.map((order) => ({
          ...order,
          assignedDesigners: order.assignedDesigners,
          assignedQcs: order.assignedQcs,
          workflowItems: order.workflowItems,
        })),
      });

      const issueCount = categories.reduce((sum, c) => sum + c.issues.total, 0);
      const totalImages = categories.reduce((sum, c) => sum + c.totalImageCount, 0);

      return {
        id: main.id,
        mainFolderName: main.mainFolderName,
        mainFolderPath: main.mainFolderPath,
        clientName: main.clientName,
        finalDoneRootPath: main.finalDoneRootPath,
        status: main.status,
        registeredAt: main.registeredAt.toISOString(),
        readyToUploadAt: main.readyToUploadAt?.toISOString() ?? null,
        registrationShift: enriched.registrationShift,
        display: enriched.display,
        categoryCount: categories.length,
        totalImages,
        issueCount,
        statusCounts: aggregateStatusCounts(categories),
        categories,
        isOrphan: false,
      };
    }),
    ...orphanOrders.map((order) => {
      const category = serializeCategorySummary(order);
      const enriched = enrichMainOrder({
        id: `orphan-${order.id}`,
        mainFolderName: order.folderName.split(" - ")[0] ?? order.folderName,
        mainFolderPath: order.folderPath,
        clientName: order.clientName,
        finalDoneRootPath: null,
        status: order.status,
        readyToUploadAt: order.readyToUploadAt,
        categoryOrders: [order],
      });

      return {
        id: `orphan-${order.id}`,
        mainFolderName: enriched.mainFolderName,
        mainFolderPath: enriched.mainFolderPath,
        clientName: order.clientName,
        finalDoneRootPath: null,
        status: order.status,
        registeredAt: order.registeredAt.toISOString(),
        readyToUploadAt: order.readyToUploadAt?.toISOString() ?? null,
        registrationShift: enriched.registrationShift,
        display: enriched.display,
        categoryCount: 1,
        totalImages: category.totalImageCount,
        issueCount: category.issues.total,
        statusCounts: category.statusCounts,
        categories: [category],
        isOrphan: true,
      };
    }),
  ];

  const floor = {
    mainOrderCount: mainOrders.length,
    categoryOrderCount: mainOrders.reduce((sum, m) => sum + m.categoryCount, 0),
    totalImages: mainOrders.reduce((sum, m) => sum + m.totalImages, 0),
    readyToUploadCount: mainOrders.filter((m) => m.status === "ready_to_upload").length,
    issueOrderCount: mainOrders.filter((m) => m.issueCount > 0).length,
    inProgressCount: mainOrders.filter((m) =>
      ["in_progress", "qc_done", "final_qc"].includes(m.status)
    ).length,
  };

  return { floor, mainOrders };
}

export async function getCategoryOverviewDetail(orderId: string, db: PrismaClient = prisma) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: categoryDetailInclude,
  });

  if (!order) return null;

  const summary = serializeCategorySummary({
    ...order,
    assignedDesigners: order.assignedDesigners.map((d) => ({
      id: d.id,
      designerName: d.designerName,
    })),
    assignedQcs: order.assignedQcs.map((q) => ({ id: q.id, qcName: q.qcName })),
    workflowItems: order.workflowItems,
    fileRevertLogs: order.fileRevertLogs,
    _count: { correctionLogs: order.correctionLogs.length },
  });

  return {
    ...summary,
    mainOrder: order.mainOrder
      ? {
          ...order.mainOrder,
          registeredAt: order.mainOrder.registeredAt.toISOString(),
          readyToUploadAt: order.mainOrder.readyToUploadAt?.toISOString() ?? null,
        }
      : null,
    discoveredDesigners: order.discoveredDesigners,
    workflowFolders: order.workflowFolders.map((folder) => ({
      id: folder.id,
      folderName: folder.folderName,
      folderType: folder.folderType,
      employeeName: folder.employeeName,
      relativePath: folder.relativePath,
      createdAt: folder.createdAt.toISOString(),
    })),
    fileFlags: order.fileFlags.map((flag) => ({
      id: flag.id,
      flagType: flag.flagType,
      details: flag.details,
      fileName: flag.fileName,
      createdAt: flag.createdAt.toISOString(),
    })),
    recentReverts: order.fileRevertLogs.map((log) => ({
      id: log.id,
      fileName: log.fileName,
      baseName: log.baseName,
      revertedByDesigner: log.revertedByDesigner,
      previousStatus: log.previousStatus,
      revertType: log.revertType,
      occurredAt: log.occurredAt.toISOString(),
      reclaimedBy: log.reclaimedBy,
      reclaimedAt: log.reclaimedAt?.toISOString() ?? null,
    })),
    recentCorrections: order.correctionLogs.map((log) => ({
      id: log.id,
      fileName: log.fileName,
      baseName: log.baseName,
      correctionNumber: log.correctionNumber,
      designerName: log.designerName,
      qcName: log.qcName,
      occurredAt: log.occurredAt.toISOString(),
      reclaimedAt: log.reclaimedAt?.toISOString() ?? null,
    })),
    files: order.workflowItems.map((item) => ({
      id: item.id,
      rawFileName: item.rawFileName,
      status: item.status,
      hasFinalQc: item.hasFinalQc,
      isReference: item.isReference,
      designerName: item.designerName,
      qcName: item.qcName,
      targetEditMinutes: item.targetEditMinutes,
      hasWrongFolderStatus: item.hasWrongFolderStatus,
      flags: item.fileFlags.map((f) => ({ flagType: f.flagType, details: f.details })),
    })),
  };
}
