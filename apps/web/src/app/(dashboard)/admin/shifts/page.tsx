"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  PerformanceArrow,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { formatMinutes } from "@/lib/utils";

export default function AdminShiftsPage() {
  const [report, setReport] = useState<{
    shift: { name: string };
    performances: Array<{
      id: string;
      designerName: string;
      hourStart: string;
      filesCompleted: number;
      totalAvgMinutes: number;
      totalInProgressMin: number;
      status: string;
      complexEditExcused: boolean;
      fileDetails: string | null;
    }>;
    buckets: Array<{ label: string; start: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const res = await fetch("/api/performance/hourly");
    const data = await res.json();
    setReport(data.report);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(load);

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Shift Overview"
        description={`View-only Shift Incharge hourly data · ${report?.shift.name ?? "—"}`}
      />

      {!report || report.performances.length === 0 ? (
        <EmptyState message="No hourly performance data for current shift" />
      ) : (
        <Card className="!p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Hour</th>
                  <th>Designer</th>
                  <th>Files</th>
                  <th>Total avg</th>
                  <th>In progress</th>
                  <th>Status</th>
                  <th>Complex edit excused</th>
                  <th>Per-file</th>
                </tr>
              </thead>
              <tbody>
                {report.performances.map((row) => {
                  const bucket = report.buckets.find(
                    (b) => new Date(b.start).getTime() === new Date(row.hourStart).getTime()
                  );
                  const details = row.fileDetails ? JSON.parse(row.fileDetails) : [];
                  const emphasize = row.status === "active" || row.status === "pro_active";
                  return (
                    <tr key={row.id}>
                      <td className="font-mono text-xs">{bucket?.label ?? new Date(row.hourStart).toLocaleTimeString()}</td>
                      <td className="font-medium">{row.designerName}</td>
                      <td>{row.filesCompleted}</td>
                      <td>{formatMinutes(row.totalAvgMinutes)}</td>
                      <td>{formatMinutes(row.totalInProgressMin)}</td>
                      <td><StatusBadge status={row.status} /></td>
                      <td>{row.complexEditExcused ? "Yes" : "—"}</td>
                      <td>
                        {details.map((f: { fileName: string; arrow: string }, i: number) => (
                          <div key={i} className="text-xs flex gap-1 items-center">
                            <PerformanceArrow arrow={f.arrow} emphasize={emphasize} />
                            <span className="truncate max-w-[120px]">{f.fileName}</span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
