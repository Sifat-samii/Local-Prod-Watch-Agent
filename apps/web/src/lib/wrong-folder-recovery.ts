import type { WorkflowStatus } from "@production-tracker/shared-types";
import type { FileLocKind } from "./file-location";

/** Pipeline folder kinds that can clear a wrong-folder flag. */
export type RecoveryFolderKind = Exclude<FileLocKind, "unknown">;

const RECOVERY_FOLDER_LABELS: Record<RecoveryFolderKind, string> = {
  root: "order root",
  inventory: "inventory folder",
  designer: "designer folder",
  need_qc: "_Need_QC",
  qc: "QC folder",
  need_correction: "_Need_Correction",
  ready_to_deliver: "_QC_Done",
};

const WRONG_FOLDER_CLEAR_FIELDS = {
  hasWrongFolderStatus: false,
  wrongFolderDetails: null,
  wrongFolderAt: null,
} as const;

export { WRONG_FOLDER_CLEAR_FIELDS };

export type WrongFolderTrackableItem = {
  status: string;
  hasFinalQc?: boolean;
  hasWrongFolderStatus?: boolean;
};

/** Wrong-folder tracking ends once a file reaches QC Completed or Final QC. */
export function isWrongFolderTrackingActive(item: WrongFolderTrackableItem): boolean {
  if (item.hasFinalQc === true) return false;
  if (item.status === "completed" || item.status === "final_qc" || item.status === "final_qc_completed") return false;
  return true;
}

export function hasEffectiveWrongFolderStatus(
  item: WrongFolderTrackableItem & { hasWrongFolderStatus: boolean }
): boolean {
  return item.hasWrongFolderStatus && isWrongFolderTrackingActive(item);
}

/**
 * Valid recovery destinations while a file keeps its last correct primary status.
 * - previous: folder the file was in before the mistaken move
 * - forward: correct next folder for normal progression
 */
export function getValidRecoveryFolders(status: string): {
  previous: RecoveryFolderKind[];
  forward: RecoveryFolderKind[];
} | null {
  switch (status as WorkflowStatus) {
    case "not_started":
    case "not_started_reverted":
      return { previous: ["root", "inventory"], forward: ["designer"] };
    case "in_progress":
      return { previous: ["designer"], forward: ["need_qc"] };
    case "need_qc":
      return { previous: ["need_qc"], forward: ["qc"] };
    case "qc_in_progress":
      return { previous: ["qc"], forward: ["ready_to_deliver"] };
    case "need_correction":
      return { previous: ["need_correction"], forward: ["designer"] };
    case "completed":
    case "final_qc":
    case "final_qc_completed":
      return { previous: ["ready_to_deliver"], forward: ["ready_to_deliver"] };
    default:
      return null;
  }
}

export function isWrongFolderRecoveryDestination(
  status: string,
  destinationKind: RecoveryFolderKind
): boolean {
  const recovery = getValidRecoveryFolders(status);
  if (!recovery) return false;
  return (
    recovery.previous.includes(destinationKind) || recovery.forward.includes(destinationKind)
  );
}

export function formatWrongFolderRecoveryHint(status: string): string {
  const recovery = getValidRecoveryFolders(status);
  if (!recovery) return "the next valid workflow folder";

  const previousLabels = recovery.previous.map((kind) => RECOVERY_FOLDER_LABELS[kind]);
  const forwardLabels = recovery.forward
    .filter((kind) => !recovery.previous.includes(kind))
    .map((kind) => RECOVERY_FOLDER_LABELS[kind]);

  if (forwardLabels.length === 0) {
    return `return to ${previousLabels.join(" or ")}`;
  }
  if (previousLabels.length === 0) {
    return `move forward to ${forwardLabels.join(" or ")}`;
  }
  return `return to ${previousLabels.join(" or ")} or move forward to ${forwardLabels.join(" or ")}`;
}

export function formatWrongFolderDetails(
  fileName: string,
  status: string,
  attemptedFolder: string
): string {
  const hint = formatWrongFolderRecoveryHint(status);
  return `"${fileName}" is ${status.replace(/_/g, " ")} and cannot enter ${attemptedFolder}. Move to ${hint}.`;
}

export function shouldSkipWrongFolderMark(
  item: WrongFolderTrackableItem & { hasWrongFolderStatus: boolean },
  destinationKind: RecoveryFolderKind
): boolean {
  if (!isWrongFolderTrackingActive(item)) return true;
  return (
    item.hasWrongFolderStatus &&
    isWrongFolderRecoveryDestination(item.status, destinationKind)
  );
}
