import { describe, expect, it } from "vitest";
import { isImageFile, isTempFile, isTrackableImage, isLargeImageExtension, largeFileExtraStabilityMs } from "../filters";

describe("isImageFile", () => {
  it("accepts known image extensions case-insensitively", () => {
    for (const name of ["a.jpg", "b.JPEG", "c.PNG", "d.tif", "e.psd", "f.psb", "g.webp"]) {
      expect(isImageFile(name)).toBe(true);
    }
  });

  it("rejects non-image extensions", () => {
    for (const name of ["notes.txt", "a.pdf", "b.doc", "c", "d.zip"]) {
      expect(isImageFile(name)).toBe(false);
    }
  });
});

describe("isTempFile", () => {
  it("flags editor and OS temp artifacts", () => {
    for (const name of [
      "~$image.psd",
      "photo.jpg.tmp",
      "render.temp",
      "download.partial",
      "chrome.crdownload",
      "Thumbs.db",
      ".DS_Store",
      "desktop.ini",
    ]) {
      expect(isTempFile(name)).toBe(true);
    }
  });

  it("treats empty names as temp/invalid", () => {
    expect(isTempFile("")).toBe(true);
    expect(isTempFile("   ")).toBe(true);
  });

  it("does not flag normal image files", () => {
    expect(isTempFile("final_1234.jpg")).toBe(false);
    expect(isTempFile("edit.psd")).toBe(false);
  });
});

describe("isTrackableImage", () => {
  it("requires an image extension and no temp marker", () => {
    expect(isTrackableImage("photo.jpg")).toBe(true);
    expect(isTrackableImage("~$photo.psd")).toBe(false);
    expect(isTrackableImage("photo.jpg.tmp")).toBe(false);
    expect(isTrackableImage("notes.txt")).toBe(false);
  });
});

describe("large file stability helpers", () => {
  it("identifies PSD/PSB as large image extensions", () => {
    expect(isLargeImageExtension("edit.psd")).toBe(true);
    expect(isLargeImageExtension("edit.PSB")).toBe(true);
    expect(isLargeImageExtension("photo.jpg")).toBe(false);
  });

  it("returns extra stability ms only for large formats when configured higher", () => {
    expect(largeFileExtraStabilityMs("edit.psd", 350, 1500)).toBe(1150);
    expect(largeFileExtraStabilityMs("photo.jpg", 350, 1500)).toBe(0);
    expect(largeFileExtraStabilityMs("edit.psb", 1500, 1500)).toBe(0);
  });
});
