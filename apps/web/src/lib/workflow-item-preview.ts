import path from "path";
import { getExtension, isImageFile } from "./folder-utils";

const PREVIEW_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
};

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
  return PREVIEW_MIME[getExtension(fileName)] ?? "application/octet-stream";
}

export function isBrowserPreviewableImage(fileName: string): boolean {
  const ext = getExtension(fileName);
  return ext === "jpg" || ext === "jpeg" || ext === "png" || ext === "gif" || ext === "webp" || ext === "bmp";
}
