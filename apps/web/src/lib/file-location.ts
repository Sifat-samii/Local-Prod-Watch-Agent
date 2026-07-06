/** Pipeline stage priority when the same basename exists in multiple folders. */
export const FILE_LOCATION_PRIORITY = [
  "ready_to_deliver",
  "need_correction",
  "qc",
  "need_qc",
  "designer",
  "root",
  "inventory",
  "unknown",
] as const;

export type FileLocKind = (typeof FILE_LOCATION_PRIORITY)[number];

export function pickAuthoritativeFileLocation<T extends { kind: FileLocKind }>(
  locs: T[]
): T | null {
  if (locs.length === 0) return null;
  for (const kind of FILE_LOCATION_PRIORITY) {
    const match = locs.find((l) => l.kind === kind);
    if (match) return match;
  }
  return locs[0] ?? null;
}
