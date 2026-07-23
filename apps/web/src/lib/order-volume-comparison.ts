import { promises as fs } from "fs";
import path from "path";
import { prisma } from "@/lib/db";
import {
  aggregateAvailableOrdersByDate,
  formatWorkDateInDhaka,
  mergeAvailableVsRegisteredSeries,
  parseDailyOrderListCsv,
  type DailyOrderVolumePoint,
  type DailyOrderVolumeSummary,
} from "@/lib/daily-order-list";
import { isQcCompletedItem } from "@/lib/order-progress";

let cachedCsvRows: ReturnType<typeof parseDailyOrderListCsv> | null = null;

async function loadAvailableOrderRows() {
  if (cachedCsvRows) return cachedCsvRows;
  const csvPath = path.join(process.cwd(), "prisma", "data", "daily-order-list.csv");
  const text = await fs.readFile(csvPath, "utf8");
  cachedCsvRows = parseDailyOrderListCsv(text);
  return cachedCsvRows;
}

export async function buildAvailableVsRegisteredVolume(input: {
  fromDate: string;
  toDate: string;
}): Promise<{
  series: DailyOrderVolumePoint[];
  totals: DailyOrderVolumeSummary;
  meta: { fromDate: string; toDate: string; availableSource: string };
}> {
  const fromDate = input.fromDate <= input.toDate ? input.fromDate : input.toDate;
  const toDate = input.fromDate <= input.toDate ? input.toDate : input.fromDate;
  const rangeStart = startOfDhakaDayUtcApprox(fromDate);
  const rangeEndExclusive = endExclusiveDhakaDayUtcApprox(toDate);

  const [availableRows, registeredOrders, completedItems] = await Promise.all([
    loadAvailableOrderRows(),
    prisma.order.findMany({
      where: {
        registeredAt: {
          gte: rangeStart,
          lt: rangeEndExclusive,
        },
      },
      select: {
        registeredAt: true,
        totalImageCount: true,
      },
    }),
    prisma.workflowItem.findMany({
      where: {
        completedAt: {
          gte: rangeStart,
          lt: rangeEndExclusive,
        },
        isReference: false,
      },
      select: {
        completedAt: true,
        status: true,
        hasFinalQc: true,
        isReference: true,
      },
    }),
  ]);

  const availableByDate = aggregateAvailableOrdersByDate(availableRows, fromDate, toDate);
  const registeredByDate = new Map<string, { orderCount: number; fileQuantity: number }>();
  for (const order of registeredOrders) {
    const workDate = formatWorkDateInDhaka(order.registeredAt);
    if (workDate < fromDate || workDate > toDate) continue;
    const prev = registeredByDate.get(workDate) ?? { orderCount: 0, fileQuantity: 0 };
    prev.orderCount += 1;
    prev.fileQuantity += Math.max(0, order.totalImageCount ?? 0);
    registeredByDate.set(workDate, prev);
  }

  const completedFilesByDate = new Map<string, number>();
  for (const item of completedItems) {
    if (!item.completedAt || !isQcCompletedItem(item)) continue;
    const workDate = formatWorkDateInDhaka(item.completedAt);
    if (workDate < fromDate || workDate > toDate) continue;
    completedFilesByDate.set(workDate, (completedFilesByDate.get(workDate) ?? 0) + 1);
  }

  const { series, totals } = mergeAvailableVsRegisteredSeries({
    fromDate,
    toDate,
    availableByDate,
    registeredByDate,
    completedFilesByDate,
  });

  return {
    series,
    totals,
    meta: {
      fromDate,
      toDate,
      availableSource: "prisma/data/daily-order-list.csv",
    },
  };
}

/** Approximate UTC bounds for a Dhaka calendar day (UTC+6, no DST). */
function startOfDhakaDayUtcApprox(workDate: string): Date {
  const [y, m, d] = workDate.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, 0 - 6, 0, 0, 0));
}

function endExclusiveDhakaDayUtcApprox(workDate: string): Date {
  const [y, m, d] = workDate.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1, 0 - 6, 0, 0, 0));
}
