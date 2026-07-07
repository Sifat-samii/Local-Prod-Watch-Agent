"use client";

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { shiftCodeFromHour } from "@/lib/weekly-shift-roster-import";
import { WEEKLY_SHIFT_BY_EMPLOYEE_ID } from "@/lib/weekly-shift-roster";

export type TeamAssignmentEmployee = {
  name: string;
  employeeId: string;
  designation: string;
  assignmentName: string;
  weeklyShiftLabel: string | null;
  weeklyShiftWeek: string | null;
  weeklyShiftStartsAt: string | null;
  weeklyShiftEndsAt: string | null;
  weeklyShiftRealtime: boolean;
  activeFileCount: number;
};

const SHIFT_CODES = ["A", "B", "C"] as const;
type ShiftCode = (typeof SHIFT_CODES)[number];

function formatAssignmentLabel(assignmentName: string): string {
  return assignmentName.replace(/_\d+.*$/, "").replace(/_/g, " ").trim() || assignmentName;
}

function displayAssignmentLabel(
  assignmentName: string,
  options: TeamAssignmentEmployee[]
): string {
  return options.find((employee) => employee.assignmentName === assignmentName)?.name
    ?? formatAssignmentLabel(assignmentName);
}

function employeeShiftLabel(employee: TeamAssignmentEmployee): string {
  return employee.weeklyShiftLabel ?? WEEKLY_SHIFT_BY_EMPLOYEE_ID[employee.employeeId] ?? "";
}

function parseShiftCode(employee: TeamAssignmentEmployee): ShiftCode | null {
  const label = employeeShiftLabel(employee);
  const match = label.match(/Shift\s+([ABC])/i);
  return match ? (match[1].toUpperCase() as ShiftCode) : null;
}

function assignmentOptionMatches(employee: TeamAssignmentEmployee, query: string): boolean {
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

function filterByShiftCode(
  employees: TeamAssignmentEmployee[],
  shiftCode: ShiftCode
): TeamAssignmentEmployee[] {
  return employees.filter((employee) => parseShiftCode(employee) === shiftCode);
}

function formatShiftUntil(value: string | null): string {
  if (!value) return "";
  return new Date(value).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function employeeRowKey(employee: TeamAssignmentEmployee): string {
  return `${employee.employeeId}:${employee.assignmentName}`;
}

function resolveCurrentShiftCode(): ShiftCode {
  return shiftCodeFromHour(new Date().getHours());
}

export function TeamAssignmentPanel({
  designerOptions,
  qcOptions,
  designers,
  qcs,
  onDesignersChange,
  onQcsChange,
}: {
  designerOptions: TeamAssignmentEmployee[];
  qcOptions: TeamAssignmentEmployee[];
  designers: string[];
  qcs: string[];
  onDesignersChange: (names: string[]) => void;
  onQcsChange: (names: string[]) => void;
}) {
  const currentShiftCode = useMemo(() => resolveCurrentShiftCode(), []);
  const [shiftFilter, setShiftFilter] = useState<ShiftCode>(currentShiftCode);
  const [search, setSearch] = useState("");
  const [selectedDesigners, setSelectedDesigners] = useState<Set<string>>(new Set());
  const [selectedQcs, setSelectedQcs] = useState<Set<string>>(new Set());

  const scopedDesigners = useMemo(
    () =>
      filterByShiftCode(designerOptions, shiftFilter)
        .filter((employee) => assignmentOptionMatches(employee, search))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [designerOptions, shiftFilter, search]
  );
  const scopedQcs = useMemo(
    () =>
      filterByShiftCode(qcOptions, shiftFilter)
        .filter((employee) => assignmentOptionMatches(employee, search))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [qcOptions, shiftFilter, search]
  );

  const selectedCount = selectedDesigners.size + selectedQcs.size;

  function toggleSelection(
    set: Dispatch<SetStateAction<Set<string>>>,
    key: string,
    checked: boolean
  ) {
    set((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function handleAssignSelected() {
    const nextDesigners = [...designers];
    for (const employee of designerOptions) {
      const key = employeeRowKey(employee);
      if (selectedDesigners.has(key) && !nextDesigners.includes(employee.assignmentName)) {
        nextDesigners.push(employee.assignmentName);
      }
    }

    const nextQcs = [...qcs];
    for (const employee of qcOptions) {
      const key = employeeRowKey(employee);
      if (selectedQcs.has(key) && !nextQcs.includes(employee.assignmentName)) {
        nextQcs.push(employee.assignmentName);
      }
    }

    onDesignersChange(nextDesigners);
    onQcsChange(nextQcs);
    setSelectedDesigners(new Set());
    setSelectedQcs(new Set());
  }

  function handleShiftChange(code: ShiftCode) {
    setShiftFilter(code);
    setSelectedDesigners(new Set());
    setSelectedQcs(new Set());
  }

  return (
    <div className="tap-panel overflow-hidden rounded-lg border border-border/70 bg-background/50">
      {/* Assigned — compact strip */}
      <div className="grid gap-2 border-b border-border/60 bg-muted/10 px-3 py-2.5 sm:grid-cols-2">
        <AssignedStrip
          title="Designers"
          names={designers}
          lookupOptions={designerOptions}
          onRemove={(name) => onDesignersChange(designers.filter((x) => x !== name))}
        />
        <AssignedStrip
          title="QC"
          names={qcs}
          lookupOptions={qcOptions}
          onRemove={(name) => onQcsChange(qcs.filter((x) => x !== name))}
        />
      </div>

      {/* Shift filters + search */}
      <div className="space-y-2 border-b border-border/60 px-3 py-2.5">
        <div className="flex flex-wrap gap-1">
          {SHIFT_CODES.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => handleShiftChange(code)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                shiftFilter === code
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border/60 bg-background text-muted-foreground hover:text-foreground"
              )}
            >
              Shift {code}
              {code === currentShiftCode && (
                <span className="font-normal text-[11px] opacity-80">(Current shift)</span>
              )}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or ID…"
            className="input-base h-9 py-1 pl-9 text-sm"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {scopedDesigners.length} designers · {scopedQcs.length} QC on Shift {shiftFilter}
        </p>
      </div>

      {/* Picker lists */}
      <div className="grid divide-y divide-border/60 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <PickerColumn
          title="Designers"
          employees={scopedDesigners}
          assigned={designers}
          selected={selectedDesigners}
          onToggle={(employee, checked) =>
            toggleSelection(setSelectedDesigners, employeeRowKey(employee), checked)
          }
          emptyMessage={`No designers on Shift ${shiftFilter}.`}
        />
        <PickerColumn
          title="QC"
          employees={scopedQcs}
          assigned={qcs}
          selected={selectedQcs}
          onToggle={(employee, checked) =>
            toggleSelection(setSelectedQcs, employeeRowKey(employee), checked)
          }
          emptyMessage={`No QC on Shift ${shiftFilter}.`}
        />
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/5 px-3 py-2">
        <span className="text-xs text-muted-foreground">
          {selectedCount === 0 ? "Select to assign" : `${selectedCount} selected`}
        </span>
        <Button type="button" size="sm" disabled={selectedCount === 0} onClick={handleAssignSelected}>
          Assign
        </Button>
      </div>
    </div>
  );
}

function CountBadge({ count }: { count: number }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1.5 text-[11px] font-semibold tabular-nums leading-none",
        count > 0
          ? "border-primary/20 bg-primary/10 text-primary"
          : "border-border/80 bg-white text-foreground/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]"
      )}
    >
      {count}
    </span>
  );
}

function AssignedStrip({
  title,
  names,
  lookupOptions,
  onRemove,
}: {
  title: string;
  names: string[];
  lookupOptions: TeamAssignmentEmployee[];
  onRemove: (name: string) => void;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
          {title}
        </span>
        <CountBadge count={names.length} />
      </div>
      {names.length > 0 ? (
        <div className="tap-assigned-scroll flex max-h-16 flex-wrap gap-1 overflow-y-auto">
          {names.map((name) => (
            <AssignmentChip
              key={name}
              name={displayAssignmentLabel(name, lookupOptions)}
              onRemove={() => onRemove(name)}
            />
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">None assigned</p>
      )}
    </div>
  );
}

function PickerColumn({
  title,
  employees,
  assigned,
  selected,
  onToggle,
  emptyMessage,
}: {
  title: string;
  employees: TeamAssignmentEmployee[];
  assigned: string[];
  selected: Set<string>;
  onToggle: (employee: TeamAssignmentEmployee, checked: boolean) => void;
  emptyMessage: string;
}) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
          {title}
        </span>
        <CountBadge count={employees.length} />
      </div>
      <div className="tap-list-scroll min-h-[9rem] max-h-[12rem] overflow-y-auto px-1.5 pb-1.5">
        {employees.length === 0 ? (
          <p className="px-1 py-4 text-center text-xs text-muted-foreground">{emptyMessage}</p>
        ) : (
          <div className="space-y-0.5">
            {employees.map((employee) => (
              <EmployeePickerRow
                key={employeeRowKey(employee)}
                employee={employee}
                checked={selected.has(employeeRowKey(employee))}
                alreadyAssigned={assigned.includes(employee.assignmentName)}
                onToggle={onToggle}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EmployeePickerRow({
  employee,
  checked,
  alreadyAssigned,
  onToggle,
}: {
  employee: TeamAssignmentEmployee;
  checked: boolean;
  alreadyAssigned: boolean;
  onToggle: (employee: TeamAssignmentEmployee, checked: boolean) => void;
}) {
  const until = formatShiftUntil(employee.weeklyShiftEndsAt);

  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 transition-colors",
        checked
          ? "border-primary/30 bg-primary/5"
          : "border-transparent hover:bg-muted/40",
        alreadyAssigned && "opacity-65"
      )}
    >
      <input
        type="checkbox"
        className="h-4 w-4 shrink-0 rounded border-border text-primary focus:ring-primary"
        checked={checked}
        onChange={(e) => onToggle(employee, e.target.checked)}
      />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium text-foreground">{employee.name}</span>
          {alreadyAssigned && (
            <span className="shrink-0 rounded border border-emerald-200/80 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
              ✓
            </span>
          )}
          {employee.weeklyShiftRealtime && (
            <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
              Live
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {employee.employeeId} · {employee.designation}
          {until ? ` · until ${until}` : ""}
        </span>
      </span>
      <span
        className={cn(
          "shrink-0 text-right text-xs font-medium tabular-nums whitespace-nowrap",
          employee.activeFileCount > 0 ? "text-primary" : "text-muted-foreground"
        )}
      >
        {employee.activeFileCount} active files
      </span>
    </label>
  );
}

function AssignmentChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded border border-primary/15 bg-primary-muted px-2 py-0.5 text-xs font-medium text-primary">
      <span className="truncate">{name}</span>
      <button
        type="button"
        onClick={onRemove}
        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[10px] leading-none hover:bg-primary/20"
        aria-label={`Remove ${name}`}
      >
        ×
      </button>
    </span>
  );
}
