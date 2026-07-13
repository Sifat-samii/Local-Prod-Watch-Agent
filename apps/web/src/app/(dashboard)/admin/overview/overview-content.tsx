"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Layers3,
  PackageCheck,
  TimerReset,
  Users,
} from "lucide-react";
import { Card, EmptyState, ErrorState, PageHeader, useRealtime } from "@/components/ui";
import { AdminAttentionCenter } from "@/components/admin/admin-attention-center";
import { AdminChartCard } from "@/components/admin/admin-chart-card";
import { AdminCommandCenterSkeleton } from "@/components/admin/admin-command-center-skeleton";
import { AdminCommandSection } from "@/components/admin/admin-command-section";
import { AdminDataFreshness } from "@/components/admin/shell/admin-data-freshness";
import { AdminFilterBar } from "@/components/admin/admin-filter-bar";
import { AdminKpiCard } from "@/components/admin/admin-kpi-card";
import { AdminMetricCard } from "@/components/admin/admin-metric-card";
import { AdminMetricDefinition } from "@/components/admin/shell/admin-metric-definition";
import { AdminWorkflowOverview } from "@/components/admin/admin-workflow-overview";
import { formatMinutes } from "@/lib/utils";
import type { AdminOverview } from "@/lib/admin-analytics";
import {
  COMMAND_CENTER_DRILLDOWNS,
  workflowDrilldownHref,
} from "@/lib/admin-command-center";

type ShiftOption = { id: string; name: string; startHour: number; endHour: number };
type OverviewResponse = {
  overview: AdminOverview;
  shifts: ShiftOption[];
  currentShift: ShiftOption | null;
  filters: { workDate: string; shiftId: string; fromDate?: string; toDate?: string };
  error?: string;
};

const ADMIN_OVERVIEW_REALTIME_EVENTS = [
  "activity_instant",
  "activity_deferred",
  "order_created",
  "order_updated",
  "order_deleted",
  "qc2_arranged",
  "qc2_renamed",
  "qc2_completed",
  "overtime_updated",
  "shift_roster_updated",
  "clients_updated",
  "target_times_updated",
  "issues_updated",
] as const;

function ChartLoading() {
  return <div className="h-[240px] animate-pulse rounded-md bg-muted/20" aria-hidden />;
}

const ThroughputLineChart = dynamic(
  () =>
    import("@/components/charts/throughput-line-chart").then(
      (module) => module.ThroughputLineChart
    ),
  { ssr: false, loading: ChartLoading }
);

function formatWindowLabel(start: string, end: string): string {
  const format = (value: string) =>
    new Date(value).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return `${format(start)} – ${format(end)}`;
}

function countStatus(overview: AdminOverview, status: string): number {
  return overview.commandCenter.workflow.find((row) => row.status === status)?.count ?? 0;
}

function filteredHref(pathname: string, workDate: string, shiftId: string): string {
  const params = new URLSearchParams({ workDate, shiftId });
  return `${pathname}?${params.toString()}`;
}

export default function AdminOverviewContent({ variant = "executive" }: { variant?: "executive" | "shift" }) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef<AbortController | null>(null);
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      setError("");
      try {
        const response = await fetch(`/api/admin/overview${filterKey ? `?${filterKey}` : ""}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = (await response.json()) as OverviewResponse;
        if (!response.ok) {
          setError(body.error ?? "Failed to load Command Center");
          if (!isRefresh) setData(null);
          return;
        }
        if (!controller.signal.aborted) setData(body);
      } catch (loadError) {
        if (loadError instanceof Error && loadError.name === "AbortError") return;
        setError("Failed to load Command Center");
        if (!isRefresh) setData(null);
      } finally {
        if (requestRef.current === controller) {
          requestRef.current = null;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filterKey]
  );

  useEffect(() => {
    void load();
    return () => requestRef.current?.abort();
  }, [load]);

  useRealtime(() => load(true), { eventTypes: ADMIN_OVERVIEW_REALTIME_EVENTS });

  const throughputData = useMemo(
    () =>
      data?.overview.hourlySeries.map((bucket) => ({
        label: bucket.label,
        editsStarted: bucket.editsStarted,
        submittedToQc: bucket.submittedToQc,
        qcCompleted: bucket.qcCompleted,
      })) ?? [],
    [data]
  );

  if (loading && !data) return <AdminCommandCenterSkeleton />;
  if (error && !data) return <ErrorState message={error} />;
  if (!data?.overview) {
    return <EmptyState message="No Command Center data is available for this shift window." />;
  }

  const { overview, shifts } = data;
  const command = overview.commandCenter;
  const liveFreshness = overview.filters.isLive ? "live" : "window";
  const performanceHref = filteredHref(
    COMMAND_CENTER_DRILLDOWNS.performance,
    overview.filters.workDate,
    overview.filters.shiftId
  );
  const employeesHref = filteredHref(
    COMMAND_CENTER_DRILLDOWNS.employees,
    overview.filters.workDate,
    overview.filters.shiftId
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <PageHeader
          title={variant === "shift" ? "Shift Control Room" : "Command Center"}
          description={variant === "shift" ? "Live queues, staffing signals, risks, and supported actions for the selected shift." : "Current operations, attention signals, workforce state, and delivery readiness."}
        />
        <AdminDataFreshness
          generatedAt={overview.generatedAt}
          isLive={overview.filters.isLive}
          warning={error || undefined}
          className="shrink-0 lg:max-w-md"
        />
      </div>

      <AdminFilterBar
        workDate={overview.filters.workDate}
        fromDate={overview.filters.fromDate}
        toDate={overview.filters.toDate}
        shiftId={overview.filters.shiftId}
        shifts={shifts}
        isLive={overview.filters.isLive}
        shiftName={overview.filters.shiftName}
        windowLabel={formatWindowLabel(overview.filters.windowStart, overview.filters.windowEnd)}
        onRefresh={() => load(true)}
        refreshing={refreshing}
        className="mb-0"
      />

      <AdminCommandSection
        title="Executive snapshot"
        description="Supported current-state signals for immediate management action."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
          <AdminKpiCard
            label="Active orders"
            value={overview.kpis.activeMainOrders}
            icon={Layers3}
            freshness="snapshot"
            href={COMMAND_CENTER_DRILLDOWNS.orders}
            actionLabel="Open orders"
            definition={<AdminMetricDefinition label="Active orders">Current main orders not Ready to Upload or Uploaded.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="Active files"
            value={overview.kpis.filesInProduction}
            icon={Activity}
            freshness={liveFreshness}
            href={COMMAND_CENTER_DRILLDOWNS.workflow}
            actionLabel="Open workflow"
            definition={<AdminMetricDefinition label="Active files">Files currently in production or QC within the selected-window population.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="Need QC"
            value={countStatus(overview, "need_qc")}
            icon={ClipboardCheck}
            freshness="snapshot"
            href={workflowDrilldownHref("need_qc")}
            actionLabel="Review queue"
            definition={<AdminMetricDefinition label="Need QC">Current Need QC queue; this is not the count of submissions in the window.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="QC in progress"
            value={countStatus(overview, "qc_in_progress")}
            icon={TimerReset}
            freshness="snapshot"
            href={workflowDrilldownHref("qc_in_progress")}
            actionLabel="Review QC"
            definition={<AdminMetricDefinition label="QC in progress">Files whose current workflow status is QC In Progress.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="Need correction"
            value={overview.kpis.needCorrection}
            icon={AlertTriangle}
            tone={overview.kpis.needCorrection > 0 ? "warning" : "default"}
            freshness="snapshot"
            href={`${COMMAND_CENTER_DRILLDOWNS.issues}?type=correction`}
            actionLabel="Review issues"
            definition={<AdminMetricDefinition label="Need correction">Current correction queue. Historical correction volume is shown separately.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="Delivery backlog"
            value={command.delivery.deliveryBacklog}
            icon={PackageCheck}
            freshness="snapshot"
            href={COMMAND_CENTER_DRILLDOWNS.qc2}
            actionLabel="Open QC2"
            definition={<AdminMetricDefinition label="Delivery backlog">QC-completed or arranged files in the selected-window population awaiting delivery closure.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="Ready to upload"
            value=""
            emptyLabel="Open Orders for status"
            icon={CheckCircle2}
            freshness="snapshot"
            href={COMMAND_CENTER_DRILLDOWNS.orders}
            actionLabel="Open orders"
            definition={<AdminMetricDefinition label="Ready to Upload">The Phase 1A Overview summary does not expose a portfolio Ready count.</AdminMetricDefinition>}
          />
          <AdminKpiCard
            label="Active workforce"
            value={overview.kpis.employeesWithActivity}
            hint={`${overview.kpis.rosterOnDuty} rostered`}
            icon={Users}
            freshness={liveFreshness}
            href={employeesHref}
            actionLabel="Open staff"
            definition={<AdminMetricDefinition label="Active workforce">Distinct employees with submissions, QC completions, or active files in the window.</AdminMetricDefinition>}
          />
        </div>
      </AdminCommandSection>

      <AdminCommandSection
        title="Live workflow overview"
        description="Distribution of current file states; this is not a conversion funnel."
        action={{ href: COMMAND_CENTER_DRILLDOWNS.workflow, label: "Investigate workflow" }}
      >
        <Card className="p-4">
          <AdminWorkflowOverview rows={command.workflow} />
        </Card>
      </AdminCommandSection>

      <AdminCommandSection
        title="Production performance"
        description={`Elapsed-time and throughput metrics for the selected shift window · n=${command.performance.sampleSize}`}
        action={{ href: performanceHref, label: "Open performance" }}
      >
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)]">
          <AdminChartCard
            title="Hourly throughput"
            subtitle="Starts, QC submissions, and QC1 completions"
            height={240}
          >
            <ThroughputLineChart data={throughputData} />
          </AdminChartCard>
          <div className="grid grid-cols-2 gap-3">
            <AdminMetricCard label="Average edit" value={command.performance.averageEditMinutes == null ? null : formatMinutes(command.performance.averageEditMinutes)} context="Elapsed time" />
            <AdminMetricCard label="Median" value={command.performance.medianEditMinutes == null ? null : formatMinutes(command.performance.medianEditMinutes)} context="P50 elapsed" />
            <AdminMetricCard label="P75" value={command.performance.p75EditMinutes == null ? null : formatMinutes(command.performance.p75EditMinutes)} context="75% at or below" />
            <AdminMetricCard label="Target achievement" value={command.performance.targetAchievementPercent == null ? null : `${command.performance.targetAchievementPercent}%`} context="Eligible submissions" tone={command.performance.targetAchievementPercent != null && command.performance.targetAchievementPercent < 70 ? "warning" : "success"} />
          </div>
        </div>
      </AdminCommandSection>

      <AdminCommandSection
        title="Attention center"
        description="Only persisted flags, priority orders, unreviewed reverts, and supported pace signals."
        action={{ href: COMMAND_CENTER_DRILLDOWNS.issues, label: "View all issues" }}
      >
        <Card className="overflow-hidden p-3">
          <AdminAttentionCenter items={overview.attention} />
        </Card>
      </AdminCommandSection>

      <AdminCommandSection
        title="Workforce snapshot"
        description="Tracked activity and current assignments; no attendance or absence inference."
        action={{ href: employeesHref, label: "Open staff analytics" }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <AdminMetricCard label="Active designers" value={command.workforce.activeDesigners} context="Currently editing" href={employeesHref} />
          <AdminMetricCard label="Active QC" value={command.workforce.activeQc} context="Currently in QC" href={employeesHref} />
          <AdminMetricCard label="Currently working" value={command.workforce.employeesWorking} context="Active files now" href={employeesHref} />
          <AdminMetricCard label="No tracked activity" value={command.workforce.withoutTrackedActivity} context="Rostered minus activity" href={COMMAND_CENTER_DRILLDOWNS.roster} />
          <AdminMetricCard label="Active overtime" value={command.workforce.activeOvertime} context="Current OT sessions" href={COMMAND_CENTER_DRILLDOWNS.overtime} tone={command.workforce.activeOvertime > 0 ? "warning" : "default"} />
        </div>
      </AdminCommandSection>

      <AdminCommandSection
        title="Delivery status"
        description="QC1/QC2 milestones available in the selected summary population."
        action={{ href: COMMAND_CENTER_DRILLDOWNS.qc2, label: "Open final delivery" }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AdminMetricCard label="QC completed" value={command.delivery.qcCompletedInWindow} context="Completed in window" href={workflowDrilldownHref("completed")} />
          <AdminMetricCard label="Delivery backlog" value={command.delivery.deliveryBacklog} context="Awaiting delivery closure" href={COMMAND_CENTER_DRILLDOWNS.qc2} tone={command.delivery.deliveryBacklog > 0 ? "warning" : "default"} />
          <AdminMetricCard label="QC2 pending" value={command.delivery.qc2Pending} context="Arranged, awaiting Complete QC2" href={COMMAND_CENTER_DRILLDOWNS.qc2} />
          <AdminMetricCard label="QC2 completed" value={command.delivery.qc2CompletedInWindow} context="Completed in window" href={workflowDrilldownHref("final_qc_completed")} tone="success" />
        </div>
      </AdminCommandSection>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Scope note: Phase 1A provides work-date and shift filtering for this summary. Client,
        priority, order, and category investigation continues in Orders and Workflow until a
        canonical portfolio-scoping contract is introduced.
      </p>
    </div>
  );
}
