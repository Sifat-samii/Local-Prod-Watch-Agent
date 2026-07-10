import { describe, expect, it } from "vitest";
import {
  getWorkflowItemDisplayFileName,
  getWorkflowItemDisplayPath,
} from "../workflow-item-display";

describe("getWorkflowItemDisplayFileName", () => {
  it("prefers needQcFileName when item is in need_qc", () => {
    expect(
      getWorkflowItemDisplayFileName({
        rawFileName: "photo.jpg",
        needQcFileName: "photo.png",
        status: "need_qc",
      })
    ).toBe("photo.png");
  });

  it("prefers completedFileName when item is completed", () => {
    expect(
      getWorkflowItemDisplayFileName({
        rawFileName: "photo.jpg",
        needQcFileName: "photo.png",
        completedFileName: "photo.tif",
        status: "completed",
      })
    ).toBe("photo.tif");
  });

  it("prefers finalQcFileName when final QC is set", () => {
    expect(
      getWorkflowItemDisplayFileName({
        rawFileName: "photo.jpg",
        completedFileName: "photo.tif",
        finalQcFileName: "photo_delivered.tif",
        hasFinalQc: true,
        status: "completed",
      })
    ).toBe("photo_delivered.tif");
  });

  it("falls back to rawFileName for in_progress", () => {
    expect(
      getWorkflowItemDisplayFileName({
        rawFileName: "photo.jpg",
        needQcFileName: "photo.png",
        status: "in_progress",
      })
    ).toBe("photo.jpg");
  });
});

describe("getWorkflowItemDisplayPath", () => {
  it("replaces inventory basename with the display file name", () => {
    expect(
      getWorkflowItemDisplayPath({
        rawFileName: "Model (19).jpg",
        needQcFileName: "Model (19).png",
        status: "need_qc",
        inventoryRelativePath: "drop1_batch/Model (19).jpg",
      })
    ).toBe("drop1_batch/Model (19).png");
  });
});
