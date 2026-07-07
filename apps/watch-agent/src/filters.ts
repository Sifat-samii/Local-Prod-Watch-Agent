import path from "path";
import { IMAGE_EXTENSIONS } from "@production-tracker/shared-types";

/** Explicit temp-file name patterns produced by editors, browsers, and the OS. */
const TEMP_FILE_PATTERNS: RegExp[] = [
  /^~\$/i, // Office/Photoshop lock stubs
  /\.tmp$/i,
  /\.temp$/i,
  /\.partial$/i,
  /\.crdownload$/i,
  /\.part$/i,
  /^thumbs\.db$/i,
  /^\.ds_store$/i,
  /^desktop\.ini$/i,
];

export function isImageFile(fileName: string): boolean {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

/** True when the file name is an editor/OS temp artifact that must never be tracked. */
export function isTempFile(fileName: string): boolean {
  const name = fileName.trim();
  if (!name) return true;
  return TEMP_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

/** A file is trackable only when it is an image and not a temp artifact. */
export function isTrackableImage(fileName: string): boolean {
  return isImageFile(fileName) && !isTempFile(fileName);
}

const LARGE_IMAGE_EXTENSIONS = new Set(["psd", "psb"]);

export function isLargeImageExtension(fileName: string): boolean {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return LARGE_IMAGE_EXTENSIONS.has(ext);
}

/**
 * Extra wait beyond chokidar's global `awaitWriteFinish` for heavy formats.
 * Returns 0 when no additional wait is needed.
 */
export function largeFileExtraStabilityMs(
  fileName: string,
  writeFinishStabilityMs: number,
  largeFileStabilityMs: number
): number {
  if (!isLargeImageExtension(fileName)) return 0;
  return Math.max(0, largeFileStabilityMs - writeFinishStabilityMs);
}
