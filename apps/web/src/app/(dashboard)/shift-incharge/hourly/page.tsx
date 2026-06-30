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
}

interface HourlyReport {
  shift: { name: string };
  performances: HourlyRow[];
  buckets: Array<{ label: string; start: string }>;
}

export default function ShiftInchargeHourlyPage() {
  const [report, setReport] = useState<HourlyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/performance/hourly");
    const data = await res.json();
    setReport(data.report);
    setLoading(false);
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

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Hourly Report"
        description={report?.shift.name ? `Current shift: ${report.shift.name}` : "Current shift"}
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
                  <th>Complex edit</th>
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
                      <td className="font-mono text-xs">
                        {bucket?.label ?? new Date(row.hourStart).toLocaleTimeString()}
                      </td>
                      <td className="font-medium">{row.designerName}</td>
                      <td>{row.filesCompleted}</td>
                      <td>{formatMinutes(row.totalAvgMinutes)}</td>
                      <td>{formatMinutes(row.totalInProgressMin)}</td>
                      <td><StatusBadge status={row.status} /></td>
                      <td>
                        <label className="inline-flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-current"
                            checked={row.complexEditExcused}
                            disabled={savingId === row.id}
                            onChange={(e) => setComplexEdit(row, e.target.checked)}
                          />
                          {savingId === row.id ? "Saving" : row.complexEditExcused ? "Excused" : "Not excused"}
                        </label>
                      </td>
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
