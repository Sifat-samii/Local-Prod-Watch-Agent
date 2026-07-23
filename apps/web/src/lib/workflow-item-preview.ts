import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { getExtension, isImageFile } from "./folder-utils";

const NATIVE_BROWSER_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
};

const CONVERT_EXTENSIONS = new Set(["tif", "tiff", "psd", "psb"]);

function normalizeComparablePath(value: string): string {
  return path.resolve(value).replace(/\\/g, "/").toLowerCase();
}

/** True when the resolved file path is under the order root or final-done root. */
export function isPathAllowedForWorkflowPreview(
  fullPath: string,
  orderFolderPath: string,
  finalDonePath: string | null
): boolean {
  const resolved = normalizeComparablePath(fullPath);
  const roots = [orderFolderPath, finalDonePath].filter(Boolean) as string[];

  return roots.some((root) => {
    const normalizedRoot = normalizeComparablePath(root);
    return resolved === normalizedRoot || resolved.startsWith(`${normalizedRoot}/`);
  });
}

export function imagePreviewContentType(fileName: string): string | null {
  if (!isImageFile(fileName)) return null;
  const ext = getExtension(fileName);
  if (NATIVE_BROWSER_MIME[ext]) return NATIVE_BROWSER_MIME[ext];
  // Converted / opaque types — client still treats as previewable via server convert.
  if (CONVERT_EXTENSIONS.has(ext)) return "image/jpeg";
  return "application/octet-stream";
}

/** All tracked image extensions can be previewed (native or server-converted). */
export function isBrowserPreviewableImage(fileName: string): boolean {
  return isImageFile(fileName);
}

export type PreviewRenderResult = {
  buffer: Buffer;
  contentType: string;
};

/**
 * Build a browser-displayable preview buffer.
 * Native browser formats are served as-is; TIFF/PSD/PSB convert to JPEG.
 */
export async function renderWorkflowItemPreview(
  fullPath: string,
  fileName: string
): Promise<PreviewRenderResult> {
  if (!isImageFile(fileName)) {
    throw new Error("Not an image file");
  }

  const ext = getExtension(fileName);
  const nativeMime = NATIVE_BROWSER_MIME[ext];
  if (nativeMime) {
    const buffer = await fs.readFile(fullPath);
    return { buffer, contentType: nativeMime };
  }

  try {
    const buffer = await sharp(fullPath, {
      failOn: "none",
      unlimited: true,
      density: 72,
    })
      .rotate()
      .resize({
        width: 1600,
        height: 1600,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return { buffer, contentType: "image/jpeg" };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Preview conversion failed (${ext}): ${detail}`);
  }
}
