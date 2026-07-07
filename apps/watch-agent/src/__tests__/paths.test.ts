import path from "path";
import { describe, expect, it } from "vitest";
import {
  isDesignerFilePath,
  isDesignerRootFolder,
  isOrderRootFile,
  isQcCheckFolderName,
  isNeedQcFolderName,
  isUnderOrderTree,
  shouldReportFolderEvent,
} from "../paths";

const ORDER = path.resolve("/orders/ClientA/Category1");

describe("isDesignerRootFolder", () => {
  it("accepts Name_ID designer folders", () => {
    expect(isDesignerRootFolder("Abul Kalam_1474")).toBe(true);
    expect(isDesignerRootFolder("Md. Saydul Islam_1060")).toBe(true);
  });

  it("accepts special-access designations", () => {
    expect(isDesignerRootFolder("Rakib_1074_Team Leader")).toBe(true);
    expect(isDesignerRootFolder("Riyad_1032_Shift Incharge")).toBe(true);
  });

  it("rejects system and non-matching folders", () => {
    expect(isDesignerRootFolder("_Need_QC")).toBe(false);
    expect(isDesignerRootFolder("_QC_Done")).toBe(false);
    expect(isDesignerRootFolder("random folder")).toBe(false);
  });
});

describe("isDesignerFilePath", () => {
  it("detects files inside a designer root folder", () => {
    const file = path.join(ORDER, "Abul Kalam_1474", "img_1.jpg");
    expect(isDesignerFilePath(file, ORDER)).toBe(true);
  });

  it("returns false for root-level files", () => {
    const file = path.join(ORDER, "img_1.jpg");
    expect(isDesignerFilePath(file, ORDER)).toBe(false);
  });

  it("returns false for files inside system folders", () => {
    const file = path.join(ORDER, "_Need_QC", "img_1.jpg");
    expect(isDesignerFilePath(file, ORDER)).toBe(false);
  });
});

describe("isUnderOrderTree / isOrderRootFile", () => {
  it("recognizes files under the order tree", () => {
    expect(isUnderOrderTree(ORDER, path.join(ORDER, "a", "b.jpg"))).toBe(true);
    expect(isUnderOrderTree(ORDER, path.resolve("/orders/Other/x.jpg"))).toBe(false);
  });

  it("recognizes root-level files", () => {
    expect(isOrderRootFile(ORDER, path.join(ORDER, "raw.jpg"))).toBe(true);
    expect(isOrderRootFile(ORDER, path.join(ORDER, "sub", "raw.jpg"))).toBe(false);
  });
});

describe("folder name matchers", () => {
  it("matches Need QC variants", () => {
    expect(isNeedQcFolderName("_Need_QC")).toBe(true);
    expect(isNeedQcFolderName("Need QC")).toBe(true);
    expect(isNeedQcFolderName("_QC_Done")).toBe(false);
  });

  it("matches QC check folders", () => {
    expect(isQcCheckFolderName("_CH_Saydul_1060_QC")).toBe(true);
    expect(isQcCheckFolderName("_CH_Saydul_1060")).toBe(true);
    expect(isQcCheckFolderName("_Need_QC")).toBe(false);
  });
});

describe("shouldReportFolderEvent", () => {
  it("reports root pipeline folders", () => {
    expect(shouldReportFolderEvent("_Need_QC")).toBe(true);
    expect(shouldReportFolderEvent("Abul Kalam_1474")).toBe(true);
  });

  it("reports nested QC check folders under Need QC", () => {
    expect(shouldReportFolderEvent("_Need_QC/_CH_Saydul_1060_QC")).toBe(true);
  });

  it("ignores other nested folders", () => {
    expect(shouldReportFolderEvent("Abul Kalam_1474/subfolder")).toBe(false);
    expect(shouldReportFolderEvent("_Need_QC/random/deeper")).toBe(false);
  });
});
