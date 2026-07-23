"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FileImage, FolderOpen } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
} from "@/components/ui";
import { cn } from "@/lib/utils";
import type { EmployeeTaskFile, EmployeeTasksResponse } from "@/lib/employee-portal";

export function EmployeeTasksPage() {
  const searchParams = useSearchParams();
  const initialItem = searchParams.get("item");
  const [data, setData] = useState<EmployeeTasksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(initialItem);
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMessage, setPreviewMessage] = useState<string | null>(null);

  const load = useCallback(async (opts?: { quiet?: boolean }) => {
    if (!opts?.quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await fetch("/api/employee/tasks");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load tasks");
      const tasks = json.tasks as EmployeeTasksResponse;
      setData(tasks);
      setExpandedOrders((prev) => {
        if (prev.size > 0) return prev;
        return new Set(tasks.orders.map((order) => order.orderId));
      });
      setSelectedId((current) => {
        if (current) return current;
        return tasks.orders[0]?.files[0]?.workflowItemId ?? null;
      });
    } catch (e) {
      if (!opts?.quiet) {
        setError(e instanceof Error ? e.message : "Failed to load tasks");
        setData(null);
      }
    } finally {
      if (!opts?.quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load({ quiet: true });
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  useEffect(() => {
    const interval = window.setInterval(() => void load({ quiet: true }), 15_000);
    return () => window.clearInterval(interval);
  }, [load]);

  const selectedFile: EmployeeTaskFile | null = useMemo(() => {
    if (!data || !selectedId) return null;
    for (const order of data.orders) {
      const file = order.files.find((row) => row.workflowItemId === selectedId);
      if (file) return file;
    }
    return null;
  }, [data, selectedId]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    async function loadPreview() {
      setPreviewUrl(null);
      setPreviewMessage(null);
      if (!selectedFile) {
        setPreviewState("idle");
        return;
      }
      if (!selectedFile.previewable) {
        setPreviewState("error");
        setPreviewMessage("Preview not available for this file type.");
        return;
      }

      setPreviewState("loading");
      try {
        const res = await fetch(`/api/workflow-items/${selectedFile.workflowItemId}/preview`);
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.error ?? "Preview failed");
        }
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setPreviewUrl(objectUrl);
        setPreviewState("ready");
      } catch (e) {
        if (!cancelled) {
          setPreviewState("error");
          setPreviewMessage(e instanceof Error ? e.message : "Preview failed");
        }
      }
    }

    void loadPreview();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  function toggleOrder(orderId: string) {
    setExpandedOrders((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  }

  if (loading && !data) return <LoadingState message="Loading your tasks…" />;
  if (error && !data) return <ErrorState message={error} />;
  if (!data) return <EmptyState message="No tasks available." />;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Tasks</p>
        <h1 className="text-2xl font-semibold tracking-tight">My active files</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.totalFiles} file{data.totalFiles === 1 ? "" : "s"} across {data.orders.length} order
          {data.orders.length === 1 ? "" : "s"}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)_220px] lg:h-[calc(100vh-11rem)]">
        <section className="flex min-h-[280px] flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm">
          <div className="border-b border-border/50 px-3 py-2.5">
            <h2 className="text-sm font-semibold">Orders &amp; files</h2>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {data.orders.length === 0 ? (
              <div className="p-4">
                <EmptyState message="No files currently in your folders." />
              </div>
            ) : (
              data.orders.map((order) => {
                const open = expandedOrders.has(order.orderId);
                return (
                  <div key={order.orderId} className="mb-2 overflow-hidden rounded-xl border border-border/50">
                    <button
                      type="button"
                      onClick={() => toggleOrder(order.orderId)}
                      className="flex w-full items-center gap-2 bg-muted/25 px-3 py-2 text-left"
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-foreground">{order.orderName}</p>
                        {order.mainFolderName ? (
                          <p className="truncate text-[11px] text-muted-foreground">{order.mainFolderName}</p>
                        ) : null}
                      </div>
                      <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {order.files.length}
                      </span>
                    </button>
                    {open ? (
                      <ul className="divide-y divide-border/40">
                        {order.files.map((file) => {
                          const selected = file.workflowItemId === selectedId;
                          return (
                            <li key={file.workflowItemId}>
                              <button
                                type="button"
                                onClick={() => setSelectedId(file.workflowItemId)}
                                className={cn(
                                  "flex w-full flex-col gap-1 px-3 py-2.5 text-left transition",
                                  selected ? "bg-primary/10" : "hover:bg-muted/30"
                                )}
                              >
                                <span className="truncate text-xs font-medium text-foreground">
                                  {file.baseName || file.fileName}
                                </span>
                                <span className="flex items-center gap-2">
                                  <StatusBadge status={file.status} />
                                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                    {file.role}
                                  </span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="flex min-h-[320px] flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm">
          <div className="border-b border-border/50 px-3 py-2.5">
            <h2 className="text-sm font-semibold">Preview</h2>
            {selectedFile ? (
              <p className="truncate text-[11px] text-muted-foreground">{selectedFile.fileName}</p>
            ) : null}
          </div>
          <div className="relative flex flex-1 items-center justify-center bg-[radial-gradient(circle_at_top,_rgba(148,163,184,0.12),_transparent_55%)] p-4">
            {!selectedFile ? (
              <EmptyState message="Select a file to preview." />
            ) : previewState === "loading" ? (
              <LoadingState message="Loading preview…" />
            ) : previewState === "ready" && previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={selectedFile.fileName}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <div className="flex max-w-sm flex-col items-center gap-2 text-center">
                <FileImage className="h-8 w-8 text-muted-foreground/70" />
                <p className="text-sm text-muted-foreground">
                  {previewMessage ?? "Preview unavailable."}
                </p>
              </div>
            )}
          </div>
          {selectedFile?.relativePath ? (
            <div className="border-t border-border/50 px-3 py-2 text-[11px] text-muted-foreground">
              {selectedFile.relativePath}
            </div>
          ) : null}
        </section>

        <section className="flex min-h-[200px] flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm">
          <div className="border-b border-border/50 px-3 py-2.5">
            <h2 className="text-sm font-semibold">Instructions</h2>
          </div>
          <div className="flex flex-1 items-center p-4">
            {selectedFile ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                No instructions for this file yet.
              </p>
            ) : (
              <EmptyState message="Select a file to view instructions." />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
