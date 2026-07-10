export const IMAGE_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "tif", "tiff", "psd", "psb", "webp", "bmp", "gif",
]);

export type WorkflowStatus =
  | "not_started"
  | "not_started_reverted"
  | "in_progress"
  | "need_qc"
  | "need_correction"
  | "error_file_name"
  | "qc_in_progress"
  | "completed"
  | "final_qc"
  | "final_qc_completed"
  | "critical_error";

export type OrderStatus =
  | "not_started"
  | "in_progress"
  | "final_qc"
  | "final_qc_completed"
  | "ready_to_upload"
  | "qc_done"
  | "ready_to_deliver";

export type FlagType =
  | "error_file_name"
  | "critical_error"
  | "unknown_folder"
  | "unassigned_worker"
  | "invalid_assignment_format"
  | "count_mismatch";

export type FolderType =
  | "designer"
  | "qc"
  | "need_qc"
  | "need_correction"
  | "qc_done"
  | "final_qc"
  | "ready_to_deliver"
  | "unknown";

export type HourlyStatus = "slow" | "active" | "pro_active";

export type UserRole = "admin" | "shift_incharge";

export type AgentEventType =
  | "folder_created"
  | "folder_deleted"
  | "file_created"
  | "file_deleted"
  | "file_moved"
  | "file_removed_from_designer"
  | "reconciliation";

/** When `eventType` is `reconciliation`, selects a lighter server sync path. Omit or `full` keeps the authoritative full disk reconcile. */
export type ReconcileScope = "full" | "final_done";

export interface AgentEventPayload {
  eventId?: string;
  orderId?: string;
  orderPath?: string;
  eventType: AgentEventType;
  filePath: string;
  fileName: string;
  workflowItemId?: string;
  employeeId?: string;
  designerId?: string;
  sourcePath?: string;
  fromPath?: string;
  toPath?: string;
  fileSize?: number;
  workstationName?: string;
  windowsUsername?: string;
  detectedAt?: string;
  folderName?: string;
  reconcileScope?: ReconcileScope;
  occurredAt: string;
}

export interface ScanFileEntry {
  relativePath: string;
  fileName: string;
  baseName: string;
  extension: string;
  size: number;
  createdAt: string;
  modifiedAt: string;
}
