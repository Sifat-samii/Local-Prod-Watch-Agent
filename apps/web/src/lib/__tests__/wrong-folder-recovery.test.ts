import { describe, expect, it } from "vitest";
import {
  hasEffectiveWrongFolderStatus,
  isWrongFolderTrackingActive,
  shouldSkipWrongFolderMark,
} from "../wrong-folder-recovery";

describe("wrong-folder recovery eligibility", () => {
  it("does not track wrong-folder for any workflow status", () => {
    expect(isWrongFolderTrackingActive()).toBe(false);
  });

  it("hides stale wrong-folder flags", () => {
    expect(
      hasEffectiveWrongFolderStatus({
        status: "in_progress",
        hasWrongFolderStatus: true,
      })
    ).toBe(false);
    expect(
      hasEffectiveWrongFolderStatus({
        status: "qc_in_progress",
        hasWrongFolderStatus: true,
      })
    ).toBe(false);
    expect(
      hasEffectiveWrongFolderStatus({
        status: "completed",
        hasWrongFolderStatus: true,
        hasFinalQc: true,
      })
    ).toBe(false);
  });

  it("skips all new wrong-folder marks", () => {
    expect(
      shouldSkipWrongFolderMark(
        {
          status: "in_progress",
          hasWrongFolderStatus: false,
        },
        "ready_to_deliver"
      )
    ).toBe(true);
    expect(
      shouldSkipWrongFolderMark(
        {
          status: "qc_in_progress",
          hasWrongFolderStatus: false,
        },
        "ready_to_deliver"
      )
    ).toBe(true);
    expect(
      shouldSkipWrongFolderMark(
        {
          status: "need_correction",
          hasWrongFolderStatus: false,
        },
        "designer"
      )
    ).toBe(true);
  });
});
