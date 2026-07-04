"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  PerformanceArrow,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { formatMinutes } from "@/lib/utils";

interface HourlyFileDetail {
  fileName: string;
  baseName: string;
  orderId: string;
  orderName?: string;
  avgMinutes: number;
  inProgressMinutes: number;
  bucketMinutes?: number;
  overByMinutes?: number;
  startedAt?: string;
  endedAt?: string | null;
  currentStatus?: string;
  paceStatus?: string;
  arrow: "up" | "down" | "neutral";
  active?: boolean;
}

interface HourlyRow {
  id: string;
  designerName: string;
  hourStart: string;
  filesCompleted: number;
  totalAvgMinutes: number;
  totalInProgressMin: number;
  status: string;
  complexEditExcused: boolean;
  fileDetails: string | null;
  errorCount: number;
  computedAt: string;
}

interface HourlyReport {
  shift: { name: string };
  performances: HourlyRow[];
  buckets: Array<{ label: string; start: string; end: string }>;
  settings?: { bucketMinutes: number; bucketCount: number };
}

interface EmployeePerformanceGroup {
  designerName: string;
  rows: HourlyRow[];
  details: HourlyFileDetail[];
  filesCompleted: number;
  totalAvgMinutes: number;
  totalInProgressMin: number;
  activeFiles: number;
  slowFiles: number;
  status: string;
}

function parseDetails(row: HourlyRow): HourlyFileDetail[] {
  if (!row.fileDetails) return [];
  try {
    const parsed = JSON.parse(row.fileDetails);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDateTime(value?: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDelta(minutes: number | undefined): string {
  if (!minutes || minutes <= 0) return "Within avg";
  return `+${minutes.toFixed(1)} min`;
}

function bucketLabelFor(row: HourlyRow, report: HourlyReport): string {
  const bucket = report.buckets.find(
    (b) => new Date(b.start).getTime() === new Date(row.hourStart).getTime()
  );
  return bucket?.label ?? new Date(row.hourStart).toLocaleTimeString();
}

function resolveGroupStatus(rows: HourlyRow[]): string {
  if (rows.some((row) => row.status === "slow" && !row.complexEditExcused)) return "slow";
  if (rows.some((row) => row.status === "pro_active")) return "pro_active";
  return "active";
}

export default function ShiftInchargeHourlyPage() {
  const [report, setReport] = useState<HourlyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/performance/hourly");
      const data = await res.json();
      setReport(data.report);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(load);

  async function setComplexEdit(row: HourlyRow, complexEditExcused: boolean) {
    setSavingId(row.id);
    const res = await fetch("/api/performance/hourly", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: row.id, complexEditExcused }),
    });
    if (res.ok) await load();
    setSavingId(null);
  }

  const summary = useMemo(() => {
    const rows = report?.performances ?? [];
    const details = rows.flatMap(parseDetails);
    const slowRows = rows.filter((row) => row.status === "slow" && !row.complexEditExcused);
    const slowFiles = details.filter((detail) => detail.paceStatus === "slow");
    const activeFiles = details.filter((detail) => detail.active);
    const submittedFiles = details.filter((detail) => !detail.active);
    const proActiveRows = rows.filter((row) => row.status === "pro_active");

    return {
      rows: rows.length,
      files: details.length,
      activeFiles: activeFiles.length,
      submittedFiles: submittedFiles.length,
      slowEmployees: new Set(slowRows.map((row) => row.designerName)).size,
      slowFiles: slowFiles.length,
      proActiveEmployees: new Set(proActiveRows.map((row) => row.designerName)).size,
    };
  }, [report]);

  const employeeGroups = useMemo<EmployeePerformanceGroup[]>(() => {
    if (!report) return [];
    const groups = new Map<string, HourlyRow[]>();

    for (const row of report.performances) {
      const rows = groups.get(row.designerName) ?? [];
      rows.push(row);
      groups.set(row.designerName, rows);
    }

    return [...groups.entries()]
      .map(([designerName, rows]) => {
        const sortedRows = [...rows].sort(
          (a, b) => new Date(a.hourStart).getTime() - new Date(b.hourStart).getTime()
        );
        const details = sortedRows.flatMap(parseDetails);
        return {
          designerName,
          rows: sortedRows,
          details,
          filesCompleted: sortedRows.reduce((sum, row) => sum + row.filesCompleted, 0),
          totalAvgMinutes: sortedRows.reduce((sum, row) => sum + row.totalAvgMinutes, 0),
          totalInProgressMin: sortedRows.reduce((sum, row) => sum + row.totalInProgressMin, 0),
          activeFiles: details.filter((detail) => detail.active).length,
          slowFiles: details.filter((detail) => detail.paceStatus === "slow").length,
          status: resolveGroupStatus(sortedRows),
        };
      })
      .sort((a, b) => a.designerName.localeCompare(b.designerName, undefined, { sensitivity: "base" }));
  }, [report]);

  if (loading) return <LoadingState />;

  const bucketMinutes = report?.settings?.bucketMinutes ?? 5;
  const bucketCount = report?.settings?.bucketCount ?? 8;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Performance Report"
        description={
          report?.shift.name
            ? `Current shift: ${report.shift.name} - ${bucketCount} reports every ${bucketMinutes} min`
            : `${bucketCount} reports every ${bucketMinutes} min`
        }
        badge={
          <Button type="button" size="sm" variant="secondary" onClick={() => load()} disabled={refreshing}>
            {refreshing ? "Refreshing" : "Refresh"}
          </Button>
        }
      />

      {!report || report.performances.length === 0 ? (
        <EmptyState message="No performance data in the current 5-minute report window" />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <SummaryMetric label="Report rows" value={summary.rows} />
            <SummaryMetric label="Files tracked" value={summary.files} />
            <SummaryMetric label="Active now" value={summary.activeFiles} />
            <SummaryMetric label="Submitted" value={summary.submittedFiles} />
            <SummaryMetric label="Slow employees" value={summary.slowEmployees} tone="danger" />
            <SummaryMetric label="Slow files" value={summary.slowFiles} tone="danger" />
            <SummaryMetric label="Pro-active employees" value={summary.proActiveEmployees} tone="success" />
            <SummaryMetric label="Report window" value={`${bucketCount * bucketMinutes} min`} />
          </div>

          <Card className="!p-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-border/60">
            <div className="font-medium">Employee Editing Pace</div>
              <p className="text-xs text-muted-foreground mt-1">
                Each row is one employee. Expand the row to inspect all report buckets, files, target time, elapsed time, and pace status.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="table-base align-top">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Report buckets</th>
                    <th>Files tracked</th>
                    <th>Target total</th>
                    <th>Elapsed total</th>
                    <th>Slow files</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {employeeGroups.map((group) => (
                    <EmployeePerformanceRows
                      key={group.designerName}
                      group={group}
                      report={report}
                      savingId={savingId}
                      onSetComplexEdit={setComplexEdit}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function EmployeePerformanceRows({
  group,
  report,
  savingId,
  onSetComplexEdit,
}: {
  group: EmployeePerformanceGroup;
  report: HourlyReport;
  savingId: string | null;
  onSetComplexEdit: (row: HourlyRow, complexEditExcused: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(true);

  return (
    <>
      <tr className="bg-background/40">
        <td className="font-medium min-w-[200px]">
          <button
            type="button"
            className="flex items-center gap-2 text-left hover:text-primary"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-border text-xs">
              {expanded ? "-" : "+"}
            </span>
            {group.designerName}
          </button>
        </td>
        <td>{group.rows.length}</td>
        <td>
          <div>{group.details.length}</div>
          <div className="text-[11px] text-muted-foreground">
            {group.activeFiles} active / {group.filesCompleted} submitted
          </div>
        </td>
        <td>{formatMinutes(group.totalAvgMinutes)}</td>
        <td>{formatMinutes(group.totalInProgressMin)}</td>
        <td className={group.slowFiles > 0 ? "text-danger" : "text-muted-foreground"}>{group.slowFiles}</td>
        <td>
          <StatusBadge status={group.status} />
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={7} className="bg-card/60">
            <div className="space-y-3 py-1">
              {group.rows.map((row) => (
                <EmployeeBucketDetails
                  key={row.id}
                  row={row}
                  report={report}
                  savingId={savingId}
                  onSetComplexEdit={onSetComplexEdit}
                />
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function EmployeeBucketDetails({
  row,
  report,
  savingId,
  onSetComplexEdit,
}: {
  row: HourlyRow;
  report: HourlyReport;
  savingId: string | null;
  onSetComplexEdit: (row: HourlyRow, complexEditExcused: boolean) => void;
}) {
  const details = parseDetails(row);
  const slowCount = details.filter((detail) => detail.paceStatus === "slow").length;
  const activeCount = details.filter((detail) => detail.active).length;
  const effectiveStatus = row.complexEditExcused && row.status === "slow" ? "active" : row.status;

  return (
    <div className="rounded-lg border border-border/60 bg-background/40 p-3">
      <div className="grid gap-3 lg:grid-cols-[minmax(140px,0.7fr)_repeat(5,minmax(90px,0.5fr))_minmax(140px,0.8fr)] lg:items-center">
        <div>
          <div className="text-[11px] text-muted-foreground">Report bucket</div>
          <div className="font-mono text-xs">{bucketLabelFor(row, report)}</div>
        </div>
        <MetricBlock label="Files" value={`${details.length}`} sub={`${activeCount} active`} />
        <MetricBlock label="Submitted" value={`${row.filesCompleted}`} />
        <MetricBlock label="Target" value={formatMinutes(row.totalAvgMinutes)} />
        <MetricBlock
          label="Elapsed"
          value={formatMinutes(row.totalInProgressMin)}
          tone={slowCount > 0 ? "danger" : "neutral"}
          sub={slowCount > 0 ? `${slowCount} over avg` : undefined}
        />
        <div>
          <div className="text-[11px] text-muted-foreground mb-1">Status</div>
          <StatusBadge status={effectiveStatus} />
        </div>
        <label className="inline-flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            className="h-4 w-4 accent-current"
            checked={row.complexEditExcused}
            disabled={savingId === row.id}
            onChange={(e) => onSetComplexEdit(row, e.target.checked)}
          />
          {savingId === row.id ? "Saving" : row.complexEditExcused ? "Complex edit excused" : "Complex edit"}
        </label>
      </div>
      <div className="mt-3">
        <FileDetailsTable details={details} />
      </div>
    </div>
  );
}

function MetricBlock({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "danger";
}) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={tone === "danger" ? "text-danger font-medium" : "font-medium"}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function SummaryMetric({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  tone?: "neutral" | "danger" | "success";
}) {
  const toneClass =
    tone === "danger"
      ? "text-danger"
      : tone === "success"
        ? "text-success"
        : "text-foreground";

  return (
    <div className="border border-border/60 rounded-lg bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-xl font-semibold mt-1 ${toneClass}`}>{value}</div>
    </div>
  );
}

function FileDetailsTable({ details }: { details: HourlyFileDetail[] }) {
  if (details.length === 0) return <span className="text-xs text-muted-foreground">No file timing details</span>;

  return (
    <div className="space-y-2">
      {details.map((detail) => {
        const isSlow = detail.paceStatus === "slow";
        return (
          <div
            key={`${detail.orderId}-${detail.baseName}-${detail.startedAt}`}
            className="rounded-md border border-border/50 bg-background/40 px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <PerformanceArrow arrow={detail.arrow} emphasize={!isSlow} />
              <span className="font-mono text-xs max-w-[210px] truncate" title={detail.fileName}>
                {detail.fileName}
              </span>
              <StatusBadge status={detail.paceStatus ?? "active"} />
              {detail.active && <StatusBadge status="in_progress" />}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-2 text-[11px] text-muted-foreground">
              <span title={detail.orderName}>Order: {detail.orderName ?? detail.orderId}</span>
              <span>Avg: {formatMinutes(detail.avgMinutes)}</span>
              <span className={isSlow ? "text-danger" : "text-success"}>
                Elapsed: {formatMinutes(detail.inProgressMinutes)}
              </span>
              <span className={isSlow ? "text-danger" : ""}>Delta: {formatDelta(detail.overByMinutes)}</span>
              <span>
                {formatDateTime(detail.startedAt)}-{formatDateTime(detail.endedAt)}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              Bucket contribution: {formatMinutes(detail.bucketMinutes ?? 0)} - current status:{" "}
              {detail.currentStatus?.replace(/_/g, " ") ?? "-"}
            </div>
          </div>
        );
      })}
    </div>
  );
}
