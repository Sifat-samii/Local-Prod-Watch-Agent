"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FolderClosed,
  FileImage,
  File as FileIcon,
  Pencil,
  Check,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  ErrorState,
  PathWithCopy,
  ProgressBar,
  StatusBadge,
} from "@/components/ui";
import { cn } from "@/lib/utils";

export interface Qc2RunSummary {
  id: string;
  status: string;
  mode: string;
  movedCount: number;
  skippedCount: number;
  failedCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface Qc2CategorySummary {
  id: string;
  orderCategoryName: string | null;
  folderName: string;
  folderPath: string;
  finalDonePath: string | null;
  status: string;
  totalImageCount: number;
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
  hasAnyFinalQc: boolean;
  completedCount: number;
  finalQcCount: number;
  pendingArrangeCount: number;
  finalQcArrangedAt: string | null;
  finalQcCompletedAt: string | null;
  canArrange: boolean;
  canCompleteQc2: boolean;
  lastRun: Qc2RunSummary | null;
}

interface Qc2PreflightIssue {
  code: string;
  message: string;
  itemId?: string;
  baseName?: string;
}

interface Qc2PreflightResult {
  ok: boolean;
  blockers: Qc2PreflightIssue[];
  warnings: Qc2PreflightIssue[];
  totalItems: number;
  completedItems: number;
  alreadyArrangedItems: number;
  pendingItems: number;
}

interface Qc2ArrangeFileResult {
  itemId: string;
  baseName: string;
  sourceRelativePath: string;
  targetRelativePath: string;
  status: "moved" | "skipped" | "failed";
  reason?: string;
}

interface ArrangeResponse {
  ok?: boolean;
  mode?: "dry_run" | "execute";
  error?: string;
  moved?: number;
  skipped?: number;
  failed?: number;
  orderStatus?: string;
  preflight?: Qc2PreflightResult;
  files?: Qc2ArrangeFileResult[];
}

interface CompleteQc2Response {
  ok?: boolean;
  error?: string;
  completedAt?: string;
  orderStatus?: string;
  readyToUploadEnabled?: boolean;
  completedFiles?: number;
}

interface TreeEntry {
  name: string;
  path: string;
  relativePath: string;
  type: "file" | "folder";
  children?: TreeEntry[];
}

const IMAGE_EXT = /\.(jpe?g|png|tiff?|psd|psb|webp|bmp|gif)$/i;

function categoryStatusKey(category: Qc2CategorySummary): string {
  if (category.finalQcCompletedAt || category.status === "final_qc_completed") {
    return "qc_completed_final_qc_completed";
  }
  if (category.finalQcComplete) return "qc_completed_final_qc";
  if (category.qcComplete) return "qc_completed";
  return category.status;
}

function TreeNode({
  entry,
  depth,
  renameEnabled,
  onRename,
}: {
  entry: TreeEntry;
  depth: number;
  renameEnabled: boolean;
  onRename: (relativePath: string, newName: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(depth < 1);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(entry.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isFolder = entry.type === "folder";
  const Icon = isFolder ? FolderClosed : IMAGE_EXT.test(entry.name) ? FileImage : FileIcon;
  const canRename = !isFolder && renameEnabled;

  async function save() {
    const next = value.trim();
    if (!next || next === entry.name) {
      setEditing(false);
      setValue(entry.name);
      return;
    }
    setSaving(true);
    setError("");
    const res = await onRename(entry.relativePath, next);
    setSaving(false);
    if (res.ok) {
      setEditing(false);
    } else {
      setError(res.error ?? "Rename failed");
    }
  }

  return (
    <div>
      <div
        className="group flex items-center gap-1.5 rounded px-1.5 py-1 text-xs hover:bg-muted/10"
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        <button
          type="button"
          onClick={() => isFolder && setOpen((v) => !v)}
          className={cn("flex min-w-0 flex-1 items-center gap-1.5 text-left", !isFolder && "cursor-default")}
        >
          {isFolder ? (
            open ? (
              <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
            )
          ) : (
            <span className="w-3 shrink-0" />
          )}
          <Icon className={cn("h-3.5 w-3.5 shrink-0", isFolder ? "text-amber-500" : "text-sky-500")} />
          {!editing && <span className="truncate text-foreground/90">{entry.name}</span>}
        </button>

        {editing ? (
          <div className="flex flex-1 items-center gap-1">
            <input
              autoFocus
              value={value}
              disabled={saving}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void save();
                if (e.key === "Escape") {
                  setEditing(false);
                  setValue(entry.name);
                  setError("");
                }
              }}
              className="input-base h-7 flex-1 py-0 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-success/50 bg-success-muted text-success disabled:opacity-50"
              aria-label="Save name"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setValue(entry.name);
                setError("");
              }}
              disabled={saving}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border/60 text-muted-foreground disabled:opacity-50"
              aria-label="Cancel rename"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          canRename && (
            <button
              type="button"
              onClick={() => {
                setEditing(true);
                setValue(entry.name);
              }}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-transparent text-muted-foreground opacity-0 transition-opacity hover:border-border/60 hover:text-foreground group-hover:opacity-100"
              aria-label={`Rename ${entry.name}`}
              title="Rename"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )
        )}
      </div>

      {error && (
        <div className="text-[11px] text-danger" style={{ paddingLeft: `${depth * 14 + 26}px` }}>
          {error}
        </div>
      )}

      {isFolder && open && entry.children && entry.children.length > 0 && (
        <div>
          {entry.children.map((child) => (
            <TreeNode
              key={child.path}
              entry={child}
              depth={depth + 1}
              renameEnabled={renameEnabled}
              onRename={onRename}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function Qc2CategoryCard({
  category,
  onChanged,
}: {
  category: Qc2CategorySummary;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<null | "dry_run" | "execute" | "complete_qc2">(null);
  const [result, setResult] = useState<ArrangeResponse | null>(null);
  const [completeResult, setCompleteResult] = useState<CompleteQc2Response | null>(null);
  const [error, setError] = useState("");
  const [treeOpen, setTreeOpen] = useState(false);
  const [tree, setTree] = useState<TreeEntry[] | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState("");

  const displayName = category.orderCategoryName ?? category.folderName;
  const qc2Completed = !!category.finalQcCompletedAt || category.status === "final_qc_completed";

  async function runArrange(mode: "dry_run" | "execute") {
    if (busy) return;
    if (mode === "execute") {
      const confirmed = window.confirm(
        `Move ${category.pendingArrangeCount} QC-Completed file(s) for "${displayName}" into _Final Done? This marks the category as Final QC.`
      );
      if (!confirmed) return;
    }
    setBusy(mode);
    setError("");
    setResult(null);
    setCompleteResult(null);
    try {
      const res = await fetch(`/api/orders/${category.id}/qc2/arrange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = (await res.json().catch(() => ({}))) as ArrangeResponse;
      setResult({ ...data, mode });
      if (mode === "execute") {
        onChanged();
        if (treeOpen) await loadTree(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Arrange request failed");
    } finally {
      setBusy(null);
    }
  }

  async function completeQc2() {
    if (busy || !category.canCompleteQc2) return;
    const confirmed = window.confirm(
      `Complete QC2 for "${displayName}"? This records the QC2 end time for every arranged file.`
    );
    if (!confirmed) return;

    setBusy("complete_qc2");
    setError("");
    setResult(null);
    setCompleteResult(null);
    try {
      const res = await fetch(`/api/orders/${category.id}/qc2/complete`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as CompleteQc2Response;
      setCompleteResult(data);
      if (res.ok && data.ok) {
        onChanged();
      } else {
        setError(data.error ?? "Complete QC2 request failed");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Complete QC2 request failed");
    } finally {
      setBusy(null);
    }
  }

  async function loadTree(force = false) {
    if (!category.finalDonePath) {
      setTreeError("No _Final Done path is configured for this category.");
      return;
    }
    if (tree && !force) return;
    setTreeLoading(true);
    setTreeError("");
    try {
      const res = await fetch("/api/orders/tree", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath: category.finalDonePath }),
      });
      const data = await res.json();
      if (res.ok) {
        setTree((data.tree ?? []) as TreeEntry[]);
      } else {
        setTreeError(data.error ?? "Could not load the delivery folder tree.");
      }
    } catch (e) {
      setTreeError(e instanceof Error ? e.message : "Could not load the delivery folder tree.");
    } finally {
      setTreeLoading(false);
    }
  }

  async function toggleTree() {
    const next = !treeOpen;
    setTreeOpen(next);
    if (next) await loadTree();
  }

  async function renameFile(
    relativePath: string,
    newName: string
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`/api/orders/${category.id}/qc2/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "execute",
          renames: [{ currentRelativePath: relativePath, newFileName: newName }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        await loadTree(true);
        onChanged();
        return { ok: true };
      }
      const fileReason = Array.isArray(data.files)
        ? data.files.find((f: { status?: string; reason?: string }) => f.status === "failed")?.reason
        : undefined;
      return { ok: false, error: fileReason ?? data.error ?? "Rename failed" };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Rename failed" };
    }
  }

  const blockers = result?.preflight?.blockers ?? [];
  const warnings = result?.preflight?.warnings ?? [];

  return (
    <Card className="border border-border/60 bg-background/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{displayName}</span>
            <StatusBadge status={categoryStatusKey(category)} />
          </div>
          <PathWithCopy path={category.folderPath} className="mt-1" />
          {category.finalDonePath ? (
            <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <span className="shrink-0">Final Done:</span>
              <PathWithCopy path={category.finalDonePath} />
            </div>
          ) : (
            <div className="mt-1 text-xs text-warning">No _Final Done path configured</div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={busy === "dry_run"}
              disabled={!!busy || category.pendingArrangeCount === 0}
              onClick={() => void runArrange("dry_run")}
            >
              Preview
            </Button>
            <Button
              size="sm"
              loading={busy === "execute"}
              disabled={!!busy || !category.canArrange}
              onClick={() => void runArrange("execute")}
            >
              Arrange to Final Done
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={busy === "complete_qc2"}
              disabled={!!busy || !category.canCompleteQc2}
              onClick={() => void completeQc2()}
            >
              Complete QC2
            </Button>
          </div>
          {qc2Completed ? (
            <span className="text-xs font-medium text-lime-700">
              {category.finalQcCompletedAt
                ? `QC2 completed ${new Date(category.finalQcCompletedAt).toLocaleString()}`
                : "QC2 completed"}
            </span>
          ) : category.finalQcComplete ? (
            <span className="text-xs font-medium text-indigo-600">
              {category.finalQcArrangedAt ? "Final QC complete - awaiting QC2 completion" : "Final QC complete"}
            </span>
          ) : null}
          {!category.finalQcArrangedAt && (
            <span className="text-xs text-muted-foreground">Complete QC2 unlocks after Arrange</span>
          )}
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>
            QC {category.completedCount}/{category.totalImageCount} · Final QC {category.finalQcCount}/
            {category.totalImageCount}
            {category.pendingArrangeCount > 0 && (
              <span className="ml-2 text-amber-600">{category.pendingArrangeCount} pending arrange</span>
            )}
          </span>
          <span>{category.qcProgress}%</span>
        </div>
        <ProgressBar value={category.qcProgress} />
      </div>

      {category.lastRun && (
        <div className="mt-2 text-xs text-muted-foreground">
          Last run: {category.lastRun.status} · moved {category.lastRun.movedCount}
          {category.lastRun.skippedCount > 0 ? ` · skipped ${category.lastRun.skippedCount}` : ""}
          {category.lastRun.failedCount > 0 ? ` · failed ${category.lastRun.failedCount}` : ""} ·{" "}
          {new Date(category.lastRun.startedAt).toLocaleString()}
        </div>
      )}

      {completeResult?.ok && (
        <div className="mt-3 rounded-lg border border-lime-200/70 bg-lime-50/70 p-3 text-xs text-lime-800">
          QC2 completed for {completeResult.completedFiles ?? category.totalImageCount} file
          {(completeResult.completedFiles ?? category.totalImageCount) === 1 ? "" : "s"}
          {completeResult.completedAt ? ` at ${new Date(completeResult.completedAt).toLocaleString()}` : ""}.
          {completeResult.readyToUploadEnabled ? " Ready to Upload is now enabled for the main order." : ""}
        </div>
      )}

      {error && (
        <div className="mt-3">
          <ErrorState message={error} />
        </div>
      )}

      {result && (
        <div className="mt-3 space-y-2 rounded-lg border border-border/60 bg-card/40 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">
              {result.mode === "execute" ? "Arrange result" : "Preview (dry run)"}
            </span>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => setResult(null)}
            >
              Dismiss
            </button>
          </div>

          {blockers.length > 0 && (
            <div className="space-y-1">
              {blockers.map((b, i) => (
                <div key={`${b.code}-${i}`} className="flex items-start gap-1.5 text-xs text-danger">
                  <span className="mt-0.5">•</span>
                  <span>{b.message}</span>
                </div>
              ))}
            </div>
          )}

          {warnings.length > 0 && blockers.length === 0 && (
            <div className="space-y-1">
              {warnings.map((w, i) => (
                <div key={`${w.code}-${i}`} className="text-xs text-muted-foreground">
                  {w.message}
                </div>
              ))}
            </div>
          )}

          {result.mode === "execute" && result.ok !== undefined && blockers.length === 0 && (
            <div className="text-xs text-foreground/90">
              Moved {result.moved ?? 0}
              {result.skipped ? `, skipped ${result.skipped}` : ""}
              {result.failed ? `, failed ${result.failed}` : ""}
              {result.orderStatus ? ` · status: ${result.orderStatus.replace(/_/g, " ")}` : ""}
            </div>
          )}

          {result.files && result.files.length > 0 && (
            <div className="max-h-48 space-y-0.5 overflow-auto rounded border border-border/50 bg-background/50 p-2">
              {result.files.map((f) => (
                <div key={f.itemId} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-mono text-muted-foreground" title={f.targetRelativePath}>
                    {f.targetRelativePath}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 font-medium",
                      f.status === "moved" && "text-emerald-600",
                      f.status === "skipped" && "text-muted-foreground",
                      f.status === "failed" && "text-danger"
                    )}
                  >
                    {result.mode === "dry_run" ? "planned" : f.status}
                  </span>
                </div>
              ))}
            </div>
          )}

          {result.mode === "dry_run" && (result.files?.length ?? 0) === 0 && blockers.length === 0 && (
            <div className="text-xs text-muted-foreground">No files pending arrangement.</div>
          )}
        </div>
      )}

      <div className="mt-3 border-t border-border/50 pt-2">
        <button
          type="button"
          onClick={() => void toggleTree()}
          className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {treeOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          Delivery folder tree
          {category.hasAnyFinalQc && (
            <span className="text-[11px] font-normal text-muted-foreground/80">(hover a file to rename)</span>
          )}
        </button>
        {treeOpen && (
          <div className="mt-2 rounded-lg border border-border/50 bg-background/50 p-2">
            {treeLoading ? (
              <div className="p-2 text-xs text-muted-foreground">Loading tree…</div>
            ) : treeError ? (
              <div className="p-2 text-xs text-danger">{treeError}</div>
            ) : tree && tree.length > 0 ? (
              tree.map((entry) => (
                <TreeNode
                  key={entry.path}
                  entry={entry}
                  depth={0}
                  renameEnabled={category.hasAnyFinalQc}
                  onRename={renameFile}
                />
              ))
            ) : (
              <div className="p-2 text-xs text-muted-foreground">
                The delivery folder is empty. Arrange files to populate it.
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
