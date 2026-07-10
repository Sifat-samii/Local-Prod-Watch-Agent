/** Utilities for attention scoring, status age, and alert aggregation on the Live Workflow page. */

import { hasEffectiveWrongFolderStatus } from "./wrong-folder-recovery";

// ---------------------------------------------------------------------------
// Status age
// ---------------------------------------------------------------------------

export type TimestampedWorkflowItem = {
  status: string;
  inProgressAt?: string | null;
  needQcAt?: string | null;
  qcInProgressAt?: string | null;
  completedAt?: string | null;
  finalQcCompletedAt?: string | null;
  wrongFolderAt?: string | null;
  claimedAt?: string | null;
};

export function getStatusTimestamp(item: TimestampedWorkflowItem): string | null {
  switch (item.status) {
    case "in_progress":
    case "need_correction":
      return item.inProgressAt ?? item.claimedAt ?? null;
    case "need_qc":
      return item.needQcAt ?? null;
    case "qc_in_progress":
      return item.qcInProgressAt ?? null;
    case "completed":
    case "final_qc":
      return item.completedAt ?? null;
    case "final_qc_completed":
      return item.finalQcCompletedAt ?? item.completedAt ?? null;
    case "wrong_folder":
      return item.wrongFolderAt ?? null;
    default:
      return null;
  }
}

export function statusAgeMs(item: TimestampedWorkflowItem): number | null {
  const ts = getStatusTimestamp(item);
  if (!ts) return null;
  return Date.now() - new Date(ts).getTime();
}

export function formatStatusAge(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
}

/** "stale" ≥4h · "warning" ≥2h · "normal" otherwise */
export function ageCategory(ms: number): "stale" | "warning" | "normal" {
  const h = ms / 3_600_000;
  if (h >= 4) return "stale";
  if (h >= 2) return "warning";
  return "normal";
}

// ---------------------------------------------------------------------------
// Alert counting
// ---------------------------------------------------------------------------

export type CategoryAlertInput = {
  workflowItems: Array<{
    hasWrongFolderStatus: boolean;
    status: string;
    hasFinalQc?: boolean;
    isReverted?: boolean;
    fileFlags?: { flagType: string }[];
  }>;
  fileRevertLogs: { reclaimedAt: string | null }[];
};

export type AlertCounts = {
  wrongFolder: number;
  needCorrection: number;
  qcRevert: number;
  unreclaimedRevert: number;
  newlyAdded: number;
  total: number;
};

export function computeAlerts(category: CategoryAlertInput): AlertCounts {
  let wrongFolder = 0;
  let needCorrection = 0;
  let qcRevert = 0;
  let newlyAdded = 0;

  for (const item of category.workflowItems) {
    if (hasEffectiveWrongFolderStatus(item)) wrongFolder++;
    const hasCorrectionFlag = item.fileFlags?.some((f) => f.flagType === "correction");
    if (item.status === "need_correction" || hasCorrectionFlag) needCorrection++;
    for (const flag of item.fileFlags ?? []) {
      if (flag.flagType === "qc_revert") qcRevert++;
      if (flag.flagType === "newly_added") newlyAdded++;
    }
  }

  const unreclaimedRevert = category.fileRevertLogs.filter((l) => !l.reclaimedAt).length;
  const total = wrongFolder + needCorrection + qcRevert + unreclaimedRevert + newlyAdded;

  return { wrongFolder, needCorrection, qcRevert, unreclaimedRevert, newlyAdded, total };
}

export function computeAttentionScore(alerts: AlertCounts): number {
  return (
    alerts.wrongFolder * 5 +
    alerts.needCorrection * 4 +
    alerts.qcRevert * 3 +
    alerts.unreclaimedRevert * 3 +
    alerts.newlyAdded * 1
  );
}

// ---------------------------------------------------------------------------
// Global aggregation (across all main orders)
// ---------------------------------------------------------------------------

export function computeGlobalAlerts(
  mainOrders: Array<{ categories: CategoryAlertInput[] }>
): AlertCounts {
  const totals: AlertCounts = {
    wrongFolder: 0,
    needCorrection: 0,
    qcRevert: 0,
    unreclaimedRevert: 0,
    newlyAdded: 0,
    total: 0,
  };
  for (const mo of mainOrders) {
    for (const cat of mo.categories) {
      const a = computeAlerts(cat);
      totals.wrongFolder += a.wrongFolder;
      totals.needCorrection += a.needCorrection;
      totals.qcRevert += a.qcRevert;
      totals.unreclaimedRevert += a.unreclaimedRevert;
      totals.newlyAdded += a.newlyAdded;
      totals.total += a.total;
    }
  }
  return totals;
}

export function computeMainOrderScore(mainOrder: {
  categories: CategoryAlertInput[];
}): number {
  return mainOrder.categories.reduce(
    (sum, cat) => sum + computeAttentionScore(computeAlerts(cat)),
    0
  );
}
