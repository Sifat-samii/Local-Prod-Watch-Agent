"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  PathWithCopy,
  ProgressBar,
  StatusBadge,
  WorkflowStatusBadge,
  useRealtime,
} from "@/components/ui";
import { formatDuration, formatMinutes, cn } from "@/lib/utils";

interface OrderListItem {
  id: string;
  folderName: string;
  folderPath?: string;
  status: string;
  totalImageCount: number;
  avgEditMinutes: number;
}

interface WorkflowItem {
  id: string;
  baseName: string;
  rawFileName: string;
  status: string;
  hasFinalQc?: boolean;
  designerName: string | null;
  qcName: string | null;
  editDurationSeconds: number | null;
  qcDurationSeconds: number | null;
}

interface FileFlag {
  flagType: string;
  details: string;
}

interface FileRevertLog {
  id: string;
  fileName: string;
  baseName: string;
  revertedByDesigner: string | null;
  previousStatus: string;
  occurredAt: string;
  reviewed: boolean;
}

interface TimeReportFile {
  workflowItemId: string;
  allocatedProductionMinutes: number | null;
  allocatedQc1Minutes: number | null;
  allocatedQc2Minutes: number | null;
  totalActualMinutes: number | null;
  targetTotalMinutes: number | null;
  gapTotalMinutes: number | null;
}

interface OrderTimeReport {
  target: { productionMinutesPerImage: number; qcMinutesPerImage: number; targetMinutesPerImage: number } | null;
  qc2MinutesPerFile: number | null;
  files: TimeReportFile[];
  summary: { averageActualMinutes: number | null; averageGapMinutes: number | null };
}

interface OrderDetail {
  order: OrderListItem & { folderPath: string; fileFlags?: FileFlag[] };
  workflowItems: WorkflowItem[];
  completed: number;
  progress: number;
  fileFlags: FileFlag[];
  fileRevertLogs: FileRevertLog[];
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [timeReport, setTimeReport] = useState<OrderTimeReport | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOrders = useCallback(async () => {
    const res = await fetch("/api/orders");
    const data = await res.json();
    setOrders(data.orders ?? []);
    setLoading(false);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const [detailRes, timeRes] = await Promise.all([
      fetch(`/api/orders/${id}`),
      fetch(`/api/analytics/time-tracking?orderId=${encodeURIComponent(id)}`),
    ]);
    const data = await detailRes.json();
    const timeData = await timeRes.json();
    setDetail(data);
    setTimeReport(timeRes.ok ? (timeData.report ?? null) : null);
    setSelectedId(id);
  }, []);

  const markRevertReviewed = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/reverts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewed: true }),
      });
      if (res.ok && selectedId) {
        await loadDetail(selectedId);
      }
    },
    [loadDetail, selectedId]
  );

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useRealtime(() => {
    loadOrders();
    if (selectedId) loadDetail(selectedId);
  });

  if (loading) return <LoadingState />;

  const flags = detail?.fileFlags ?? detail?.order?.fileFlags ?? [];
  const revertLogs = detail?.fileRevertLogs ?? [];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Orders Analysis"
        description="Per-file tracking, progress, and flags"
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="space-y-2">
          {orders.length === 0 ? (
            <EmptyState message="No orders registered" />
          ) : (
            orders.map((o) => (
              <button
                key={o.id}
                onClick={() => loadDetail(o.id)}
                className={cn(
                  "w-full text-left card-interactive p-4",
                  selectedId === o.id && "border-primary/40 bg-primary-muted/30 ring-1 ring-primary/20"
                )}
              >
                <div className="font-medium">{o.folderName}</div>
                <StatusBadge status={o.status} />
                <div className="text-xs text-muted-foreground mt-2">
                  {o.totalImageCount} images · {o.avgEditMinutes} min avg
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-2">
          {!detail ? (
            <EmptyState message="Select an order to view details" />
          ) : (
            <Card className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">{detail.order.folderName}</h2>
                <PathWithCopy path={detail.order.folderPath} className="mt-1" />
                <div className="mt-4">
                  <div className="flex justify-between text-sm mb-2">
                    <span className="text-muted">Progress</span>
                    <span className="font-medium">
                      {detail.progress}% ({detail.completed}/{detail.order.totalImageCount})
                    </span>
                  </div>
                  <ProgressBar value={detail.progress} />
                </div>
                {timeReport?.target && (
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-border/60 p-2">
                      <span className="text-muted-foreground">Client target</span>
                      <div className="font-medium tabular-nums">
                        {formatMinutes(timeReport.target.targetMinutesPerImage)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border/60 p-2">
                      <span className="text-muted-foreground">Avg gap</span>
                      <div
                        className={cn(
                          "font-medium tabular-nums",
                          (timeReport.summary.averageGapMinutes ?? 0) > 0.01 ? "text-danger" : "text-foreground"
                        )}
                      >
                        {timeReport.summary.averageGapMinutes != null
                          ? `${timeReport.summary.averageGapMinutes > 0 ? "+" : ""}${timeReport.summary.averageGapMinutes.toFixed(2)} min`
                          : "—"}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {revertLogs.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium">Revert log</h3>
                  <p className="text-xs text-muted-foreground">
                    Files returned to the order folder from in-progress work — pending review.
                  </p>
                  <div className="overflow-x-auto border border-border/60 rounded-lg">
                    <table className="table-base text-xs">
                      <thead>
                        <tr>
                          <th>File</th>
                          <th>Reverted by</th>
                          <th>Was</th>
                          <th>When</th>
                          <th>Review</th>
                        </tr>
                      </thead>
                      <tbody>
                        {revertLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="font-mono">{log.fileName}</td>
                            <td>{log.revertedByDesigner ?? "—"}</td>
                            <td>
                              <StatusBadge status={log.previousStatus} />
                            </td>
                            <td className="whitespace-nowrap">
                              {new Date(log.occurredAt).toLocaleString()}
                            </td>
                            <td>
                              <StatusBadge status={log.reviewed ? "completed" : "reverted"} />
                              {!log.reviewed && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  className="ml-2"
                                  onClick={() => markRevertReviewed(log.id)}
                                >
                                  Review
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {flags.length > 0 && (
                <div className="space-y-2">
                  {flags.map((f, i) => (
                    <div key={i} className="text-sm text-danger border border-danger/25 bg-danger-muted rounded-lg p-3 flex items-start gap-2">
                      <StatusBadge status={f.flagType} />
                      <span>{f.details}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto max-h-[500px] overflow-y-auto -mx-5 px-5 border-t border-border/50 pt-4">
                <table className="table-base text-xs">
                  <thead className="sticky top-0 bg-card z-10">
                    <tr>
                      <th>File</th>
                      <th>Status</th>
                      <th>Designer</th>
                      <th>Prod</th>
                      <th>QC1</th>
                      <th>QC2</th>
                      <th>Total</th>
                      <th>Gap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.workflowItems.map((item) => {
                      const timing = timeReport?.files.find((file) => file.workflowItemId === item.id);
                      const gap = timing?.gapTotalMinutes ?? null;
                      return (
                        <tr key={item.id}>
                          <td className="font-mono">{item.rawFileName}</td>
                          <td><WorkflowStatusBadge status={item.status} hasFinalQc={item.hasFinalQc} /></td>
                          <td>{item.designerName ?? "—"}</td>
                          <td className="tabular-nums text-xs">
                            {timing?.allocatedProductionMinutes != null
                              ? formatMinutes(timing.allocatedProductionMinutes)
                              : formatDuration(item.editDurationSeconds)}
                          </td>
                          <td className="tabular-nums text-xs">
                            {timing?.allocatedQc1Minutes != null
                              ? formatMinutes(timing.allocatedQc1Minutes)
                              : formatDuration(item.qcDurationSeconds)}
                          </td>
                          <td className="tabular-nums text-xs">
                            {timing?.allocatedQc2Minutes != null ? formatMinutes(timing.allocatedQc2Minutes) : "—"}
                          </td>
                          <td className="tabular-nums text-xs font-medium">
                            {timing?.totalActualMinutes != null ? formatMinutes(timing.totalActualMinutes) : "—"}
                          </td>
                          <td
                            className={cn(
                              "tabular-nums text-xs font-medium",
                              (gap ?? 0) > 0.01 ? "text-danger" : (gap ?? 0) < -0.01 ? "text-success" : ""
                            )}
                          >
                            {gap != null ? `${gap > 0 ? "+" : ""}${gap.toFixed(2)} min` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
