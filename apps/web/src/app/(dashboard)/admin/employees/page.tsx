"use client";

import { useCallback, useEffect, useState } from "react";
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
import { formatDuration } from "@/lib/utils";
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
}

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

export default function AdminEmployeesPage() {
  const [search, setSearch] = useState("");
  const [employees, setEmployees] = useState<EmployeeStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const q = search ? `?search=${encodeURIComponent(search)}` : "";
    const res = await fetch(`/api/analytics/employees${q}`);
    const data = await res.json();
    setEmployees(data.employees ?? []);
    setLoading(false);
  }, [search]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  useRealtime(load);

  const selectedEmp = employees.find((e) => e.employeeKey === selected);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Employee Performance"
        description="Real employee directory with designer, QC, timing, and error tracking"
      />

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
        <EmptyState message="No real employee records found. Run pnpm db:seed to load the employee directory." />
      ) : (
        <div className="grid xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.65fr)] gap-6">
          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>ID</th>
                    <th>Designation</th>
                    <th>Active</th>
                    <th>Submitted</th>
                    <th>Completed</th>
                    <th>QC</th>
                    <th>Slow</th>
                    <th>Pro-active</th>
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
                      <td className="font-medium">{e.name}</td>
                      <td className="font-mono text-xs">{e.employeeId ?? "-"}</td>
                      <td className="text-xs">{e.designation}</td>
                      <td>{e.activeFiles || "-"}</td>
                      <td>{e.filesSubmittedToQc || "-"}</td>
                      <td>{e.filesCompleted || "-"}</td>
                      <td>{e.qcFiles || "-"}</td>
                      <td>{e.slowHours || "-"}</td>
                      <td>{e.proActiveHours || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            {!selectedEmp ? (
              <EmptyState message="Select an employee for details" />
            ) : (
              <div className="space-y-4">
                <CardHeader className="!mb-0">
                  <CardTitle>{selectedEmp.name}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    {selectedEmp.employeeId ?? "Unregistered"} · {selectedEmp.designation}
                  </p>
                </CardHeader>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="Active files" value={selectedEmp.activeFiles} />
                  <StatCard label="Submitted to QC" value={selectedEmp.filesSubmittedToQc} />
                  <StatCard label="Files completed" value={selectedEmp.filesCompleted} />
                  <StatCard label="QC files" value={selectedEmp.qcFiles} />
                  <StatCard label="Orders worked" value={selectedEmp.orders.length} />
                  <StatCard
                    label="Avg edit"
                    value={
                      selectedEmp.filesSubmittedToQc
                        ? formatDuration(Math.round(selectedEmp.totalEditSeconds / selectedEmp.filesSubmittedToQc))
                        : "-"
                    }
                  />
                  <StatCard
                    label="QC avg"
                    value={
                      selectedEmp.qcCompleted
                        ? formatDuration(Math.round(selectedEmp.totalQcSeconds / selectedEmp.qcCompleted))
                        : "-"
                    }
                  />
                  <StatCard label="Slow reports" value={selectedEmp.slowHours} accent="danger" />
                  <StatCard label="Pro-active reports" value={selectedEmp.proActiveHours} accent="success" />
                  <StatCard label="Errors" value={selectedEmp.errors} accent={selectedEmp.errors ? "danger" : undefined} />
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
