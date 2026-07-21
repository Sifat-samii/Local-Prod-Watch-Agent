import { describe, expect, it } from "vitest";
import {
  canShowOrderTimeTrackingPauseControl,
  effectiveElapsedMs,
  isOrderTimeTrackingPauseEligible,
} from "../order-time-pause";
import { statusAgeMs } from "../live-workflow-priority";

describe("isOrderTimeTrackingPauseEligible", () => {
  it("allows only in_progress", () => {
    expect(isOrderTimeTrackingPauseEligible("in_progress")).toBe(true);
    expect(isOrderTimeTrackingPauseEligible("not_started")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("qc_done")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("final_qc")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("final_qc_completed")).toBe(false);
    expect(isOrderTimeTrackingPauseEligible("ready_to_upload")).toBe(false);
  });
});

describe("canShowOrderTimeTrackingPauseControl", () => {
  it("shows when eligible or when an open pause exists", () => {
    expect(canShowOrderTimeTrackingPauseControl("in_progress", null)).toBe(true);
    expect(canShowOrderTimeTrackingPauseControl("qc_done", null)).toBe(false);
    expect(
      canShowOrderTimeTrackingPauseControl("qc_done", new Date("2026-07-21T10:00:00.000Z"))
    ).toBe(true);
  });
});

describe("effectiveElapsedMs", () => {
  const start = new Date("2026-07-21T10:00:00.000Z");
  const end = new Date("2026-07-21T11:00:00.000Z");

  it("returns full window with no pauses", () => {
    expect(effectiveElapsedMs(start, end, [])).toBe(3_600_000);
  });

  it("subtracts closed pause overlap", () => {
    const pauses = [
      {
        pausedAt: new Date("2026-07-21T10:20:00.000Z"),
        resumedAt: new Date("2026-07-21T10:30:00.000Z"),
      },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(3_000_000);
  });

  it("treats open pause as lasting until end", () => {
    const pauses = [
      { pausedAt: new Date("2026-07-21T10:45:00.000Z"), resumedAt: null },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(2_700_000);
  });

  it("ignores pauses fully outside the window", () => {
    const pauses = [
      {
        pausedAt: new Date("2026-07-21T08:00:00.000Z"),
        resumedAt: new Date("2026-07-21T09:00:00.000Z"),
      },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(3_600_000);
  });

  it("clamps to zero when pause covers whole window", () => {
    const pauses = [
      {
        pausedAt: new Date("2026-07-21T09:00:00.000Z"),
        resumedAt: new Date("2026-07-21T12:00:00.000Z"),
      },
    ];
    expect(effectiveElapsedMs(start, end, pauses)).toBe(0);
  });
});

describe("statusAgeMs with pauses", () => {
  it("subtracts open pause from in_progress age", () => {
    const now = new Date("2026-07-21T11:00:00.000Z");
    const ms = statusAgeMs(
      {
        status: "in_progress",
        inProgressAt: "2026-07-21T10:00:00.000Z",
      },
      [{ pausedAt: new Date("2026-07-21T10:30:00.000Z"), resumedAt: null }],
      now
    );
    expect(ms).toBe(1_800_000);
  });
});
