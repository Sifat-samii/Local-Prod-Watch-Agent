"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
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
import { AdminChartCard } from "@/components/admin/admin-chart-card";
import { AdminExportButton } from "@/components/admin/admin-export-button";
import { formatWorkflowStatusLabel } from "@/lib/order-progress";
import { cn, formatDuration, formatMinutes } from "@/lib/utils";

type ReportTab = "overview" | "employees" | "issues";

function ChartLoading() {
  return <div className="h-[240px] rounded-md bg-muted/15 animate-pulse" aria-hidden />;
}

const ThroughputLineChart = dynamic(
  () =>
    import("@/components/charts/throughput-line-chart").then(
      (mod) => mod.ThroughputLineChart
    ),
  { ssr: false, loading: ChartLoading }
);

interface ShiftOption {
  id: string;
  name: string;
  startHour: number;
  endHour: number;
}

interface PerformanceReportFileRow {
  workflowItemId: string;
  fileName: string;
  orderId: string;
  orderName: string;
  status: string;
  editMinutes: number | null;
  qcMinutes: number | null;
  targetProductionMinutes: number | null;
  productionGapMinutes: number | null;
  submittedInWindow: boolean;
  completedInWindow: boolean;
  activeNow: boolean;
}

interface EmployeePerformanceRow {
  employeeId: string | null;
  name: string;
  designation: string;
  rosterShift: string | null;
  roles: Array<"designer" | "qc">;
  filesStarted: number;
  filesSubmitted: number;
  filesQcCompleted: number;
  filesActive: number;
  avgEditMinutes: number | null;
  avgQcMinutes: number | null;
  avgProductionGapMinutes: number | null;
  slowFiles: number;
  reverts: number;
  corrections: number;
  wrongFolder: number;
  overtimeSeconds: number;
  paceStatus: "idle" | "active" | "slow" | "pro_active";
  files: PerformanceReportFileRow[];
}

interface HourlyThroughputBucket {
  label: string;
  hourStart: string;
  submittedToQc: number;
  qcCompleted: number;
  editsStarted: number;
}

interface PerformanceReport {
  window: {
    shiftId: string;
    shiftName: string;
    workDate: string;
    windowStart: string;
    windowEnd: string;
    isLive: boolean;
  };
  shiftSummary: {
    throughput: {
      editsStarted: number;
      submittedToQc: number;
      qcInProgress: number;
      qcCompleted: number;
      finalQc: number;
      activeFiles: number;
    };
    timing: {
      avgEditMinutes: number | null;
      avgQcMinutes: number | null;
      avgProductionGapMinutes: number | null;
      filesWithEditTime: number;
      filesWithQcTime: number;
    };
    roster: {
      onDuty: number;
      employeesWithActivity: number;
    };
    issues: {
      reverts: number;
      corrections: number;
      wrongFolder: number;
    };
    overtime: {
      sessionCount: number;
      totalSeconds: number;
      activeSessions: number;
    };
  };
  hourlySeries: HourlyThroughputBucket[];
  employees: EmployeePerformanceRow[];
  generatedAt: string;
}

function formatWindowTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatGap(minutes: number | null): string {
  if (minutes == null) return "—";
  if (Math.abs(minutes) < 0.05) return "On target";
  const sign = minutes > 0 ? "+" : "";
  return `${sign}${minutes.toFixed(1)} min`;
}

export function PerformanceReportPage({
  title,
  filterMode = "local",
  useCharts = false,
}: {
  title: string;
  filterMode?: "local" | "url";
  useCharts?: boolean;
}) {
  const searchParams = useSearchParams();

  const [report, setReport] = useState<PerformanceReport | null>(null);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [tab, setTab] = useState<ReportTab>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRequestRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    activeRequestRef.current?.abort();
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setRefreshing(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterMode === "url") {
        const workDateParam = searchParams.get("workDate");
        const fromDateParam = searchParams.get("fromDate");
        const toDateParam = searchParams.get("toDate");
        const shiftIdParam = searchParams.get("shiftId");
        if (shiftIdParam) params.set("shiftId", shiftIdParam);
        if (fromDateParam) params.set("fromDate", fromDateParam);
        if (toDateParam) params.set("toDate", toDateParam);
        if (workDateParam) params.set("workDate", workDateParam);
      } else {
        if (selectedShiftId) params.set("shiftId", selectedShiftId);
        if (fromDate) {
          params.set("workDate", fromDate);
          params.set("fromDate", fromDate);
        }
        if (toDate) params.set("toDate", toDate);
      }
      const query = params.toString();
      const res = await fetch(`/api/performance/report${query ? `?${query}` : ""}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed to load performance report");
      }
      const data = await res.json();
      if (controller.signal.aborted) return;
      setReport(data.report ?? null);
      setShifts(data.shifts ?? []);
      if (filterMode === "local") {
        if (!selectedShiftId && data.report?.window.shiftId) {
          setSelectedShiftId(data.report.window.shiftId);
        }
        if (!fromDate && data.report?.window.workDate) {
          setFromDate(data.report.window.workDate);
        }
        if (!toDate && data.report?.window.workDate) {
          setToDate(data.report.window.workDate);
        }
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(e instanceof Error ? e.message : "Failed to load performance report");
    } finally {
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [filterMode, fromDate, searchParams, selectedShiftId, toDate]);

  useEffect(() => () => activeRequestRef.current?.abort(), []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(load);

  const designers = useMemo(
    () => report?.employees.filter((row) => row.roles.includes("designer")) ?? [],
    [report]
  );
  const qcStaff = useMemo(
    () => report?.employees.filter((row) => row.roles.includes("qc")) ?? [],
    [report]
  );

  const maxHourly = useMemo(() => {
    if (!report) return 1;
    return Math.max(
      1,
      ...report.hourlySeries.map((bucket) =>
        Math.max(bucket.submittedToQc, bucket.qcCompleted, bucket.editsStarted)
      )
    );
  }, [report]);

  const paceDistribution = useMemo(() => {
    if (!report) return [];
    const designers = report.employees.filter((row) => row.roles.includes("designer"));
    const counts = { slow: 0, active: 0, pro_active: 0, idle: 0 };
    for (const row of designers) {
      counts[row.paceStatus]++;
    }
    return [
      { label: "Slow", value: counts.slow, color: "#dc2626" },
      { label: "On pace", value: counts.active, color: "#2563eb" },
      { label: "Pro-active", value: counts.pro_active, color: "#059669" },
      { label: "Idle", value: counts.idle, color: "#94a3b8" },
    ].filter((row) => row.value > 0);
  }, [report]);

  const employeeExportRows = useMemo(() => {
    if (!report) return [];
    return report.employees.map((row) => [
      row.name,
      row.employeeId ?? "",
      row.roles.join(" / "),
      row.filesSubmitted,
      row.filesQcCompleted,
      row.filesActive,
      row.avgEditMinutes ?? "",
      row.avgProductionGapMinutes ?? "",
      row.slowFiles,
      row.reverts,
      row.overtimeSeconds,
      row.paceStatus,
    ]);
  }, [report]);

  const throughputChartData = useMemo(
    () =>
      report?.hourlySeries.map((bucket) => ({
        label: bucket.label,
        editsStarted: bucket.editsStarted,
        submittedToQc: bucket.submittedToQc,
        qcCompleted: bucket.qcCompleted,
      })) ?? [],
    [report]
  );

  if (loading) return <LoadingState />;
  if (error && !report) return <ErrorState message={error} />;

  const summary = report?.shiftSummary;

  return (
    <div className="space-y-6 animate-fade-in performance-report">
      <PageHeader
        title={title}
        description={
          report
            ? `${report.window.shiftName} · ${report.window.workDate} · ${formatWindowTime(report.window.windowStart)}–${formatWindowTime(report.window.windowEnd)}${report.window.isLive ? " · Live" : ""}`
            : "Shift throughput, pace, and quality metrics"
        }
        badge={
          filterMode === "local" ? (
            <div className="flex flex-wrap items-center gap-2">
              {report?.window.isLive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
                  Live
                </span>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void load()}
                disabled={refreshing}
              >
                <RefreshCw className={cn("h-3.5 w-3.5 mr-1", refreshing && "animate-spin")} />
                {refreshing ? "Refreshing" : "Refresh"}
              </Button>
              {report ? (
                <AdminExportButton
                  filename={`performance-${report.window.workDate}.csv`}
                  headers={[
                    "Name",
                    "ID",
                    "Role",
                    "Submitted",
                    "QC done",
                    "Active",
                    "Avg edit",
                    "Gap",
                    "Slow",
                    "Reverts",
                    "OT (sec)",
                    "Pace",
                  ]}
                  rows={employeeExportRows}
                  disabled={employeeExportRows.length === 0}
                />
              ) : null}
            </div>
          ) : undefined
        }
      />

      {filterMode === "url" && report ? (
        <AdminFilterBar
          workDate={report.window.workDate}
          fromDate={report.window.workDate}
          toDate={searchParams.get("toDate") ?? report.window.workDate}
          shiftId={report.window.shiftId}
          shifts={shifts}
          isLive={report.window.isLive}
          shiftName={report.window.shiftName}
          windowLabel={`${formatWindowTime(report.window.windowStart)} – ${formatWindowTime(report.window.windowEnd)}`}
          onRefresh={() => void load()}
          refreshing={refreshing}
        />
      ) : null}

      {filterMode === "local" ? (
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="text-xs text-muted-foreground block mb-1">Shift</label>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setSelectedShiftId(null)}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                  !selectedShiftId
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/60 hover:bg-muted/40"
                )}
                aria-pressed={!selectedShiftId}
              >
                All
              </button>
              {shifts.map((shift) => (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => setSelectedShiftId(shift.id)}
                  className={cn(
                    "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                    (selectedShiftId ?? report?.window.shiftId) === shift.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border/60 hover:bg-muted/40"
                  )}
                >
                  {shift.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="perf-from-date" className="text-xs text-muted-foreground block mb-1">
              From
            </label>
            <input
              id="perf-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                if (toDate && e.target.value > toDate) setToDate(e.target.value);
              }}
              className="rounded-md border border-border/60 bg-background px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="perf-to-date" className="text-xs text-muted-foreground block mb-1">
              To
            </label>
            <input
              id="perf-to-date"
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-md border border-border/60 bg-background px-3 py-1.5 text-sm"
            />
          </div>
        </div>
      </Card>
      ) : null}

      {error && (
        <div className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">
          {error}
        </div>
      )}

      {!report ? (
        <EmptyState message="No performance data for the selected shift window" />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            <KpiCard
              icon={TrendingUp}
              label="Submitted to QC"
              value={summary!.throughput.submittedToQc}
              sub={`${summary!.throughput.editsStarted} edits started`}
            />
            <KpiCard
              icon={BarChart3}
              label="QC completed"
              value={summary!.throughput.qcCompleted}
              sub={`${summary!.throughput.qcInProgress} in QC now`}
            />
            <KpiCard
              icon={Clock}
              label="Active files"
              value={summary!.throughput.activeFiles}
              sub={`${summary!.throughput.finalQc} final QC`}
              tone={summary!.throughput.activeFiles > 0 ? "accent" : "neutral"}
            />
            <KpiCard
              icon={Users}
              label="On duty"
              value={summary!.roster.onDuty}
              sub={`${summary!.roster.employeesWithActivity} with activity`}
            />
            <KpiCard
              label="Avg edit time"
              value={summary!.timing.avgEditMinutes != null ? formatMinutes(summary!.timing.avgEditMinutes) : "—"}
              sub={
                summary!.timing.avgProductionGapMinutes != null
                  ? `Gap ${formatGap(summary!.timing.avgProductionGapMinutes)}`
                  : `${summary!.timing.filesWithEditTime} timed files`
              }
              tone={
                summary!.timing.avgProductionGapMinutes != null && summary!.timing.avgProductionGapMinutes > 0.5
                  ? "danger"
                  : "neutral"
              }
            />
            <KpiCard
              icon={AlertTriangle}
              label="Issues"
              value={summary!.issues.reverts + summary!.issues.corrections + summary!.issues.wrongFolder}
              sub={`${summary!.issues.reverts} reverts · ${summary!.issues.corrections} corrections`}
              tone={
                summary!.issues.reverts + summary!.issues.corrections + summary!.issues.wrongFolder > 0
                  ? "danger"
                  : "neutral"
              }
            />
          </div>

          <div className="flex flex-wrap gap-2 border-b border-border/60 pb-1">
            {(
              [
                ["overview", "Shift overview"],
                ["employees", "By employee"],
                ["issues", "Issues & overtime"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "rounded-t-md px-3 py-2 text-sm font-medium transition-colors",
                  tab === id
                    ? "bg-card text-foreground border border-border/60 border-b-transparent -mb-px"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "overview" && (
            <div className="space-y-4">
              {useCharts ? (
                <div className="grid gap-4 xl:grid-cols-2">
                  <AdminChartCard title="Hourly throughput" subtitle="Full shift window">
                    <ThroughputLineChart data={throughputChartData} />
                  </AdminChartCard>
                  <AdminChartCard title="Designer pace mix" subtitle="Active designers this shift">
                    <PaceDistributionChart data={paceDistribution} />
                  </AdminChartCard>
                </div>
              ) : (
              <Card className="!p-0 overflow-hidden">
                <div className="px-4 py-3 border-b border-border/60">
                  <div className="font-medium">Hourly throughput</div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Files started, submitted to QC, and QC completed per hour in the shift window.
                  </p>
                </div>
                <div className="p-4 overflow-x-auto">
                  {report.hourlySeries.length === 0 ? (
                    <EmptyState message="No hourly activity in this window" />
                  ) : (
                    <div className="flex items-end gap-2 min-w-max h-40">
                      {report.hourlySeries.map((bucket) => (
                        <div key={bucket.hourStart} className="flex flex-col items-center gap-1 w-14">
                          <div className="flex items-end gap-0.5 h-28 w-full justify-center">
                            <Bar
                              value={bucket.editsStarted}
                              max={maxHourly}
                              className="bg-primary/70"
                              title={`Started: ${bucket.editsStarted}`}
                            />
                            <Bar
                              value={bucket.submittedToQc}
                              max={maxHourly}
                              className="bg-accent/80"
                              title={`Submitted: ${bucket.submittedToQc}`}
                            />
                            <Bar
                              value={bucket.qcCompleted}
                              max={maxHourly}
                              className="bg-success/80"
                              title={`QC done: ${bucket.qcCompleted}`}
                            />
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono">{bucket.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-4 mt-3 text-[11px] text-muted-foreground">
                    <Legend color="bg-primary/70" label="Edits started" />
                    <Legend color="bg-accent/80" label="Submitted to QC" />
                    <Legend color="bg-success/80" label="QC completed" />
                  </div>
                </div>
              </Card>
              )}

              <div className="grid lg:grid-cols-2 gap-4">
                <RoleSummaryCard title="Designers" rows={designers} role="designer" />
                <RoleSummaryCard title="QC" rows={qcStaff} role="qc" />
              </div>
            </div>
          )}

          {tab === "employees" && (
            <Card className="!p-0 overflow-hidden">
              <div className="px-4 py-3 border-b border-border/60">
                <div className="font-medium">Employee performance</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Pace is based on production target vs actual edit time for files submitted this shift.
                </p>
              </div>
              {report.employees.length === 0 ? (
                <div className="p-6">
                  <EmptyState message="No employee activity in this shift window" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-base align-top">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Role</th>
                        <th>Submitted</th>
                        <th>QC done</th>
                        <th>Active</th>
                        <th>Avg edit</th>
                        <th>Gap</th>
                        <th>Slow</th>
                        <th>Pace</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.employees.map((row) => (
                        <EmployeeRow key={`${row.employeeId ?? row.name}`} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === "issues" && (
            <div className="grid lg:grid-cols-2 gap-4">
              <Card className="p-4 space-y-3">
                <div className="font-medium">Quality issues</div>
                <IssueLine label="File reverts" value={summary!.issues.reverts} />
                <IssueLine label="Corrections" value={summary!.issues.corrections} />
                <IssueLine label="Wrong folder flags" value={summary!.issues.wrongFolder} />
              </Card>
              <Card className="p-4 space-y-3">
                <div className="font-medium">Overtime</div>
                <IssueLine label="Sessions" value={summary!.overtime.sessionCount} />
                <IssueLine label="Active now" value={summary!.overtime.activeSessions} />
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Total overtime</span>
                  <span className="font-medium">{formatDuration(summary!.overtime.totalSeconds)}</span>
                </div>
                {report.employees.filter((row) => row.overtimeSeconds > 0).length > 0 && (
                  <div className="pt-2 border-t border-border/60 space-y-1">
                    {report.employees
                      .filter((row) => row.overtimeSeconds > 0)
                      .map((row) => (
                        <div key={row.employeeId ?? row.name} className="flex justify-between text-xs">
                          <span>{row.name}</span>
                          <span className="font-mono">{formatDuration(row.overtimeSeconds)}</span>
                        </div>
                      ))}
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = "neutral",
}: {
  icon?: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  sub?: string;
  tone?: "neutral" | "danger" | "accent";
}) {
  const valueClass =
    tone === "danger" ? "text-danger" : tone === "accent" ? "text-primary" : "text-foreground";

  return (
    <div className="rounded-lg border border-border/60 bg-card p-3">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {label}
      </div>
      <div className={cn("text-xl font-semibold mt-1", valueClass)}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground mt-0.5">{sub}</div>}
    </div>
  );
}

function Bar({
  value,
  max,
  className,
  title,
}: {
  value: number;
  max: number;
  className: string;
  title: string;
}) {
  const height = max > 0 ? Math.max(value > 0 ? 8 : 2, (value / max) * 100) : 2;
  return (
    <div
      className={cn("w-2 rounded-sm transition-all", className)}
      style={{ height: `${height}%` }}
      title={title}
    />
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 rounded-sm", color)} />
      {label}
    </span>
  );
}

function RoleSummaryCard({
  title,
  rows,
  role,
}: {
  title: string;
  rows: EmployeePerformanceRow[];
  role: "designer" | "qc";
}) {
  const active = rows.filter((row) => row.filesActive > 0).length;
  const slow = rows.filter((row) => row.paceStatus === "slow").length;
  const top = [...rows]
    .sort((a, b) => {
      const metricA = role === "designer" ? a.filesSubmitted : a.filesQcCompleted;
      const metricB = role === "designer" ? b.filesSubmitted : b.filesQcCompleted;
      return metricB - metricA;
    })
    .slice(0, 5);

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">
          {rows.length} tracked · {active} active · {slow} slow
        </div>
      </div>
      {top.length === 0 ? (
        <p className="text-sm text-muted-foreground">No {title.toLowerCase()} activity this shift.</p>
      ) : (
        <div className="space-y-2">
          {top.map((row) => (
            <div
              key={`${row.employeeId ?? row.name}-${role}`}
              className="flex items-center justify-between rounded-md border border-border/50 px-3 py-2 text-sm"
            >
              <div>
                <div className="font-medium">{row.name}</div>
                <div className="text-[11px] text-muted-foreground">{row.designation}</div>
              </div>
              <div className="text-right">
                <div className="font-mono text-xs">
                  {role === "designer" ? row.filesSubmitted : row.filesQcCompleted}{" "}
                  {role === "designer" ? "submitted" : "completed"}
                </div>
                <StatusBadge status={row.paceStatus === "idle" ? "active" : row.paceStatus} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function EmployeeRow({ row }: { row: EmployeePerformanceRow }) {
  const [expanded, setExpanded] = useState(false);
  const gapTone =
    row.avgProductionGapMinutes != null && row.avgProductionGapMinutes > 0.5 ? "text-danger" : "text-muted-foreground";

  return (
    <>
      <tr className="hover:bg-muted/20">
        <td className="min-w-[180px]">
          <button
            type="button"
            className="flex items-center gap-2 text-left font-medium hover:text-primary"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-border text-xs">
              {expanded ? "−" : "+"}
            </span>
            <span>
              {row.name}
              {row.rosterShift && (
                <span className="block text-[10px] font-normal text-muted-foreground">{row.rosterShift}</span>
              )}
            </span>
          </button>
        </td>
        <td className="text-xs capitalize">{row.roles.join(" / ") || "—"}</td>
        <td>{row.filesSubmitted}</td>
        <td>{row.filesQcCompleted}</td>
        <td>{row.filesActive}</td>
        <td>{row.avgEditMinutes != null ? formatMinutes(row.avgEditMinutes) : "—"}</td>
        <td className={gapTone}>{formatGap(row.avgProductionGapMinutes)}</td>
        <td className={row.slowFiles > 0 ? "text-danger" : "text-muted-foreground"}>{row.slowFiles}</td>
        <td>
          <StatusBadge status={row.paceStatus === "idle" ? "active" : row.paceStatus} />
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={9} className="bg-card/50">
            <div className="py-2 space-y-2">
              {(row.reverts > 0 || row.corrections > 0 || row.wrongFolder > 0) && (
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground px-2">
                  {row.reverts > 0 && <span className="text-danger">{row.reverts} reverts</span>}
                  {row.corrections > 0 && <span>{row.corrections} corrections</span>}
                  {row.wrongFolder > 0 && <span>{row.wrongFolder} wrong folder</span>}
                  {row.overtimeSeconds > 0 && <span>Overtime {formatDuration(row.overtimeSeconds)}</span>}
                </div>
              )}
              {row.files.length === 0 ? (
                <p className="text-xs text-muted-foreground px-2">No file details</p>
              ) : (
                row.files.map((file) => (
                  <div
                    key={file.workflowItemId}
                    className="mx-2 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono truncate max-w-[220px]" title={file.fileName}>
                        {file.fileName}
                      </span>
                      <StatusBadge status={file.status} />
                      {file.activeNow && <StatusBadge status="in_progress" />}
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-1.5 text-muted-foreground">
                      <span>Order: {file.orderName}</span>
                      <span>Target: {file.targetProductionMinutes != null ? formatMinutes(file.targetProductionMinutes) : "—"}</span>
                      <span>Edit: {file.editMinutes != null ? formatMinutes(file.editMinutes) : "—"}</span>
                      <span className={file.productionGapMinutes != null && file.productionGapMinutes > 0.5 ? "text-danger" : ""}>
                        Gap: {formatGap(file.productionGapMinutes)}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-muted-foreground">
                      {formatWorkflowStatusLabel(file.status)}
                      {file.submittedInWindow && " · submitted this shift"}
                      {file.completedInWindow && " · QC completed this shift"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function IssueLine({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-semibold tabular-nums", value > 0 && "text-danger")}>{value}</span>
    </div>
  );
}

function PaceDistributionChart({
  data,
}: {
  data: Array<{ label: string; value: number; color: string }>;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-muted-foreground">
        No designer pace data this shift
      </div>
    );
  }

  const max = Math.max(...data.map((row) => row.value), 1);

  return (
    <div className="flex h-[240px] flex-col justify-center gap-3 px-2">
      {data.map((row) => (
        <div key={row.label} className="grid grid-cols-[88px_1fr_32px] items-center gap-3 text-sm">
          <span className="text-muted-foreground">{row.label}</span>
          <div className="h-2.5 rounded-full bg-muted/40 overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${(row.value / max) * 100}%`, backgroundColor: row.color }}
            />
          </div>
          <span className="text-right font-medium tabular-nums">{row.value}</span>
        </div>
      ))}
    </div>
  );
}
