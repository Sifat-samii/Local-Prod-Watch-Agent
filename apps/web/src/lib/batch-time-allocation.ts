export const BATCH_GROUPING_WINDOW_SECONDS = 30;

export type TimeTrackingStage = "production" | "qc1" | "qc2";

export type StageAttemptInput = {
  workflowItemId: string;
  stage: TimeTrackingStage;
  attemptNumber: number;
  correctionCycle?: number | null;
  employeeName: string | null;
  shiftId: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  completionStatus: string | null;
  reliable?: boolean;
};

export type TimeAllocationIssue = {
  workflowItemId: string;
  stage: TimeTrackingStage;
  attemptNumber: number;
  code: "missing_start" | "invalid_timestamp_order" | "completion_before_boundary";
};

export type AttemptTimeAllocation = {
  attemptKey: string;
  workflowItemId: string;
  stage: TimeTrackingStage;
  attemptNumber: number;
  correctionCycle: number | null;
  batchKey: string | null;
  batchSize: number;
  subBatchSize: number | null;
  allocatedSeconds: number | null;
  completed: boolean;
  reliable: boolean;
};

export type StageBatchAllocation = {
  batchKey: string;
  stage: TimeTrackingStage;
  employeeName: string;
  shiftId: string;
  attemptNumber: number;
  correctionCycle: number | null;
  startedAt: Date;
  batchSize: number;
  fileIds: string[];
  allocations: AttemptTimeAllocation[];
};

export type StageBatchAllocationResult = {
  batches: StageBatchAllocation[];
  allocations: AttemptTimeAllocation[];
  issues: TimeAllocationIssue[];
};

type NormalizedAttempt = StageAttemptInput & {
  employeeKey: string;
  shiftKey: string;
  cycleKey: string;
  attemptKey: string;
};

function validTime(value: Date | null): number | null {
  if (!(value instanceof Date)) return null;
  const time = value.getTime();
  return Number.isFinite(time) ? time : null;
}

function employeeKey(value: string | null): string {
  return value?.trim().toLocaleLowerCase() || "unassigned";
}

function attemptIdentity(input: StageAttemptInput): string {
  return [
    input.workflowItemId,
    input.stage,
    input.attemptNumber,
    input.correctionCycle ?? "none",
    employeeKey(input.employeeName),
    input.shiftId?.trim() || "unassigned",
  ].join("::");
}

function normalizeAttempts(inputs: StageAttemptInput[]): NormalizedAttempt[] {
  const exactEvents = new Set<string>();
  const unique: StageAttemptInput[] = [];

  for (const input of inputs) {
    const eventKey = [
      attemptIdentity(input),
      validTime(input.startedAt) ?? "missing",
      validTime(input.completedAt) ?? "active",
      input.completionStatus ?? "active",
    ].join("::");
    if (exactEvents.has(eventKey)) continue;
    exactEvents.add(eventKey);
    unique.push(input);
  }

  const byAttempt = new Map<string, StageAttemptInput[]>();
  for (const input of unique) {
    const key = attemptIdentity(input);
    const rows = byAttempt.get(key) ?? [];
    rows.push(input);
    byAttempt.set(key, rows);
  }

  return [...byAttempt.entries()].map(([key, rows]) => {
    const starts = rows
      .map((row) => row.startedAt)
      .filter((value): value is Date => validTime(value) != null)
      .sort((a, b) => a.getTime() - b.getTime());
    const completions = rows
      .filter((row) => validTime(row.completedAt) != null)
      .sort((a, b) => {
        const timeDifference = a.completedAt!.getTime() - b.completedAt!.getTime();
        if (timeDifference !== 0) return timeDifference;
        return (a.completionStatus ?? "").localeCompare(b.completionStatus ?? "");
      });
    const first = rows[0]!;
    const completion = completions[0] ?? null;
    return {
      ...first,
      startedAt: starts[0] ?? null,
      completedAt: completion?.completedAt ?? null,
      completionStatus: completion?.completionStatus ?? null,
      reliable: rows.every((row) => row.reliable !== false),
      employeeKey: employeeKey(first.employeeName),
      shiftKey: first.shiftId?.trim() || "unassigned",
      cycleKey: String(first.correctionCycle ?? first.attemptNumber),
      attemptKey: key,
    };
  });
}

function batchPartitionKey(attempt: NormalizedAttempt): string {
  return [
    attempt.stage,
    attempt.employeeKey,
    attempt.shiftKey,
    attempt.attemptNumber,
    attempt.cycleKey,
  ].join("::");
}

function makeBatchKey(attempt: NormalizedAttempt, startedAt: Date): string {
  return `${batchPartitionKey(attempt)}::${startedAt.toISOString()}`;
}

/**
 * Allocates elapsed stage time across start batches and sequential completion
 * sub-batches. All arithmetic remains in seconds; callers round only for display.
 */
export function calculateStageBatchAllocations(
  inputs: StageAttemptInput[],
  groupingWindowSeconds = BATCH_GROUPING_WINDOW_SECONDS
): StageBatchAllocationResult {
  const windowMs = groupingWindowSeconds * 1000;
  const normalized = normalizeAttempts(inputs);
  const issues: TimeAllocationIssue[] = [];
  const allocations: AttemptTimeAllocation[] = [];
  const partitions = new Map<string, NormalizedAttempt[]>();

  for (const attempt of normalized) {
    if (validTime(attempt.startedAt) == null) {
      issues.push({
        workflowItemId: attempt.workflowItemId,
        stage: attempt.stage,
        attemptNumber: attempt.attemptNumber,
        code: "missing_start",
      });
      allocations.push({
        attemptKey: attempt.attemptKey,
        workflowItemId: attempt.workflowItemId,
        stage: attempt.stage,
        attemptNumber: attempt.attemptNumber,
        correctionCycle: attempt.correctionCycle ?? null,
        batchKey: null,
        batchSize: 0,
        subBatchSize: null,
        allocatedSeconds: null,
        completed: attempt.completedAt != null,
        reliable: false,
      });
      continue;
    }
    const key = batchPartitionKey(attempt);
    const rows = partitions.get(key) ?? [];
    rows.push(attempt);
    partitions.set(key, rows);
  }

  const batches: StageBatchAllocation[] = [];
  for (const rows of partitions.values()) {
    rows.sort((a, b) => {
      const startDifference = a.startedAt!.getTime() - b.startedAt!.getTime();
      return startDifference || a.workflowItemId.localeCompare(b.workflowItemId);
    });

    const grouped: NormalizedAttempt[][] = [];
    for (const row of rows) {
      const current = grouped.at(-1);
      if (!current || row.startedAt!.getTime() - current[0]!.startedAt!.getTime() > windowMs) {
        grouped.push([row]);
      } else {
        current.push(row);
      }
    }

    for (const batchRows of grouped) {
      const batchStart = batchRows[0]!.startedAt!;
      const batchKey = makeBatchKey(batchRows[0]!, batchStart);
      const fileIds = [...new Set(batchRows.map((row) => row.workflowItemId))].sort();
      const batchAllocations = new Map<string, AttemptTimeAllocation>();

      for (const row of batchRows) {
        batchAllocations.set(row.attemptKey, {
          attemptKey: row.attemptKey,
          workflowItemId: row.workflowItemId,
          stage: row.stage,
          attemptNumber: row.attemptNumber,
          correctionCycle: row.correctionCycle ?? null,
          batchKey,
          batchSize: fileIds.length,
          subBatchSize: null,
          allocatedSeconds: null,
          completed: row.completedAt != null,
          reliable: row.reliable !== false,
        });
      }

      const completed = batchRows
        .filter((row) => row.completedAt != null)
        .sort((a, b) => {
          const endDifference = a.completedAt!.getTime() - b.completedAt!.getTime();
          if (endDifference !== 0) return endDifference;
          const statusDifference = (a.completionStatus ?? "").localeCompare(
            b.completionStatus ?? ""
          );
          return statusDifference || a.workflowItemId.localeCompare(b.workflowItemId);
        });

      /**
       * QC2 is per-file: Final QC (`startedAt`) → Final QC Completed (`completedAt`).
       * Production and QC1 share wall-clock across start batches + completion sub-batches.
       */
      const usePerFileElapsed = batchRows[0]!.stage === "qc2";

      if (usePerFileElapsed) {
        for (const row of completed) {
          const allocation = batchAllocations.get(row.attemptKey)!;
          if (row.completedAt!.getTime() < row.startedAt!.getTime()) {
            issues.push({
              workflowItemId: row.workflowItemId,
              stage: row.stage,
              attemptNumber: row.attemptNumber,
              code: "invalid_timestamp_order",
            });
            allocation.reliable = false;
            continue;
          }
          allocation.subBatchSize = 1;
          allocation.allocatedSeconds =
            (row.completedAt!.getTime() - row.startedAt!.getTime()) / 1000;
        }
      } else {
        const subBatches: NormalizedAttempt[][] = [];
        for (const row of completed) {
          if (row.completedAt!.getTime() < row.startedAt!.getTime()) {
            issues.push({
              workflowItemId: row.workflowItemId,
              stage: row.stage,
              attemptNumber: row.attemptNumber,
              code: "invalid_timestamp_order",
            });
            batchAllocations.get(row.attemptKey)!.reliable = false;
            continue;
          }
          const current = subBatches.at(-1);
          const sameStatus = current?.[0]?.completionStatus === row.completionStatus;
          const insideWindow =
            current != null &&
            row.completedAt!.getTime() - current[0]!.completedAt!.getTime() <= windowMs;
          if (!current || !sameStatus || !insideWindow) subBatches.push([row]);
          else current.push(row);
        }

        let boundary = batchStart.getTime();
        for (const subBatch of subBatches) {
          const endedAt = subBatch[0]!.completedAt!.getTime();
          if (endedAt < boundary) {
            for (const row of subBatch) {
              issues.push({
                workflowItemId: row.workflowItemId,
                stage: row.stage,
                attemptNumber: row.attemptNumber,
                code: "completion_before_boundary",
              });
              batchAllocations.get(row.attemptKey)!.reliable = false;
            }
            continue;
          }
          const uniqueRows = [...new Map(subBatch.map((row) => [row.workflowItemId, row])).values()];
          const secondsPerFile = (endedAt - boundary) / 1000 / uniqueRows.length;
          for (const row of uniqueRows) {
            const allocation = batchAllocations.get(row.attemptKey)!;
            allocation.subBatchSize = uniqueRows.length;
            allocation.allocatedSeconds = secondsPerFile;
          }
          boundary = endedAt;
        }
      }

      const batchAllocationValues = [...batchAllocations.values()];
      allocations.push(...batchAllocationValues);
      batches.push({
        batchKey,
        stage: batchRows[0]!.stage,
        employeeName: batchRows[0]!.employeeName?.trim() || "Unassigned",
        shiftId: batchRows[0]!.shiftKey,
        attemptNumber: batchRows[0]!.attemptNumber,
        correctionCycle: batchRows[0]!.correctionCycle ?? null,
        startedAt: batchStart,
        batchSize: fileIds.length,
        fileIds,
        allocations: batchAllocationValues,
      });
    }
  }

  batches.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.batchKey.localeCompare(b.batchKey));
  allocations.sort((a, b) => a.attemptKey.localeCompare(b.attemptKey));
  issues.sort((a, b) =>
    `${a.stage}:${a.workflowItemId}:${a.attemptNumber}:${a.code}`.localeCompare(
      `${b.stage}:${b.workflowItemId}:${b.attemptNumber}:${b.code}`
    )
  );
  return { batches, allocations, issues };
}
