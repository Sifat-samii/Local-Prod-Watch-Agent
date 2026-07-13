import { prisma } from "./db";
import { getMainOrderTimeReports } from "./time-tracking-report";
import { isQcCompletedItem } from "./order-progress";

export type ClientGapRollupRow = {
  clientId: string | null;
  clientName: string;
  orderCount: number;
  categoryCount: number;
  filesWithTiming: number;
  avgGapMinutes: number | null;
  avgProductionGapMinutes: number | null;
  avgQcGapMinutes: number | null;
  avgEditTimeGapMinutes: number | null;
  avgActualMinutes: number | null;
  slowFileCount: number;
};

export type ClientAnalytics = {
  client: {
    id: string;
    name: string;
    code: string | null;
    status: string;
  };
  totals: {
    mainOrders: number;
    categoryOrders: number;
    totalImages: number;
    completedFiles: number;
    avgProductionMinutes: number | null;
    avgQcMinutes: number | null;
    avgGapMinutes: number | null;
    issueRatePer100: number | null;
  };
  categories: Array<{
    imageCategory: string;
    targetProductionMinutes: number;
    targetQcMinutes: number;
    orderCount: number;
    avgGapMinutes: number | null;
    avgActualMinutes: number | null;
  }>;
  recentOrders: Array<{
    id: string;
    folderName: string;
    status: string;
    registeredAt: string;
    avgGapMinutes: number | null;
    issueCount: number;
  }>;
  generatedAt: string;
};

function roundMinutes(value: number): number {
  return Math.round(value * 100) / 100;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return roundMinutes(values.reduce((sum, v) => sum + v, 0) / values.length);
}

export async function buildClientGapRollup(limit = 30): Promise<ClientGapRollupRow[]> {
  const mainOrders = await prisma.mainOrder.findMany({
    where: { clientName: { not: null } },
    orderBy: { registeredAt: "desc" },
    select: {
      id: true,
      clientName: true,
    },
  });
  const reportsByMainOrder = await getMainOrderTimeReports(mainOrders.map((order) => order.id));
  const byClient = new Map<string, ClientGapRollupRow & { productionGaps: number[]; qcGaps: number[]; editTimeGaps: number[]; actuals: number[] }>();

  for (const mainOrder of mainOrders) {
    const clientName = mainOrder.clientName?.trim();
    if (!clientName) continue;

    const key = clientName;
    if (!byClient.has(key)) {
      byClient.set(key, {
        clientId: null,
        clientName,
        orderCount: 0,
        categoryCount: 0,
        filesWithTiming: 0,
        avgGapMinutes: null,
        avgProductionGapMinutes: null,
        avgQcGapMinutes: null,
        avgEditTimeGapMinutes: null,
        avgActualMinutes: null,
        slowFileCount: 0,
        productionGaps: [],
        qcGaps: [],
        editTimeGaps: [],
        actuals: [],
      });
    }

    const acc = byClient.get(key)!;
    acc.orderCount++;

    const report = reportsByMainOrder.get(mainOrder.id);
    if (!report) continue;
    acc.categoryCount += report.categories.length;

    for (const category of report.categories) {
      for (const file of category.files) {
        if (file.allocatedProductionMinutes == null || file.gapProductionMinutes == null) {
          continue;
        }
        acc.filesWithTiming++;
        acc.actuals.push(file.allocatedProductionMinutes);
        const gap = file.gapProductionMinutes;
        acc.productionGaps.push(gap);
        if (file.gapQcMinutes != null) acc.qcGaps.push(file.gapQcMinutes);
        if (file.gapTotalMinutes != null) acc.editTimeGaps.push(file.gapTotalMinutes);
        if (gap > 0.5) acc.slowFileCount++;
      }
    }
  }

  return [...byClient.values()]
    .map(({ productionGaps, qcGaps, editTimeGaps, actuals, ...row }) => {
      const avgProductionGapMinutes = average(productionGaps);
      return {
        ...row,
        avgGapMinutes: avgProductionGapMinutes,
        avgProductionGapMinutes,
        avgQcGapMinutes: average(qcGaps),
        avgEditTimeGapMinutes: average(editTimeGaps),
        avgActualMinutes: average(actuals),
      };
    })
    .filter((row) => row.filesWithTiming > 0)
    .sort((a, b) => (b.avgGapMinutes ?? 0) - (a.avgGapMinutes ?? 0))
    .slice(0, limit);
}

export async function buildClientAnalytics(clientId: string): Promise<ClientAnalytics | null> {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: {
      categoryTargetTimes: true,
    },
  });
  if (!client) return null;

  const mainOrders = await prisma.mainOrder.findMany({
      where: { clientName: client.name },
      orderBy: { registeredAt: "desc" },
      take: 50,
      select: {
        id: true,
        mainFolderName: true,
        status: true,
        registeredAt: true,
        categoryOrders: {
          select: {
            id: true,
            imageCategory: true,
            totalImageCount: true,
            workflowItems: {
              select: {
                status: true,
                hasFinalQc: true,
                editDurationSeconds: true,
                qcDurationSeconds: true,
                hasWrongFolderStatus: true,
                fileFlags: { select: { flagType: true } },
              },
            },
            fileRevertLogs: { select: { id: true } },
            _count: { select: { correctionLogs: true } },
          },
        },
      },
    });

  let totalImages = 0;
  let completedFiles = 0;
  const productionMinutes: number[] = [];
  const qcMinutes: number[] = [];
  const gaps: number[] = [];
  let issueCount = 0;
  let fileCount = 0;

  const categoryStats = new Map<
    string,
    { gaps: number[]; actuals: number[]; orderCount: number }
  >();

  for (const target of client.categoryTargetTimes) {
    categoryStats.set(target.imageCategory, { gaps: [], actuals: [], orderCount: 0 });
  }

  for (const main of mainOrders) {
    for (const category of main.categoryOrders) {
      totalImages += category.totalImageCount;
      issueCount += category.fileRevertLogs.length + category._count.correctionLogs;

      const imageCategory = category.imageCategory ?? "Unknown";
      if (!categoryStats.has(imageCategory)) {
        categoryStats.set(imageCategory, { gaps: [], actuals: [], orderCount: 0 });
      }
      const catAcc = categoryStats.get(imageCategory)!;
      catAcc.orderCount++;

      for (const item of category.workflowItems) {
        fileCount++;
        if (isQcCompletedItem(item)) completedFiles++;
        if (item.hasWrongFolderStatus) issueCount++;
        for (const flag of item.fileFlags) {
          if (["qc_revert", "correction"].includes(flag.flagType)) {
            issueCount++;
          }
        }
        if (item.editDurationSeconds != null) {
          const editMin = item.editDurationSeconds / 60;
          productionMinutes.push(editMin);
          catAcc.actuals.push(editMin);
        }
        if (item.qcDurationSeconds != null) {
          qcMinutes.push(item.qcDurationSeconds / 60);
        }
      }
    }
  }

  const recentMainOrders = mainOrders.slice(0, 12);
  const reportsByMainOrder = await getMainOrderTimeReports(
    recentMainOrders.map((main) => main.id)
  );
  const recentOrders = recentMainOrders.map((main) => {
    const report = reportsByMainOrder.get(main.id);
    const issues = main.categoryOrders.reduce(
      (sum, c) => sum + c.fileRevertLogs.length + c._count.correctionLogs,
      0
    );
    return {
      id: main.id,
      folderName: main.mainFolderName,
      status: main.status,
      registeredAt: main.registeredAt.toISOString(),
      avgGapMinutes: report?.summary.averageGapMinutes ?? null,
      issueCount: issues,
    };
  });

  for (const row of recentOrders) {
    if (row.avgGapMinutes != null) gaps.push(row.avgGapMinutes);
  }

  const targetByCategory = new Map(
    client.categoryTargetTimes.map((row) => [row.imageCategory, row])
  );

  const categories = [...categoryStats.entries()].map(([imageCategory, stats]) => {
    const target = targetByCategory.get(imageCategory);
    const targetProduction = target?.productionMinutesPerImage ?? target?.targetMinutesPerImage ?? 0;
    return {
      imageCategory,
      targetProductionMinutes: targetProduction,
      targetQcMinutes: target?.qcMinutesPerImage ?? 0,
      orderCount: stats.orderCount,
      avgGapMinutes: average(
        stats.actuals.map((actual) =>
          roundMinutes(actual - (target?.productionMinutesPerImage ?? target?.targetMinutesPerImage ?? actual))
        )
      ),
      avgActualMinutes: average(stats.actuals),
    };
  });

  return {
    client: {
      id: client.id,
      name: client.name,
      code: client.code,
      status: client.status,
    },
    totals: {
      mainOrders: mainOrders.length,
      categoryOrders: mainOrders.reduce((sum, m) => sum + m.categoryOrders.length, 0),
      totalImages,
      completedFiles,
      avgProductionMinutes: average(productionMinutes),
      avgQcMinutes: average(qcMinutes),
      avgGapMinutes: average(gaps),
      issueRatePer100: fileCount > 0 ? roundMinutes((issueCount / fileCount) * 100) : null,
    },
    categories: categories.sort((a, b) => (b.avgGapMinutes ?? 0) - (a.avgGapMinutes ?? 0)),
    recentOrders,
    generatedAt: new Date().toISOString(),
  };
}
