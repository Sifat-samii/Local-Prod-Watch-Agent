import { prisma } from "./db";
import {
  categoryHasAnyFinalQc,
  computeCategoryQcProgress,
  computeMainOrderQcProgress,
  isCategoryFinalQcComplete,
  isCategoryQcComplete,
  type WorkflowItemProgressInput,
} from "./order-progress";
import { isPendingArrangeItem } from "./qc2-delivery";

export interface Qc2RunSummary {
  id: string;
  status: string;
  mode: string;
  movedCount: number;
  skippedCount: number;
  failedCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface Qc2CategorySummary {
  id: string;
  orderCategoryName: string | null;
  folderName: string;
  folderPath: string;
  finalDonePath: string | null;
  status: string;
  totalImageCount: number;
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
  hasAnyFinalQc: boolean;
  completedCount: number;
  finalQcCount: number;
  pendingArrangeCount: number;
  finalQcArrangedAt: string | null;
  finalQcCompletedAt: string | null;
  canArrange: boolean;
  canCompleteQc2: boolean;
  lastRun: Qc2RunSummary | null;
}

export interface Qc2MainSummary {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  status: string;
  finalDoneRootPath: string | null;
  qcProgress: number;
  allFinalQcComplete: boolean;
  allFinalQcCompleted: boolean;
  readyToUpload: boolean;
  categories: Qc2CategorySummary[];
}

type ArrangeInput = {
  status: string;
  hasFinalQc: boolean;
};

type Qc2RunRow = {
  id: string;
  status: string;
  mode: string;
  movedCount: number;
  skippedCount: number;
  failedCount: number;
  startedAt: Date;
  completedAt: Date | null;
};

type CategoryRow = {
  id: string;
  orderCategoryName: string | null;
  folderName: string;
  folderPath: string;
  finalDonePath: string | null;
  status: string;
  totalImageCount: number;
  finalQcArrangedAt: Date | null;
  finalQcCompletedAt: Date | null;
  workflowItems: ArrangeInput[];
  qc2ArrangeRuns: Qc2RunRow[];
};

type MainOrderRow = {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  status: string;
  finalDoneRootPath: string | null;
  categoryOrders: CategoryRow[];
};

const CATEGORY_INCLUDE = {
  workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } },
  qc2ArrangeRuns: { orderBy: { startedAt: "desc" as const }, take: 1 },
} as const;

function toProgressInput(items: ArrangeInput[]): WorkflowItemProgressInput[] {
  return items.map((item) => ({ status: item.status, hasFinalQc: item.hasFinalQc }));
}

function buildCategorySummary(order: CategoryRow): Qc2CategorySummary {
  const items = order.workflowItems;
  const total = order.totalImageCount;
  const progressItems = toProgressInput(items);
  const qcComplete = isCategoryQcComplete(progressItems, total);
  const finalQcComplete = isCategoryFinalQcComplete(progressItems, total);
  const hasAnyFinalQc = categoryHasAnyFinalQc(progressItems);
  const pendingArrangeCount = items.filter((item) =>
    isPendingArrangeItem({
      id: "",
      baseName: "",
      inventoryRelativePath: null,
      rawRelativePath: "",
      hasWrongFolderStatus: false,
      completedFileName: null,
      extension: "",
      status: item.status,
      hasFinalQc: item.hasFinalQc,
    })
  ).length;
  const completedCount = items.filter((item) =>
    ["completed", "final_qc", "final_qc_completed"].includes(item.status)
  ).length;
  const finalQcCount = items.filter(
    (item) => item.hasFinalQc || item.status === "final_qc" || item.status === "final_qc_completed"
  ).length;
  const finalQcCompleted =
    finalQcComplete && (order.status === "final_qc_completed" || !!order.finalQcCompletedAt);

  const lastRunRow = order.qc2ArrangeRuns[0] ?? null;
  const lastRun: Qc2RunSummary | null = lastRunRow
    ? {
        id: lastRunRow.id,
        status: lastRunRow.status,
        mode: lastRunRow.mode,
        movedCount: lastRunRow.movedCount,
        skippedCount: lastRunRow.skippedCount,
        failedCount: lastRunRow.failedCount,
        startedAt: lastRunRow.startedAt.toISOString(),
        completedAt: lastRunRow.completedAt ? lastRunRow.completedAt.toISOString() : null,
      }
    : null;

  return {
    id: order.id,
    orderCategoryName: order.orderCategoryName,
    folderName: order.folderName,
    folderPath: order.folderPath,
    finalDonePath: order.finalDonePath,
    status: order.status,
    totalImageCount: total,
    qcProgress: computeCategoryQcProgress(progressItems, total),
    qcComplete,
    finalQcComplete,
    hasAnyFinalQc,
    completedCount,
    finalQcCount,
    pendingArrangeCount,
    finalQcArrangedAt: order.finalQcArrangedAt ? order.finalQcArrangedAt.toISOString() : null,
    finalQcCompletedAt: order.finalQcCompletedAt ? order.finalQcCompletedAt.toISOString() : null,
    canArrange:
      qcComplete &&
      pendingArrangeCount > 0 &&
      !!order.finalDonePath &&
      order.status !== "ready_to_upload" &&
      order.status !== "final_qc_completed",
    canCompleteQc2:
      finalQcComplete &&
      !!order.finalQcArrangedAt &&
      !finalQcCompleted &&
      order.status !== "ready_to_upload",
    lastRun,
  };
}

function buildMainSummary(main: MainOrderRow): Qc2MainSummary {
  const categories = main.categoryOrders.map((order) => buildCategorySummary(order));
  return {
    id: main.id,
    mainFolderName: main.mainFolderName,
    mainFolderPath: main.mainFolderPath,
    clientName: main.clientName,
    status: main.status,
    finalDoneRootPath: main.finalDoneRootPath,
    qcProgress: computeMainOrderQcProgress(
      categories.map((cat) => ({ qcProgress: cat.qcProgress, totalImageCount: cat.totalImageCount }))
    ),
    allFinalQcComplete: categories.length > 0 && categories.every((cat) => cat.finalQcComplete),
    allFinalQcCompleted:
      categories.length > 0 &&
      categories.every((cat) => !!cat.finalQcCompletedAt || cat.status === "final_qc_completed"),
    readyToUpload: main.status === "ready_to_upload",
    categories,
  };
}

/**
 * QC2 panel data: main orders that have reached (or passed) QC Completed in at
 * least one category, with per-category delivery readiness. DB-only and fast;
 * detailed preflight and moves run per category through the arrange endpoints.
 */
export async function getQc2OrdersSummary(): Promise<Qc2MainSummary[]> {
  const mains = (await prisma.mainOrder.findMany({
    include: {
      categoryOrders: {
        include: CATEGORY_INCLUDE,
        orderBy: { orderCategoryName: "asc" },
      },
    },
    orderBy: { registeredAt: "desc" },
  })) as unknown as MainOrderRow[];

  const summaries: Qc2MainSummary[] = [];
  for (const main of mains) {
    const summary = buildMainSummary(main);
    const isRelevant =
      summary.readyToUpload ||
      summary.categories.some((cat) => cat.qcComplete || cat.hasAnyFinalQc);
    if (isRelevant) summaries.push(summary);
  }
  return summaries;
}

/** Single main order QC2 summary (used by `/api/main-orders/[id]/qc2`). */
export async function getMainOrderQc2Summary(mainOrderId: string): Promise<Qc2MainSummary | null> {
  const main = (await prisma.mainOrder.findUnique({
    where: { id: mainOrderId },
    include: {
      categoryOrders: {
        include: CATEGORY_INCLUDE,
        orderBy: { orderCategoryName: "asc" },
      },
    },
  })) as unknown as MainOrderRow | null;
  if (!main) return null;
  return buildMainSummary(main);
}
