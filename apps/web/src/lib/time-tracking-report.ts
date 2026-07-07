import { prisma } from "./db";
import {
  buildCategoryTimeReport,
  buildMainOrderTimeReport,
  computeQc2MinutesPerFile,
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
  needQcAt: true,
  completedAt: true,
  finalQcAt: true,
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
  needQcAt: Date | null;
  completedAt: Date | null;
  finalQcAt: Date | null;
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
          categoryOrders: {
            select: {
              id: true,
              totalImageCount: true,
              workflowItems: { select: workflowItemSelect },
            },
          },
        },
      },
    },
  });

  if (!order) return null;

  const items = order.workflowItems.map(mapWorkflowItem);
  const target = await resolveOrderTarget({
    avgEditMinutes: order.avgEditMinutes,
    productionMinutesPerImage: order.productionMinutesPerImage,
    qcMinutesPerImage: order.qcMinutesPerImage,
  });

  let qc2MinutesPerFile: number | null = null;
  let qc2WindowStart: Date | null = null;
  let qc2WindowEnd: Date | null = null;

  if (order.mainOrder) {
    const allItems = order.mainOrder.categoryOrders.flatMap((category) =>
      category.workflowItems.map(mapWorkflowItem)
    );
    const totalImageCount = order.mainOrder.categoryOrders.reduce(
      (sum, category) => sum + Math.max(category.totalImageCount, category.workflowItems.length),
      0
    );
    const qc2 = computeQc2MinutesPerFile({
      items: allItems,
      totalImageCount,
      readyToUploadAt: order.mainOrder.readyToUploadAt,
    });
    qc2MinutesPerFile = qc2.minutesPerFile;
    qc2WindowStart = qc2.windowStart;
    qc2WindowEnd = qc2.windowEnd;
  }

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
    qc2MinutesPerFile,
    qc2WindowStart,
    qc2WindowEnd,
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

  const categories = await Promise.all(
    mainOrder.categoryOrders.map(async (order) => ({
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
