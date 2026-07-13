"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CalendarDays, UserCheck, UserX, Users } from "lucide-react";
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
import { AdminKpiCard } from "@/components/admin/admin-kpi-card";
import { AdminExportButton } from "@/components/admin/admin-export-button";
import { AdminRosterUpload } from "@/components/admin/admin-roster-upload";
import { ShiftRosterPopup } from "@/components/shift-roster-popup";
import type { RosterComparisonRow } from "@/lib/roster-analytics";

type ShiftOption = { id: string; name: string };
type AdminRangeFilters = { workDate: string; shiftId: string; fromDate?: string; toDate?: string };

type RosterReport = {
  workDate: string;
  shift: { id: string; name: string };
  window: { windowStart: string; windowEnd: string };
  kpis: {
    scheduled: number;
    active: number;
    absent: number;
    unexpected: number;
  };
  rows: RosterComparisonRow[];
  rosterState: {
    activeWeekLabel: string | null;
    nextWeekLabel: string | null;
    active: { employeeCount: number; weekLabel: string } | null;
    next: { employeeCount: number; weekLabel: string } | null;
  };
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

export default function AdminRosterContent() {
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();

  const [report, setReport] = useState<RosterReport | null>(null);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [filters, setFilters] = useState<AdminRangeFilters>({ workDate: "", shiftId: "" });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [showGrid, setShowGrid] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const params = new URLSearchParams(filterKey);
      const res = await fetch(`/api/admin/roster?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load roster");
        return;
      }
      setReport(data.report ?? null);
      setShifts(data.shifts ?? []);
      if (data.filters) setFilters(data.filters);
    } catch {
      setError("Failed to load roster");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(load);

  const shiftName = useMemo(
    () => shifts.find((shift) => shift.id === filters.shiftId)?.name,
    [shifts, filters.shiftId]
  );

  const exportRows = useMemo(() => {
    if (!report) return [];
    return report.rows.map((row) => [
      row.employeeId,
      row.name,
      row.scheduledShift ?? "",
      row.onRoster ? "yes" : "no",
      row.hadActivity ? "yes" : "no",
      row.filesSubmitted,
      row.filesQcCompleted,
      row.paceStatus ?? "",
      row.mismatch ?? "",
    ]);
  }, [report]);

  if (loading && !report) return <LoadingState message="Loading roster…" />;
  if (error && !report) return <ErrorState message={error} />;
  if (!report) return <EmptyState message="No roster data for this window." />;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Shift Roster"
        description="Upload weekly rosters and compare scheduled staff against actual floor activity."
        badge={
          <AdminExportButton
            filename={`roster-comparison-${report.workDate}.csv`}
            headers={[
              "Employee ID",
              "Name",
              "Scheduled Shift",
              "On Roster",
              "Had Activity",
              "Submitted",
              "QC Done",
              "Pace",
              "Mismatch",
            ]}
            rows={exportRows}
            disabled={exportRows.length === 0}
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
          windowLabel={formatWindowLabel(report.window.windowStart, report.window.windowEnd)}
          onRefresh={() => void load()}
          refreshing={refreshing}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarDays className="h-4 w-4" />
              Roster weeks
            </CardTitle>
          </CardHeader>
          <div className="space-y-4 px-4 pb-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-border/60 bg-background/40 p-3">
                <div className="text-xs text-muted-foreground">Active week</div>
                <div className="font-medium">
                  {report.rosterState.activeWeekLabel
                    ? `Week ${report.rosterState.activeWeekLabel}`
                    : "Not loaded"}
                </div>
                {report.rosterState.active ? (
                  <div className="text-xs text-muted-foreground">
                    {report.rosterState.active.employeeCount} employees
                  </div>
                ) : null}
              </div>
              <div className="rounded-lg border border-border/60 bg-background/40 p-3">
                <div className="text-xs text-muted-foreground">Next week</div>
                <div className="font-medium">
                  {report.rosterState.nextWeekLabel
                    ? `Week ${report.rosterState.nextWeekLabel}`
                    : "Not loaded"}
                </div>
                {report.rosterState.next ? (
                  <div className="text-xs text-muted-foreground">
                    {report.rosterState.next.employeeCount} employees
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <AdminRosterUpload role="next" onUploaded={() => void load()} />
              <button
                type="button"
                onClick={() => setShowGrid(true)}
                className="rounded-lg border border-border/60 px-3 py-1.5 text-sm text-muted-foreground hover:bg-card hover:text-foreground"
              >
                View full roster grid
              </button>
            </div>
          </div>
        </Card>

        <div className="grid gap-3 sm:grid-cols-2">
          <AdminKpiCard label="Scheduled" value={report.kpis.scheduled} icon={Users} />
          <AdminKpiCard label="With activity" value={report.kpis.active} icon={UserCheck} tone="success" />
          <AdminKpiCard
            label="Absent (on roster)"
            value={report.kpis.absent}
            icon={UserX}
            tone={report.kpis.absent > 0 ? "warning" : "default"}
          />
          <AdminKpiCard
            label="Unexpected activity"
            value={report.kpis.unexpected}
            icon={AlertTriangle}
            tone={report.kpis.unexpected > 0 ? "danger" : "default"}
          />
        </div>
      </div>

      <Card className="!p-0 overflow-hidden">
        <CardHeader className="border-b border-border/60">
          <CardTitle className="text-base">
            Scheduled vs actual · {report.shift.name}
          </CardTitle>
        </CardHeader>
        {report.rows.length === 0 ? (
          <EmptyState message="No roster rows for this shift window." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>ID</th>
                  <th>Scheduled</th>
                  <th>Submitted</th>
                  <th>QC done</th>
                  <th>Pace</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.employeeId}>
                    <td className="font-medium">
                      <Link
                        href={`/admin/employees/${row.employeeId}?${filterKey}`}
                        className="hover:text-primary hover:underline"
                      >
                        {row.name}
                      </Link>
                    </td>
                    <td className="font-mono text-xs">{row.employeeId}</td>
                    <td>{row.scheduledShift ?? "-"}</td>
                    <td>{row.filesSubmitted || "-"}</td>
                    <td>{row.filesQcCompleted || "-"}</td>
                    <td>
                      {row.paceStatus ? (
                        <StatusBadge
                          status={row.paceStatus === "idle" ? "active" : row.paceStatus}
                        />
                      ) : (
                        "-"
                      )}
                    </td>
                    <td>
                      {row.mismatch === "absent" ? (
                        <span className="text-xs text-amber-600">On roster, no activity</span>
                      ) : row.mismatch === "unexpected" ? (
                        <span className="text-xs text-red-600">Activity, not on roster</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Matched</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ShiftRosterPopup open={showGrid} onClose={() => setShowGrid(false)} />
    </div>
  );
}
