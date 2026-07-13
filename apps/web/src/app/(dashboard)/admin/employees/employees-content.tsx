"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { AdminFilterBar } from "@/components/admin/admin-filter-bar";
import { AdminExportButton } from "@/components/admin/admin-export-button";
import { formatDuration, formatMinutes } from "@/lib/utils";
import { cn } from "@/lib/utils";

interface EmployeeStat {
  employeeKey: string;
  employeeId: string | null;
  name: string;
  designation: string;
  displayName: string;
  designerName: string;
  filesCompleted: number;
  filesSubmittedToQc: number;
  activeFiles: number;
  qcFiles: number;
  qcCompleted: number;
  totalEditSeconds: number;
  totalQcSeconds: number;
  errors: number;
  slowHours: number;
  proActiveHours: number;
  orders: string[];
  activityCount: number;
  paceStatus?: string;
  avgProductionGapMinutes?: number | null;
  reverts?: number;
  corrections?: number;
  wrongFolder?: number;
  overtimeSeconds?: number;
  rosterShift?: string | null;
  roles?: string[];
}

type ShiftOption = { id: string; name: string };
type AdminRangeFilters = { workDate: string; shiftId: string; fromDate?: string; toDate?: string };

function StatCard({ label, value, accent }: { label: string; value: string | number; accent?: "danger" | "success" }) {
  const accentClass =
    accent === "danger" ? "text-danger" : accent === "success" ? "text-success" : "text-foreground";
  return (
    <div className="border border-border/60 rounded-lg p-3 bg-background/40">
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className={cn("text-xl font-semibold tabular-nums", accentClass)}>{value}</div>
    </div>
  );
}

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

export default function AdminEmployeesContent() {
  const searchParams = useSearchParams();
  const filterKey = searchParams.toString();

  const [search, setSearch] = useState("");
  const [employees, setEmployees] = useState<EmployeeStat[]>([]);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [filters, setFilters] = useState<AdminRangeFilters>({ workDate: "", shiftId: "" });
  const [windowRange, setWindowRange] = useState<{ start: string; end: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    const params = new URLSearchParams(filterKey);
    if (search.trim()) params.set("search", search.trim());
    const qs = params.toString();
    const res = await fetch(`/api/analytics/employees${qs ? `?${qs}` : ""}`);
    const data = await res.json();
    setEmployees(data.employees ?? []);
    setShifts(data.shifts ?? []);
    if (data.filters) setFilters(data.filters);
    if (data.window) setWindowRange({ start: data.window.windowStart, end: data.window.windowEnd });
    setLoading(false);
    setRefreshing(false);
  }, [filterKey, search]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [load]);

  useRealtime(load);

  const selectedEmp = employees.find((e) => e.employeeKey === selected);
  const shiftName = shifts.find((s) => s.id === filters.shiftId)?.name;

  const exportRows = useMemo(
    () =>
      employees.map((employee) => [
        employee.name,
        employee.employeeId ?? "",
        employee.roles?.join(" / ") ?? employee.designation,
        employee.activeFiles,
        employee.filesSubmittedToQc,
        employee.filesCompleted,
        employee.slowHours,
        employee.reverts ?? 0,
        employee.overtimeSeconds ?? 0,
        employee.paceStatus ?? "",
      ]),
    [employees]
  );

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Employee Performance"
        description="Shift-scoped workforce productivity, pace, and quality"
        badge={
          <AdminExportButton
            filename={`employees-${filters.workDate || "export"}.csv`}
            headers={[
              "Name",
              "ID",
              "Role",
              "Active",
              "Submitted",
              "QC done",
              "Slow files",
              "Reverts",
              "OT (sec)",
              "Pace",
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
          windowLabel={formatWindowLabel(windowRange?.start, windowRange?.end)}
          onRefresh={() => void load()}
          refreshing={refreshing}
        />
      ) : null}

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          className="pl-10"
          placeholder="Search by name, ID, or designation"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <LoadingState />
      ) : employees.length === 0 ? (
        <EmptyState message="No employee activity in this shift window." />
      ) : (
        <div className="grid xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.65fr)] gap-6">
          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>ID</th>
                    <th>Role</th>
                    <th>Active</th>
                    <th>Submitted</th>
                    <th>QC done</th>
                    <th>Slow files</th>
                    <th>Pace</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((e) => (
                    <tr
                      key={e.employeeKey}
                      onClick={() => setSelected(e.employeeKey)}
                      className={cn(
                        "cursor-pointer",
                        selected === e.employeeKey && "bg-primary-muted/40"
                      )}
                    >
                      <td className="font-medium">
                        {e.employeeId ? (
                          <Link
                            href={`/admin/employees/${e.employeeId}?${filterKey}`}
                            className="hover:text-primary hover:underline"
                          >
                            {e.name}
                          </Link>
                        ) : (
                          e.name
                        )}
                      </td>
                      <td className="font-mono text-xs">{e.employeeId ?? "-"}</td>
                      <td className="text-xs capitalize">{e.roles?.join(" / ") ?? e.designation}</td>
                      <td>{e.activeFiles || "-"}</td>
                      <td>{e.filesSubmittedToQc || "-"}</td>
                      <td>{e.filesCompleted || "-"}</td>
                      <td className={e.slowHours > 0 ? "text-danger" : ""}>{e.slowHours || "-"}</td>
                      <td>
                        {e.paceStatus ? (
                          <StatusBadge status={e.paceStatus === "idle" ? "active" : e.paceStatus} />
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            {!selectedEmp ? (
              <EmptyState message="Select an employee for shift details" />
            ) : (
              <div className="space-y-4">
                <CardHeader className="!mb-0">
                  <CardTitle>{selectedEmp.name}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    {selectedEmp.employeeId ?? "Unregistered"} · {selectedEmp.designation}
                    {selectedEmp.rosterShift ? ` · ${selectedEmp.rosterShift}` : ""}
                  </p>
                </CardHeader>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="Active files" value={selectedEmp.activeFiles} />
                  <StatCard label="Submitted to QC" value={selectedEmp.filesSubmittedToQc} />
                  <StatCard label="QC completed" value={selectedEmp.filesCompleted} />
                  <StatCard label="Orders touched" value={selectedEmp.orders.length} />
                  <StatCard
                    label="Avg edit"
                    value={
                      selectedEmp.filesSubmittedToQc
                        ? formatDuration(
                            Math.round(selectedEmp.totalEditSeconds / selectedEmp.filesSubmittedToQc)
                          )
                        : "-"
                    }
                  />
                  <StatCard
                    label="Avg gap"
                    value={
                      selectedEmp.avgProductionGapMinutes != null
                        ? formatMinutes(selectedEmp.avgProductionGapMinutes)
                        : "-"
                    }
                    accent={
                      selectedEmp.avgProductionGapMinutes != null &&
                      selectedEmp.avgProductionGapMinutes > 0.5
                        ? "danger"
                        : undefined
                    }
                  />
                  <StatCard label="Slow files" value={selectedEmp.slowHours} accent="danger" />
                  <StatCard
                    label="Reverts"
                    value={selectedEmp.reverts ?? 0}
                    accent={(selectedEmp.reverts ?? 0) > 0 ? "danger" : undefined}
                  />
                  <StatCard label="Corrections" value={selectedEmp.corrections ?? 0} />
                  <StatCard
                    label="Overtime"
                    value={
                      selectedEmp.overtimeSeconds
                        ? formatDuration(selectedEmp.overtimeSeconds)
                        : "-"
                    }
                  />
                </div>
                {selectedEmp.errors > 0 && (
                  <div className="text-sm text-danger flex items-center gap-2 p-3 rounded-lg bg-danger-muted border border-danger/20">
                    <StatusBadge status="critical_error" />
                    {selectedEmp.errors} error(s) on files
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
