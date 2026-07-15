import { isFinalQcItem, type WorkflowItemProgressInput } from "./order-progress";
import {
  calculateStageBatchAllocations,
  type StageAttemptInput,
  type StageBatchAllocationResult,
  type TimeTrackingStage,
} from "./batch-time-allocation";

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
  inProgressAt?: Date | null;
  needQcAt: Date | null;
  completedAt: Date | null;
  finalQcAt: Date | null;
  finalQcCompletedAt: Date | null;
  durationInferred: boolean;
  status: string;
  hasFinalQc: boolean;
  shiftId?: string | null;
  correctionCount?: number;
  /** Append-only attempts when available; milestone fields remain the legacy fallback. */
  stageAttempts?: StageAttemptInput[];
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
  correctionCount: number;
  productionAttempts: FileAttemptTimeBreakdown[];
  qc1Attempts: FileAttemptTimeBreakdown[];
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

export type FileAttemptTimeBreakdown = {
  attemptNumber: number;
  minutes: number;
  /** Divisor used for this attempt's minutes (sub-batch size, else start-batch size). */
  batchSize: number;
  /** True when this attempt is a post-correction rework cycle. */
  isCorrection: boolean;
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

function isFinalQcCompletedStatus(status: string): boolean {
  return status === "final_qc_completed";
}

function hasCompletedTotalTiming(file: FileTimeBreakdown): boolean {
  if (file.allocatedProductionMinutes == null || file.allocatedQc1Minutes == null) return false;
  return !isFinalQcCompletedStatus(file.status) || file.allocatedQc2Minutes != null;
}

function averageCompletedTotalMinutes(files: FileTimeBreakdown[]): number | null {
  return averageAllocatedMinutes(
    files.filter(hasCompletedTotalTiming),
    (file) => file.totalActualMinutes
  );
}

function averageCompletedTargetMinutes(files: FileTimeBreakdown[]): number | null {
  return averageAllocatedMinutes(
    files.filter(hasCompletedTotalTiming),
    (file) => file.targetTotalMinutes
  );
}

function averageCompletedGapMinutes(files: FileTimeBreakdown[]): number | null {
  return averageAllocatedMinutes(
    files.filter(hasCompletedTotalTiming),
    (file) => file.gapTotalMinutes
  );
}

/** Average of completed QC1 + completed QC2 over files that completed QC1. */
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

function legacyAttemptForStage(
  item: TimeTrackingItemInput,
  stage: TimeTrackingStage
): StageAttemptInput {
  if (stage === "production") {
    const inferredStart =
      !item.inProgressAt && item.needQcAt && item.editDurationSeconds != null
        ? new Date(item.needQcAt.getTime() - item.editDurationSeconds * 1000)
        : null;
    return {
      workflowItemId: item.id,
      stage,
      attemptNumber: 1,
      correctionCycle: 0,
      employeeName: item.designerName,
      shiftId: item.shiftId ?? null,
      startedAt: item.inProgressAt ?? inferredStart,
      completedAt: item.needQcAt,
      completionStatus: item.needQcAt ? "need_qc" : null,
      reliable: !item.durationInferred && item.inProgressAt != null,
    };
  }
  if (stage === "qc1") {
    const qc1End = item.completedAt ?? (isFinalQcItem(item) ? item.finalQcAt : null);
    const qc1Start = resolveQc1StartAt(item) ??
      (qc1End && item.qcDurationSeconds != null
        ? new Date(qc1End.getTime() - item.qcDurationSeconds * 1000)
        : null);
    return {
      workflowItemId: item.id,
      stage,
      attemptNumber: 1,
      correctionCycle: 0,
      employeeName: item.qcName,
      shiftId: item.shiftId ?? null,
      startedAt: qc1Start,
      completedAt: qc1End,
      completionStatus: item.completedAt || isFinalQcItem(item) ? "completed" : null,
      reliable: !item.durationInferred && resolveQc1StartAt(item) != null,
    };
  }
  return {
    workflowItemId: item.id,
    stage,
    attemptNumber: 1,
    correctionCycle: 0,
    employeeName: "QC2",
    shiftId: item.shiftId ?? null,
    startedAt: item.finalQcAt,
    completedAt: item.finalQcCompletedAt,
    completionStatus: item.finalQcCompletedAt ? "final_qc_completed" : null,
    reliable: true,
  };
}

function attemptsForStage(items: TimeTrackingItemInput[], stage: TimeTrackingStage): StageAttemptInput[] {
  return items.flatMap((item) => {
    const persisted = item.stageAttempts?.filter((attempt) => attempt.stage === stage) ?? [];

    if (stage === "qc1") {
      // Rejected = QC1 pause at Need Correction (counts). Reverted = discard that QC span.
      const usable = persisted.filter((attempt) => attempt.completionStatus !== "reverted");
      const completed = usable.filter(
        (attempt) => attempt.startedAt != null && attempt.completedAt != null
      );
      if (completed.length > 0) return usable;
      const legacy = legacyAttemptForStage(item, stage);
      if (legacy.startedAt != null && legacy.completedAt != null) return [legacy];
      return usable.length > 0 ? usable : [legacy];
    }

    if (stage === "production") {
      const completed = persisted.filter(
        (attempt) => attempt.startedAt != null && attempt.completedAt != null
      );
      // Prefer completed In Progress → Need QC attempts (including correction cycles).
      if (completed.length > 0) return persisted;
      // Incomplete transition/event history must not hide milestone production time.
      const legacy = legacyAttemptForStage(item, stage);
      if (legacy.startedAt != null && legacy.completedAt != null) return [legacy];
      return persisted.length > 0 ? persisted : [legacy];
    }

    // QC2: Final QC → Final QC Completed (prefer persisted, else milestones).
    if (persisted.length > 0) return persisted;
    return [legacyAttemptForStage(item, stage)];
  });
}

function sumAllocatedSeconds(
  result: StageBatchAllocationResult,
  workflowItemId: string
): number | null {
  const values = result.allocations
    .filter((allocation) => allocation.workflowItemId === workflowItemId)
    .map((allocation) => allocation.allocatedSeconds)
    .filter((value): value is number => value != null);
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) : null;
}

function rawAttemptSeconds(attempts: StageAttemptInput[]): number | null {
  const values = attempts.flatMap((attempt) => {
    if (!attempt.startedAt || !attempt.completedAt) return [];
    const seconds = (attempt.completedAt.getTime() - attempt.startedAt.getTime()) / 1000;
    return Number.isFinite(seconds) && seconds >= 0 ? [seconds] : [];
  });
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) : null;
}

function latestAllocation(
  result: StageBatchAllocationResult,
  workflowItemId: string
) {
  return result.allocations
    .filter((allocation) => allocation.workflowItemId === workflowItemId)
    .sort((a, b) => b.attemptNumber - a.attemptNumber || b.attemptKey.localeCompare(a.attemptKey))[0];
}

function attemptBreakdowns(
  result: StageBatchAllocationResult,
  workflowItemId: string
): FileAttemptTimeBreakdown[] {
  return result.allocations
    .filter(
      (allocation) =>
        allocation.workflowItemId === workflowItemId && allocation.allocatedSeconds != null
    )
    .sort(
      (a, b) =>
        a.attemptNumber - b.attemptNumber || a.attemptKey.localeCompare(b.attemptKey)
    )
    .map((allocation) => ({
      attemptNumber: allocation.attemptNumber,
      minutes: roundMinutes(secondsToMinutes(allocation.allocatedSeconds!)),
      // Show the divisor that produced this attempt's minutes.
      batchSize: allocation.subBatchSize ?? allocation.batchSize,
      // Only real Need Correction cycles — not Need QC undo/resubmit.
      isCorrection: (allocation.correctionCycle ?? 0) > 0,
    }));
}

function allocationIsReliable(
  results: StageBatchAllocationResult[],
  workflowItemId: string
): boolean {
  return results.every(
    (result) =>
      !result.issues.some((issue) => issue.workflowItemId === workflowItemId) &&
      result.allocations
        .filter((allocation) => allocation.workflowItemId === workflowItemId)
        .every((allocation) => allocation.reliable)
  );
}

function allocationBatchSummaries(
  result: StageBatchAllocationResult,
  targetMinutes: number | null
): BatchSummary[] {
  return result.batches.map((batch) => {
    const completed = batch.allocations
      .map((allocation) => allocation.allocatedSeconds)
      .filter((value): value is number => value != null);
    const averageMinutes =
      completed.length > 0
        ? roundMinutes(secondsToMinutes(completed.reduce((sum, value) => sum + value, 0) / completed.length))
        : 0;
    return {
      batchKey: batch.batchKey,
      assignee: batch.employeeName,
      batchSize: batch.batchSize,
      averageMinutes,
      targetMinutes,
      gapMinutes: targetMinutes != null && completed.length > 0
        ? roundMinutes(averageMinutes - targetMinutes)
        : null,
      fileIds: batch.fileIds,
    };
  });
}

/**
 * Average allocated QC2 minutes for completed files in a main order/category.
 * Active files remain in their start batch with no final duration.
 */
export function computeQc2MinutesPerFile(input: {
  items: Array<
    WorkflowItemProgressInput & {
      id?: string;
      finalQcAt?: Date | null;
      finalQcCompletedAt?: Date | null;
      shiftId?: string | null;
      stageAttempts?: StageAttemptInput[];
    }
  >;
  totalImageCount: number;
  readyToUploadAt: Date | null;
}): { minutesPerFile: number | null; windowStart: Date | null; windowEnd: Date | null } {
  const total = input.totalImageCount > 0 ? input.totalImageCount : input.items.length;
  if (total <= 0) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  const attempts: StageAttemptInput[] = input.items.flatMap((item, index) => {
    const persisted = item.stageAttempts?.filter((attempt) => attempt.stage === "qc2") ?? [];
    if (persisted.length > 0) return persisted;
    return [{
      workflowItemId: item.id ?? `qc2-item-${index}`,
      stage: "qc2" as const,
      attemptNumber: 1,
      correctionCycle: 0,
      employeeName: "QC2",
      shiftId: item.shiftId ?? null,
      startedAt: item.finalQcAt ?? null,
      completedAt: item.finalQcCompletedAt ?? null,
      completionStatus: item.finalQcCompletedAt ? "final_qc_completed" : null,
      reliable: true,
    }];
  });
  const result = calculateStageBatchAllocations(attempts);
  const perFileSeconds = [...new Set(attempts.map((attempt) => attempt.workflowItemId))]
    .map((workflowItemId) => sumAllocatedSeconds(result, workflowItemId))
    .filter((value): value is number => value != null);

  if (perFileSeconds.length === 0) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  const finalQcAtValues = attempts
    .map((attempt) => attempt.startedAt)
    .filter((value): value is Date => value instanceof Date);

  if (finalQcAtValues.length === 0) {
    return { minutesPerFile: null, windowStart: null, windowEnd: null };
  }

  const finalQcCompletedAtValues = attempts
    .map((attempt) => attempt.completedAt)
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
  const qc2 = computeQc2MinutesPerFile({
    items: input.items,
    totalImageCount: input.totalImageCount,
    readyToUploadAt: input.readyToUploadAt,
  });
  const productionAttempts = attemptsForStage(input.items, "production");
  const qc1Attempts = attemptsForStage(input.items, "qc1");
  const qc2Attempts = attemptsForStage(input.items, "qc2");
  const productionResult = calculateStageBatchAllocations(productionAttempts);
  const qc1Result = calculateStageBatchAllocations(qc1Attempts);
  const qc2Result = calculateStageBatchAllocations(qc2Attempts);

  const files: FileTimeBreakdown[] = input.items.map((item) => {
    const itemProductionAttempts = productionAttempts.filter((attempt) => attempt.workflowItemId === item.id);
    const itemQc1Attempts = qc1Attempts.filter((attempt) => attempt.workflowItemId === item.id);
    const itemQc2Attempts = qc2Attempts.filter((attempt) => attempt.workflowItemId === item.id);
    const productionAllocation = latestAllocation(productionResult, item.id);
    const qc1Allocation = latestAllocation(qc1Result, item.id);
    const rawProductionSeconds = rawAttemptSeconds(itemProductionAttempts);
    const rawQc1Seconds = rawAttemptSeconds(itemQc1Attempts);
    const rawQc2Seconds = rawAttemptSeconds(itemQc2Attempts);
    const allocatedProductionSeconds = sumAllocatedSeconds(productionResult, item.id);
    const allocatedQc1Seconds = sumAllocatedSeconds(qc1Result, item.id);
    const allocatedQc2Seconds = sumAllocatedSeconds(qc2Result, item.id);
    const productionAttemptBreakdowns = attemptBreakdowns(productionResult, item.id);
    const qc1AttemptBreakdowns = attemptBreakdowns(qc1Result, item.id);
    const rawProductionMinutes = rawProductionSeconds != null
      ? roundMinutes(secondsToMinutes(rawProductionSeconds))
      : null;
    const rawQc1Minutes = rawQc1Seconds != null ? roundMinutes(secondsToMinutes(rawQc1Seconds)) : null;
    const rawQc2Minutes = rawQc2Seconds != null ? roundMinutes(secondsToMinutes(rawQc2Seconds)) : null;
    const allocatedProductionMinutes = allocatedProductionSeconds != null
      ? roundMinutes(secondsToMinutes(allocatedProductionSeconds))
      : null;
    const allocatedQc1Minutes = allocatedQc1Seconds != null
      ? roundMinutes(secondsToMinutes(allocatedQc1Seconds))
      : null;
    const allocatedQc2Minutes = allocatedQc2Seconds != null
      ? roundMinutes(secondsToMinutes(allocatedQc2Seconds))
      : null;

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
      reliable:
        !item.durationInferred &&
        allocationIsReliable([productionResult, qc1Result, qc2Result], item.id),
      productionBatchKey: productionAllocation?.batchKey ?? null,
      productionBatchSize: productionAllocation?.batchSize ?? 0,
      qc1BatchKey: qc1Allocation?.batchKey ?? null,
      qc1BatchSize: qc1Allocation?.batchSize ?? 0,
      correctionCount: item.correctionCount ?? 0,
      productionAttempts: productionAttemptBreakdowns,
      qc1Attempts: qc1AttemptBreakdowns,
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
  const filesWithTotal = sortedFiles.filter(hasCompletedTotalTiming);
  const filesWithProduction = sortedFiles.filter((file) => file.allocatedProductionMinutes != null);
  const averageActualMinutes = averageCompletedTotalMinutes(sortedFiles);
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
  const averageTargetMinutes =
    averageCompletedTargetMinutes(sortedFiles) ?? input.target?.targetMinutesPerImage ?? null;
  const averageGapMinutes = averageCompletedGapMinutes(sortedFiles);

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
    productionBatches: allocationBatchSummaries(
      productionResult,
      input.target?.productionMinutesPerImage ?? null
    ),
    qc1Batches: allocationBatchSummaries(
      qc1Result,
      input.target?.qcMinutesPerImage ?? null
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
  const allFinalQcComplete =
    totalImageCount > 0 &&
    allItems.length >= totalImageCount &&
    allItems.every(
      (item) =>
        item.finalQcCompletedAt != null ||
        item.stageAttempts?.some(
          (attempt) => attempt.stage === "qc2" && attempt.completedAt != null
        )
    );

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
  const filesWithTotal = allFiles.filter(hasCompletedTotalTiming);
  const filesWithProduction = allFiles.filter((file) => file.allocatedProductionMinutes != null);
  const averageActualMinutes = averageCompletedTotalMinutes(allFiles);
  const averageTargetMinutes = averageCompletedTargetMinutes(allFiles);

  return {
    mainOrderId: input.mainOrderId,
    mainFolderName: input.mainFolderName,
    clientName: input.clientName,
    readyToUploadAt: input.readyToUploadAt?.toISOString() ?? null,
    totalImageCount,
    allFinalQcComplete,
    qc2MinutesPerFile: qc2.minutesPerFile,
    categories,
    summary: {
      filesTracked: allFiles.length,
      filesWithTotal: filesWithTotal.length,
      averageActualMinutes,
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
      averageTargetMinutes,
      averageGapMinutes: averageCompletedGapMinutes(allFiles),
      slowFileCount: allFiles.filter((file) => (file.gapTotalMinutes ?? 0) > 0.01).length,
    },
  };
}
