"use client";

import { EmptyState } from "@/components/ui";
import {
  resolveEmployeeWorkState,
  type ShiftEmployeeRow,
  type ShiftEmployeeWorkState,
} from "@/lib/shift-employee-rows";
import { cn, formatDuration } from "@/lib/utils";

export type { ShiftEmployeeRow };

export function displayEmployeeWorkState(
  row: ShiftEmployeeRow,
  nowMs: number
): ShiftEmployeeWorkState {
  return resolveEmployeeWorkState(
    row.activeFileCount,
    row.lastActiveAt ? new Date(row.lastActiveAt) : null,
    row.assignedOrderCount,
    new Date(nowMs)
  );
}

function EmployeePaceBadge({ pace }: { pace: ShiftEmployeeRow["paceStatus"] }) {
  if (!pace) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
        pace === "slow"
          ? "border-danger/30 bg-danger/10 text-danger"
          : "border-success/30 bg-success/10 text-success"
      )}
    >
      {pace}
    </span>
  );
}

export function EmployeeTable({ rows, nowMs }: { rows: ShiftEmployeeRow[]; nowMs: number }) {
  if (rows.length === 0) {
    return <EmptyState message="No employees match this filter" />;
  }

  return (
    <div className="min-w-0">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--border)]">
          <tr className="border-b border-border/60 text-left text-xs text-muted-foreground">
            <th className="bg-card py-2.5 pr-3 font-medium">Name</th>
            <th className="bg-card py-2.5 pr-3 font-medium">ID</th>
            <th className="bg-card py-2.5 pr-3 font-medium">Designation</th>
            <th className="bg-card py-2.5 pr-3 font-medium text-center">Status</th>
            <th className="bg-card py-2.5 pr-3 font-medium text-center">Pace</th>
            <th className="bg-card py-2.5 pr-3 font-medium text-center">Assigned orders</th>
            <th className="bg-card py-2.5 pr-3 font-medium text-center">Active files</th>
            <th className="bg-card py-2.5 pr-3 font-medium text-center">Total done</th>
            <th className="bg-card py-2.5 font-medium text-center">Working time</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const workState = displayEmployeeWorkState(row, nowMs);
            return (
              <tr
                key={`${row.employeeKey}-${row.role}`}
                className="border-b border-border/30 last:border-0"
              >
                <td className="py-2.5 pr-3 font-medium">{row.name}</td>
                <td className="py-2.5 pr-3 tabular-nums text-muted-foreground">
                  {row.employeeId ?? "—"}
                </td>
                <td className="py-2.5 pr-3 text-muted-foreground max-w-[160px] truncate">
                  {row.designation ?? "—"}
                </td>
                <td className="py-2.5 pr-3 text-center">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
                      workState === "working"
                        ? "border-success/30 bg-success/10 text-success"
                        : workState === "idle"
                          ? "border-border/60 bg-muted/30 text-muted-foreground"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-800"
                    )}
                  >
                    {workState}
                  </span>
                </td>
                <td className="py-2.5 pr-3 text-center">
                  <EmployeePaceBadge pace={row.paceStatus} />
                </td>
                <td className="py-2.5 pr-3 text-center tabular-nums">{row.assignedOrderCount}</td>
                <td className="py-2.5 pr-3 text-center tabular-nums">{row.activeFileCount}</td>
                <td className="py-2.5 pr-3 text-center tabular-nums">{row.totalFilesWorked}</td>
                <td className="py-2.5 text-center tabular-nums">
                  {formatDuration(row.totalWorkingSeconds)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
