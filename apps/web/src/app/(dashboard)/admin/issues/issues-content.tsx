"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import {
  Button,
  Card,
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
import { AdminChartCard } from "@/components/admin/admin-chart-card";
import type { IssueRow, IssuesReport } from "@/lib/issues-analytics";
import { cn } from "@/lib/utils";

type ShiftOption = { id: string; name: string };

const TYPE_OPTIONS = [
  { value: "all", label: "All types" },
  { value: "revert", label: "Reverts" },
  { value: "correction", label: "Corrections" },
  { value: "flag", label: "Flags" },
  { value: "wrong_folder", label: "Wrong folder" },
];

function formatWindowLabel(start: string, end: string): string {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return `${fmt(start)} – ${fmt(end)}`;
}

function IssuesTimelineChart({
  data,
}: {
  data: IssuesReport["hourlySeries"];
}) {
  if (data.every((b) => b.total === 0)) {
    return (
      <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
        No issues in this shift window
      </div>
    );
  }

  const max = Math.max(...data.map((b) => b.total), 1);

  return (
    <div className="flex h-[220px] items-end gap-1 overflow-x-auto px-1 pb-1">
      {data.map((bucket) => (
        <div key={bucket.hourStart} className="flex w-10 shrink-0 flex-col items-center gap-1">
          <div className="flex h-36 w-full items-end justify-center gap-0.5">
            <div
              className="w-2 rounded-sm bg-red-500/80"
              style={{ height: `${Math.max((bucket.reverts / max) * 100, bucket.reverts ? 8 : 2)}%` }}
              title={`Reverts: ${bucket.reverts}`}
            />
            <div
              className="w-2 rounded-sm bg-amber-500/80"
              style={{ height: `${Math.max((bucket.corrections / max) * 100, bucket.corrections ? 8 : 2)}%` }}
              title={`Corrections: ${bucket.corrections}`}
            />
            <div
              className="w-2 rounded-sm bg-violet-500/80"
              style={{ height: `${Math.max((bucket.flags / max) * 100, bucket.flags ? 8 : 2)}%` }}
              title={`Flags: ${bucket.flags}`}
            />
          </div>
          <span className="text-[10px] text-muted-foreground font-mono">{bucket.label}</span>
        </div>
      ))}
    </div>
  );
}

function severityRowClass(severity: string): string {
  if (severity === "critical") return "bg-red-500/5 border-red-500/30";
  if (severity === "warning") return "bg-amber-500/5 border-amber-500/30";
  return "bg-card/50 border-border/60";
}

function IssueTable({
  items,
  onReview,
  reviewingId,
}: {
  items: IssueRow[];
  onReview?: (revertId: string) => void;
  reviewingId?: string | null;
}) {
  if (items.length === 0) {
    return <EmptyState message="No issues match the current filters." />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="table-base align-top text-sm">
        <thead>
          <tr>
            <th>Type</th>
            <th>File / details</th>
            <th>Order</th>
            <th>Employee</th>
            <th>When</th>
            <th>Age</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className={cn("border-l-2", severityRowClass(item.severity))}>
              <td>
                <StatusBadge status={item.type.replace(/_/g, " ")} />
              </td>
              <td className="min-w-[180px]">
                <div className="font-medium">{item.title}</div>
                <div className="text-xs text-muted-foreground truncate max-w-[280px]">{item.details}</div>
                <div className="font-mono text-[11px] text-muted-foreground">{item.fileName}</div>
              </td>
              <td className="text-xs">{item.orderFolderName}</td>
              <td className="text-xs">{item.employeeName ?? "—"}</td>
              <td className="text-xs whitespace-nowrap">
                {new Date(item.occurredAt).toLocaleString()}
              </td>
              <td className="text-xs tabular-nums">{item.ageHours}h</td>
              <td>
                {item.kind === "revert" && !item.reviewed && onReview ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={reviewingId === item.id}
                    onClick={() => onReview(item.id.replace("revert-", ""))}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                    Review
                  </Button>
                ) : null}
                {item.orderId ? (
                  <Link
                    href={`/admin/orders?orderId=${item.orderId}`}
                    className="text-xs text-primary hover:underline ml-2"
                  >
                    Order
                  </Link>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminIssuesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();
  const typeFilter = searchParams.get("type") ?? "all";

  const [report, setReport] = useState<IssuesReport | null>(null);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const params = new URLSearchParams(filterKey);
      if (typeFilter && typeFilter !== "all") params.set("type", typeFilter);
      const qs = params.toString();
      const res = await fetch(`/api/admin/issues${qs ? `?${qs}` : ""}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load issues");
        setReport(null);
        return;
      }
      setReport(data.report);
      setShifts(data.shifts ?? []);
    } catch {
      setError("Failed to load issues");
      setReport(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterKey, typeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(() => load());

  const markReviewed = useCallback(
    async (revertId: string) => {
      setReviewingId(`revert-${revertId}`);
      try {
        const res = await fetch(`/api/reverts/${revertId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewed: true }),
        });
        if (res.ok) await load();
      } finally {
        setReviewingId(null);
      }
    },
    [load]
  );

  const setTypeFilter = (value: string) => {
    const params = new URLSearchParams(filterKey);
    if (value === "all") params.delete("type");
    else params.set("type", value);
    const qs = params.toString();
    router.replace(qs ? `/admin/issues?${qs}` : "/admin/issues", { scroll: false });
  };

  const shiftName = useMemo(
    () => shifts.find((s) => s.id === report?.filters.shiftId)?.name,
    [shifts, report]
  );

  const exportRows = useMemo(() => {
    if (!report) return [];
    return report.items.map((item) => [
      item.kind,
      item.type,
      item.severity,
      item.title,
      item.fileName,
      item.orderFolderName,
      item.employeeName ?? "",
      item.occurredAt,
      item.reviewed ? "yes" : "no",
      item.ageHours,
    ]);
  }, [report]);

  if (loading && !report) return <LoadingState message="Loading quality issues…" />;
  if (error && !report) return <ErrorState message={error} />;
  if (!report) return <EmptyState message="No issues data for this window." />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality & Issues"
        description="Rework, flags, wrong-folder events, and unreviewed reverts for the selected shift."
        badge={
          <AdminExportButton
            filename={`issues-${report.filters.workDate}.csv`}
            headers={[
              "Kind",
              "Type",
              "Severity",
              "Title",
              "File",
              "Order",
              "Employee",
              "Occurred",
              "Reviewed",
              "Age (h)",
            ]}
            rows={exportRows}
            disabled={exportRows.length === 0}
          />
        }
      />

      <AdminFilterBar
        workDate={report.filters.workDate}
        fromDate={report.filters.fromDate}
        toDate={report.filters.toDate}
        shiftId={report.filters.shiftId}
        shifts={shifts}
        isLive={report.filters.isLive}
        shiftName={shiftName ?? report.filters.shiftName}
        windowLabel={formatWindowLabel(report.filters.windowStart, report.filters.windowEnd)}
        onRefresh={() => void load()}
        refreshing={refreshing}
      />

      <div className="flex flex-wrap gap-2">
        {TYPE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => setTypeFilter(opt.value)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
              typeFilter === opt.value
                ? "border-primary bg-primary/10 text-primary"
                : "border-border/60 text-muted-foreground hover:text-foreground"
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AdminKpiCard label="Reverts" value={report.kpis.reverts} tone="warning" />
        <AdminKpiCard label="Corrections" value={report.kpis.corrections} />
        <AdminKpiCard
          label="Unreviewed reverts"
          value={report.kpis.unreviewedReverts}
          tone={report.kpis.unreviewedReverts > 0 ? "danger" : "default"}
          icon={AlertTriangle}
        />
        <AdminKpiCard
          label="Wrong folder"
          value={report.kpis.wrongFolder}
        />
      </div>

      <AdminChartCard title="Issues per hour" subtitle="Reverts, corrections, and flags in the shift window">
        <IssuesTimelineChart data={report.hourlySeries} />
      </AdminChartCard>

      {report.reviewQueue.length > 0 ? (
        <Card className="!p-0 overflow-hidden">
          <div className="border-b border-border/70 px-4 py-3">
            <h2 className="text-base font-semibold">Review queue</h2>
            <p className="text-xs text-muted-foreground">Unreviewed reverts needing admin acknowledgment</p>
          </div>
          <div className="p-4">
            <IssueTable
              items={report.reviewQueue}
              onReview={markReviewed}
              reviewingId={reviewingId}
            />
          </div>
        </Card>
      ) : null}

      <Card className="!p-0 overflow-hidden">
        <div className="border-b border-border/70 px-4 py-3">
          <h2 className="text-base font-semibold">All issues</h2>
          <p className="text-xs text-muted-foreground">{report.items.length} events in window</p>
        </div>
        <div className="p-4">
          <IssueTable items={report.items} onReview={markReviewed} reviewingId={reviewingId} />
        </div>
      </Card>
    </div>
  );
}
