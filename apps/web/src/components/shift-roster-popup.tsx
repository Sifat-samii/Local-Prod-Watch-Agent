"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { LoadingState } from "@/components/ui";
import { clientFetchJson } from "@/lib/client-fetch";
import { cn } from "@/lib/utils";
import type {
  RosterGridView,
  RosterShiftColumn,
  RosterShiftSection,
} from "@/lib/weekly-shift-roster-import";

function DesignationSection({
  section,
  highlighted,
}: {
  section: RosterShiftSection;
  highlighted: boolean;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-0.5">
        <span className="text-xs text-muted-foreground">{section.label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">({section.count})</span>
      </div>
      <div className="space-y-2">
        {section.employees.map((employee) => (
          <div key={employee.employeeId}>
            {employee.sourceNote && (
              <p className="mb-1 px-1 text-[11px] italic text-muted-foreground">{employee.sourceNote}</p>
            )}
            <div
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background px-3 py-2 text-sm",
                highlighted && "border-primary/20 bg-primary/[0.03]"
              )}
            >
              <span className="min-w-0 truncate">{employee.name}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                {employee.employeeId}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ShiftColumnCard({
  column,
  highlighted,
}: {
  column: RosterShiftColumn;
  highlighted: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-w-[220px] flex-1 flex-col overflow-hidden rounded-xl border border-border/70 bg-card",
        highlighted && "border-primary/35 ring-1 ring-primary/15"
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3",
          highlighted ? "bg-primary/8" : "bg-background/70"
        )}
      >
        <div className="min-w-0">
          <h3
            className={cn(
              "text-sm font-semibold truncate",
              highlighted ? "text-primary" : "text-foreground"
            )}
          >
            {column.shortName}
          </h3>
          <p className="text-[11px] text-muted-foreground truncate mt-0.5">{column.header}</p>
        </div>
        <span className="shrink-0 rounded-full border border-border/70 bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground tabular-nums">
          {column.totalCount} {column.totalCount === 1 ? "employee" : "employees"}
        </span>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 max-h-[58vh]">
        {column.sections.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No employees assigned</p>
        ) : (
          column.sections.map((section) => (
            <DesignationSection
              key={section.bucket}
              section={section}
              highlighted={highlighted}
            />
          ))
        )}
      </div>
    </div>
  );
}

function RosterColumns({ grid }: { grid: RosterGridView }) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border/70 bg-background/80 px-4 py-2.5 text-center text-xs font-semibold text-foreground">
        {grid.weekTitle}
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {grid.shifts.map((column) => (
          <ShiftColumnCard
            key={column.code}
            column={column}
            highlighted={grid.currentShiftCode === column.code}
          />
        ))}
      </div>
    </div>
  );
}

export function ShiftRosterPopup({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [grid, setGrid] = useState<RosterGridView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const result = await clientFetchJson<RosterGridView>("/api/shift-roster/grid");
    setLoading(false);
    if (result.ok) {
      setGrid(result.data);
    } else {
      setGrid(null);
      setError(result.error);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shift-roster-title"
        className="relative w-full max-w-6xl card p-5 shadow-elevated animate-slide-up max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 id="shift-roster-title" className="text-lg font-semibold text-foreground">
              Shift roster
            </h2>
            {grid && (
              <p className="text-xs text-muted-foreground mt-1">
                Current shift highlighted · Week {grid.weekLabel}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:text-foreground hover:bg-card border border-transparent hover:border-border/60 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && <LoadingState message="Loading shift roster…" />}
        {!loading && error && (
          <p className="text-sm text-muted-foreground py-6 text-center">{error}</p>
        )}
        {!loading && grid && <RosterColumns grid={grid} />}
      </div>
    </div>
  );
}
