import {
  computeMainOrderDisplayStatus,
  formatCategoryStatusLabel,
  formatWorkflowStatusLabel,
  isCategoryFinalQcComplete,
  isCategoryQcComplete,
  isFinalQcItem,
  isQcCompletedItem,
  type CategoryDisplayStatus,
} from "./order-progress";

export type OrderMilestones = {
  assignedShift: string | null;
  registeredAt: string;
  currentStatus: string;
  startedAt: string | null;
  qcCompletedAt: string | null;
  finalQcCompletedAt: string | null;
  readyToUploadAt: string | null;
};

type MilestoneItem = {
  inProgressAt: Date | null;
  completedAt: Date | null;
  finalQcAt: Date | null;
  status: string;
  hasFinalQc: boolean;
};

function minDate(values: Array<Date | null | undefined>): Date | null {
  const dates = values.filter((v): v is Date => v instanceof Date);
  if (dates.length === 0) return null;
  return new Date(Math.min(...dates.map((d) => d.getTime())));
}

function maxDate(values: Array<Date | null | undefined>): Date | null {
  const dates = values.filter((v): v is Date => v instanceof Date);
  if (dates.length === 0) return null;
  return new Date(Math.max(...dates.map((d) => d.getTime())));
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function formatAssignmentLabel(label: string): string {
  return label.replace(/_\d+.*$/, "").replace(/_/g, " ").trim() || label;
}

export function computeCategoryOrderMilestones(input: {
  registeredAt: Date;
  readyToUploadAt: Date | null;
  finalQcArrangedAt: Date | null;
  assignedShiftName: string | null;
  totalImageCount: number;
  display: CategoryDisplayStatus;
  items: MilestoneItem[];
}): OrderMilestones {
  const startedAt = minDate(input.items.map((item) => item.inProgressAt));

  let qcCompletedAt: Date | null = null;
  if (isCategoryQcComplete(input.items, input.totalImageCount)) {
    qcCompletedAt = maxDate(
      input.items.filter(isQcCompletedItem).map((item) => item.completedAt)
    );
  }

  let finalQcCompletedAt: Date | null = null;
  if (isCategoryFinalQcComplete(input.items, input.totalImageCount)) {
    finalQcCompletedAt = maxDate(
      input.items.filter(isFinalQcItem).map((item) => item.finalQcAt)
    );
    if (!finalQcCompletedAt && input.finalQcArrangedAt) {
      finalQcCompletedAt = input.finalQcArrangedAt;
    }
  }

  return {
    assignedShift: input.assignedShiftName,
    registeredAt: input.registeredAt.toISOString(),
    currentStatus: formatCategoryStatusLabel(input.display),
    startedAt: iso(startedAt),
    qcCompletedAt: iso(qcCompletedAt),
    finalQcCompletedAt: iso(finalQcCompletedAt),
    readyToUploadAt: iso(input.readyToUploadAt),
  };
}

export function computeMainOrderMilestones(input: {
  registeredAt: Date;
  readyToUploadAt: Date | null;
  mainStatus: string;
  assignedShiftName: string | null;
  categoryMilestones: OrderMilestones[];
  categoryDisplays: Array<CategoryDisplayStatus & { totalImageCount: number }>;
}): OrderMilestones {
  const display = computeMainOrderDisplayStatus(input.mainStatus, input.categoryDisplays);

  let currentStatus = "Not Started";
  if (display.readyToUpload) {
    currentStatus = "Ready to Upload";
  } else if (display.badges.length > 0) {
    currentStatus = display.badges.join(" · ");
  } else {
    currentStatus = formatWorkflowStatusLabel(display.primary);
  }

  const allQcComplete =
    input.categoryMilestones.length > 0 &&
    input.categoryMilestones.every((m) => m.qcCompletedAt != null);
  const allFinalQcComplete =
    input.categoryMilestones.length > 0 &&
    input.categoryMilestones.every((m) => m.finalQcCompletedAt != null);

  return {
    assignedShift: input.assignedShiftName,
    registeredAt: input.registeredAt.toISOString(),
    currentStatus,
    startedAt: iso(
      minDate(
        input.categoryMilestones.map((m) => (m.startedAt ? new Date(m.startedAt) : null))
      )
    ),
    qcCompletedAt: allQcComplete
      ? iso(
          maxDate(
            input.categoryMilestones.map((m) =>
              m.qcCompletedAt ? new Date(m.qcCompletedAt) : null
            )
          )
        )
      : null,
    finalQcCompletedAt: allFinalQcComplete
      ? iso(
          maxDate(
            input.categoryMilestones.map((m) =>
              m.finalQcCompletedAt ? new Date(m.finalQcCompletedAt) : null
            )
          )
        )
      : null,
    readyToUploadAt: iso(input.readyToUploadAt),
  };
}

function mergeStatusCounts(target: Record<string, number>, source: Record<string, number>) {
  for (const [status, count] of Object.entries(source)) {
    target[status] = (target[status] ?? 0) + count;
  }
}

function uniqueLabels(labels: string[]): string[] {
  return [...new Set(labels)].sort((a, b) => a.localeCompare(b));
}

export type MainOrderDashboardGroup<TCategory extends CategoryOrderRowLike> = {
  mainOrderId: string | null;
  mainFolderName: string | null;
  clientName: string | null;
  isOrphan: boolean;
  isPriority: boolean;
  status: string;
  qcProgress: number;
  totalImageCount: number;
  statusCounts: Record<string, number>;
  flagCount: number;
  hasIssues: boolean;
  assignedDesigners: string[];
  assignedQcs: string[];
  milestones: OrderMilestones;
  display: ReturnType<typeof computeMainOrderDisplayStatus>;
  categories: TCategory[];
};

export type CategoryOrderRowLike = {
  orderId: string;
  folderName: string;
  mainOrderId: string | null;
  clientName: string | null;
  status: string;
  isPriority: boolean;
  flagCount: number;
  hasIssues: boolean;
  totalImageCount: number;
  qcProgress: number;
  statusCounts: Record<string, number>;
  assignedDesigners: string[];
  assignedQcs: string[];
  milestones: OrderMilestones;
  display: CategoryDisplayStatus;
};

export function groupCategoryOrdersIntoMainOrders<T extends CategoryOrderRowLike>(
  rows: T[],
  mainMetaById: Map<
    string,
    {
      mainFolderName: string;
      clientName: string | null;
      status: string;
      registeredAt: Date;
      readyToUploadAt: Date | null;
      assignedShiftName: string | null;
    }
  >
): MainOrderDashboardGroup<T>[] {
  const byMain = new Map<string, T[]>();

  for (const row of rows) {
    const key = row.mainOrderId ?? `orphan:${row.orderId}`;
    const list = byMain.get(key) ?? [];
    list.push(row);
    byMain.set(key, list);
  }

  const groups: MainOrderDashboardGroup<T>[] = [];

  for (const [, categories] of byMain.entries()) {
    const sorted = [...categories].sort((a, b) => a.folderName.localeCompare(b.folderName));
    const mainOrderId = sorted[0]?.mainOrderId ?? null;
    const isOrphan = !mainOrderId;
    const meta = mainOrderId ? mainMetaById.get(mainOrderId) : null;

    const statusCounts: Record<string, number> = {};
    let flagCount = 0;
    let totalImageCount = 0;
    let qcProgressWeighted = 0;
    const designerLabels: string[] = [];
    const qcLabels: string[] = [];

    for (const category of sorted) {
      mergeStatusCounts(statusCounts, category.statusCounts);
      flagCount += category.flagCount;
      totalImageCount += category.totalImageCount;
      qcProgressWeighted += category.qcProgress * category.totalImageCount;
      designerLabels.push(...category.assignedDesigners);
      qcLabels.push(...category.assignedQcs);
    }

    const qcProgress =
      totalImageCount > 0 ? Math.round(qcProgressWeighted / totalImageCount) : 0;

    const milestones = isOrphan
      ? sorted[0]!.milestones
      : computeMainOrderMilestones({
          registeredAt: meta!.registeredAt,
          readyToUploadAt: meta!.readyToUploadAt,
          mainStatus: meta!.status,
          assignedShiftName: meta!.assignedShiftName,
          categoryMilestones: sorted.map((c) => c.milestones),
          categoryDisplays: sorted.map((c) => ({
            ...c.display,
            totalImageCount: c.totalImageCount,
          })),
        });

    const display = computeMainOrderDisplayStatus(
      meta?.status ?? sorted[0]!.status,
      sorted.map((c) => ({ ...c.display, totalImageCount: c.totalImageCount }))
    );

    groups.push({
      mainOrderId,
      mainFolderName: meta?.mainFolderName ?? sorted[0]!.folderName,
      clientName: meta?.clientName ?? sorted[0]!.clientName,
      isOrphan,
      isPriority: sorted.some((c) => c.isPriority),
      status: meta?.status ?? sorted[0]!.status,
      qcProgress,
      totalImageCount,
      statusCounts,
      flagCount,
      hasIssues: sorted.some((c) => c.hasIssues),
      assignedDesigners: uniqueLabels(designerLabels),
      assignedQcs: uniqueLabels(qcLabels),
      milestones,
      display,
      categories: sorted,
    });
  }

  return groups.sort((a, b) => (a.mainFolderName ?? "").localeCompare(b.mainFolderName ?? ""));
}
