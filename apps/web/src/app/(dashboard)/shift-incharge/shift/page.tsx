"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  ProgressBar,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { isQcCompletedItem } from "@/lib/order-progress";
import { DeleteOrderButton } from "@/components/delete-order-dialog";

export default function ShiftDashboardPage() {
  const [data, setData] = useState<{
    recentEvents: Array<{ id: string; eventType: string; fileName: string; occurredAt: string; order: { folderName: string } }>;
    flags: Array<{ id: string; flagType: string; details: string; fileName: string | null; order: { folderName: string } }>;
    orders: Array<{ id: string; folderName: string; folderPath: string; status: string; totalImageCount: number; workflowItems: Array<{ status: string }> }>;
    employees: Array<{
      employeeKey: string;
      employeeId: string | null;
      name: string;
      designation: string;
      activeFiles: number;
      filesSubmittedToQc: number;
      filesCompleted: number;
      qcFiles: number;
      slowHours: number;
      proActiveHours: number;
      activityCount: number;
    }>;
    currentShift: { name: string } | null;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const initialLoadRef = useRef(true);

  const load = useCallback(async () => {
    const isInitial = initialLoadRef.current;
    if (isInitial) setLoading(true);
    else setRefreshing(true);

    const res = await fetch("/api/analytics/shift");
    if (!res.ok) {
      setError("Failed to load shift data");
      if (isInitial) setLoading(false);
      else setRefreshing(false);
      return;
    }
    setData(await res.json());
    if (isInitial) {
      setLoading(false);
      initialLoadRef.current = false;
    } else {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(load);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <EmptyState message="No data" />;

  return (
    <div className="space-y-8 animate-fade-in">
      <PageHeader
        title="Shift Dashboard"
        description={`Current shift: ${data.currentShift?.name ?? "Unknown"}`}
        badge={
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-success-muted text-success border border-success/20">
            <span
              className={`w-1.5 h-1.5 rounded-full bg-success ${refreshing ? "animate-ping" : "animate-pulse"}`}
            />
            {refreshing ? "Updating…" : "Live"}
          </span>
        }
      />

      <section>
        <CardHeader className="mb-3">
          <CardTitle>Orders</CardTitle>
        </CardHeader>
        {data.orders.length === 0 ? (
          <EmptyState message="No registered orders" />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.orders.map((o) => {
              const completed = o.workflowItems.filter(isQcCompletedItem).length;
              const pct = o.totalImageCount ? Math.round((completed / o.totalImageCount) * 100) : 0;
              return (
                <Card key={o.id} className="flex justify-between gap-3 !p-4">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{o.folderName}</div>
                    <div className="text-xs text-muted-foreground font-mono truncate mt-0.5">{o.folderPath}</div>
                    <div className="mt-2">
                      <StatusBadge status={o.status} />
                    </div>
                    <div className="mt-3 space-y-1.5">
                      <div className="flex justify-between text-xs text-muted">
                        <span>{completed}/{o.totalImageCount} completed</span>
                        <span className="font-medium text-foreground">{pct}%</span>
                      </div>
                      <ProgressBar value={pct} />
                    </div>
                  </div>
                  <DeleteOrderButton
                    orderId={o.id}
                    folderName={o.folderName}
                    onDeleted={load}
                  />
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <CardHeader className="mb-3">
          <CardTitle>Employee Overview</CardTitle>
        </CardHeader>
        {data.employees.filter((employee) => employee.activityCount > 0).length === 0 ? (
          <EmptyState message="No employee activity recorded in the current data set" />
        ) : (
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
                    <th>Pace</th>
                  </tr>
                </thead>
                <tbody>
                  {data.employees
                    .filter((employee) => employee.activityCount > 0)
                    .slice(0, 20)
                    .map((employee) => (
                      <tr key={employee.employeeKey}>
                        <td className="font-medium">{employee.name}</td>
                        <td className="font-mono text-xs">{employee.employeeId ?? "-"}</td>
                        <td className="text-xs">{employee.designation}</td>
                        <td>{employee.activeFiles || "-"}</td>
                        <td>{employee.filesSubmittedToQc || "-"}</td>
                        <td>{employee.filesCompleted || "-"}</td>
                        <td>{employee.qcFiles || "-"}</td>
                        <td>
                          {employee.slowHours > 0 ? (
                            <StatusBadge status="slow" />
                          ) : employee.proActiveHours > 0 ? (
                            <StatusBadge status="pro_active" />
                          ) : (
                            <StatusBadge status="active" />
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </section>

      <section>
        <CardHeader className="mb-3">
          <CardTitle>Flags & Errors</CardTitle>
        </CardHeader>
        {data.flags.length === 0 ? (
          <EmptyState message="No flags — all clear" />
        ) : (
          <div className="space-y-2">
            {data.flags.map((f) => (
              <div key={f.id} className="card !p-4 border-danger/25 bg-danger-muted/50">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge status={f.flagType} />
                  <span className="text-sm text-muted">{f.order.folderName}</span>
                </div>
                <p className="mt-2 text-sm">{f.details}</p>
                {f.fileName && <p className="text-xs font-mono text-muted-foreground mt-1">{f.fileName}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      <Card className="!p-0 overflow-hidden">
        <CardHeader className="p-5 pb-0">
          <CardTitle>Recent Activity</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto mt-4">
          <table className="table-base">
            <thead>
              <tr>
                <th>Time</th>
                <th>Order</th>
                <th>Event</th>
                <th>File</th>
              </tr>
            </thead>
            <tbody>
              {data.recentEvents.map((e) => (
                <tr key={e.id}>
                  <td className="text-xs text-muted-foreground">{new Date(e.occurredAt).toLocaleTimeString()}</td>
                  <td className="font-medium">{e.order.folderName}</td>
                  <td><StatusBadge status={e.eventType} /></td>
                  <td className="font-mono text-xs truncate max-w-[200px]">{e.fileName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
