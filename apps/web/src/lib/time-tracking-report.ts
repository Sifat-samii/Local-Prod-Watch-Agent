import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  backfillMissingQcDurationSecondsForOrder,
  backfillMissingQcDurationSecondsForOrders,
} from "./workflow-transitions";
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

function resolveOrderTarget(order: {
  avgEditMinutes: number;
  productionMinutesPerImage: number | null;
  qcMinutesPerImage: number | null;
}) {
  return resolveOrderTargetTimes(order);
}

const timeReportOrderInclude = {
  assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
  assignedQcs: { select: { id: true } },
  workflowItems: { select: workflowItemSelect, orderBy: { baseName: "asc" } },
} satisfies Prisma.OrderInclude;

type TimeReportOrder = Prisma.OrderGetPayload<{ include: typeof timeReportOrderInclude }>;

type MainOrderReportHeader = {
  id: string;
  mainFolderName: string;
  clientName: string | null;
  readyToUploadAt: Date | null;
};

export async function getCategoryTimeReport(orderId: string): Promise<CategoryTimeReport | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      assignedDesigners: { select: { designerName: true }, orderBy: { assignedAt: "asc" } },
      assignedQcs: { select: { id: true } },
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
  const target = resolveOrderTarget({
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

function buildMainOrderReport(
  mainOrder: MainOrderReportHeader,
  orders: TimeReportOrder[]
): MainOrderTimeReport {
  const categories = orders.map((order) => ({
    orderId: order.id,
    folderName: order.folderName,
    imageCategory: order.imageCategory,
    totalImageCount: order.totalImageCount,
    avgEditMinutes: order.avgEditMinutes,
    status: order.status,
    assignedDesigners: order.assignedDesigners.map((designer) => designer.designerName),
    assignedQcCount: order.assignedQcs.length,
    target: resolveOrderTarget({
      avgEditMinutes: order.avgEditMinutes,
      productionMinutesPerImage: order.productionMinutesPerImage,
      qcMinutesPerImage: order.qcMinutesPerImage,
    }),
    items: order.workflowItems.map(mapWorkflowItem),
  }));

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

/** Batch loader used by client analytics to avoid one full report query per main order. */
export async function getMainOrderTimeReports(
  mainOrderIds: string[]
): Promise<Map<string, MainOrderTimeReport>> {
  const ids = [...new Set(mainOrderIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const mainOrders = await prisma.mainOrder.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      mainFolderName: true,
      clientName: true,
      readyToUploadAt: true,
      categoryOrders: { select: { id: true } },
    },
  });

  await backfillMissingQcDurationSecondsForOrders(
    mainOrders.flatMap((mainOrder) => mainOrder.categoryOrders.map((order) => order.id))
  );

  const orders = await prisma.order.findMany({
    where: { mainOrderId: { in: mainOrders.map((mainOrder) => mainOrder.id) } },
    include: timeReportOrderInclude,
    orderBy: [{ mainOrderId: "asc" }, { orderCategoryName: "asc" }],
  });
  const ordersByMainOrder = new Map<string, TimeReportOrder[]>();
  for (const order of orders) {
    if (!order.mainOrderId) continue;
    const grouped = ordersByMainOrder.get(order.mainOrderId) ?? [];
    grouped.push(order);
    ordersByMainOrder.set(order.mainOrderId, grouped);
  }

  return new Map(
    mainOrders.map((mainOrder) => [
      mainOrder.id,
      buildMainOrderReport(mainOrder, ordersByMainOrder.get(mainOrder.id) ?? []),
    ])
  );
}

export async function getMainOrderTimeReport(mainOrderId: string): Promise<MainOrderTimeReport | null> {
  const reports = await getMainOrderTimeReports([mainOrderId]);
  return reports.get(mainOrderId) ?? null;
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
