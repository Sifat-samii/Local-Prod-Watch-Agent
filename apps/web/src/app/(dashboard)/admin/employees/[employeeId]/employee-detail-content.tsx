"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Clock, FileText, Timer } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { AdminFilterBar } from "@/components/admin/admin-filter-bar";
import { AdminExportButton } from "@/components/admin/admin-export-button";
import { AdminKpiCard } from "@/components/admin/admin-kpi-card";
import { formatWorkflowStatusLabel } from "@/lib/order-progress";
import { cn, formatDuration, formatMinutes } from "@/lib/utils";

type ShiftOption = { id: string; name: string };

type EmployeeDetail = {
  employee: {
    employeeId: string;
    name: string;
    designation: string;
  } | null;
  performance: {
    name: string;
    designation: string;
    roles: string[];
    filesStarted: number;
    filesSubmitted: number;
    filesQcCompleted: number;
    filesActive: number;
    avgEditMinutes: number | null;
    avgQcMinutes: number | null;
    slowFiles: number;
    reverts: number;
    corrections: number;
    wrongFolder: number;
    overtimeSeconds: number;
    paceStatus: string;
    files: Array<{
      fileName: string;
      orderName: string;
      status: string;
      editMinutes: number | null;
      qcMinutes: number | null;
      activeNow: boolean;
      submittedInWindow: boolean;
      completedInWindow: boolean;
    }>;
  } | null;
  overtime: Array<{
    id: string;
    status: string;
    totalOvertimeSeconds: number;
    totalProductionSeconds: number;
    totalQcSeconds: number;
  }>;
  window: {
    shiftId: string;
    shiftName: string;
    workDate: string;
    windowStart: string;
    windowEnd: string;
    isLive: boolean;
  };
  filters: { workDate: string; shiftId: string; fromDate?: string; toDate?: string };
};

function formatWindowLabel(start?: string | null, end?: string | null): string | undefined {
  if (!start || !end) return undefined;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return `${fmt(start)} – ${fmt(end)}`;
}

export default function AdminEmployeeDetailContent() {
  const params = useParams<{ employeeId: string }>();
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();
  const employeeId = params.employeeId;

  const [detail, setDetail] = useState<EmployeeDetail | null>(null);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!employeeId) return;
    setRefreshing(true);
    setError("");
    try {
      const qs = filterKey ? `?${filterKey}` : "";
      const res = await fetch(`/api/admin/employees/${encodeURIComponent(employeeId)}${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load employee");
        return;
      }
      setDetail(data.detail ?? null);
      setShifts(data.shifts ?? []);
    } catch {
      setError("Failed to load employee");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [employeeId, filterKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(load);

  const exportRows = useMemo(() => {
    if (!detail?.performance) return [];
    return detail.performance.files.map((file) => [
      file.fileName,
      file.orderName,
      file.status,
      file.editMinutes ?? "",
      file.qcMinutes ?? "",
      file.activeNow ? "yes" : "no",
      file.submittedInWindow ? "yes" : "no",
      file.completedInWindow ? "yes" : "no",
    ]);
  }, [detail]);

  if (loading && !detail) return <LoadingState message="Loading employee…" />;
  if (error && !detail) return <ErrorState message={error} />;
  if (!detail) return <EmptyState message="Employee not found for this shift window." />;

  const perf = detail.performance;
  const displayName = detail.employee?.name ?? perf?.name ?? employeeId;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title={displayName}
        description={`${detail.employee?.designation ?? perf?.designation ?? "Employee"} · ID ${employeeId}`}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/employees${filterKey ? `?${filterKey}` : ""}`}
              className="inline-flex items-center gap-1 rounded-lg border border-border/60 px-3 py-1.5 text-sm text-muted-foreground hover:bg-card hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to employees
            </Link>
            <AdminExportButton
              filename={`employee-${employeeId}-${detail.window.workDate}.csv`}
              headers={[
                "File",
                "Order",
                "Status",
                "Edit (min)",
                "QC (min)",
                "Active",
                "Submitted",
                "QC completed",
              ]}
              rows={exportRows}
              disabled={exportRows.length === 0}
            />
          </div>
        }
      />

      {detail.filters.workDate && detail.filters.shiftId ? (
        <AdminFilterBar
          workDate={detail.filters.workDate}
          fromDate={detail.filters.fromDate}
          toDate={detail.filters.toDate}
          shiftId={detail.filters.shiftId}
          shifts={shifts}
          shiftName={detail.window.shiftName}
          windowLabel={formatWindowLabel(detail.window.windowStart, detail.window.windowEnd)}
          isLive={detail.window.isLive}
          onRefresh={() => void load()}
          refreshing={refreshing}
        />
      ) : null}

      {perf ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard label="Submitted" value={perf.filesSubmitted} icon={FileText} />
            <AdminKpiCard label="QC done" value={perf.filesQcCompleted} icon={Clock} tone="success" />
            <AdminKpiCard
              label="Slow files"
              value={perf.slowFiles}
              tone={perf.slowFiles > 0 ? "warning" : "default"}
            />
            <AdminKpiCard
              label="Overtime"
              value={formatDuration(perf.overtimeSeconds)}
              icon={Timer}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <CardHeader>
                <CardTitle className="text-base">Shift summary</CardTitle>
              </CardHeader>
              <div className="space-y-2 px-4 pb-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Roles</span>
                  <span className="capitalize">{perf.roles.join(" / ")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Active files</span>
                  <span>{perf.filesActive}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Avg edit</span>
                  <span>
                    {perf.avgEditMinutes != null ? formatMinutes(perf.avgEditMinutes) : "-"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Avg QC</span>
                  <span>
                    {perf.avgQcMinutes != null ? formatMinutes(perf.avgQcMinutes) : "-"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reverts</span>
                  <span className={cn(perf.reverts > 0 && "text-danger")}>{perf.reverts}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Corrections</span>
                  <span>{perf.corrections}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Pace</span>
                  <StatusBadge status={perf.paceStatus === "idle" ? "active" : perf.paceStatus} />
                </div>
              </div>
            </Card>

            <Card className="lg:col-span-2 !p-0 overflow-hidden">
              <CardHeader className="border-b border-border/60">
                <CardTitle className="text-base">Files this shift ({perf.files.length})</CardTitle>
              </CardHeader>
              {perf.files.length === 0 ? (
                <EmptyState message="No file activity in this window." />
              ) : (
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>File</th>
                        <th>Order</th>
                        <th>Status</th>
                        <th>Edit</th>
                        <th>QC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perf.files.map((file) => (
                        <tr key={`${file.orderName}-${file.fileName}`}>
                          <td className="font-mono text-xs max-w-[180px] truncate">{file.fileName}</td>
                          <td className="max-w-[160px] truncate">{file.orderName}</td>
                          <td>
                            <StatusBadge status={file.status} />
                            <span className="sr-only">{formatWorkflowStatusLabel(file.status)}</span>
                          </td>
                          <td>
                            {file.editMinutes != null ? formatMinutes(file.editMinutes) : "-"}
                          </td>
                          <td>{file.qcMinutes != null ? formatMinutes(file.qcMinutes) : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      ) : (
        <EmptyState message="No performance activity for this employee in the selected shift." />
      )}

      {detail.overtime.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Overtime sessions</CardTitle>
          </CardHeader>
          <div className="divide-y divide-border/60 px-4 pb-4">
            {detail.overtime.map((session) => (
              <div key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="flex items-center gap-2">
                  <StatusBadge status={session.status} />
                  <span className="font-medium">{formatDuration(session.totalOvertimeSeconds)}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Prod {formatDuration(session.totalProductionSeconds)} · QC{" "}
                  {formatDuration(session.totalQcSeconds)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
