export interface FileStatSnapshot {
  atimeMs: number;
  mtimeMs: number;
}

/** Copy-out: source file read — atime advances. Allow small mtime drift on network shares. */
export function detectDesignerCopyRead(
  prev: FileStatSnapshot,
  atimeMs: number,
  mtimeMs: number
): boolean {
  const atimeUp = atimeMs > prev.atimeMs;
  if (!atimeUp) return false;
  // In-place save changes mtime clearly; batch copy may nudge mtime slightly on some shares.
  const mtimeUp = mtimeMs > prev.mtimeMs + 2_000;
  return !mtimeUp;
}

export function detectDesignerModify(
  prev: FileStatSnapshot,
  atimeMs: number,
  mtimeMs: number
): boolean {
  return mtimeMs > prev.mtimeMs + 500;
}
