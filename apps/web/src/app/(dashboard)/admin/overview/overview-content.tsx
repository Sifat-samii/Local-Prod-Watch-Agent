"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Clock,
  Layers,
  Package,
  Timer,
  TrendingUp,
  Users,
} from "lucide-react";
import {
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
import { AdminChartCard } from "@/components/admin/admin-chart-card";
import { formatMinutes } from "@/lib/utils";
import type { AdminOverview } from "@/lib/admin-analytics";

type ShiftOption = { id: string; name: string; startHour: number; endHour: number };

type OverviewResponse = {
  overview: AdminOverview;
  shifts: ShiftOption[];
  currentShift: ShiftOption | null;
  filters: { workDate: string; shiftId: string };
  error?: string;
};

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

const StatusDonutChart = dynamic(
  () =>
    import("@/components/charts/status-donut-chart").then(
      (mod) => mod.StatusDonutChart
    ),
  { ssr: false, loading: ChartLoading }
);

const EmployeeLeaderboardChart = dynamic(
  () =>
    import("@/components/charts/employee-leaderboard-chart").then(
      (mod) => mod.EmployeeLeaderboardChart
    ),
  { ssr: false, loading: ChartLoading }
);

const ClientVolumeBarChart = dynamic(
  () =>
    import("@/components/charts/employee-leaderboard-chart").then(
      (mod) => mod.ClientVolumeBarChart
    ),
  { ssr: false, loading: ChartLoading }
);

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

function attentionSeverityClass(severity: string): string {
  if (severity === "critical") return "border-red-500/40 bg-red-500/5";
  if (severity === "warning") return "border-amber-500/35 bg-amber-500/5";
  return "border-border/70 bg-card/60";
}

export default function AdminOverviewContent() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const qs = filterKey ? `?${filterKey}` : "";
      const res = await fetch(`/api/admin/overview${qs}`);
      const json = (await res.json()) as OverviewResponse;
      if (!res.ok) {
        setError(json.error ?? "Failed to load overview");
        setData(null);
        return;
      }
      setData(json);
    } catch {
      setError("Failed to load overview");
      setData(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterKey]);

  useEffect(() => {
    void load();
  }, [load, filterKey]);

  useRealtime(() => load(true));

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

  if (loading && !data) {
    return <LoadingState message="Loading command center…" />;
  }

  if (error && !data) {
    return <ErrorState message={error} />;
  }

  if (!data?.overview) {
    return <EmptyState message="No overview data for this shift. Try another date or shift." />;
  }

  const { overview, shifts } = data;
  const gap = overview.kpis.avgProductionGapMinutes;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Command Center"
        description="Executive floor health for the selected shift window."
      />

      <AdminFilterBar
        workDate={overview.filters.workDate}
        shiftId={overview.filters.shiftId}
        shifts={shifts}
        isLive={overview.filters.isLive}
        shiftName={overview.filters.shiftName}
        windowLabel={formatWindowLabel(
          overview.filters.windowStart,
          overview.filters.windowEnd
        )}
        onRefresh={() => load(true)}
        refreshing={refreshing}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-6">
        <AdminKpiCard
          label="Active main orders"
          value={overview.kpis.activeMainOrders}
          icon={Layers}
        />
        <AdminKpiCard
          label="Category orders"
          value={overview.kpis.activeCategoryOrders}
          icon={Package}
        />
        <AdminKpiCard
          label="Submitted to QC"
          value={overview.kpis.submittedToQc}
          hint={`${overview.kpis.qcCompleted} QC completed`}
          icon={TrendingUp}
          tone="info"
        />
        <AdminKpiCard
          label="Active files"
          value={overview.kpis.filesInProduction}
          hint={`${overview.kpis.filesInQc} in QC · ${overview.kpis.needCorrection} need correction`}
          icon={Users}
        />
        <AdminKpiCard
          label="Avg production gap"
          value={gap != null ? formatMinutes(gap) : "—"}
          hint="vs client target at submission"
          icon={Clock}
          tone={gap != null && gap > 0 ? "warning" : "success"}
        />
        <AdminKpiCard
          label="Open issues"
          value={overview.kpis.openIssues}
          hint={`${overview.kpis.activeOvertimeSessions} active OT`}
          icon={AlertTriangle}
          tone={overview.kpis.openIssues > 0 ? "warning" : "default"}
        />
        <AdminKpiCard
          label="Roster on duty"
          value={overview.kpis.rosterOnDuty}
          hint={`${overview.kpis.employeesWithActivity} with activity`}
          icon={Users}
        />
        <AdminKpiCard
          label="OT sessions"
          value={overview.kpis.activeOvertimeSessions}
          icon={Timer}
          tone={overview.kpis.activeOvertimeSessions > 0 ? "info" : "default"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <AdminChartCard title="Hourly throughput" subtitle="Edits, submissions, and QC completions">
          <ThroughputLineChart data={throughputData} />
        </AdminChartCard>
        <AdminChartCard title="File status mix" subtitle="Files touching this shift window">
          <StatusDonutChart data={overview.statusDistribution} />
        </AdminChartCard>
        <AdminChartCard title="Top designers" subtitle="Submissions this shift">
          <EmployeeLeaderboardChart data={overview.topEmployees} />
        </AdminChartCard>
        <AdminChartCard title="Top clients" subtitle="File volume in window">
          <ClientVolumeBarChart data={overview.topClients} />
        </AdminChartCard>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-border/70 px-4 py-3">
          <h2 className="text-base font-semibold">Needs attention</h2>
          <p className="text-xs text-muted-foreground">
            Priority orders, open flags, unreviewed reverts, and slow active designers
          </p>
        </div>
        {overview.attention.length === 0 ? (
          <div className="p-6">
            <EmptyState message="No items need immediate attention." />
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {overview.attention.map((item) => (
              <li
                key={item.id}
                className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${attentionSeverityClass(item.severity)}`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={item.kind.replace(/_/g, " ")} />
                    <span className="text-sm font-medium">{item.title}</span>
                  </div>
                  <p className="mt-1 truncate text-sm text-muted-foreground">{item.details}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                  {item.createdAt ? (
                    <span>{new Date(item.createdAt).toLocaleString()}</span>
                  ) : null}
                  {item.orderId ? (
                    <Link
                      href={`/admin/orders?orderId=${item.orderId}`}
                      className="font-medium text-primary hover:underline"
                    >
                      View order
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
