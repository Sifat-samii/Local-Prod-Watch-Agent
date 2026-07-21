import path from "path";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  categoryHasAnyFinalQc,
  computeCategoryDisplayStatus,
  computeMainOrderDisplayStatus,
  isCategoryFinalQcComplete,
  isCategoryQcComplete,
  type CategoryDisplayStatus,
  type WorkflowItemProgressInput,
} from "./order-progress";

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function findOrCreateMainOrder(input: {
  mainFolderPath: string;
  mainFolderName: string;
  clientName: string;
  finalDoneRootPath?: string | null;
  registeredById?: string | null;
}) {
  const mainFolderPath = path.resolve(input.mainFolderPath.trim());
  const mainFolderName = input.mainFolderName.trim();

  const existing = await prisma.mainOrder.findUnique({ where: { mainFolderPath } });
  if (existing) {
    return prisma.mainOrder.update({
      where: { id: existing.id },
      data: {
        mainFolderName,
        clientName: input.clientName,
        ...(input.finalDoneRootPath ? { finalDoneRootPath: input.finalDoneRootPath } : {}),
      },
    });
  }

  return prisma.mainOrder.create({
    data: {
      mainFolderPath,
      mainFolderName,
      clientName: input.clientName,
      finalDoneRootPath: input.finalDoneRootPath ?? null,
      registeredById: input.registeredById ?? null,
      status: "not_started",
    },
  });
}

export async function recalculateMainOrderStatus(
  mainOrderId: string,
  client: DbClient = prisma
) {
  const mainOrder = await client.mainOrder.findUnique({
    where: { id: mainOrderId },
    include: {
      categoryOrders: {
        include: {
          workflowItems: { select: { status: true, hasFinalQc: true, isReference: true } },
        },
      },
    },
  });
  if (!mainOrder) return;

  if (mainOrder.status === "ready_to_upload") return;

  const categories = mainOrder.categoryOrders.map((order) => {
    const items = order.workflowItems as WorkflowItemProgressInput[];
    return {
      ...computeCategoryDisplayStatus(items, order.totalImageCount, order.status),
      totalImageCount: order.totalImageCount,
    };
  });

  const display = computeMainOrderDisplayStatus(mainOrder.status, categories);

  let status = mainOrder.status;
  if (display.allFinalQcComplete) {
    status = display.allFinalQcCompleted ? "final_qc_completed" : "final_qc";
  } else if (display.allQcComplete) {
    status = "qc_done";
  } else if (categories.some((c) => c.qcProgress > 0 || c.primary === "in_progress")) {
    status = "in_progress";
  } else {
    status = "not_started";
  }

  await client.mainOrder.update({
    where: { id: mainOrderId },
    data: { status },
  });
}

export type EnrichedCategoryOrder = {
  id: string;
  folderName: string;
  folderPath: string;
  clientName: string | null;
  imageCategory: string | null;
  orderCategoryName: string | null;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  finalDonePath: string | null;
  assignedDesigners: unknown[];
  assignedQcs: unknown[];
  workflowItems: unknown[];
  display: CategoryDisplayStatus;
};

export function enrichCategoryOrder(order: {
  id: string;
  folderName: string;
  folderPath: string;
  clientName: string | null;
  imageCategory: string | null;
  orderCategoryName: string | null;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  finalDonePath: string | null;
  assignedDesigners: unknown[];
  assignedQcs: unknown[];
  workflowItems: WorkflowItemProgressInput[];
}): EnrichedCategoryOrder {
  const display = computeCategoryDisplayStatus(order.workflowItems, order.totalImageCount, order.status);
  return { ...order, display };
}

export function resolveMainOrderRegistrationShift(
  categories: Array<{
    registeredAt: Date | string;
    shiftId: string | null;
    shift?: { id: string; name: string } | null;
  }>
): { id: string | null; name: string | null } | null {
  if (categories.length === 0) return null;
  const first = [...categories].sort(
    (a, b) => new Date(a.registeredAt).getTime() - new Date(b.registeredAt).getTime()
  )[0];
  return {
    id: first.shiftId ?? first.shift?.id ?? null,
    name: first.shift?.name ?? null,
  };
}

export function enrichMainOrder(mainOrder: {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  finalDoneRootPath: string | null;
  status: string;
  registeredAt?: Date | string | null;
  readyToUploadAt: Date | null;
  categoryOrders: Array<{
    id: string;
    folderName: string;
    folderPath: string;
    clientName: string | null;
    imageCategory: string | null;
    orderCategoryName: string | null;
    status: string;
    avgEditMinutes: number;
    totalImageCount: number;
    finalDonePath: string | null;
    registeredAt: Date | string;
    timeTrackingPausedAt?: Date | string | null;
    timePauses?: Array<{ pausedAt: Date; resumedAt: Date | null }>;
    shiftId: string | null;
    shift?: { id: string; name: string } | null;
    assignedDesigners: unknown[];
    assignedQcs: unknown[];
    workflowItems: WorkflowItemProgressInput[];
  }>;
}) {
  const categories = mainOrder.categoryOrders.map((order) => enrichCategoryOrder(order));
  const display = computeMainOrderDisplayStatus(
    mainOrder.status,
    categories.map((c) => ({ ...c.display, totalImageCount: c.totalImageCount }))
  );

  return {
    ...mainOrder,
    categories,
    display,
    registrationShift: resolveMainOrderRegistrationShift(mainOrder.categoryOrders),
  };
}

export function canMainOrderReadyToUpload(categories: CategoryDisplayStatus[]): boolean {
  return categories.length > 0 && categories.every((c) => c.finalQcCompleted);
}

export { isCategoryFinalQcComplete, isCategoryQcComplete, categoryHasAnyFinalQc };
