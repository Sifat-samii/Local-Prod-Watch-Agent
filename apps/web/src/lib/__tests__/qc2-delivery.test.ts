import { describe, expect, it } from "vitest";
import {
  buildArrangePreflight,
  extractDeliveryFolderPrefixes,
  getDeliveryDir,
  getEffectiveDeliveryInventoryPath,
  matchQcDoneFileToItem,
  normalizeDeliveryPath,
  planDeliveryMoves,
  resolveDeliveryTargetRelativePath,
  type QcDoneScanEntry,
  type WorkflowItemArrangeInput,
} from "@/lib/qc2-delivery";

function arrangeItem(overrides: Partial<WorkflowItemArrangeInput> = {}): WorkflowItemArrangeInput {
  return {
    id: "item-1",
    baseName: "photo",
    inventoryRelativePath: "photo.jpg",
    rawRelativePath: "photo.jpg",
    status: "completed",
    hasFinalQc: false,
    hasWrongFolderStatus: false,
    completedFileName: "photo.psd",
    extension: "jpg",
    ...overrides,
  };
}

function qcDoneFile(relativePath: string): QcDoneScanEntry {
  const fileName = relativePath.split("/").pop() ?? relativePath;
  return {
    fileName,
    baseName: fileName.replace(/\.[^.]+$/, ""),
    relativePath,
    fullPath: `/orders/_QC_Done/${relativePath}`,
  };
}

describe("qc2-delivery path helpers", () => {
  it("normalizes windows and relative path noise", () => {
    expect(normalizeDeliveryPath("Batch A\\photo.jpg")).toBe("Batch A/photo.jpg");
    expect(normalizeDeliveryPath("./photo.jpg")).toBe("photo.jpg");
    expect(normalizeDeliveryPath("/Batch/photo.jpg/")).toBe("Batch/photo.jpg");
  });

  it("resolves the directory portion of a path", () => {
    expect(getDeliveryDir("photo.jpg")).toBe("");
    expect(getDeliveryDir("Batch A/photo.jpg")).toBe("Batch A");
    expect(getDeliveryDir("A/B/photo.jpg")).toBe("A/B");
  });

  it("uses inventory path but falls back to raw path", () => {
    expect(getEffectiveDeliveryInventoryPath({ inventoryRelativePath: "Batch A/photo.jpg", rawRelativePath: "x" })).toBe(
      "Batch A/photo.jpg"
    );
    expect(getEffectiveDeliveryInventoryPath({ inventoryRelativePath: "", rawRelativePath: "raw/photo.jpg" })).toBe(
      "raw/photo.jpg"
    );
    expect(getEffectiveDeliveryInventoryPath({ inventoryRelativePath: null, rawRelativePath: "raw/photo.jpg" })).toBe(
      "raw/photo.jpg"
    );
  });

  it("extracts unique sorted folder prefixes", () => {
    expect(
      extractDeliveryFolderPrefixes([
        "photo.jpg",
        "Batch A/photo.jpg",
        "Batch B/photo.jpg",
        "Batch A/other.jpg",
        "A/B/deep.jpg",
      ])
    ).toEqual(["A/B", "Batch A", "Batch B"]);
  });

  it("preserves the client subfolder and adopts the source extension", () => {
    expect(resolveDeliveryTargetRelativePath(arrangeItem({ inventoryRelativePath: "photo.jpg" }), "photo.psd")).toBe(
      "photo.psd"
    );
    expect(
      resolveDeliveryTargetRelativePath(arrangeItem({ inventoryRelativePath: "Batch A/photo.jpg" }), "photo.tif")
    ).toBe("Batch A/photo.tif");
    expect(
      resolveDeliveryTargetRelativePath(arrangeItem({ inventoryRelativePath: "A/B/photo.jpg" }), "photo.psd")
    ).toBe("A/B/photo.psd");
  });
});

describe("matchQcDoneFileToItem", () => {
  it("matches a unique basename regardless of folder", () => {
    const item = arrangeItem({ inventoryRelativePath: "Batch A/photo.jpg" });
    const match = matchQcDoneFileToItem(item, [qcDoneFile("photo.psd")]);
    expect(match?.fileName).toBe("photo.psd");
  });

  it("disambiguates duplicate basenames by client subfolder", () => {
    const files = [qcDoneFile("Batch A/photo.psd"), qcDoneFile("Batch B/photo.psd")];
    const itemA = arrangeItem({ id: "a", inventoryRelativePath: "Batch A/photo.jpg" });
    const itemB = arrangeItem({ id: "b", inventoryRelativePath: "Batch B/photo.jpg" });
    expect(matchQcDoneFileToItem(itemA, files)?.relativePath).toBe("Batch A/photo.psd");
    expect(matchQcDoneFileToItem(itemB, files)?.relativePath).toBe("Batch B/photo.psd");
  });

  it("returns null when duplicates cannot be disambiguated", () => {
    const files = [qcDoneFile("photo.psd"), qcDoneFile("photo.tif")];
    const item = arrangeItem({ inventoryRelativePath: "Batch A/photo.jpg" });
    expect(matchQcDoneFileToItem(item, files)).toBeNull();
  });

  it("returns null when no basename matches", () => {
    expect(matchQcDoneFileToItem(arrangeItem(), [qcDoneFile("other.psd")])).toBeNull();
  });
});

describe("planDeliveryMoves", () => {
  it("plans moves only for pending QC-completed items", () => {
    const items = [
      arrangeItem({ id: "a", baseName: "a", inventoryRelativePath: "Batch A/a.jpg", completedFileName: "a.psd" }),
      arrangeItem({ id: "b", baseName: "b", inventoryRelativePath: "b.jpg", hasFinalQc: true }),
      arrangeItem({ id: "c", baseName: "c", inventoryRelativePath: "c.jpg", status: "in_progress" }),
    ];
    const files = [qcDoneFile("Batch A/a.psd"), qcDoneFile("b.psd"), qcDoneFile("c.psd")];
    const moves = planDeliveryMoves(items, files);
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({
      itemId: "a",
      sourceRelativePath: "Batch A/a.psd",
      targetRelativePath: "Batch A/a.psd",
    });
  });
});

describe("buildArrangePreflight", () => {
  const base = {
    finalDonePath: "D:/Final Done/Client/Cat",
    finalDonePathExists: true,
    orderStatus: "qc_done",
    totalImageCount: 1,
  };

  it("passes when every file is QC completed and mapped", () => {
    const result = buildArrangePreflight({
      ...base,
      items: [arrangeItem({ inventoryRelativePath: "Batch A/photo.jpg" })],
      qcDoneFiles: [qcDoneFile("Batch A/photo.psd")],
    });
    expect(result.ok).toBe(true);
    expect(result.pendingItems).toBe(1);
    expect(result.blockers).toHaveLength(0);
  });

  it("blocks when there is no final done path", () => {
    const result = buildArrangePreflight({
      ...base,
      finalDonePath: null,
      finalDonePathExists: false,
      items: [arrangeItem()],
      qcDoneFiles: [qcDoneFile("photo.psd")],
    });
    expect(result.ok).toBe(false);
    expect(result.blockers.map((b) => b.code)).toContain("no_final_done_path");
  });

  it("blocks when the final done folder is missing on disk", () => {
    const result = buildArrangePreflight({
      ...base,
      finalDonePathExists: false,
      items: [arrangeItem()],
      qcDoneFiles: [qcDoneFile("photo.psd")],
    });
    expect(result.blockers.map((b) => b.code)).toContain("final_done_missing");
  });

  it("blocks when QC is not complete", () => {
    const result = buildArrangePreflight({
      ...base,
      totalImageCount: 2,
      items: [arrangeItem(), arrangeItem({ id: "x", baseName: "x", status: "in_progress" })],
      qcDoneFiles: [qcDoneFile("photo.psd")],
    });
    expect(result.blockers.map((b) => b.code)).toContain("qc_not_complete");
  });

  it("blocks when a source file is missing from _QC_Done", () => {
    const result = buildArrangePreflight({
      ...base,
      items: [arrangeItem()],
      qcDoneFiles: [],
    });
    expect(result.blockers.map((b) => b.code)).toContain("missing_source");
  });

  it("blocks ambiguous duplicate basenames in a flat _QC_Done", () => {
    const result = buildArrangePreflight({
      ...base,
      totalImageCount: 2,
      items: [
        arrangeItem({ id: "a", inventoryRelativePath: "Batch A/photo.jpg" }),
        arrangeItem({ id: "b", inventoryRelativePath: "Batch B/photo.jpg" }),
      ],
      qcDoneFiles: [qcDoneFile("photo.psd")],
    });
    expect(result.ok).toBe(false);
    expect(result.blockers.some((b) => b.code === "missing_source" || b.code === "ambiguous_source")).toBe(true);
  });

  it("ignores stale wrong-folder flags after QC Completed when arranging", () => {
    const result = buildArrangePreflight({
      ...base,
      items: [arrangeItem({ hasWrongFolderStatus: true })],
      qcDoneFiles: [qcDoneFile("photo.psd")],
    });
    expect(result.blockers.map((b) => b.code)).not.toContain("wrong_folder");
  });

  it("blocks when the order is already ready to upload", () => {
    const result = buildArrangePreflight({
      ...base,
      orderStatus: "ready_to_upload",
      items: [arrangeItem({ hasFinalQc: true })],
      qcDoneFiles: [],
    });
    expect(result.blockers.map((b) => b.code)).toContain("already_ready_to_upload");
  });

  it("reports nothing to arrange when all files are already Final QC", () => {
    const result = buildArrangePreflight({
      ...base,
      items: [arrangeItem({ hasFinalQc: true })],
      qcDoneFiles: [],
    });
    expect(result.ok).toBe(true);
    expect(result.pendingItems).toBe(0);
    expect(result.warnings.map((w) => w.code)).toContain("nothing_to_arrange");
  });
});
