import { prisma } from "./db";
import { backfillMissingQcDurationSecondsForOrder } from "./workflow-transitions";
import {
  buildCategoryTimeReport,
  buildMainOrderTimeReport,
  resolveOrderTargetTimes,
  type CategoryTimeReport,
  type MainOrderTimeReport,
  type TimeTrackingItemInput,
} from "./time-tracking";

const workflowItemSelect = {
  id: true,
  baseName: true,
  rawFileName: true,
  designerName: true,
  qcName: true,
  editDurationSeconds: true,
  qcDurationSeconds: true,
  qcInProgressAt: true,
  inQcAt: true,
  needQcAt: true,
  completedAt: true,
  finalQcAt: true,
  finalQcCompletedAt: true,
  durationInferred: true,
  status: true,
  hasFinalQc: true,
} as const;

function mapWorkflowItem(item: {
  id: string;
  baseName: string;
  rawFileName: string;
  designerName: string | null;
  qcName: string | null;
  editDurationSeconds: number | null;
  qcDurationSeconds: number | null;
  qcInProgressAt: Date | null;
  inQcAt: Date | null;
  needQcAt: Date | null;
  completedAt: Date | null;
  finalQcAt: Date | null;
  finalQcCompletedAt: Date | null;
  durationInferred: boolean;
  status: string;
  hasFinalQc: boolean;
}): TimeTrackingItemInput {
  return item;
}

async function resolveOrderTarget(order: {
  avgEditMinutes: number;
  productionMinutesPerImage: number | null;
  qcMinutesPerImage: number | null;
}) {
  return resolveOrderTargetTimes(order);
}

export async function getCategoryTimeReport(orderId: string): Promise<CategoryTimeReport | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
      assignedQcs: { select: { id: true } },
      workflowItems: { select: workflowItemSelect, orderBy: { baseName: "asc" } },
      mainOrder: {
        select: {
          id: true,
          readyToUploadAt: true,
        },
      },
    },
  });

  if (!order) return null;

  // Persist missing QC1 durations, then reload so the report uses fresh values.
  await backfillMissingQcDurationSecondsForOrder(orderId);
  const workflowItems = await prisma.workflowItem.findMany({
    where: { orderId },
    select: workflowItemSelect,
    orderBy: { baseName: "asc" },
  });

  const items = workflowItems.map(mapWorkflowItem);
  const target = await resolveOrderTarget({
    avgEditMinutes: order.avgEditMinutes,
    productionMinutesPerImage: order.productionMinutesPerImage,
    qcMinutesPerImage: order.qcMinutesPerImage,
  });

  // Prefer main-order Ready to Upload; fall back to orphan category Ready.
  const readyToUploadAt = order.mainOrder?.readyToUploadAt ?? order.readyToUploadAt ?? null;

  return buildCategoryTimeReport({
    orderId: order.id,
    folderName: order.folderName,
    imageCategory: order.imageCategory,
    totalImageCount: order.totalImageCount,
    status: order.status,
    assignedDesigners: order.assignedDesigners.map((designer) => designer.designerName),
    assignedQcCount: order.assignedQcs.length,
    target,
    items,
    readyToUploadAt,
  });
}

export async function getMainOrderTimeReport(mainOrderId: string): Promise<MainOrderTimeReport | null> {
  const mainOrder = await prisma.mainOrder.findUnique({
    where: { id: mainOrderId },
    include: {
      categoryOrders: {
        include: {
          assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
          assignedQcs: { select: { id: true } },
          workflowItems: { select: workflowItemSelect, orderBy: { baseName: "asc" } },
        },
        orderBy: { orderCategoryName: "asc" },
      },
    },
  });

  if (!mainOrder) return null;

  await Promise.all(
    mainOrder.categoryOrders.map((order) => backfillMissingQcDurationSecondsForOrder(order.id))
  );

  // Reload workflow items after backfill so QC1 durations are not stale.
  const refreshedOrders = await prisma.order.findMany({
    where: { mainOrderId },
    include: {
      assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
      assignedQcs: { select: { id: true } },
      workflowItems: { select: workflowItemSelect, orderBy: { baseName: "asc" } },
    },
    orderBy: { orderCategoryName: "asc" },
  });

  const categories = await Promise.all(
    refreshedOrders.map(async (order) => ({
      orderId: order.id,
      folderName: order.folderName,
      imageCategory: order.imageCategory,
      totalImageCount: order.totalImageCount,
      avgEditMinutes: order.avgEditMinutes,
      status: order.status,
      assignedDesigners: order.assignedDesigners.map((designer) => designer.designerName),
      assignedQcCount: order.assignedQcs.length,
      target: await resolveOrderTarget({
        avgEditMinutes: order.avgEditMinutes,
        productionMinutesPerImage: order.productionMinutesPerImage,
        qcMinutesPerImage: order.qcMinutesPerImage,
      }),
      items: order.workflowItems.map(mapWorkflowItem),
    }))
  );

  const report = buildMainOrderTimeReport({
    mainOrderId: mainOrder.id,
    mainFolderName: mainOrder.mainFolderName,
    clientName: mainOrder.clientName,
    readyToUploadAt: mainOrder.readyToUploadAt,
    categories,
  });

  if (report.summary.averageActualMinutes != null) {
    const targets = categories.map((c) => c.target?.targetMinutesPerImage).filter((v): v is number => v != null);
    const avgTarget =
      targets.length > 0 ? targets.reduce((sum, value) => sum + value, 0) / targets.length : null;
    report.summary.averageTargetMinutes = avgTarget;
    report.summary.averageGapMinutes =
      avgTarget != null ? Math.round((report.summary.averageActualMinutes - avgTarget) * 100) / 100 : null;
  }

  return report;
}

export type MainOrderTimeTrackingListItem = {
  id: string;
  mainFolderName: string;
  clientName: string | null;
  status: string;
  readyToUploadAt: Date | null;
  categoryOrders: Array<{
    id: string;
    folderName: string;
    orderCategoryName: string | null;
    imageCategory: string | null;
  }>;
  _count: { categoryOrders: number };
};

export async function listMainOrdersForTimeTracking(): Promise<MainOrderTimeTrackingListItem[]> {
  return prisma.mainOrder.findMany({
    orderBy: { registeredAt: "desc" },
    select: {
      id: true,
      mainFolderName: true,
      clientName: true,
      status: true,
      readyToUploadAt: true,
      categoryOrders: {
        select: {
          id: true,
          folderName: true,
          orderCategoryName: true,
          imageCategory: true,
        },
        orderBy: { orderCategoryName: "asc" },
      },
      _count: { select: { categoryOrders: true } },
    },
  });
}
