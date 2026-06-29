export const IMAGE_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "tif", "tiff", "psd", "webp", "bmp", "gif",
]);

export type WorkflowStatus =
  | "not_started"
  | "claimed"
  | "in_progress"
  | "need_qc"
  | "error_file_name"
  | "in_qc"
  | "qc_in_progress"
  | "completed"
  | "critical_error";

export type OrderStatus = "not_started" | "in_progress" | "ready_to_deliver";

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
  | "file_access_changed"
  | "file_removed_from_designer"
  | "reconciliation";

/** read = copy/off-order access; modify = saved in place (does not start work). */
export type FileAccessKind = "read" | "modify";

export interface AgentEventPayload {
  orderId: string;
  orderPath: string;
  eventType: AgentEventType;
  filePath: string;
  fileName: string;
  fromPath?: string;
  toPath?: string;
  folderName?: string;
  occurredAt: string;
  lastAccessTime?: string;
  accessKind?: FileAccessKind;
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
