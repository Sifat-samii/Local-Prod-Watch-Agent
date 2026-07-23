import fs from "fs";
import path from "path";
import {
  isValidAssignmentFormat,
  isValidQcAssignmentFormat,
  toQcCheckFolderName,
} from "./folder-utils";
import { formatWorkflowStatusLabel } from "./order-progress";
import { getWorkflowItemDisplayFileName } from "./workflow-item-display";

const NEED_QC_FOLDER_NAME = "_Need_QC";

export type TimelineEntry = {
  state: string;
  eventType: string | null;
  occurredAt: string;
  path: string | null;
  note: string | null;
};

export type WorkflowItemTimeline = {
  workflowItemId: string;
  fileName: string;
  baseName: string;
  currentStatus: string;
  hasFinalQc: boolean;
  currentPath: string | null;
  currentPathRelative: string | null;
  timeline: TimelineEntry[];
};

type FileEventRow = {
  eventType: string;
  filePath: string;
  fromPath: string | null;
  toPath: string | null;
  occurredAt: Date;
};

type FileInstanceRow = {
  relativePath: string;
  folderType: string;
  detectedAt: Date;
};

type RevertLogRow = {
  revertType: string;
  previousStatus: string;
  revertedByDesigner: string | null;
  occurredAt: Date;
  reclaimedAt: Date | null;
  reclaimedBy: string | null;
};

type CorrectionLogRow = {
  correctionNumber: number;
  qcName: string | null;
  occurredAt: Date;
  reclaimedAt: Date | null;
  reclaimedByDesigner: string | null;
};

export type WorkflowItemTimelineInput = {
  id: string;
  baseName: string;
  rawFileName: string;
  needQcFileName: string | null;
  completedFileName: string | null;
  rawRelativePath: string;
  status: string;
  designerName?: string | null;
  qcName?: string | null;
  hasFinalQc: boolean;
  finalQcAt: Date | null;
  finalQcCompletedAt: Date | null;
  finalQcFileName: string | null;
  claimedAt: Date | null;
  inProgressAt: Date | null;
  needQcAt: Date | null;
  inQcAt: Date | null;
  qcInProgressAt: Date | null;
  completedAt: Date | null;
  wrongFolderAt: Date | null;
  order: {
    folderPath: string;
    finalDonePath: string | null;
    registeredAt: Date;
  };
  fileEvents: FileEventRow[];
  fileInstances: FileInstanceRow[];
  revertLogs: RevertLogRow[];
  correctionLogs: CorrectionLogRow[];
};

export type WorkflowItemPathResolveInput = {
  orderFolderPath: string;
  finalDonePath: string | null;
  rawRelativePath: string;
  rawFileName: string;
  hasFinalQc: boolean;
  finalQcFileName: string | null;
  fileInstances: FileInstanceRow[];
  fileEvents: FileEventRow[];
  status?: string | null;
  designerName?: string | null;
  qcName?: string | null;
};

export type ResolvedWorkflowItemPath = {
  fullPath: string | null;
  relativePath: string | null;
};

const EVENT_LABELS: Record<string, string> = {
  in_progress: "In progress",
  need_qc: "Need QC",
  qc_in_progress: "QC in progress",
  need_correction: "Need correction",
  completed: "QC Completed",
  wrong_folder: "Wrong folder",
  reverted_from_qc: "Reverted from QC",
  reverted_from_need_qc: "Reverted from Need QC",
  reverted_from_qc_done: "Reverted from QC Done",
  removed_from_need_correction: "Removed from Need Correction",
  returned_to_root: "Returned to order root",
  file_added_to_root: "Added to order root",
  file_deleted: "File deleted",
  file_moved: "File moved",
};

function eventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? eventType.replace(/_/g, " ");
}

function eventPath(event: FileEventRow): string | null {
  return event.toPath?.trim() || event.filePath?.trim() || event.fromPath?.trim() || null;
}

function toIso(date: Date): string {
  return date.toISOString();
}

function normalizeWindowsPath(value: string): string {
  return value.replace(/\//g, path.sep);
}

function pushUniquePathCandidate(
  out: ResolvedWorkflowItemPath[],
  seen: Set<string>,
  fullPath: string | null,
  relativePath: string | null
) {
  if (!fullPath) return;
  const key = fullPath.replace(/\//g, "\\").toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  out.push({ fullPath, relativePath });
}

/** Ordered path guesses (events → inventory → active designer/QC folders → order root). */
export function listWorkflowItemPathCandidates(
  input: WorkflowItemPathResolveInput
): ResolvedWorkflowItemPath[] {
  const out: ResolvedWorkflowItemPath[] = [];
  const seen = new Set<string>();
  const fileName = input.rawFileName || path.basename(input.rawRelativePath || "");

  const sortedEvents = [...input.fileEvents].sort(
    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime()
  );

  for (const event of sortedEvents) {
    if (event.eventType === "file_deleted") continue;
    const resolved = eventPath(event);
    if (resolved) {
      pushUniquePathCandidate(out, seen, normalizeWindowsPath(resolved), null);
    }
  }

  if (input.hasFinalQc && input.finalDonePath) {
    const finalName = input.finalQcFileName || input.rawFileName || fileName;
    pushUniquePathCandidate(
      out,
      seen,
      path.join(input.finalDonePath, finalName),
      finalName
    );
  }

  const latestInstance = [...input.fileInstances].sort(
    (a, b) => b.detectedAt.getTime() - a.detectedAt.getTime()
  )[0];

  if (latestInstance) {
    const rel = latestInstance.relativePath;
    pushUniquePathCandidate(
      out,
      seen,
      path.join(input.orderFolderPath, normalizeWindowsPath(rel)),
      rel
    );
  }

  // When agent events/instances are missing, active assignments still live under
  // designer / QC check folders on disk (common after SI assign without a captured move).
  if (
    input.status === "in_progress" &&
    input.designerName &&
    isValidAssignmentFormat(input.designerName)
  ) {
    const rels: string[] = [];
    if (
      input.rawRelativePath &&
      !input.rawRelativePath.split(/[/\\]/).some((part) => part === input.designerName)
    ) {
      const nested = path.join(input.designerName, normalizeWindowsPath(input.rawRelativePath));
      if (nested !== path.join(input.designerName, fileName)) {
        rels.push(nested);
      }
    }
    if (fileName) {
      rels.push(path.join(input.designerName, fileName));
    }
    for (const rel of rels) {
      pushUniquePathCandidate(
        out,
        seen,
        path.join(input.orderFolderPath, normalizeWindowsPath(rel)),
        rel.split(path.sep).join("/")
      );
    }
  }

  if (
    input.status === "qc_in_progress" &&
    input.qcName &&
    isValidQcAssignmentFormat(input.qcName)
  ) {
    const checkFolder = toQcCheckFolderName(input.qcName);
    if (checkFolder && fileName) {
      const rel = path.join(NEED_QC_FOLDER_NAME, checkFolder, fileName);
      pushUniquePathCandidate(
        out,
        seen,
        path.join(input.orderFolderPath, normalizeWindowsPath(rel)),
        rel.split(path.sep).join("/")
      );
    }
  }

  if (input.rawRelativePath) {
    pushUniquePathCandidate(
      out,
      seen,
      path.join(input.orderFolderPath, normalizeWindowsPath(input.rawRelativePath)),
      input.rawRelativePath
    );
  }

  return out;
}

export function resolveWorkflowItemCurrentPath(
  input: WorkflowItemPathResolveInput
): ResolvedWorkflowItemPath {
  return listWorkflowItemPathCandidates(input)[0] ?? { fullPath: null, relativePath: null };
}

/** Prefer a path that exists on disk; fall back to the logical first candidate. */
export function resolveWorkflowItemReadablePath(
  input: WorkflowItemPathResolveInput,
  existsSync: (pathToCheck: string) => boolean = (p) => fs.existsSync(p)
): ResolvedWorkflowItemPath {
  const candidates = listWorkflowItemPathCandidates(input);
  for (const candidate of candidates) {
    if (candidate.fullPath && existsSync(candidate.fullPath)) {
      return candidate;
    }
  }
  return candidates[0] ?? { fullPath: null, relativePath: null };
}

function pushUniqueSnapshot(
  entries: TimelineEntry[],
  seen: Set<string>,
  key: string,
  entry: Omit<TimelineEntry, "eventType"> & { eventType?: string | null }
) {
  if (seen.has(key)) return;
  seen.add(key);
  entries.push({
    eventType: entry.eventType ?? null,
    state: entry.state,
    occurredAt: entry.occurredAt,
    path: entry.path,
    note: entry.note,
  });
}

export function buildWorkflowItemTimeline(input: WorkflowItemTimelineInput): WorkflowItemTimeline {
  const entries: TimelineEntry[] = [];

  for (const event of [...input.fileEvents].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()
  )) {
    entries.push({
      state: eventLabel(event.eventType),
      eventType: event.eventType,
      occurredAt: toIso(event.occurredAt),
      path: eventPath(event),
      note: null,
    });
  }

  for (const log of input.revertLogs) {
    const who = log.revertedByDesigner ? ` by ${log.revertedByDesigner}` : "";
    entries.push({
      state: log.revertType === "qc" ? "QC revert" : "Designer revert",
      eventType: "revert_log",
      occurredAt: toIso(log.occurredAt),
      path: null,
      note: `From ${log.previousStatus.replace(/_/g, " ")}${who}`,
    });
    if (log.reclaimedAt) {
      entries.push({
        state: "Revert reclaimed",
        eventType: "revert_reclaimed",
        occurredAt: toIso(log.reclaimedAt),
        path: null,
        note: log.reclaimedBy ? `Reclaimed by ${log.reclaimedBy}` : null,
      });
    }
  }

  for (const log of input.correctionLogs) {
    entries.push({
      state: `Need correction #${log.correctionNumber}`,
      eventType: "correction_log",
      occurredAt: toIso(log.occurredAt),
      path: null,
      note: log.qcName ? `Sent by QC ${log.qcName}` : null,
    });
    if (log.reclaimedAt) {
      entries.push({
        state: "In progress",
        eventType: "in_progress",
        occurredAt: toIso(log.reclaimedAt),
        path: null,
        note: log.reclaimedByDesigner ? `Correction pickup by ${log.reclaimedByDesigner}` : null,
      });
    }
  }

  const snapshotSeen = new Set<string>();
  const snapshots: Array<{ key: string; at: Date | null; state: string; eventType: string }> = [
    { key: "registered", at: input.order.registeredAt, state: "Registered", eventType: "registered" },
    { key: "in_progress", at: input.inProgressAt ?? input.claimedAt, state: "In progress", eventType: "in_progress" },
    { key: "need_qc", at: input.needQcAt, state: "Need QC", eventType: "need_qc" },
    {
      key: "qc_in_progress",
      at: input.qcInProgressAt ?? input.inQcAt,
      state: "QC in progress",
      eventType: "qc_in_progress",
    },
    { key: "completed", at: input.completedAt, state: "QC Completed", eventType: "completed" },
    {
      key: "final_qc",
      at: input.finalQcAt,
      state: "QC Completed + Final QC",
      eventType: "final_qc",
    },
    {
      key: "final_qc_completed",
      at: input.finalQcCompletedAt,
      state: "QC Completed + Final QC Completed",
      eventType: "final_qc_completed",
    },
    { key: "wrong_folder", at: input.wrongFolderAt, state: "Wrong folder", eventType: "wrong_folder" },
  ];

  for (const snap of snapshots) {
    if (!snap.at) continue;
    const hasEvent = entries.some(
      (e) =>
        e.eventType === snap.eventType &&
        Math.abs(new Date(e.occurredAt).getTime() - snap.at!.getTime()) < 2000
    );
    if (!hasEvent) {
      pushUniqueSnapshot(entries, snapshotSeen, snap.key, {
        state: snap.state,
        eventType: snap.eventType,
        occurredAt: toIso(snap.at),
        path: null,
        note: "From workflow record",
      });
    }
  }

  entries.sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());

  const { fullPath, relativePath } = resolveWorkflowItemReadablePath({
    orderFolderPath: input.order.folderPath,
    finalDonePath: input.order.finalDonePath,
    rawRelativePath: input.rawRelativePath,
    rawFileName: input.rawFileName,
    hasFinalQc: input.hasFinalQc,
    finalQcFileName: input.finalQcFileName,
    fileInstances: input.fileInstances,
    fileEvents: input.fileEvents,
    status: input.status,
    designerName: input.designerName,
    qcName: input.qcName,
  });

  return {
    workflowItemId: input.id,
    fileName: getWorkflowItemDisplayFileName(input),
    baseName: input.baseName,
    currentStatus: formatWorkflowStatusLabel(input.status, input.hasFinalQc),
    hasFinalQc: input.hasFinalQc,
    currentPath: fullPath,
    currentPathRelative: relativePath,
    timeline: entries,
  };
}
