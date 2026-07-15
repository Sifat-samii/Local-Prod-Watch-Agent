"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card, EmptyState, ErrorState, LoadingState, useRealtime } from "@/components/ui";
import {
  EmployeeTable,
  type ShiftEmployeeRow,
} from "@/components/shift-dashboard/employee-table";

const EMPLOYEE_TABLE_REALTIME_EVENTS = [
  "activity_instant",
  "activity_deferred",
  "order_created",
  "order_updated",
  "order_deleted",
  "overtime_updated",
  "shift_roster_updated",
] as const;

type ShiftDashboardEmployeesResponse = {
  employees?: ShiftEmployeeRow[];
  error?: string;
};

export function AdminShiftEmployeePanel() {
  const [rows, setRows] = useState<ShiftEmployeeRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (silent = false) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    if (!silent) setLoading(true);
    try {
      const response = await fetch("/api/shift-dashboard?filter=all", {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = (await response.json()) as ShiftDashboardEmployeesResponse;
      if (!response.ok) {
        setError(body.error ?? "Failed to load employees");
        if (!silent) setRows(null);
        return;
      }
      if (!controller.signal.aborted) {
        setRows(body.employees ?? []);
        setError("");
      }
    } catch (loadError) {
      if (loadError instanceof Error && loadError.name === "AbortError") return;
      setError("Failed to load employees");
      if (!silent) setRows(null);
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => requestRef.current?.abort();
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useRealtime(() => void load(true), { eventTypes: EMPLOYEE_TABLE_REALTIME_EVENTS });

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border/60 px-4 py-3">
        <h3 className="text-sm font-semibold text-foreground">Employees</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Live floor status for the current shift roster and active assignments.
        </p>
      </div>
      <div className="max-h-[720px] overflow-auto px-4 pb-4">
        {loading && !rows ? (
          <div className="pt-4">
            <LoadingState message="Loading employees…" />
          </div>
        ) : error && !rows ? (
          <div className="pt-4">
            <ErrorState message={error} />
          </div>
        ) : !rows || rows.length === 0 ? (
          <div className="pt-4">
            <EmptyState message="No employees on the current shift floor" />
          </div>
        ) : (
          <EmployeeTable rows={rows} nowMs={nowMs} />
        )}
      </div>
    </Card>
  );
}
