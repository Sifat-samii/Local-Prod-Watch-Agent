import { describe, expect, it } from "vitest";
import {
  buildRenameTarget,
  getFileExtension,
  validateDeliveryFileName,
} from "@/lib/qc2-rename";

describe("getFileExtension", () => {
  it("returns the extension including the dot", () => {
    expect(getFileExtension("photo.jpg")).toBe(".jpg");
    expect(getFileExtension("archive.tar.gz")).toBe(".gz");
  });

  it("returns empty when there is no extension", () => {
    expect(getFileExtension("photo")).toBe("");
  });

  it("does not treat a leading dot as an extension", () => {
    expect(getFileExtension(".gitignore")).toBe("");
  });
});

describe("validateDeliveryFileName", () => {
  it("accepts a normal file name", () => {
    expect(validateDeliveryFileName("Final_Photo_01.psd")).toEqual({
      ok: true,
      value: "Final_Photo_01.psd",
    });
  });

  it("trims surrounding whitespace", () => {
    expect(validateDeliveryFileName("  photo.jpg  ")).toEqual({ ok: true, value: "photo.jpg" });
  });

  it("rejects empty names", () => {
    expect(validateDeliveryFileName("   ").ok).toBe(false);
  });

  it("rejects path separators", () => {
    expect(validateDeliveryFileName("sub/photo.jpg").ok).toBe(false);
    expect(validateDeliveryFileName("sub\\photo.jpg").ok).toBe(false);
  });

  it("rejects illegal characters", () => {
    for (const bad of ['a<b.jpg', 'a>b.jpg', 'a:b.jpg', 'a"b.jpg', "a|b.jpg", "a?b.jpg", "a*b.jpg"]) {
      expect(validateDeliveryFileName(bad).ok).toBe(false);
    }
  });

  it("rejects names ending in a dot or space", () => {
    expect(validateDeliveryFileName("photo.").ok).toBe(false);
    expect(validateDeliveryFileName("photo ").ok).toBe(true); // trimmed -> "photo"
    expect(validateDeliveryFileName("photo. ").ok).toBe(false);
  });

  it("rejects reserved device names", () => {
    expect(validateDeliveryFileName("CON").ok).toBe(false);
    expect(validateDeliveryFileName("con.jpg").ok).toBe(false);
    expect(validateDeliveryFileName("LPT1.psd").ok).toBe(false);
  });
});

describe("buildRenameTarget", () => {
  it("keeps the file in its current subfolder", () => {
    expect(buildRenameTarget("Batch A/photo.psd", "final.psd")).toEqual({
      ok: true,
      fileName: "final.psd",
      relativePath: "Batch A/final.psd",
    });
  });

  it("handles root-level files", () => {
    expect(buildRenameTarget("photo.psd", "final.psd")).toEqual({
      ok: true,
      fileName: "final.psd",
      relativePath: "final.psd",
    });
  });

  it("preserves the original extension when the new name omits one", () => {
    expect(buildRenameTarget("Batch A/photo.psd", "final")).toEqual({
      ok: true,
      fileName: "final.psd",
      relativePath: "Batch A/final.psd",
    });
  });

  it("allows changing the extension explicitly", () => {
    expect(buildRenameTarget("Batch A/photo.psd", "final.tif")).toEqual({
      ok: true,
      fileName: "final.tif",
      relativePath: "Batch A/final.tif",
    });
  });

  it("normalizes backslash separators in the current path", () => {
    expect(buildRenameTarget("Batch A\\photo.psd", "final.psd")).toEqual({
      ok: true,
      fileName: "final.psd",
      relativePath: "Batch A/final.psd",
    });
  });

  it("rejects an invalid new name", () => {
    const result = buildRenameTarget("Batch A/photo.psd", "bad/name.psd");
    expect(result.ok).toBe(false);
    expect(result.relativePath).toBeUndefined();
  });
});
