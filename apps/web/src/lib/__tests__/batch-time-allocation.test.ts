import { describe, expect, it } from "vitest";
import {
  calculateStageBatchAllocations,
  type StageAttemptInput,
  type TimeTrackingStage,
} from "@/lib/batch-time-allocation";

const at = (value: string) => new Date(value);

function attempt(input: {
  file: string;
  stage?: TimeTrackingStage;
  attemptNumber?: number;
  employee?: string;
  shift?: string;
  start?: string | null;
  end?: string | null;
  status?: string | null;
}): StageAttemptInput {
  return {
    workflowItemId: input.file,
    stage: input.stage ?? "production",
    attemptNumber: input.attemptNumber ?? 1,
    correctionCycle: (input.attemptNumber ?? 1) - 1,
    employeeName: input.employee ?? "Employee A",
    shiftId: input.shift ?? "shift-a",
    startedAt: input.start === null ? null : at(input.start ?? "2026-07-13T10:00:00.000Z"),
    completedAt: input.end === null ? null : at(input.end ?? "2026-07-13T10:30:00.000Z"),
    completionStatus: input.status === undefined ? "completed" : input.status,
    reliable: true,
  };
}

function allocationsByFile(inputs: StageAttemptInput[]) {
  return new Map(
    calculateStageBatchAllocations(inputs).allocations.map((row) => [row.workflowItemId, row])
  );
}

describe("sequential batch time allocation", () => {
  it("divides one complete batch span equally", () => {
    const inputs = Array.from({ length: 10 }, (_, index) => attempt({ file: `f${index}` }));
    const result = calculateStageBatchAllocations(inputs);
    expect(result.batches).toHaveLength(1);
    expect(result.batches[0]?.batchSize).toBe(10);
    expect(result.allocations.every((row) => row.allocatedSeconds === 180)).toBe(true);
  });

  it("allocates two sub-batches from the previous completion boundary", () => {
    const inputs = [
      ...Array.from({ length: 4 }, (_, index) =>
        attempt({ file: `a${index}`, end: "2026-07-13T10:20:00.000Z" })
      ),
      ...Array.from({ length: 6 }, (_, index) =>
        attempt({ file: `b${index}`, end: "2026-07-13T10:50:00.000Z" })
      ),
    ];
    const rows = allocationsByFile(inputs);
    expect(rows.get("a0")?.allocatedSeconds).toBe(300);
    expect(rows.get("b0")?.allocatedSeconds).toBe(300);
  });

  it("allocates three sub-batches and conserves the elapsed span", () => {
    const inputs = [
      ...Array.from({ length: 4 }, (_, index) =>
        attempt({ file: `a${index}`, end: "2026-07-13T10:20:00.000Z" })
      ),
      ...Array.from({ length: 3 }, (_, index) =>
        attempt({ file: `b${index}`, end: "2026-07-13T10:35:00.000Z" })
      ),
      ...Array.from({ length: 3 }, (_, index) =>
        attempt({ file: `c${index}`, end: "2026-07-13T11:05:00.000Z" })
      ),
    ];
    const result = calculateStageBatchAllocations(inputs);
    const rows = new Map(result.allocations.map((row) => [row.workflowItemId, row]));
    expect(rows.get("a0")?.allocatedSeconds).toBe(300);
    expect(rows.get("b0")?.allocatedSeconds).toBe(300);
    expect(rows.get("c0")?.allocatedSeconds).toBe(600);
    expect(result.allocations.reduce((sum, row) => sum + (row.allocatedSeconds ?? 0), 0)).toBe(3900);
  });

  it("groups completion timestamps inside 30 seconds but separates later completions", () => {
    const result = calculateStageBatchAllocations([
      attempt({ file: "inside-a", end: "2026-07-13T10:20:00.000Z" }),
      attempt({ file: "inside-b", end: "2026-07-13T10:20:30.000Z" }),
      attempt({ file: "outside", end: "2026-07-13T10:21:01.000Z" }),
    ]);
    const rows = new Map(result.allocations.map((row) => [row.workflowItemId, row]));
    expect(rows.get("inside-a")?.subBatchSize).toBe(2);
    expect(rows.get("inside-b")?.subBatchSize).toBe(2);
    expect(rows.get("outside")?.subBatchSize).toBe(1);
    expect(rows.get("outside")?.allocatedSeconds).toBe(61);
  });

  it("ignores duplicate events for the same file and attempt", () => {
    const duplicate = attempt({ file: "same" });
    const result = calculateStageBatchAllocations([duplicate, { ...duplicate }]);
    expect(result.batches[0]?.batchSize).toBe(1);
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0]?.allocatedSeconds).toBe(1800);
  });

  it("marks a missing start unavailable", () => {
    const result = calculateStageBatchAllocations([attempt({ file: "missing", start: null })]);
    expect(result.allocations[0]?.allocatedSeconds).toBeNull();
    expect(result.allocations[0]?.batchKey).toBeNull();
    expect(result.issues[0]?.code).toBe("missing_start");
  });

  it("calculates completed sub-batches while leaving remaining files active", () => {
    const rows = allocationsByFile([
      attempt({ file: "done", end: "2026-07-13T10:10:00.000Z" }),
      attempt({ file: "active", end: null, status: null }),
    ]);
    expect(rows.get("done")?.allocatedSeconds).toBe(600);
    expect(rows.get("active")?.allocatedSeconds).toBeNull();
    expect(rows.get("active")?.batchSize).toBe(2);
  });

  it("separates employees, shifts, and processing attempts", () => {
    const result = calculateStageBatchAllocations([
      attempt({ file: "employee-a" }),
      attempt({ file: "employee-b", employee: "Employee B" }),
      attempt({ file: "shift-b", shift: "shift-b" }),
      attempt({ file: "attempt-2", attemptNumber: 2 }),
    ]);
    expect(result.batches).toHaveLength(4);
  });

  it("preserves separate correction attempts for the same production file", () => {
    const result = calculateStageBatchAllocations([
      attempt({
        file: "corrected",
        attemptNumber: 1,
        start: "2026-07-13T10:00:00.000Z",
        end: "2026-07-13T10:10:00.000Z",
      }),
      attempt({
        file: "corrected",
        attemptNumber: 2,
        start: "2026-07-13T10:20:00.000Z",
        end: "2026-07-13T10:25:00.000Z",
      }),
    ]);
    expect(result.batches).toHaveLength(2);
    expect(result.allocations.reduce((sum, row) => sum + (row.allocatedSeconds ?? 0), 0)).toBe(900);
  });

  it("keeps full Final QC → Complete QC2 elapsed for each QC2 file", () => {
    const result = calculateStageBatchAllocations(
      Array.from({ length: 5 }, (_, index) =>
        attempt({ file: `qc2-${index}`, stage: "qc2", end: "2026-07-13T10:10:00.000Z" })
      )
    );
    expect(result.allocations.every((row) => row.allocatedSeconds === 600)).toBe(true);
    expect(result.allocations.every((row) => row.subBatchSize === 1)).toBe(true);
  });

  it("divides one complete production/QC1 batch span equally", () => {
    const inputs = Array.from({ length: 10 }, (_, index) =>
      attempt({ file: `f${index}`, stage: "qc1" })
    );
    const result = calculateStageBatchAllocations(inputs);
    expect(result.batches).toHaveLength(1);
    expect(result.batches[0]?.batchSize).toBe(10);
    expect(result.allocations.every((row) => row.allocatedSeconds === 180)).toBe(true);
  });

  it("allocates production sub-batches from the shared batch start boundary", () => {
    const inputs = [
      ...Array.from({ length: 4 }, (_, index) =>
        attempt({
          file: `a${index}`,
          stage: "production",
          end: "2026-07-13T10:20:00.000Z",
          status: "need_qc",
        })
      ),
      ...Array.from({ length: 6 }, (_, index) =>
        attempt({
          file: `b${index}`,
          stage: "production",
          end: "2026-07-13T10:50:00.000Z",
          status: "need_qc",
        })
      ),
    ];
    const rows = allocationsByFile(inputs);
    // Sub-batch 1: 20 min / 4 = 5 min. Sub-batch 2: 30 min / 6 = 5 min.
    expect(rows.get("a0")?.allocatedSeconds).toBe(300);
    expect(rows.get("a0")?.subBatchSize).toBe(4);
    expect(rows.get("b0")?.allocatedSeconds).toBe(300);
    expect(rows.get("b0")?.subBatchSize).toBe(6);
  });

  it("uses full timestamps across midnight", () => {
    const result = calculateStageBatchAllocations([
      attempt({
        file: "overnight",
        start: "2026-07-13T23:50:00.000Z",
        end: "2026-07-14T00:10:00.000Z",
      }),
    ]);
    expect(result.allocations[0]?.allocatedSeconds).toBe(1200);
  });

  it("rejects invalid timestamp ordering without returning a negative duration", () => {
    const result = calculateStageBatchAllocations([
      attempt({
        file: "invalid",
        start: "2026-07-13T10:10:00.000Z",
        end: "2026-07-13T10:00:00.000Z",
      }),
    ]);
    expect(result.allocations[0]?.allocatedSeconds).toBeNull();
    expect(result.issues[0]?.code).toBe("invalid_timestamp_order");
  });

  it.each(["qc1" as const])(
    "applies complete and split sub-batch allocation to %s",
    (stage) => {
      const rows = allocationsByFile([
        attempt({ file: "first", stage, end: "2026-07-13T10:10:00.000Z" }),
        attempt({ file: "second", stage, end: "2026-07-13T10:20:31.000Z" }),
      ]);
      expect(rows.get("first")?.allocatedSeconds).toBe(600);
      expect(rows.get("second")?.allocatedSeconds).toBe(631);
    }
  );

  it("keeps per-file QC2 elapsed even when Complete QC2 timestamps align", () => {
    const rows = allocationsByFile([
      attempt({
        file: "first",
        stage: "qc2",
        start: "2026-07-13T10:00:00.000Z",
        end: "2026-07-13T10:10:00.000Z",
        status: "final_qc_completed",
      }),
      attempt({
        file: "second",
        stage: "qc2",
        start: "2026-07-13T10:00:00.000Z",
        end: "2026-07-13T10:20:31.000Z",
        status: "final_qc_completed",
      }),
    ]);
    expect(rows.get("first")?.allocatedSeconds).toBe(600);
    expect(rows.get("second")?.allocatedSeconds).toBe(1231);
  });

  it("is deterministic across repeated execution and input order", () => {
    const inputs = [
      attempt({ file: "b", end: "2026-07-13T10:20:00.000Z" }),
      attempt({ file: "a", end: "2026-07-13T10:10:00.000Z" }),
    ];
    const first = calculateStageBatchAllocations(inputs);
    const second = calculateStageBatchAllocations([...inputs].reverse());
    expect(second).toEqual(first);
  });
});
