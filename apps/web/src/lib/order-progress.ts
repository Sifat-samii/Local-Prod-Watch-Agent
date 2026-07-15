/** Workflow item reached QC Completed (_QC_Done). */
export type WorkflowItemProgressInput = {
  status: string;
  hasFinalQc?: boolean;
  /** Reference files are not production inventory. */
  isReference?: boolean;
};

export function isProductionWorkflowItem(item: WorkflowItemProgressInput): boolean {
  return item.isReference !== true;
}

export function productionWorkflowItems<T extends WorkflowItemProgressInput>(items: T[]): T[] {
  return items.filter(isProductionWorkflowItem);
}

/** Production denominator: prefer Order.totalImageCount when set (excludes references). */
export function productionImageCount(
  items: WorkflowItemProgressInput[],
  totalImageCount: number
): number {
  const production = productionWorkflowItems(items);
  if (totalImageCount > 0) return totalImageCount;
  return production.length;
}

export function isQcCompletedItem(item: WorkflowItemProgressInput): boolean {
  if (!isProductionWorkflowItem(item)) return false;
  return (
    item.status === "completed" ||
    item.status === "final_qc" ||
    item.status === "final_qc_completed" ||
    item.hasFinalQc === true
  );
}

export function isFinalQcItem(item: WorkflowItemProgressInput): boolean {
  if (!isProductionWorkflowItem(item)) return false;
  return item.hasFinalQc === true || item.status === "final_qc" || item.status === "final_qc_completed";
}

export function isFinalQcCompletedItem(item: WorkflowItemProgressInput): boolean {
  if (!isProductionWorkflowItem(item)) return false;
  return item.status === "final_qc_completed";
}

export function computeCategoryQcProgress(
  items: WorkflowItemProgressInput[],
  totalImageCount: number
): number {
  const total = productionImageCount(items, totalImageCount);
  if (total === 0) return 0;
  const qcCompleted = items.filter(isQcCompletedItem).length;
  return Math.round((qcCompleted / total) * 100);
}

export function isCategoryQcComplete(items: WorkflowItemProgressInput[], totalImageCount: number): boolean {
  const total = productionImageCount(items, totalImageCount);
  if (total === 0) return false;
  return items.filter(isQcCompletedItem).length >= total;
}

export function isCategoryFinalQcComplete(items: WorkflowItemProgressInput[], totalImageCount: number): boolean {
  const total = productionImageCount(items, totalImageCount);
  if (total === 0) return false;
  return items.filter(isFinalQcItem).length >= total;
}

export function isCategoryFinalQcCompleted(items: WorkflowItemProgressInput[], totalImageCount: number): boolean {
  const total = productionImageCount(items, totalImageCount);
  if (total === 0) return false;
  return items.filter(isFinalQcCompletedItem).length >= total;
}

export function categoryHasAnyFinalQc(items: WorkflowItemProgressInput[]): boolean {
  return productionWorkflowItems(items).some(isFinalQcItem);
}

export type CategoryDisplayStatus = {
  primary: string;
  badges: string[];
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
  finalQcCompleted: boolean;
  hasFinalQc: boolean;
  productionClosed?: boolean;
};

export function computeCategoryDisplayStatus(
  items: WorkflowItemProgressInput[],
  totalImageCount: number,
  orderStatus: string
): CategoryDisplayStatus {
  const qcProgress = computeCategoryQcProgress(items, totalImageCount);
  const qcComplete = isCategoryQcComplete(items, totalImageCount);
  const finalQcComplete = isCategoryFinalQcComplete(items, totalImageCount);
  const finalQcCompleted =
    finalQcComplete &&
    (orderStatus === "final_qc_completed" || isCategoryFinalQcCompleted(items, totalImageCount));
  const hasFinalQc = categoryHasAnyFinalQc(items);
  const productionClosed = isCategoryProductionClosed(items, totalImageCount, orderStatus);

  let primary = orderStatus;
  const badges: string[] = [];

  if (finalQcCompleted) {
    primary = "final_qc_completed";
    badges.push("QC Completed + Final QC Completed");
  } else if (qcComplete) {
    primary = "qc_done";
    badges.push("QC Completed");
    if (hasFinalQc) {
      badges.push("Final QC");
    }
  } else if (orderStatus === "not_started" || orderStatus === "in_progress") {
    primary = orderStatus;
  }

  return { primary, badges, qcProgress, qcComplete, finalQcComplete, finalQcCompleted, hasFinalQc, productionClosed };
}

export function isCategoryProductionClosed(
  items: WorkflowItemProgressInput[],
  totalImageCount: number,
  orderStatus?: string
): boolean {
  return (
    orderStatus === "qc_done" ||
    orderStatus === "completed" ||
    orderStatus === "ready_to_upload" ||
    isCategoryQcComplete(items, totalImageCount)
  );
}

export function isMainOrderClosed(status: string): boolean {
  return status === "ready_to_upload";
}

export function computeMainOrderQcProgress(
  categories: { qcProgress: number; totalImageCount: number }[]
): number {
  if (categories.length === 0) return 0;
  const totalImages = categories.reduce((sum, c) => sum + c.totalImageCount, 0);
  if (totalImages === 0) {
    return Math.round(categories.reduce((sum, c) => sum + c.qcProgress, 0) / categories.length);
  }
  const weighted = categories.reduce((sum, c) => sum + c.qcProgress * c.totalImageCount, 0);
  return Math.round(weighted / totalImages);
}

export type MainOrderDisplayStatus = {
  primary: string;
  badges: string[];
  qcProgress: number;
  allQcComplete: boolean;
  allFinalQcComplete: boolean;
  allFinalQcCompleted: boolean;
  hasAnyFinalQc: boolean;
  readyToUpload: boolean;
};

export function computeMainOrderDisplayStatus(
  mainStatus: string,
  categories: (CategoryDisplayStatus & { totalImageCount?: number })[]
): MainOrderDisplayStatus {
  const qcProgress = computeMainOrderQcProgress(
    categories.map((c) => ({
      qcProgress: c.qcProgress,
      totalImageCount: c.totalImageCount ?? 0,
    }))
  );
  const allQcComplete = categories.length > 0 && categories.every((c) => c.qcComplete);
  const allFinalQcComplete = categories.length > 0 && categories.every((c) => c.finalQcComplete);
  const allFinalQcCompleted = categories.length > 0 && categories.every((c) => c.finalQcCompleted);
  const hasAnyFinalQc = categories.some((c) => c.hasFinalQc);
  const readyToUpload = mainStatus === "ready_to_upload";

  const badges: string[] = [];
  let primary = mainStatus;

  if (readyToUpload) {
    primary = "ready_to_upload";
    badges.push("Closed", "Ready To Upload");
  } else if (allFinalQcCompleted) {
    primary = "final_qc_completed";
    badges.push("QC Completed + Final QC Completed");
  } else if (allFinalQcComplete) {
    primary = "final_qc";
    badges.push("Final QC");
    if (!allQcComplete) badges.unshift("In Progress");
  } else if (hasAnyFinalQc) {
    primary = "in_progress";
    badges.push("In Progress", "Final QC");
  } else if (allQcComplete) {
    primary = "qc_done";
    badges.push("QC Completed");
  } else if (categories.some((c) => c.primary === "in_progress" || c.qcProgress > 0)) {
    primary = "in_progress";
    badges.push("In Progress");
  } else {
    primary = "not_started";
    badges.push("Not Started");
  }

  return {
    primary,
    badges,
    qcProgress,
    allQcComplete,
    allFinalQcComplete,
    allFinalQcCompleted,
    hasAnyFinalQc,
    readyToUpload,
  };
}

export function formatWorkflowStatusLabel(status: string, hasFinalQc?: boolean): string {
  if (status === "completed") {
    return hasFinalQc ? "QC Completed + Final QC" : "QC Completed";
  }
  if (status === "final_qc") {
    return "QC Completed + Final QC";
  }
  if (status === "final_qc_completed") {
    return "QC Completed + Final QC Completed";
  }
  return status.replace(/_/g, " ");
}

export function formatCategoryStatusLabel(display: CategoryDisplayStatus): string {
  if (display.finalQcCompleted) {
    return "QC Completed + Final QC Completed";
  }
  if (display.qcComplete && display.hasFinalQc) {
    return display.finalQcComplete ? "QC Completed + Final QC" : "QC Completed + Final QC";
  }
  if (display.qcComplete) return "QC Completed";
  return display.primary.replace(/_/g, " ");
}
