import { describe, expect, it } from "vitest";
import {
  buildInProgressPatch,
  buildNeedCorrectionPickupPatch,
  buildNeedQcSubmitPatch,
  canSubmitItemToNeedQc,
  computeEditDurationSeconds,
  computeQcDurationSeconds,
} from "../workflow-transitions";

describe("workflow-transitions patch builders", () => {
  const occurredAt = new Date("2026-07-06T10:00:00.000Z");

  it("buildInProgressPatch clears wrong-folder and claim fields", () => {
    const patch = buildInProgressPatch({
      fileName: "photo.tif",
      designerLabel: "CH_Alice_1",
      occurredAt,
    });
    expect(patch.status).toBe("in_progress");
    expect(patch.designerName).toBe("CH_Alice_1");
    expect(patch.claimedAt).toBeNull();
    expect(patch.isReverted).toBe(false);
    expect(patch.hasWrongFolderStatus).toBe(false);
    expect(patch.rawFileName).toBe("photo.tif");
  });

  it("buildNeedCorrectionPickupPatch sets in_progress with fresh timer", () => {
    const patch = buildNeedCorrectionPickupPatch({
      fileName: "photo.psd",
      designerLabel: "CH_Alice_1",
      occurredAt,
    });
    expect(patch.status).toBe("in_progress");
    expect(patch.inProgressAt).toBe(occurredAt);
    expect(patch.needQcAt).toBeNull();
    expect(patch.qcName).toBeNull();
    expect(patch.correctionInProgressAt).toBeNull();
    expect(patch.hasWrongFolderStatus).toBe(false);
  });

  it("buildNeedQcSubmitPatch sets need_qc fields", () => {
    const patch = buildNeedQcSubmitPatch({
      fileName: "photo.tif",
      occurredAt,
      editDurationSeconds: 120,
      durationInferred: false,
    });
    expect(patch.status).toBe("need_qc");
    expect(patch.needQcFileName).toBe("photo.tif");
    expect(patch.editDurationSeconds).toBe(120);
  });

  it("canSubmitItemToNeedQc allows only in_progress", () => {
    expect(
      canSubmitItemToNeedQc({
        id: "1",
        orderId: "o",
        baseName: "photo",
        status: "in_progress",
        designerName: "Alice_1",
      })
    ).toBe(true);
    expect(
      canSubmitItemToNeedQc({
        id: "1",
        orderId: "o",
        baseName: "photo",
        status: "need_correction",
        designerName: "Alice_1",
      })
    ).toBe(false);
  });

  it("computeEditDurationSeconds uses inProgressAt when present", () => {
    const started = new Date("2026-07-06T09:50:00.000Z");
    const result = computeEditDurationSeconds(started, null, occurredAt);
    expect(result.editDurationSeconds).toBe(600);
    expect(result.durationInferred).toBe(false);
  });

  it("computeEditDurationSeconds infers when no start time", () => {
    const result = computeEditDurationSeconds(null, null, occurredAt);
    expect(result.editDurationSeconds).toBeNull();
    expect(result.durationInferred).toBe(true);
  });

  it("computeEditDurationSeconds subtracts pause overlap", () => {
    const started = new Date("2026-07-06T09:00:00.000Z");
    const end = new Date("2026-07-06T10:00:00.000Z");
    const pauses = [
      {
        pausedAt: new Date("2026-07-06T09:10:00.000Z"),
        resumedAt: new Date("2026-07-06T09:20:00.000Z"),
      },
    ];
    const result = computeEditDurationSeconds(started, null, end, pauses);
    expect(result.editDurationSeconds).toBe(3000);
    expect(result.durationInferred).toBe(false);
  });

  it("computeQcDurationSeconds subtracts pause overlap", () => {
    const qcStart = new Date("2026-07-06T09:00:00.000Z");
    const completed = new Date("2026-07-06T09:30:00.000Z");
    const pauses = [
      {
        pausedAt: new Date("2026-07-06T09:05:00.000Z"),
        resumedAt: new Date("2026-07-06T09:15:00.000Z"),
      },
    ];
    expect(computeQcDurationSeconds(qcStart, completed, pauses)).toBe(1200);
  });
});
