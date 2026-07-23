"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
} from "@/components/ui";
import { formatMinutes } from "@/lib/utils";
import type { EmployeeDashboardResponse } from "@/lib/employee-portal";

function KpiCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-border/60 bg-card p-4 shadow-sm">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function EmployeeDashboardPage() {
  const [data, setData] = useState<EmployeeDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/employee/dashboard");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load dashboard");
      setData(json.dashboard);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  if (loading && !data) return <LoadingState message="Loading your dashboard…" />;
  if (error && !data) return <ErrorState message={error} />;
  if (!data) return <EmptyState message="No dashboard data available." />;

  const issues = data.kpis.wrongFolder + data.kpis.corrections + data.kpis.reverts;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Dashboard</p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {data.employee.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.employee.designation}
            {data.window
              ? ` · ${data.window.shiftName} · ${data.window.workDate}${data.window.isLive ? " · Live" : ""}`
              : ""}
          </p>
        </div>
        <Link
          href="/employee/tasks"
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-border/60 bg-card px-3 py-2 text-xs font-semibold text-foreground shadow-sm transition hover:border-primary/30 hover:text-primary"
        >
          Open tasks
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Active files" value={String(data.kpis.filesActive)} hint="In your folder now" />
        <KpiCard
          label="Submitted this shift"
          value={String(data.kpis.filesSubmitted)}
          hint={
            data.kpis.avgEditMinutes != null
              ? `Avg edit ${formatMinutes(data.kpis.avgEditMinutes)}`
              : undefined
          }
        />
        <KpiCard
          label="QC completed"
          value={String(data.kpis.filesQcCompleted)}
          hint={
            data.kpis.avgQcMinutes != null
              ? `Avg QC ${formatMinutes(data.kpis.avgQcMinutes)}`
              : undefined
          }
        />
        <KpiCard
          label="Flags / issues"
          value={String(issues)}
          hint={`Wrong ${data.kpis.wrongFolder} · Corr ${data.kpis.corrections} · Rev ${data.kpis.reverts}`}
        />
      </div>

      <section className="rounded-2xl border border-border/60 bg-card shadow-sm">
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Active files</h2>
            <p className="text-xs text-muted-foreground">Currently in your designer or QC folder</p>
          </div>
          {data.kpis.paceStatus ? (
            <span className="rounded-full border border-border/60 bg-muted/30 px-2.5 py-1 text-[11px] font-medium capitalize text-muted-foreground">
              Pace: {data.kpis.paceStatus.replaceAll("_", " ")}
            </span>
          ) : null}
        </div>

        {data.activeFiles.length === 0 ? (
          <div className="p-6">
            <EmptyState message="No active files right now." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border/50 bg-muted/30 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">File</th>
                  <th className="px-4 py-2.5 font-medium">Order</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {data.activeFiles.map((file) => (
                  <tr key={file.workflowItemId} className="border-b border-border/40 last:border-0">
                    <td className="px-4 py-3">
                      <Link
                        href={`/employee/tasks?item=${encodeURIComponent(file.workflowItemId)}`}
                        className="font-medium text-foreground hover:text-primary"
                      >
                        {file.fileName}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{file.orderName}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={file.status} />
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {file.editMinutes != null
                        ? formatMinutes(file.editMinutes)
                        : file.qcMinutes != null
                          ? formatMinutes(file.qcMinutes)
                          : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
