"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { shiftCodeFromHour } from "@/lib/weekly-shift-roster-import";
import { WEEKLY_SHIFT_BY_EMPLOYEE_ID } from "@/lib/weekly-shift-roster";
import type { TeamAssignmentEmployee } from "@/components/orders/team-assignment-panel";

const SHIFT_CODES = ["A", "B", "C"] as const;
type ShiftCode = (typeof SHIFT_CODES)[number];

function employeeShiftLabel(employee: TeamAssignmentEmployee): string {
  return employee.weeklyShiftLabel ?? WEEKLY_SHIFT_BY_EMPLOYEE_ID[employee.employeeId] ?? "";
}

function parseShiftCode(employee: TeamAssignmentEmployee): ShiftCode | null {
  const label = employeeShiftLabel(employee);
  const match = label.match(/Shift\s+([ABC])/i);
  return match ? (match[1].toUpperCase() as ShiftCode) : null;
}

function optionMatches(employee: TeamAssignmentEmployee, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const compactQuery = q.replace(/[^a-z0-9]/g, "");
  return [
    employee.assignmentName,
    employee.name,
    employee.employeeId,
    employee.designation,
    employeeShiftLabel(employee),
  ].some((value) => {
    const normalized = value.toLowerCase();
    return normalized.includes(q) || normalized.replace(/[^a-z0-9]/g, "").includes(compactQuery);
  });
}

function resolveCurrentShiftCode(): ShiftCode {
  return shiftCodeFromHour(new Date().getHours());
}

function employeeRowKey(employee: TeamAssignmentEmployee): string {
  return `${employee.employeeId}:${employee.assignmentName}`;
}

export function EmployeeAssignDropdown({
  employees,
  assignedNames,
  placeholder,
  onAssign,
  disabled = false,
  className,
}: {
  employees: TeamAssignmentEmployee[];
  assignedNames: string[];
  placeholder: string;
  onAssign: (assignmentNames: string[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const currentShiftCode = useMemo(() => resolveCurrentShiftCode(), []);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [shiftFilter, setShiftFilter] = useState<ShiftCode>(currentShiftCode);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(
    () =>
      employees
        .filter((employee) => parseShiftCode(employee) === shiftFilter)
        .filter((employee) => optionMatches(employee, query))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees, shiftFilter, query]
  );

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  function toggleSelection(key: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function handleAssignSelected() {
    const names: string[] = [];
    for (const employee of employees) {
      const key = employeeRowKey(employee);
      if (selected.has(key) && !assignedNames.includes(employee.assignmentName)) {
        names.push(employee.assignmentName);
      }
    }
    if (names.length === 0) return;
    onAssign(names);
    setSelected(new Set());
    setQuery("");
    setOpen(false);
  }

  return (
    <div ref={rootRef} className={cn("flex items-center gap-2", className)}>
      <div className="relative min-w-0 flex-1">
        <div
          className={cn(
            "flex h-9 items-center gap-1 rounded-md border bg-background px-2 transition-colors",
            open ? "border-primary/40 ring-1 ring-primary/15" : "border-border/70",
            disabled && "opacity-60"
          )}
        >
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            disabled={disabled}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
          />
          <button
            type="button"
            disabled={disabled}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted/50"
            aria-label="Toggle employee list"
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </button>
        </div>

        {open && !disabled ? (
          <div className="absolute bottom-[calc(100%+4px)] left-0 right-0 z-20 overflow-hidden rounded-lg border border-border/70 bg-card shadow-lg">
            <div className="border-b border-border/60 bg-muted/10 px-2 py-1.5">
              <div className="flex flex-wrap gap-1">
                {SHIFT_CODES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setShiftFilter(code)}
                    className={cn(
                      "inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                      shiftFilter === code
                        ? "border-primary/35 bg-primary/10 text-primary"
                        : "border-border/60 bg-background text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Shift {code}
                    {code === currentShiftCode ? (
                      <span className="font-normal opacity-80">(Current)</span>
                    ) : null}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {filtered.length} on Shift {shiftFilter}
                {selected.size > 0 ? ` · ${selected.size} selected` : ""}
              </p>
            </div>
            <ul className="tap-list-scroll max-h-36 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <li className="px-3 py-3 text-center text-xs text-muted-foreground">
                  No matches on Shift {shiftFilter}.
                </li>
              ) : (
                filtered.map((employee) => {
                  const key = employeeRowKey(employee);
                  const alreadyAssigned = assignedNames.includes(employee.assignmentName);
                  const checked = selected.has(key);
                  return (
                    <li key={key}>
                      <label
                        className={cn(
                          "flex cursor-pointer items-start gap-2 px-2.5 py-1.5 transition-colors",
                          alreadyAssigned ? "cursor-not-allowed opacity-50" : "hover:bg-muted/40",
                          checked && !alreadyAssigned && "bg-primary/5"
                        )}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-border text-primary focus:ring-primary"
                          checked={checked}
                          disabled={alreadyAssigned}
                          onChange={(e) => toggleSelection(key, e.target.checked)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-foreground">
                              {employee.name}
                            </span>
                            {alreadyAssigned ? (
                              <span className="shrink-0 text-[10px] font-medium text-emerald-700">
                                Assigned
                              </span>
                            ) : null}
                            {employee.weeklyShiftRealtime ? (
                              <span className="shrink-0 rounded bg-emerald-100 px-1 py-px text-[10px] font-medium text-emerald-700">
                                Live
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                            {employee.employeeId} · {employee.designation}
                            {employee.activeFileCount > 0
                              ? ` · ${employee.activeFileCount} active files`
                              : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        ) : null}
      </div>

      <Button
        type="button"
        size="sm"
        disabled={disabled || selected.size === 0}
        onClick={handleAssignSelected}
        className="shrink-0"
      >
        Assign
      </Button>
    </div>
  );
}
