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
  designerName: string;
  filesCompleted: number;
  totalEditSeconds: number;
  errors: number;
  slowHours: number;
  proActiveHours: number;
  orders: Set<string> | string[];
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

  const selectedEmp = employees.find((e) => e.designerName === selected);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Employee Performance"
        description="Designer analytics and drill-down"
      />

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          className="pl-10"
          placeholder="Search by name or ID…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <LoadingState />
      ) : employees.length === 0 ? (
        <EmptyState message="No designer activity recorded yet" />
      ) : (
        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="!p-0 overflow-hidden">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Designer</th>
                  <th>Completed</th>
                  <th>Avg edit</th>
                  <th>Slow hrs</th>
                  <th>Pro-active</th>
                  <th>Errors</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr
                    key={e.designerName}
                    onClick={() => setSelected(e.designerName)}
                    className={cn(
                      "cursor-pointer",
                      selected === e.designerName && "bg-primary-muted/40"
                    )}
                  >
                    <td className="font-medium">{e.designerName}</td>
                    <td>{e.filesCompleted}</td>
                    <td>
                      {e.filesCompleted
                        ? formatDuration(Math.round(e.totalEditSeconds / e.filesCompleted))
                        : "—"}
                    </td>
                    <td>{e.slowHours || "—"}</td>
                    <td>{e.proActiveHours || "—"}</td>
                    <td>{e.errors || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card>
            {!selectedEmp ? (
              <EmptyState message="Select a designer for details" />
            ) : (
              <div className="space-y-4">
                <CardHeader className="!mb-0">
                  <CardTitle>{selectedEmp.designerName}</CardTitle>
                </CardHeader>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="Files completed" value={selectedEmp.filesCompleted} />
                  <StatCard
                    label="Orders worked"
                    value={
                      Array.isArray(selectedEmp.orders)
                        ? selectedEmp.orders.length
                        : selectedEmp.orders.size
                    }
                  />
                  <StatCard label="Slow hours (net)" value={selectedEmp.slowHours} accent="danger" />
                  <StatCard label="Pro-active hours" value={selectedEmp.proActiveHours} accent="success" />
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
