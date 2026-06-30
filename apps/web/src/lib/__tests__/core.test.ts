import { describe, expect, it } from "vitest";
import { classifyAgentEventRefreshTier } from "@/lib/event-router";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import {
  baseNameMatch,
  classifyRootFolder,
  isNeedQcFolder,
  isPipelineRootFolder,
  isValidAssignmentFormat,
  parseDesignerFolder,
  parseQcFolder,
  designerKeysMatch,
} from "@/lib/folder-utils";
import { pickAuthoritativeFileLocation } from "@/lib/file-location";
import { detectDesignerCopyRead, detectDesignerModify } from "../../../../watch-agent/src/copy-detect";
import { isOutsideOrderTree } from "@/lib/path-utils";
import { evaluateHourlyStatus, perFileArrow } from "@/lib/performance";

describe("folder-utils", () => {
  it("parses designer folder", () => {
    expect(parseDesignerFolder("Asif_2312")).toEqual({
      name: "Asif",
      id: "2312",
      folderName: "Asif_2312",
      canonicalKey: "asif_2312",
    });
  });

  it("parses QC folder at order root", () => {
    expect(parseQcFolder("Zubair_1522_QC")?.folderName).toBe("Zubair_1522_QC");
  });

  it("normalizes Need QC folder names", () => {
    expect(isNeedQcFolder("Need_QC")).toBe(true);
    expect(isNeedQcFolder("need qc")).toBe(true);
    expect(classifyRootFolder("NEED QC")).toBe("need_qc");
    expect(isPipelineRootFolder("Asif_2312")).toBe(true);
    expect(isPipelineRootFolder("RandomFolder")).toBe(false);
  });

  it("matches basenames ignoring extension", () => {
    expect(baseNameMatch("file_1123.jpg", "file_1123.png")).toBe(true);
  });

  it("validates assignment format", () => {
    expect(isValidAssignmentFormat("Asif_2312")).toBe(true);
    expect(isValidAssignmentFormat("asif_2312")).toBe(true);
    expect(isValidAssignmentFormat("ASIF_2312")).toBe(true);
    expect(isValidAssignmentFormat("Asif")).toBe(false);
  });

  it("matches designer name and ID case-insensitively", () => {
    expect(designerKeysMatch("Asif_2312", "asif_2312")).toBe(true);
    expect(designerKeysMatch("ASIF_2312", "Asif_2312")).toBe(true);
    expect(designerKeysMatch("Asif_2312", "Asif_9999")).toBe(false);
  });

  it("parses designer folder regardless of letter casing", () => {
    expect(parseDesignerFolder("asif_2312")?.canonicalKey).toBe("asif_2312");
    expect(parseDesignerFolder("ASIF_2312")?.name).toBe("ASIF");
  });
});

describe("file-location", () => {
  it("prefers designer over order root when basename exists in both", () => {
    const picked = pickAuthoritativeFileLocation([
      { kind: "root", path: "photo.jpg" },
      { kind: "designer", path: "Asif_2312/photo.psd" },
    ]);
    expect(picked?.kind).toBe("designer");
  });

  it("prefers need_qc over designer and root", () => {
    const picked = pickAuthoritativeFileLocation([
      { kind: "root", path: "a.jpg" },
      { kind: "designer", path: "Asif_2312/a.psd" },
      { kind: "need_qc", path: "Need_QC/a.png" },
    ]);
    expect(picked?.kind).toBe("need_qc");
  });

  it("uses order root when it is the only copy", () => {
    const picked = pickAuthoritativeFileLocation([{ kind: "root", path: "photo.jpg" }]);
    expect(picked?.kind).toBe("root");
  });
});

describe("performance", () => {
  it("marks slow when avg below 55", () => {
    expect(evaluateHourlyStatus(50, 60)).toBe("slow");
  });

  it("marks slow when in_progress below 55 even if avg above", () => {
    expect(evaluateHourlyStatus(56, 54)).toBe("slow");
  });

  it("marks pro_active when in_progress above 70", () => {
    expect(evaluateHourlyStatus(75, 72)).toBe("pro_active");
  });

  it("marks active when both above 55 and in_progress <= 70", () => {
    expect(evaluateHourlyStatus(60, 58)).toBe("active");
  });

  it("per-file arrow up when faster", () => {
    expect(perFileArrow(20, 15)).toBe("up");
    expect(perFileArrow(20, 25)).toBe("down");
  });
});

describe("copy-detect (watch agent)", () => {
  it("detects copy when atime advances without large mtime change", () => {
    const prev = { atimeMs: 1_000, mtimeMs: 5_000 };
    expect(detectDesignerCopyRead(prev, 2_000, 5_000)).toBe(true);
    expect(detectDesignerCopyRead(prev, 2_000, 6_000)).toBe(true);
    expect(detectDesignerCopyRead(prev, 2_000, 8_000)).toBe(false);
  });

  it("detects modify when mtime advances", () => {
    const prev = { atimeMs: 1_000, mtimeMs: 5_000 };
    expect(detectDesignerModify(prev, 1_500, 6_000)).toBe(true);
    expect(detectDesignerModify(prev, 2_000, 5_100)).toBe(false);
  });
});

describe("path-utils", () => {
  it("detects paths outside the order tree", () => {
    const orderPath = "E:\\Orders\\Batch1";
    expect(isOutsideOrderTree(orderPath, "D:\\Work\\photo.psd")).toBe(true);
    expect(isOutsideOrderTree(orderPath, `${orderPath}\\Asif_2312\\photo.psd`)).toBe(false);
  });
});

describe("event-router refresh tiers", () => {
  const orderPath = "E:\\Orders\\Batch1";

  function payload(partial: Partial<AgentEventPayload> & Pick<AgentEventPayload, "eventType">): AgentEventPayload {
    return {
      orderId: "o1",
      orderPath,
      filePath: `${orderPath}\\Asif_2312\\file.jpg`,
      fileName: "file.jpg",
      occurredAt: new Date().toISOString(),
      ...partial,
    };
  }

  it("instant for designer folder and claimed files", () => {
    expect(
      classifyAgentEventRefreshTier(
        payload({ eventType: "folder_created", folderName: "Asif_2312", filePath: `${orderPath}\\Asif_2312` }),
        orderPath
      )
    ).toBe("instant");
    expect(
      classifyAgentEventRefreshTier(
        payload({ eventType: "folder_deleted", folderName: "Asif_2312", filePath: `${orderPath}\\Asif_2312` }),
        orderPath
      )
    ).toBe("instant");
    expect(classifyAgentEventRefreshTier(payload({ eventType: "file_created" }), orderPath)).toBe("instant");
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_created",
          filePath: `${orderPath}\\photo.jpg`,
        }),
        orderPath
      )
    ).toBe("instant");
    expect(classifyAgentEventRefreshTier(payload({ eventType: "file_access_changed" }), orderPath)).toBe("instant");
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_removed_from_designer",
          fromPath: `${orderPath}\\Asif_2312\\photo.psd`,
        }),
        orderPath
      )
    ).toBe("instant");
  });

  it("deferred for Need QC paste", () => {
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_created",
          filePath: `${orderPath}\\Need_QC\\file.jpg`,
        }),
        orderPath
      )
    ).toBe("deferred");
  });

  it("all handled workflow events publish instant refresh tier from ingest perspective", () => {
    expect(classifyAgentEventRefreshTier(payload({ eventType: "file_created" }), orderPath)).toBe("instant");
  });
});
