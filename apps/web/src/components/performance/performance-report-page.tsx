"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  PageHeader,
} from "@/components/ui";
import { AdminFilterBar } from "@/components/admin/admin-filter-bar";
import { AdminChartCard } from "@/components/admin/admin-chart-card";
import { adminFiltersToSearchParams } from "@/lib/admin-filters";
import { formatEditTimerSeconds } from "@/lib/edit-timer-format";
import type {
  DailyOrderVolumePoint,
  DailyOrderVolumeSummary,
} from "@/lib/daily-order-list";
import type { EmployeePerformanceTableRow } from "@/lib/employee-performance-table";
import { cn } from "@/lib/utils";

const AvailableVsRegisteredOrdersChart = dynamic(
  () =>
    import("@/components/charts/available-vs-registered-orders-chart").then(
      (mod) => mod.AvailableVsRegisteredOrdersChart
    ),
  {
    ssr: false,
    loading: () => <div className="h-[260px] animate-pulse rounded-md bg-muted/20" />,
  }
);

type ShiftOption = {
  id: string;
  name: string;
  startHour: number;
  endHour: number;
};

type EmployeesApiResponse = {
  rows: EmployeePerformanceTableRow[];
  shifts: ShiftOption[];
  currentShift: ShiftOption | null;
  meta: {
    generatedAt: string;
    workDate: string;
    shiftId: string;
    fromDate?: string;
    toDate?: string;
    windowStart: string;
    windowEnd: string;
    search: string | null;
    isLive: boolean;
    warnings: string[];
  };
  error?: string;
};

function formatSignedDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return "—";
  if (seconds < 0) return `−${formatEditTimerSeconds(Math.abs(seconds))}`;
  return formatEditTimerSeconds(seconds);
}

function workDateFromMeta(meta: EmployeesApiResponse["meta"] | null): string {
  return meta?.fromDate ?? meta?.workDate ?? "";
}

export function PerformanceReportPage({
  title,
  filterMode = "local",
}: {
  title: string;
  filterMode?: "local" | "url";
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [rows, setRows] = useState<EmployeePerformanceTableRow[]>([]);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [currentShift, setCurrentShift] = useState<ShiftOption | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<EmployeesApiResponse["meta"] | null>(null);
  const [volumeSeries, setVolumeSeries] = useState<DailyOrderVolumePoint[]>([]);
  const [volumeTotals, setVolumeTotals] = useState<DailyOrderVolumeSummary | null>(null);
  const [volumeLoading, setVolumeLoading] = useState(false);
  const [volumeError, setVolumeError] = useState<string | null>(null);

  const urlFromDate = searchParams.get("fromDate") ?? searchParams.get("workDate") ?? "";
  const urlToDate = searchParams.get("toDate") ?? urlFromDate;
  const urlShiftId = searchParams.get("shiftId") ?? "";
  const urlSearch = searchParams.get("search") ?? "";

  // Draft controls (local mode) — applied on Apply / Search.
  const [localFromDate, setLocalFromDate] = useState(urlFromDate);
  const [localToDate, setLocalToDate] = useState(urlToDate);
  const [localShiftId, setLocalShiftId] = useState(urlShiftId || "all");
  const [searchInput, setSearchInput] = useState(urlSearch);

  const [appliedFromDate, setAppliedFromDate] = useState(urlFromDate);
  const [appliedToDate, setAppliedToDate] = useState(urlToDate);
  const [appliedShiftId, setAppliedShiftId] = useState(urlShiftId || "all");
  const [appliedSearch, setAppliedSearch] = useState(urlSearch);

  useEffect(() => {
    if (filterMode !== "url") return;
    setLocalFromDate(urlFromDate);
    setLocalToDate(urlToDate);
    setLocalShiftId(urlShiftId || "all");
    setSearchInput(urlSearch);
    setAppliedFromDate(urlFromDate);
    setAppliedToDate(urlToDate);
    setAppliedShiftId(urlShiftId || "all");
    setAppliedSearch(urlSearch);
  }, [filterMode, urlFromDate, urlToDate, urlShiftId, urlSearch]);

  const queryString = useMemo(() => {
    const fromDate = filterMode === "url" ? urlFromDate : appliedFromDate;
    const toDate = filterMode === "url" ? urlToDate : appliedToDate;
    const shiftId = filterMode === "url" ? urlShiftId || "all" : appliedShiftId || "all";
    const search = filterMode === "url" ? urlSearch : appliedSearch;
    const params = adminFiltersToSearchParams({
      workDate: fromDate || "",
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      shiftId,
    });
    if (search.trim()) params.set("search", search.trim());
    return params.toString();
  }, [
    filterMode,
    urlFromDate,
    urlToDate,
    urlShiftId,
    urlSearch,
    appliedFromDate,
    appliedToDate,
    appliedShiftId,
    appliedSearch,
  ]);

  const load = useCallback(
    async (opts?: { soft?: boolean }) => {
      if (opts?.soft) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/performance/employees?${queryString}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as EmployeesApiResponse;
        if (!res.ok) {
          throw new Error(data.error || "Failed to load performance table");
        }
        setRows(data.rows ?? []);
        setShifts(data.shifts ?? []);
        setCurrentShift(data.currentShift ?? null);
        setMeta(data.meta ?? null);

        if (filterMode === "local") {
          const workDate = data.meta?.fromDate ?? data.meta?.workDate ?? "";
          const to = data.meta?.toDate ?? workDate;
          if (!appliedFromDate && workDate) {
            setAppliedFromDate(workDate);
            setLocalFromDate(workDate);
          }
          if (!appliedToDate && to) {
            setAppliedToDate(to);
            setLocalToDate(to);
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load performance table");
        setRows([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [queryString, filterMode, appliedFromDate, appliedToDate]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const volumeFromDate =
    filterMode === "url"
      ? urlFromDate || workDateFromMeta(meta)
      : appliedFromDate || workDateFromMeta(meta);
  const volumeToDate =
    filterMode === "url"
      ? urlToDate || volumeFromDate
      : appliedToDate || appliedFromDate || volumeFromDate;

  const loadVolume = useCallback(async () => {
    const fromDate = volumeFromDate;
    const toDate = volumeToDate || volumeFromDate;
    if (!fromDate || !toDate) {
      setVolumeSeries([]);
      setVolumeTotals(null);
      return;
    }
    setVolumeLoading(true);
    setVolumeError(null);
    try {
      const params = new URLSearchParams({ fromDate, toDate });
      const res = await fetch(`/api/performance/order-volume?${params}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load order volume");
      setVolumeSeries(data.series ?? []);
      setVolumeTotals(data.totals ?? null);
    } catch (e) {
      setVolumeError(e instanceof Error ? e.message : "Failed to load order volume");
      setVolumeSeries([]);
      setVolumeTotals(null);
    } finally {
      setVolumeLoading(false);
    }
  }, [volumeFromDate, volumeToDate]);

  useEffect(() => {
    void loadVolume();
  }, [loadVolume]);

  const applyLocalFilters = () => {
    setAppliedFromDate(localFromDate);
    setAppliedToDate(localToDate);
    setAppliedShiftId(localShiftId || "all");
    setAppliedSearch(searchInput);
  };

  const applyUrlSearch = () => {
    const params = adminFiltersToSearchParams({
      workDate: urlFromDate || "",
      fromDate: urlFromDate || undefined,
      toDate: urlToDate || undefined,
      shiftId: urlShiftId || "all",
    });
    if (searchInput.trim()) params.set("search", searchInput.trim());
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const workDate = meta?.fromDate ?? meta?.workDate ?? localFromDate;
  const toDate = meta?.toDate ?? localToDate;
  const shiftId = meta?.shiftId ?? localShiftId;
  const activeShift =
    shiftId === "all"
      ? { id: "all", name: "All", startHour: 0, endHour: 0 }
      : shifts.find((s) => s.id === shiftId) ?? currentShift;

  return (
    <div className="space-y-5">
      <PageHeader
        title={title}
        description="Employee completions, working time, and gap vs target for the selected window."
      >
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={loading || refreshing || volumeLoading}
          onClick={() => {
            void load({ soft: true });
            void loadVolume();
          }}
        >
          <RefreshCw className={cn("h-4 w-4", (refreshing || volumeLoading) && "animate-spin")} />
          Refresh
        </Button>
      </PageHeader>

      {filterMode === "url" ? (
        <AdminFilterBar
          workDate={workDate}
          fromDate={workDate}
          toDate={toDate}
          shiftId={shiftId === "all" ? "all" : shiftId}
          shifts={shifts}
          isLive={meta?.isLive}
          shiftName={activeShift?.name}
          windowLabel={
            meta
              ? `${new Date(meta.windowStart).toLocaleString()} – ${new Date(meta.windowEnd).toLocaleString()}`
              : undefined
          }
          onRefresh={() => {
            void load({ soft: true });
            void loadVolume();
          }}
          refreshing={refreshing || volumeLoading}
        />
      ) : (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border/70 bg-card/40 p-3">
          <div className="space-y-1">
            <Label htmlFor="perf-from" className="text-[11px] text-muted-foreground">
              From
            </Label>
            <Input
              id="perf-from"
              type="date"
              value={localFromDate}
              disabled={loading}
              onChange={(e) => setLocalFromDate(e.target.value)}
              className="h-9 w-[150px]"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="perf-to" className="text-[11px] text-muted-foreground">
              To
            </Label>
            <Input
              id="perf-to"
              type="date"
              value={localToDate}
              disabled={loading}
              min={localFromDate || undefined}
              onChange={(e) => setLocalToDate(e.target.value)}
              className="h-9 w-[150px]"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="perf-shift" className="text-[11px] text-muted-foreground">
              Shift
            </Label>
            <select
              id="perf-shift"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={localShiftId || "all"}
              disabled={loading || shifts.length === 0}
              onChange={(e) => setLocalShiftId(e.target.value)}
            >
              <option value="all">All</option>
              {shifts.map((shift) => (
                <option key={shift.id} value={shift.id}>
                  {shift.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="button" size="sm" disabled={loading} onClick={applyLocalFilters}>
            Apply
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1 space-y-1">
          <Label htmlFor="perf-search" className="text-[11px] text-muted-foreground">
            Search name or ID
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="perf-search"
              value={searchInput}
              disabled={loading}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (filterMode === "url") applyUrlSearch();
                  else applyLocalFilters();
                }
              }}
              placeholder="e.g. Alice or 2061"
              className="h-9 pl-8"
            />
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={loading}
          onClick={() => {
            if (filterMode === "url") applyUrlSearch();
            else applyLocalFilters();
          }}
        >
          Search
        </Button>
      </div>

      <AdminChartCard
        title="Available vs registered orders"
        subtitle={
          volumeFromDate && volumeToDate
            ? `Daily order counts from ${volumeFromDate} to ${volumeToDate} · Available from daily order list CSV · Registered from system category orders`
            : "Select a date range and apply filters to compare available vs registered orders"
        }
        height={320}
      >
        {volumeLoading && volumeSeries.length === 0 ? (
          <LoadingState message="Loading order volume…" />
        ) : null}
        {volumeError ? <ErrorState message={volumeError} /> : null}
        {!volumeLoading && !volumeError && volumeTotals ? (
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <VolumeStat label="Available orders" value={volumeTotals.availableOrders} />
            <VolumeStat label="Registered orders" value={volumeTotals.registeredOrders} />
            <VolumeStat label="Available files" value={volumeTotals.availableFiles} />
            <VolumeStat label="Registered files" value={volumeTotals.registeredFiles} />
            <VolumeStat label="Completed files" value={volumeTotals.completedFiles} />
          </div>
        ) : null}
        {!volumeError ? <AvailableVsRegisteredOrdersChart data={volumeSeries} /> : null}
      </AdminChartCard>

      {loading ? <LoadingState message="Loading employee performance…" /> : null}

      {!loading && error ? (
        <div className="space-y-3">
          <ErrorState message={error} />
          <Button type="button" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : null}

      {!loading && !error && rows.length === 0 ? (
        <EmptyState message="No employees match. Try a different date range, shift, or search." />
      ) : null}

      {!loading && !error && rows.length > 0 ? (
        <div className="max-h-[min(70vh,640px)] overflow-auto rounded-lg border border-border/70">
          <table className="min-w-full text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-border/70 bg-muted/95 text-[11px] uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_0_var(--border)] backdrop-blur supports-[backdrop-filter]:bg-muted/85">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">ID</th>
                <th className="px-3 py-2 font-medium">Designation</th>
                <th className="px-3 py-2 font-medium text-right">Orders assigned</th>
                <th className="px-3 py-2 font-medium text-right">Assigned files</th>
                <th className="px-3 py-2 font-medium text-right">Files completed</th>
                <th className="px-3 py-2 font-medium text-right">Working time</th>
                <th className="px-3 py-2 font-medium text-right">Standard target</th>
                <th className="px-3 py-2 font-medium text-right">Total gap</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.employeeId} className="border-b border-border/40 last:border-0">
                  <td className="px-3 py-2 font-medium text-foreground">{row.name}</td>
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">{row.employeeId}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.designation}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.ordersAssigned}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.filesAssigned}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.filesCompleted}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatEditTimerSeconds(row.workingTimeSeconds)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatEditTimerSeconds(row.standardTargetSeconds)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatSignedDuration(row.totalGapSeconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function VolumeStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}
