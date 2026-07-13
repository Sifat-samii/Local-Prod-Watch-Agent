"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, Timer, Users } from "lucide-react";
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
import { AdminKpiCard } from "@/components/admin/admin-kpi-card";
import { AdminExportButton } from "@/components/admin/admin-export-button";
import { cn, formatDuration } from "@/lib/utils";

type ShiftOption = { id: string; name: string };
type AdminRangeFilters = { workDate: string; shiftId: string; fromDate?: string; toDate?: string };

type OvertimeSession = {
  id: string;
  employeeId: string;
  employeeName: string;
  workDate: string;
  status: string;
  totalProductionSeconds: number;
  totalQcSeconds: number;
  totalOvertimeSeconds: number;
  overtimeStartedAt: string;
  overtimeEndedAt: string | null;
  approvedAt: string | null;
  notes: string | null;
  activities: Array<{
    orderFolderName: string | null;
    fileName: string | null;
    activityType: string;
    durationSeconds: number;
  }>;
};

type OvertimeReport = {
  workDate: string;
  kpis: {
    active: number;
    ended: number;
    approved: number;
    totalOvertimeSeconds: number;
  };
  sessions: OvertimeSession[];
  window: { windowStart: string; windowEnd: string } | null;
};

const STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "ended", label: "Pending approval" },
  { value: "approved", label: "Approved" },
];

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

export default function AdminOvertimeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const filterKey = searchParams.toString();

  const [report, setReport] = useState<OvertimeReport | null>(null);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [filters, setFilters] = useState<AdminRangeFilters>({ workDate: "", shiftId: "" });
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const params = new URLSearchParams(filterKey);
      if (!params.get("status")) params.set("status", statusFilter);
      const res = await fetch(`/api/admin/overtime?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load overtime");
        return;
      }
      setReport(data.report ?? null);
      setShifts(data.shifts ?? []);
      if (data.filters) setFilters(data.filters);
      if (data.statusFilter) setStatusFilter(data.statusFilter);
    } catch {
      setError("Failed to load overtime");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterKey, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(load);

  const setStatus = (value: string) => {
    const params = new URLSearchParams(filterKey);
    if (value === "all") params.delete("status");
    else params.set("status", value);
    const qs = params.toString();
    router.replace(qs ? `/admin/overtime?${qs}` : "/admin/overtime", { scroll: false });
    setStatusFilter(value);
  };

  async function handleOvertimeAction(sessionId: string, action: "end" | "approve") {
    setActing(sessionId);
    try {
      await fetch(`/api/overtime/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await load();
    } finally {
      setActing(null);
    }
  }

  const shiftName = useMemo(
    () => shifts.find((shift) => shift.id === filters.shiftId)?.name,
    [shifts, filters.shiftId]
  );

  const exportHref = useMemo(() => {
    const params = new URLSearchParams(filterKey);
    params.delete("status");
    const qs = params.toString();
    return qs ? `/api/admin/overtime/export?${qs}` : "/api/admin/overtime/export";
  }, [filterKey]);

  if (loading && !report) return <LoadingState message="Loading overtime…" />;
  if (error && !report) return <ErrorState message={error} />;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Overtime"
        description="Review active sessions, approve ended overtime, and export approved hours."
        badge={
          <AdminExportButton
            filename={`overtime-approved-${filters.workDate || "export"}.csv`}
            href={exportHref}
            disabled={!report || report.kpis.approved === 0}
            label="Export approved CSV"
          />
        }
      />

      {filters.workDate && filters.shiftId ? (
        <AdminFilterBar
          workDate={filters.workDate}
          fromDate={filters.fromDate}
          toDate={filters.toDate}
          shiftId={filters.shiftId}
          shifts={shifts}
          shiftName={shiftName}
          windowLabel={formatWindowLabel(report?.window?.windowStart, report?.window?.windowEnd)}
          onRefresh={() => void load()}
          refreshing={refreshing}
        />
      ) : null}

      {report ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard label="Active" value={report.kpis.active} icon={Timer} tone="info" />
            <AdminKpiCard
              label="Pending approval"
              value={report.kpis.ended}
              icon={Clock}
              tone="warning"
            />
            <AdminKpiCard
              label="Approved"
              value={report.kpis.approved}
              icon={CheckCircle2}
              tone="success"
            />
            <AdminKpiCard
              label="Total OT"
              value={formatDuration(report.kpis.totalOvertimeSeconds)}
              icon={Users}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatus(tab.value)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                  statusFilter === tab.value
                    ? "border-primary/30 bg-primary-muted text-primary"
                    : "border-border/60 text-muted-foreground hover:bg-card hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Card className="!p-0 overflow-hidden">
            {report.sessions.length === 0 ? (
              <EmptyState message="No overtime sessions match this filter." />
            ) : (
              <div className="divide-y divide-border/60">
                {report.sessions.map((session) => (
                  <div key={session.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="font-medium">{session.employeeName}</div>
                        <div className="text-xs font-mono text-muted-foreground">
                          {session.employeeId}
                        </div>
                      </div>
                      <StatusBadge status={session.status} />
                    </div>
                    <div className="grid gap-2 text-sm sm:grid-cols-3">
                      <div>
                        <span className="text-muted-foreground">Production: </span>
                        {formatDuration(session.totalProductionSeconds)}
                      </div>
                      <div>
                        <span className="text-muted-foreground">QC: </span>
                        {formatDuration(session.totalQcSeconds)}
                      </div>
                      <div className="font-medium text-primary">
                        Total OT: {formatDuration(session.totalOvertimeSeconds)}
                      </div>
                    </div>
                    {session.activities[0] ? (
                      <div className="text-xs text-muted-foreground truncate">
                        Latest: {session.activities[0].orderFolderName ?? session.activities[0].fileName}
                      </div>
                    ) : null}
                    <div className="flex gap-2">
                      {session.status === "active" ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={acting === session.id}
                          onClick={() => void handleOvertimeAction(session.id, "end")}
                        >
                          End OT
                        </Button>
                      ) : null}
                      {session.status === "ended" ? (
                        <Button
                          size="sm"
                          disabled={acting === session.id}
                          onClick={() => void handleOvertimeAction(session.id, "approve")}
                        >
                          Approve
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : (
        <EmptyState message="No overtime data for this window." />
      )}
    </div>
  );
}
