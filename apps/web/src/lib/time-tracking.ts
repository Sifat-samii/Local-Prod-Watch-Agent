import { isFinalQcItem, type WorkflowItemProgressInput } from "./order-progress";

export type TimeTrackingItemInput = {
  id: string;
  baseName: string;
  rawFileName: string;
  designerName: string | null;
  qcName: string | null;
  editDurationSeconds: number | null;
  qcDurationSeconds: number | null;
  /** Preferred QC1 start: when the file entered QC In Progress. */
  qcInProgressAt?: Date | null;
  /** Fallback QC1 start when `qcInProgressAt` was never persisted. */
  inQcAt?: Date | null;
  needQcAt: Date | null;
  completedAt: Date | null;
  finalQcAt: Date | null;
  finalQcCompletedAt: Date | null;
  durationInferred: boolean;
  status: string;
  hasFinalQc: boolean;
};

export type ClientTargetMinutes = {
  productionMinutesPerImage: number;
  qcMinutesPerImage: number;
  targetMinutesPerImage: number;
};

export type FileTimeBreakdown = {
  workflowItemId: string;
  baseName: string;
  rawFileName: string;
  status: string;
  designerName: string | null;
  qcName: string | null;
  reliable: boolean;
  productionBatchKey: string | null;
  productionBatchSize: number;
  qc1BatchKey: string | null;
  qc1BatchSize: number;
  rawProductionMinutes: number | null;
  rawQc1Minutes: number | null;
  rawQc2Minutes: number | null;
  allocatedProductionMinutes: number | null;
  allocatedQc1Minutes: number | null;
  allocatedQc2Minutes: number | null;
  totalActualMinutes: number | null;
  targetProductionMinutes: number | null;
  targetQcMinutes: number | null;
  targetTotalMinutes: number | null;
  gapProductionMinutes: number | null;
  gapQcMinutes: number | null;
  gapTotalMinutes: number | null;
};

export type BatchSummary = {
  batchKey: string;
  assignee: string;
  batchSize: number;
  averageMinutes: number;
  targetMinutes: number | null;
  gapMinutes: number | null;
  fileIds: string[];
};

export type CategoryTimeReport = {
  orderId: string;
  folderName: string;
  imageCategory: string | null;
  totalImageCount: number;
  status: string;
  assignedDesigners: string[];
  assignedQcCount: number;
  target: ClientTargetMinutes | null;
  qc2MinutesPerFile: number | null;
  qc2WindowStart: string | null;
  qc2WindowEnd: string | null;
  files: FileTimeBreakdown[];
  productionBatches: BatchSummary[];
  qc1Batches: BatchSummary[];
  summary: {
    filesTracked: number;
    filesWithTotal: number;
    averageActualMinutes: number | null;
    averageProductionMinutes: number | null;
    averageQc1Minutes: number | null;
    averageQc2Minutes: number | null;
    averageQcMinutes: number | null;
    averageQcGapMinutes: number | null;
    averageTargetMinutes: number | null;
    averageGapMinutes: number | null;
    slowFileCount: number;
  };
};

export type MainOrderTimeReport = {
  mainOrderId: string;
  mainFolderName: string;
  clientName: string | null;
  readyToUploadAt: string | null;
  totalImageCount: number;
  allFinalQcComplete: boolean;
  qc2MinutesPerFile: number | null;
  categories: CategoryTimeReport[];
  summary: CategoryTimeReport["summary"];
};

export function productionBatchKey(designerName: string | null, needQcAt: Date | null): string | null {
  if (!designerName?.trim() || !needQcAt) return null;
  return `${designerName.trim()}::${needQcAt.toISOString()}`;
}

export function qc1BatchKey(qcName: string | null, completedAt: Date | null): string | null {
  if (!qcName?.trim() || !completedAt) return null;
  return `${qcName.trim()}::${completedAt.toISOString()}`;
}

/** QC1 start timestamp: QC In Progress, falling back to `inQcAt` for legacy rows. */
export function resolveQc1StartAt(
  item: Pick<TimeTrackingItemInput, "qcInProgressAt" | "inQcAt">
): Date | null {
  return item.qcInProgressAt ?? item.inQcAt ?? null;
}

/**
 * QC1 duration: QC In Progress → QC Completed.
 * Prefers stored `qcDurationSeconds`; otherwise derives from timestamps.
 */
export function resolveEffectiveQc1DurationSeconds(
  item: Pick<
    TimeTrackingItemInput,
    | "qcDurationSeconds"
    | "qcInProgressAt"
    | "inQcAt"
    | "completedAt"
    | "finalQcAt"
    | "finalQcCompletedAt"
    | "hasFinalQc"
    | "status"
  >,
  now: Date | null = null
): number | null {
  if (item.qcDurationSeconds != null && item.qcDurationSeconds >= 0) {
    return item.qcDurationSeconds;
  }
  const startedAt = resolveQc1StartAt(item);
  const endedAt = resolveQc1EndAt(item, now);
  if (!startedAt || !endedAt) return null;
  return Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));
}

/** QC1 end timestamp: first-QC completion, with legacy final-QC fallbacks. */
export function resolveQc1EndAt(
  item: Pick<
    TimeTrackingItemInput,
    "completedAt" | "finalQcAt" | "finalQcCompletedAt" | "hasFinalQc" | "status"
  >,
  now: Date | null = null
): Date | null {
  if (item.completedAt) return item.completedAt;
  if (item.status === "qc_in_progress") return now;
  if (isFinalQcItem(item)) return item.finalQcAt ?? item.finalQcCompletedAt ?? null;
  return null;
}

/**
 * QC2 per file: Final Done entry (`finalQcAt`) through Complete QC2 (`finalQcCompletedAt`).
 * Null until Complete QC2 is pressed and the file has Final QC.
 */
export function resolveEffectiveQc2DurationSeconds(
  item: Pick<TimeTrackingItemInput, "hasFinalQc" | "finalQcAt" | "finalQcCompletedAt" | "status">
): number | null {
  if (!isFinalQcItem(item) || !item.finalQcAt || !item.finalQcCompletedAt) return null;
  const durationMs = item.finalQcCompletedAt.getTime() - item.finalQcAt.getTime();
  if (durationMs < 0) return null;
  return Math.floor(durationMs / 1000);
}

function secondsToMinutes(seconds: number): number {
  return seconds / 60;
}

function roundMinutes(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Sum whichever per-file stage minutes are available (prod, QC1, QC2). */
export function computeFileTotalActualMinutes(input: {
  allocatedProductionMinutes: number | null;
  allocatedQc1Minutes: number | null;
  allocatedQc2Minutes: number | null;
}): number | null {
  const { allocatedProductionMinutes, allocatedQc1Minutes, allocatedQc2Minutes } = input;
  if (
    allocatedProductionMinutes == null &&
    allocatedQc1Minutes == null &&
    allocatedQc2Minutes == null
  ) {
    return null;
  }
  return roundMinutes(
    (allocatedProductionMinutes ?? 0) + (allocatedQc1Minutes ?? 0) + (allocatedQc2Minutes ?? 0)
  );
}

function fileTimingSortScore(file: FileTimeBreakdown): number {
  return (
    (file.totalActualMinutes != null ? 8 : 0) +
    (file.allocatedQc2Minutes != null ? 4 : 0) +
    (file.allocatedQc1Minutes != null ? 2 : 0) +
    (file.allocatedProductionMinutes != null ? 1 : 0)
  );
}

export function sortFileTimeBreakdowns(files: FileTimeBreakdown[]): FileTimeBreakdown[] {
  return [...files].sort((a, b) => {
    const scoreDiff = fileTimingSortScore(b) - fileTimingSortScore(a);
    if (scoreDiff !== 0) return scoreDiff;
    return a.baseName.localeCompare(b.baseName, undefined, { numeric: true, sensitivity: "base" });
  });
}

function averageAllocatedMinutes(
  files: FileTimeBreakdown[],
  pick: (file: FileTimeBreakdown) => number | null
): number | null {
  const values = files.map(pick).filter((value): value is number => value != null);
  if (values.length === 0) return null;
  return roundMinutes(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/** Average of (QC1 + QC2) over files that have QC1; QC2 contributes 0 until Complete QC2. */
function averageQcStageMinutes(files: FileTimeBreakdown[]): number | null {
  const filesWithQc1 = files.filter((file) => file.allocatedQc1Minutes != null);
  if (filesWithQc1.length === 0) return null;

  return roundMinutes(
    filesWithQc1.reduce(
      (sum, file) => sum + (file.allocatedQc1Minutes ?? 0) + (file.allocatedQc2Minutes ?? 0),
      0
    ) / filesWithQc1.length
  );
}

function averageSeconds(durations: number[]): number {
  if (durations.length === 0) return 0;
  return durations.reduce((sum, value) => sum + value, 0) / durations.length;
}

export function computeBatchAverageMinutes(
  items: TimeTrackingItemInput[],
  keyFn: (item: TimeTrackingItemInput) => string | null,
  durationSecondsFn: (item: TimeTrackingItemInput) => number | null
): Map<string, { averageMinutes: number; batchSize: number; fileIds: string[] }> {
  const groups = new Map<string, { durations: number[]; fileIds: string[] }>();

  for (const item of items) {
    const key = keyFn(item);
    const seconds = durationSecondsFn(item);
    if (!key || seconds == null || seconds < 0) continue;
    const group = groups.get(key) ?? { durations: [], fileIds: [] };
    group.durations.push(seconds);
    group.fileIds.push(item.id);
    groups.set(key, group);
  }

  const result = new Map<string, { averageMinutes: number; batchSize: number; fileIds: string[] }>();
  for (const [key, group] of groups) {
    result.set(key, {
      averageMinutes: roundMinutes(secondsToMinutes(averageSeconds(group.durations))),
      batchSize: group.durations.length,
      fileIds: group.fileIds,
    });
  }
  return result;
}

/**
 * Average QC2 minutes per file for a main order (or category):
 * each file's Final Done (`finalQcAt`) to Complete QC2 (`finalQcCompletedAt`),
 * then average those durations across all files. Requires every counted file
 * to have Final QC and a Complete QC2 timestamp.
 */
export function computeQc2MinutesPerFile(input: {
  items: Array<WorkflowItemProgressInput & { finalQcAt?: Date | null; finalQcCompletedAt?: Date | null }>;
  totalImageCount: number;
  readyToUploadAt: Date | null;
}): { minutesPerFile: number | null; windowStart: Date | null; windowEnd: Date | null } {
  const total = input.totalImageCount > 0 ? input.totalImageCount : input.items.length;
  if (total <= 0) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  const perFileSeconds = input.items
    .map((item) =>
      resolveEffectiveQc2DurationSeconds(
        item as Pick<
          TimeTrackingItemInput,
          "hasFinalQc" | "finalQcAt" | "finalQcCompletedAt" | "status"
        >
      )
    )
    .filter((value): value is number => value != null);

  // Wait until every expected file has a Final QC to Complete QC2 span.
  if (perFileSeconds.length === 0 || perFileSeconds.length < total) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  const finalQcAtValues = input.items
    .filter((item) => isFinalQcItem(item) && item.finalQcAt)
    .map((item) => item.finalQcAt)
    .filter((value): value is Date => value instanceof Date);

  if (finalQcAtValues.length === 0) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  const finalQcCompletedAtValues = input.items
    .filter((item) => isFinalQcItem(item) && item.finalQcCompletedAt)
    .map((item) => item.finalQcCompletedAt)
    .filter((value): value is Date => value instanceof Date);

  if (finalQcCompletedAtValues.length === 0) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  return {
    minutesPerFile: roundMinutes(secondsToMinutes(averageSeconds(perFileSeconds))),
    windowStart: new Date(Math.min(...finalQcAtValues.map((value) => value.getTime()))),
    windowEnd: new Date(Math.max(...finalQcCompletedAtValues.map((value) => value.getTime()))),
  };
}

export function resolveClientTarget(input: {
  productionMinutesPerImage?: number | null;
  qcMinutesPerImage?: number | null;
  targetMinutesPerImage?: number | null;
  fallbackAvgEditMinutes?: number | null;
}): ClientTargetMinutes | null {
  const production =
    input.productionMinutesPerImage != null && input.productionMinutesPerImage > 0
      ? input.productionMinutesPerImage
      : null;
  const qc =
    input.qcMinutesPerImage != null && input.qcMinutesPerImage > 0 ? input.qcMinutesPerImage : null;
  const total =
    input.targetMinutesPerImage != null && input.targetMinutesPerImage > 0
      ? input.targetMinutesPerImage
      : input.fallbackAvgEditMinutes != null && input.fallbackAvgEditMinutes > 0
        ? input.fallbackAvgEditMinutes
        : null;

  if (production != null && qc != null) {
    return {
      productionMinutesPerImage: production,
      qcMinutesPerImage: qc,
      targetMinutesPerImage: roundMinutes(production + qc),
    };
  }

  if (total != null) {
    const half = total / 2;
    return {
      productionMinutesPerImage: roundMinutes(half),
      qcMinutesPerImage: roundMinutes(total - half),
      targetMinutesPerImage: roundMinutes(total),
    };
  }

  return null;
}

function buildBatchSummaries(
  batches: Map<string, { averageMinutes: number; batchSize: number; fileIds: string[] }>,
  targetMinutes: number | null,
  assigneeFromKey: (key: string) => string
): BatchSummary[] {
  return [...batches.entries()]
    .map(([batchKey, batch]) => ({
      batchKey,
      assignee: assigneeFromKey(batchKey),
      batchSize: batch.batchSize,
      averageMinutes: batch.averageMinutes,
      targetMinutes,
      gapMinutes: targetMinutes != null ? roundMinutes(batch.averageMinutes - targetMinutes) : null,
      fileIds: batch.fileIds,
    }))
    .sort((a, b) => (b.gapMinutes ?? -Infinity) - (a.gapMinutes ?? -Infinity));
}

/** Target minutes captured on the order at registration (not live client master data). */
export function resolveOrderTargetTimes(order: {
  avgEditMinutes: number;
  productionMinutesPerImage?: number | null;
  qcMinutesPerImage?: number | null;
}): ClientTargetMinutes | null {
  return resolveClientTarget({
    productionMinutesPerImage: order.productionMinutesPerImage,
    qcMinutesPerImage: order.qcMinutesPerImage,
    targetMinutesPerImage: order.avgEditMinutes,
    fallbackAvgEditMinutes: order.avgEditMinutes,
  });
}

export function buildCategoryTimeReport(input: {
  orderId: string;
  folderName: string;
  imageCategory: string | null;
  totalImageCount: number;
  status?: string;
  assignedDesigners?: string[];
  assignedQcCount?: number;
  target: ClientTargetMinutes | null;
  items: TimeTrackingItemInput[];
  readyToUploadAt: Date | null;
  now?: Date;
}): CategoryTimeReport {
  const reportNow = input.now ?? new Date();
  const qc2 = computeQc2MinutesPerFile({
    items: input.items,
    totalImageCount: input.totalImageCount,
    readyToUploadAt: input.readyToUploadAt,
  });
  const productionBatches = computeBatchAverageMinutes(
    input.items,
    (item) => productionBatchKey(item.designerName, item.needQcAt),
    (item) => item.editDurationSeconds
  );

  const qc1Batches = computeBatchAverageMinutes(
    input.items,
    (item) => qc1BatchKey(item.qcName, resolveQc1EndAt(item, reportNow)),
    resolveEffectiveQc1DurationSeconds
  );

  const files: FileTimeBreakdown[] = input.items.map((item) => {
    const prodKey = productionBatchKey(item.designerName, item.needQcAt);
    const qcKey = qc1BatchKey(item.qcName, resolveQc1EndAt(item, reportNow));
    const prodBatch = prodKey ? productionBatches.get(prodKey) : undefined;
    const qcBatch = qcKey ? qc1Batches.get(qcKey) : undefined;
    const effectiveQc1DurationSeconds = resolveEffectiveQc1DurationSeconds(item, reportNow);

    const rawProductionMinutes =
      item.editDurationSeconds != null ? roundMinutes(secondsToMinutes(item.editDurationSeconds)) : null;
    const rawQc1Minutes =
      effectiveQc1DurationSeconds != null
        ? roundMinutes(secondsToMinutes(effectiveQc1DurationSeconds))
        : null;

    const allocatedProductionMinutes = prodBatch?.averageMinutes ?? rawProductionMinutes;
    const allocatedQc1Minutes = qcBatch?.averageMinutes ?? rawQc1Minutes;
    const effectiveQc2DurationSeconds = resolveEffectiveQc2DurationSeconds(item);
    const rawQc2Minutes =
      effectiveQc2DurationSeconds != null
        ? roundMinutes(secondsToMinutes(effectiveQc2DurationSeconds))
        : null;
    const allocatedQc2Minutes = rawQc2Minutes;

    const totalActualMinutes = computeFileTotalActualMinutes({
      allocatedProductionMinutes,
      allocatedQc1Minutes,
      allocatedQc2Minutes,
    });

    const target = input.target;
    const gapProductionMinutes =
      target && allocatedProductionMinutes != null
        ? roundMinutes(allocatedProductionMinutes - target.productionMinutesPerImage)
        : null;
    const gapQcMinutes =
      target && allocatedQc1Minutes != null && allocatedQc2Minutes != null
        ? roundMinutes(
            allocatedQc1Minutes + allocatedQc2Minutes - target.qcMinutesPerImage
          )
        : target && allocatedQc1Minutes != null
          ? roundMinutes(allocatedQc1Minutes - target.qcMinutesPerImage)
          : null;
    const gapTotalMinutes =
      target && totalActualMinutes != null
        ? roundMinutes(totalActualMinutes - target.targetMinutesPerImage)
        : null;

    return {
      workflowItemId: item.id,
      baseName: item.baseName,
      rawFileName: item.rawFileName,
      status: item.status,
      designerName: item.designerName,
      qcName: item.qcName,
      reliable: !item.durationInferred,
      productionBatchKey: prodKey,
      productionBatchSize: prodBatch?.batchSize ?? (rawProductionMinutes != null ? 1 : 0),
      qc1BatchKey: qcKey,
      qc1BatchSize: qcBatch?.batchSize ?? (rawQc1Minutes != null ? 1 : 0),
      rawProductionMinutes,
      rawQc1Minutes,
      rawQc2Minutes,
      allocatedProductionMinutes,
      allocatedQc1Minutes,
      allocatedQc2Minutes,
      totalActualMinutes,
      targetProductionMinutes: target?.productionMinutesPerImage ?? null,
      targetQcMinutes: target?.qcMinutesPerImage ?? null,
      targetTotalMinutes: target?.targetMinutesPerImage ?? null,
      gapProductionMinutes,
      gapQcMinutes,
      gapTotalMinutes,
    };
  });

  const sortedFiles = sortFileTimeBreakdowns(files);
  const filesWithTotal = sortedFiles.filter((file) => file.totalActualMinutes != null);
  const filesWithProduction = sortedFiles.filter((file) => file.allocatedProductionMinutes != null);
  const averageActualMinutes =
    filesWithTotal.length > 0
      ? roundMinutes(
          filesWithTotal.reduce((sum, file) => sum + (file.totalActualMinutes ?? 0), 0) /
            filesWithTotal.length
        )
      : null;
  const averageProductionMinutes =
    filesWithProduction.length > 0
      ? roundMinutes(
          filesWithProduction.reduce((sum, file) => sum + (file.allocatedProductionMinutes ?? 0), 0) /
            filesWithProduction.length
        )
      : null;
  const averageQc1Minutes = averageAllocatedMinutes(sortedFiles, (file) => file.allocatedQc1Minutes);
  const averageQc2Minutes = qc2.minutesPerFile;
  const averageQcMinutes = averageQcStageMinutes(sortedFiles);
  const averageQcGapMinutes = averageAllocatedMinutes(sortedFiles, (file) => file.gapQcMinutes);
  const averageTargetMinutes = input.target?.targetMinutesPerImage ?? null;
  const averageGapMinutes =
    averageActualMinutes != null && averageTargetMinutes != null
      ? roundMinutes(averageActualMinutes - averageTargetMinutes)
      : null;

  return {
    orderId: input.orderId,
    folderName: input.folderName,
    imageCategory: input.imageCategory,
    totalImageCount: input.totalImageCount,
    status: input.status ?? "not_started",
    assignedDesigners: input.assignedDesigners ?? [],
    assignedQcCount: input.assignedQcCount ?? 0,
    target: input.target,
    qc2MinutesPerFile: qc2.minutesPerFile,
    qc2WindowStart: qc2.windowStart?.toISOString() ?? null,
    qc2WindowEnd: qc2.windowEnd?.toISOString() ?? null,
    files: sortedFiles,
    productionBatches: buildBatchSummaries(
      productionBatches,
      input.target?.productionMinutesPerImage ?? null,
      (key) => key.split("::")[0] ?? key
    ),
    qc1Batches: buildBatchSummaries(
      qc1Batches,
      input.target?.qcMinutesPerImage ?? null,
      (key) => key.split("::")[0] ?? key
    ),
    summary: {
      filesTracked: sortedFiles.length,
      filesWithTotal: filesWithTotal.length,
      averageActualMinutes,
      averageProductionMinutes,
      averageQc1Minutes,
      averageQc2Minutes,
      averageQcMinutes,
      averageQcGapMinutes,
      averageTargetMinutes,
      averageGapMinutes,
      slowFileCount: sortedFiles.filter((file) => (file.gapTotalMinutes ?? 0) > 0.01).length,
    },
  };
}

export function buildMainOrderTimeReport(input: {
  mainOrderId: string;
  mainFolderName: string;
  clientName: string | null;
  readyToUploadAt: Date | null;
  now?: Date;
  categories: Array<{
    orderId: string;
    folderName: string;
    imageCategory: string | null;
    totalImageCount: number;
    avgEditMinutes: number;
    status?: string;
    assignedDesigners?: string[];
    assignedQcCount?: number;
    target: ClientTargetMinutes | null;
    items: TimeTrackingItemInput[];
  }>;
}): MainOrderTimeReport {
  const reportNow = input.now ?? new Date();
  const allItems = input.categories.flatMap((category) => category.items);
  const totalImageCount = input.categories.reduce(
    (sum, category) => sum + Math.max(category.totalImageCount, category.items.length),
    0
  );

  const qc2 = computeQc2MinutesPerFile({
    items: allItems,
    totalImageCount,
    readyToUploadAt: input.readyToUploadAt,
  });

  const categories = input.categories.map((category) =>
    buildCategoryTimeReport({
      orderId: category.orderId,
      folderName: category.folderName,
      imageCategory: category.imageCategory,
      totalImageCount: category.totalImageCount,
      status: category.status,
      assignedDesigners: category.assignedDesigners,
      assignedQcCount: category.assignedQcCount,
      target: category.target,
      items: category.items,
      readyToUploadAt: input.readyToUploadAt,
      now: reportNow,
    })
  );

  const allFiles = categories.flatMap((category) => category.files);
  const filesWithTotal = allFiles.filter((file) => file.totalActualMinutes != null);
  const filesWithProduction = allFiles.filter((file) => file.allocatedProductionMinutes != null);

  return {
    mainOrderId: input.mainOrderId,
    mainFolderName: input.mainFolderName,
    clientName: input.clientName,
    readyToUploadAt: input.readyToUploadAt?.toISOString() ?? null,
    totalImageCount,
    allFinalQcComplete: qc2.minutesPerFile != null,
    qc2MinutesPerFile: qc2.minutesPerFile,
    categories,
    summary: {
      filesTracked: allFiles.length,
      filesWithTotal: filesWithTotal.length,
      averageActualMinutes:
        filesWithTotal.length > 0
          ? roundMinutes(
              filesWithTotal.reduce((sum, file) => sum + (file.totalActualMinutes ?? 0), 0) /
                filesWithTotal.length
            )
          : null,
      averageProductionMinutes:
        filesWithProduction.length > 0
          ? roundMinutes(
              filesWithProduction.reduce((sum, file) => sum + (file.allocatedProductionMinutes ?? 0), 0) /
                filesWithProduction.length
            )
          : null,
      averageQc1Minutes: averageAllocatedMinutes(allFiles, (file) => file.allocatedQc1Minutes),
      averageQc2Minutes: qc2.minutesPerFile,
      averageQcMinutes: averageQcStageMinutes(allFiles),
      averageQcGapMinutes: averageAllocatedMinutes(allFiles, (file) => file.gapQcMinutes),
      averageTargetMinutes:
        categories.find((category) => category.target)?.target?.targetMinutesPerImage ?? null,
      averageGapMinutes: null,
      slowFileCount: allFiles.filter((file) => (file.gapTotalMinutes ?? 0) > 0.01).length,
    },
  };
}
