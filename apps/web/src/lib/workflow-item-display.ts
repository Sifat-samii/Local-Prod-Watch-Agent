export type WorkflowItemFileNameFields = {
  rawFileName: string;
  needQcFileName?: string | null;
  completedFileName?: string | null;
  finalQcFileName?: string | null;
  hasFinalQc?: boolean;
  status?: string;
};

/** Current on-disk file name for UI display (extension may differ from registration inventory). */
export function getWorkflowItemDisplayFileName(item: WorkflowItemFileNameFields): string {
  if (item.hasFinalQc && item.finalQcFileName) {
    return item.finalQcFileName;
  }
  if (item.status === "completed") {
    return item.completedFileName ?? item.needQcFileName ?? item.rawFileName;
  }
  if (item.status === "need_qc" || item.status === "qc_in_progress") {
    return item.needQcFileName ?? item.rawFileName;
  }
  return item.rawFileName;
}

export function getWorkflowItemDisplayPath(
  item: WorkflowItemFileNameFields & {
    inventoryRelativePath?: string | null;
    rawRelativePath?: string | null;
  }
): string {
  const displayName = getWorkflowItemDisplayFileName(item);
  const relativePath = item.inventoryRelativePath ?? item.rawRelativePath;
  if (!relativePath) return displayName;

  const parts = relativePath.split(/[/\\]/);
  parts[parts.length - 1] = displayName;
  return parts.join("/");
}
