"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronLeft,
  FileStack,
  Layers,
  Timer,
  Upload,
  Users,
} from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  ProgressBar,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { cn, formatDuration } from "@/lib/utils";
import { clientFetchJson } from "@/lib/client-fetch";
import { formatWorkflowStatusLabel } from "@/lib/order-progress";
import {
  resolveEmployeeWorkState,
  type ShiftEmployeeWorkState,
} from "@/lib/shift-employee-rows";

type ShiftDashboardFilter =
  | "all"
  | "all_active"
  | "active"
  | "registered_this_shift"
  | "from_last_shift"
  | "priority"
  | "has_issues";

type MainTab = "orders" | "employees";
type MetricsTab = MainTab | "file_status";

type HandoffType = "none" | "continuing_only" | "handoff_only" | "mixed";

interface EmployeeContribution {
  employeeKey: string;
  name: string;
  role: "designer" | "qc";
  scenario: "continuing" | "handoff";
  assignedAt: string;
  activeProduction: number;
  activeQc: number;
  completedThisShift: number;
  submittedThisShift: number;
}

interface OrderMilestones {
  assignedShift: string | null;
  registeredAt: string;
  currentStatus: string;
  startedAt: string | null;
  qcCompletedAt: string | null;
  finalQcCompletedAt: string | null;
  readyToUploadAt: string | null;
}

interface OrderRow {
  orderId: string;
  folderName: string;
  mainOrderId: string | null;
  mainFolderName: string | null;
  clientName: string | null;
  imageCategory: string | null;
  status: string;
  isPriority: boolean;
  registeredAt: string;
  originShift: { id: string | null; name: string | null };
  isCarryover: boolean;
  registeredThisShift: boolean;
  handoffType: HandoffType;
  flagCount: number;
  hasIssues: boolean;
  totalImageCount: number;
  qcProgress: number;
  statusCounts: Record<string, number>;
  continuingFromPriorShift: EmployeeContribution[];
  pickedUpThisShift: EmployeeContribution[];
  assignedDesigners: string[];
  assignedQcs: string[];
  milestones: OrderMilestones;
}

interface MainOrderGroup {
  mainOrderId: string | null;
  mainFolderName: string | null;
  clientName: string | null;
  isOrphan: boolean;
  isPriority: boolean;
  status: string;
  qcProgress: number;
  totalImageCount: number;
  statusCounts: Record<string, number>;
  flagCount: number;
  hasIssues: boolean;
  assignedDesigners: string[];
  assignedQcs: string[];
  milestones: OrderMilestones;
  display: {
    primary: string;
    badges: string[];
    qcProgress: number;
    allQcComplete: boolean;
    allFinalQcComplete: boolean;
    allFinalQcCompleted: boolean;
    hasAnyFinalQc: boolean;
    readyToUpload: boolean;
  };
  categories: OrderRow[];
}

interface RosterWeekSummary {
  weekLabel: string;
  weekStart: string;
  weekEnd: string;
  employeeCount: number;
  byShift: { A: number; B: number; C: number };
  onDutyToday: number;
  currentShiftCode: string;
  currentShiftName: string;
}

interface ShiftDashboardData {
  shift: {
    id: string;
    name: string;
    floorShiftName?: string;
    rosterWeekLabel?: string | null;
    windowStart: string;
    windowEnd: string;
    workDate: string;
    previousShift: { name: string; windowStart: string; windowEnd: string };
  };
  roster: {
    activeWeekLabel: string | null;
    nextWeekLabel: string | null;
    updatedAt: string | null;
    active: RosterWeekSummary | null;
    next: RosterWeekSummary | null;
  };
  filter: ShiftDashboardFilter;
  kpiGroups: {
    fileStatus: {
      inProgress: number;
      needQc: number;
      qcInProgress: number;
      needCorrection: number;
      completedThisShift: number;
    };
    orders: {
      activeMainOrders: number;
      activeOrders: number;
      activeOrdersFiltered: number;
      carryoverOrders: number;
      registeredThisShift: number;
      mixedHandoffOrders: number;
      closedCategoryOrders: number;
      closedMainOrders: number;
    };
    employees: {
      totalThisShift: number;
      designersThisShift: number;
      qcThisShift: number;
      continuingFromPriorShift: number;
      handoffThisShift: number;
      onOvertime: number;
      slowActive: number;
      proactiveActive: number;
      qcSlowActive: number;
      qcProactiveActive: number;
      designerWorking: number;
      designerIdle: number;
      designerUnassigned: number;
      qcWorking: number;
      qcIdle: number;
      qcUnassigned: number;
      rosterOnDuty: number;
      rosterShiftA: number;
      rosterShiftB: number;
      rosterShiftC: number;
    };
  };
  carryoverSummary: {
    orderCount: number;
    continuingOnly: number;
    handoffOnly: number;
    mixed: number;
  };
  orders: OrderRow[];
  mainOrderGroups: MainOrderGroup[];
  employees: ShiftEmployeeRow[];
  generatedAt?: string;
  team: Array<{
    employeeKey: string;
    name: string;
    role: string;
    scenario: string;
    activeProduction: number;
    activeQc: number;
    completedThisShift: number;
    submittedThisShift: number;
    orderCount: number;
  }>;
  issues: Array<{
    id: string;
    kind: string;
    severity: string;
    title: string;
    details: string;
    orderFolderName: string;
    createdAt: string;
  }>;
  activity: Array<{
    id: string;
    eventType: string;
    fileName: string;
    occurredAt: string;
    orderFolderName: string | null;
  }>;
  overtimeSummary: {
    active: Array<{
      id: string;
      employeeName: string;
      status: string;
      startMode: string;
      scheduledEndAt: string;
      totalProductionSeconds: number;
      totalQcSeconds: number;
      totalOvertimeSeconds: number;
      activities: Array<{ orderFolderName: string | null; fileName: string | null; isLive: boolean }>;
    }>;
    pendingApproval: Array<{
      id: string;
      employeeName: string;
      status: string;
      totalOvertimeSeconds: number;
      activities: Array<{ orderFolderName: string | null; fileName: string | null; isLive: boolean }>;
    }>;
    approvedCount: number;
  };
}

interface ShiftEmployeeRow {
  employeeKey: string;
  employeeId: string | null;
  name: string;
  designation: string | null;
  role: "designer" | "qc";
  workState: ShiftEmployeeWorkState;
  paceStatus: "slow" | "active" | null;
  lastActiveAt: string | null;
  activeFileCount: number;
  totalFilesWorked: number;
  totalWorkingSeconds: number;
  assignedOrderCount: number;
}

const FILTER_OPTIONS: { value: ShiftDashboardFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "registered_this_shift", label: "Registered this shift" },
  { value: "from_last_shift", label: "From last shift" },
  { value: "priority", label: "Priority" },
  { value: "has_issues", label: "Has issues" },
];

function KpiCard({
  label,
  value,
  sub,
  accent,
  className,
}: {
  label: string;
  value: number | string;
  sub?: string;
  accent?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-border/60 bg-card p-2 sm:p-3 h-full min-h-[88px] min-w-0 flex flex-col justify-center",
        className
      )}
    >
      <div className="text-[10px] sm:text-[11px] font-medium text-muted-foreground leading-tight mb-1 line-clamp-2">
        {label}
      </div>
      <div className={cn("text-lg sm:text-xl lg:text-2xl font-semibold tabular-nums", accent)}>
        {value}
      </div>
      {sub && (
        <div className="text-[9px] sm:text-[10px] text-muted-foreground mt-1 leading-snug line-clamp-2">
          {sub}
        </div>
      )}
    </div>
  );
}

function KpiTripleMetricCard({
  title,
  unassignedLabel,
  idleLabel,
  workingLabel,
  unassignedValue,
  idleValue,
  workingValue,
}: {
  title: string;
  unassignedLabel: string;
  idleLabel: string;
  workingLabel: string;
  unassignedValue: number;
  idleValue: number;
  workingValue: number;
}) {
  const metricLabelClassName =
    "w-full text-center text-[10px] font-medium leading-tight line-clamp-2 break-words";

  return (
    <div className="rounded-lg border border-border/60 bg-card p-2 sm:p-3 h-full min-h-[96px] min-w-0 flex flex-col justify-center">
      <div className="text-[10px] sm:text-[11px] font-medium text-muted-foreground leading-tight mb-1.5 line-clamp-2">
        {title}
      </div>
      <div className="grid grid-cols-3 gap-1.5 min-w-0 w-full">
        <div className="flex min-w-0 flex-col items-center justify-center rounded-md border border-border/60 bg-muted/20 px-1 py-1.5">
          <div className={cn(metricLabelClassName, "text-muted-foreground")}>{unassignedLabel}</div>
          <div className="text-base sm:text-lg font-semibold tabular-nums text-muted-foreground">
            {unassignedValue}
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center rounded-md border border-border/60 bg-muted/30 px-1 py-1.5">
          <div className={cn(metricLabelClassName, "text-foreground/70")}>{idleLabel}</div>
          <div className="text-base sm:text-lg font-semibold tabular-nums text-foreground">
            {idleValue}
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-center justify-center rounded-md border border-success/30 bg-success/10 px-1 py-1.5">
          <div className={cn(metricLabelClassName, "text-success/80")}>{workingLabel}</div>
          <div className="text-base sm:text-lg font-semibold tabular-nums text-success">
            {workingValue}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiDualMetricCard({
  title,
  leftLabel,
  rightLabel,
  leftValue,
  rightValue,
  tone = "pace",
}: {
  title: string;
  leftLabel: string;
  rightLabel: string;
  leftValue: number;
  rightValue: number;
  tone?: "pace" | "status";
}) {
  const leftBoxClassName =
    tone === "pace"
      ? "border-danger/25 bg-danger/5"
      : "border-border/60 bg-muted/30";
  const rightBoxClassName =
    tone === "pace" ? "border-success/25 bg-success/5" : "border-success/30 bg-success/10";
  const leftLabelClassName = tone === "pace" ? "text-danger/80" : "text-success/80";
  const rightLabelClassName = "text-success/80";
  const leftValueClassName = tone === "pace" ? "text-danger" : "text-foreground";
  const rightValueClassName = "text-success";
  const metricLabelClassName =
    "w-full text-center text-[10px] font-medium leading-tight line-clamp-2 break-words";

  return (
    <div className="rounded-lg border border-border/60 bg-card p-2 sm:p-3 h-full min-h-[96px] min-w-0 flex flex-col justify-center">
      <div className="text-[10px] sm:text-[11px] font-medium text-muted-foreground leading-tight mb-1.5 line-clamp-2">
        {title}
      </div>
      <div className="grid grid-cols-2 gap-1.5 min-w-0 w-full">
        <div
          className={cn(
            "flex min-w-0 flex-col items-center justify-center rounded-md border px-1.5 py-1.5",
            leftBoxClassName
          )}
        >
          <div className={cn(metricLabelClassName, leftLabelClassName)}>{leftLabel}</div>
          <div className={cn("text-base sm:text-lg font-semibold tabular-nums", leftValueClassName)}>
            {leftValue}
          </div>
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-col items-center justify-center rounded-md border px-1.5 py-1.5",
            rightBoxClassName
          )}
        >
          <div className={cn(metricLabelClassName, rightLabelClassName)}>{rightLabel}</div>
          <div className={cn("text-base sm:text-lg font-semibold tabular-nums", rightValueClassName)}>
            {rightValue}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiMetricsRow({
  children,
  wrap = false,
}: {
  children: React.ReactNode;
  wrap?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-stretch gap-2 sm:gap-3 w-full min-w-0",
        wrap ? "flex-wrap" : "flex-nowrap"
      )}
    >
      {children}
    </div>
  );
}

function KpiMetricsCell({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 min-w-[6.5rem] basis-0">{children}</div>;
}

function KpiMetricsWideCell({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 min-w-[10.5rem] basis-0">{children}</div>;
}

function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("rounded-md bg-muted/15", className)} />;
}

function ShiftDashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground flex items-center gap-2">
              <Users className="w-5 h-5 shrink-0" />
              Shift Dashboard
            </h1>
            <p className="text-muted text-sm mt-1 max-w-2xl leading-snug">
              Loading current shift metrics, roster, and active work...
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-center">
            <SkeletonBlock className="h-11 w-40" />
            <SkeletonBlock className="h-11 w-44" />
          </div>
        </div>

        <div className="space-y-2 sm:space-y-3" aria-hidden="true">
          <KpiMetricsRow wrap>
            {Array.from({ length: 5 }).map((_, idx) => (
              <KpiMetricsCell key={idx}>
                <SkeletonBlock className="h-[88px]" />
              </KpiMetricsCell>
            ))}
          </KpiMetricsRow>
          <KpiMetricsRow wrap>
            {Array.from({ length: 4 }).map((_, idx) => (
              <KpiMetricsWideCell key={idx}>
                <SkeletonBlock className="h-24" />
              </KpiMetricsWideCell>
            ))}
          </KpiMetricsRow>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" aria-hidden="true">
        {FILTER_OPTIONS.map((opt) => (
          <SkeletonBlock key={opt.value} className="h-8 w-24" />
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6" aria-hidden="true">
        <Card className="xl:col-span-2">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <SkeletonBlock className="h-8 w-28" />
              <SkeletonBlock className="h-8 w-36" />
            </div>
          </CardHeader>
          <div className="p-4 pt-0 space-y-3">
            {Array.from({ length: 8 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-10 w-full" />
            ))}
          </div>
        </Card>
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Card key={idx}>
              <CardHeader>
                <SkeletonBlock className="h-5 w-32" />
              </CardHeader>
              <div className="p-4 pt-0 space-y-2">
                <SkeletonBlock className="h-8 w-full" />
                <SkeletonBlock className="h-8 w-5/6" />
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

function formatWeekRange(startIso: string, endIso: string) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const fmt = (d: Date) =>
    d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `${fmt(start)} – ${fmt(end)}`;
}

const rosterToolbarShell =
  "rounded-lg border border-border/60 bg-card px-3 shadow-sm";

const rosterOnDutyClass = cn(
  "inline-flex h-11 items-center transition-colors",
  rosterToolbarShell
);

function RosterShiftStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: number | string;
  sub: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex h-11 min-w-[108px] shrink-0 flex-col justify-center",
        rosterToolbarShell
      )}
    >
      <div className="text-[10px] font-medium leading-none text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-sm font-semibold tabular-nums text-foreground">{value}</span>
        <span className="text-[10px] leading-none text-muted-foreground">{sub}</span>
      </div>
    </div>
  );
}

function ShiftRosterUpload({
  disabled,
  onUploaded,
}: {
  disabled?: boolean;
  onUploaded: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  async function handleFile(file: File) {
    setUploading(true);
    setUploadError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("role", "next");
      const res = await fetch("/api/shift-roster/upload", { method: "POST", body: form });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Upload failed");
      onUploaded();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />
      <button
        type="button"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
        className="action-btn-primary gap-1.5"
      >
        <Upload className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden />
        {uploading ? "Uploading…" : "Upload next shift CSV"}
      </button>
      {uploadError ? (
        <div className="absolute right-0 top-[calc(100%+4px)] z-10 whitespace-nowrap text-[10px] text-danger">
          {uploadError}
        </div>
      ) : null}
    </div>
  );
}

function RosterPanel({
  roster,
  kpi,
  shiftDescription,
  onRosterUpdated,
}: {
  roster: ShiftDashboardData["roster"];
  kpi: ShiftDashboardData["kpiGroups"]["employees"];
  shiftDescription?: string;
  onRosterUpdated: () => void;
}) {
  const active = roster.active;
  const [shiftDrawerOpen, setShiftDrawerOpen] = useState(false);
  const rosterControlsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shiftDrawerOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (!rosterControlsRef.current?.contains(event.target as Node)) {
        setShiftDrawerOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [shiftDrawerOpen]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 shrink-0" />
            Shift Dashboard
          </h1>
          {shiftDescription && (
            <p className="text-muted text-sm mt-1 max-w-2xl leading-snug">{shiftDescription}</p>
          )}
          {!active && (
            <p className="text-muted text-sm mt-1">
              No active roster week loaded. Import a CSV to populate shift assignments.
            </p>
          )}
        </div>

        <div ref={rosterControlsRef} className="flex items-center gap-2 shrink-0 self-center">
          <div
            className={cn(
              "flex items-center gap-2 overflow-hidden transition-all duration-300 ease-out",
              shiftDrawerOpen ? "max-w-[360px] opacity-100" : "max-w-0 opacity-0 pointer-events-none"
            )}
            aria-hidden={!shiftDrawerOpen}
          >
            <RosterShiftStat label="Shift A" value={kpi.rosterShiftA} sub="07:00–15:00" />
            <RosterShiftStat label="Shift B" value={kpi.rosterShiftB} sub="15:00–23:00" />
            <RosterShiftStat label="Shift C" value={kpi.rosterShiftC} sub="23:00–07:00" />
          </div>

          <button
            type="button"
            aria-expanded={shiftDrawerOpen}
            aria-label={shiftDrawerOpen ? "Hide shift roster breakdown" : "Show shift roster breakdown"}
            onClick={() => setShiftDrawerOpen((open) => !open)}
            className={cn(
              rosterOnDutyClass,
              "gap-2 pr-2 hover:border-primary/35 hover:bg-muted/20",
              shiftDrawerOpen && "border-primary/35 ring-2 ring-primary/15"
            )}
          >
            <span className="min-w-0 text-left">
              <span className="block text-[10px] font-medium leading-none text-muted-foreground">
                On duty (roster)
              </span>
              <span className="mt-1 flex items-baseline gap-1.5">
                <span className="text-sm font-semibold tabular-nums text-primary">{kpi.rosterOnDuty}</span>
                <span className="text-[10px] leading-none text-muted-foreground">
                  {active?.currentShiftName ?? "Current shift"}
                </span>
              </span>
            </span>
            <ChevronLeft
              className={cn(
                "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300",
                shiftDrawerOpen && "rotate-180"
              )}
            />
          </button>

          <ShiftRosterUpload onUploaded={onRosterUpdated} />
        </div>
      </div>

      {roster.next && roster.nextWeekLabel && roster.nextWeekLabel !== roster.activeWeekLabel && (
        <div className="rounded-md border border-dashed border-border/70 bg-background/30 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Next week loaded:</span> Week{" "}
          {roster.next.weekLabel} · {formatWeekRange(roster.next.weekStart, roster.next.weekEnd)} · A{" "}
          {roster.next.byShift.A} · B {roster.next.byShift.B} · C {roster.next.byShift.C} (
          {roster.next.employeeCount} total)
        </div>
      )}
    </div>
  );
}

function MetricsPanel({
  isCarryoverView,
  kpi,
  carry,
  roster,
  shiftDescription,
  onRosterUpdated,
  metricsTab,
  onMetricsTabChange,
  employees,
  nowMs,
}: {
  isCarryoverView: boolean;
  kpi: ShiftDashboardData["kpiGroups"];
  carry: ShiftDashboardData["carryoverSummary"];
  roster: ShiftDashboardData["roster"];
  shiftDescription?: string;
  onRosterUpdated: () => void;
  metricsTab: MetricsTab;
  onMetricsTabChange: (tab: MetricsTab) => void;
  employees: ShiftEmployeeRow[];
  nowMs: number;
}) {
  const employeeKpi = useMemo(
    () => ({
      ...kpi.employees,
      ...summarizeWorkStatesFromRows(employees, nowMs),
    }),
    [employees, kpi.employees, nowMs]
  );

  return (
    <div className="space-y-5">
      {!isCarryoverView && (
        <RosterPanel
          roster={roster}
          kpi={employeeKpi}
          shiftDescription={shiftDescription}
          onRosterUpdated={onRosterUpdated}
        />
      )}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onMetricsTabChange("employees")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              metricsTab === "employees"
                ? "bg-primary-muted text-primary border-primary/30"
                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
            )}
          >
            <Users className="w-4 h-4" />
            Employees
          </button>
          <button
            type="button"
            onClick={() => onMetricsTabChange("orders")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              metricsTab === "orders"
                ? "bg-primary-muted text-primary border-primary/30"
                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
            )}
          >
            <Layers className="w-4 h-4" />
            Orders
          </button>
          <button
            type="button"
            onClick={() => onMetricsTabChange("file_status")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              metricsTab === "file_status"
                ? "bg-primary-muted text-primary border-primary/30"
                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
            )}
          >
            <FileStack className="w-4 h-4" />
            File status
          </button>
        </div>

        {metricsTab === "employees" ? (
          <div className="space-y-2 sm:space-y-3">
            <KpiMetricsRow wrap>
              <KpiMetricsCell>
                <KpiCard
                  label="Designers"
                  value={employeeKpi.designersThisShift}
                  accent="text-primary"
                  sub="On roster"
                />
              </KpiMetricsCell>
              <KpiMetricsCell>
                <KpiCard label="QC" value={employeeKpi.qcThisShift} sub="On roster" />
              </KpiMetricsCell>
              <KpiMetricsCell>
                <KpiCard
                  label="Continuing (prior shift)"
                  value={kpi.employees.continuingFromPriorShift}
                  accent="text-amber-700"
                  sub="On carryover orders"
                />
              </KpiMetricsCell>
              <KpiMetricsCell>
                <KpiCard
                  label="Handoff (this shift)"
                  value={kpi.employees.handoffThisShift}
                  accent="text-sky-700"
                  sub="Took over carryover"
                />
              </KpiMetricsCell>
              <KpiMetricsCell>
                <KpiCard label="On overtime" value={kpi.employees.onOvertime} accent="text-warning" />
              </KpiMetricsCell>
            </KpiMetricsRow>
            <KpiMetricsRow wrap>
              <KpiMetricsWideCell>
                <KpiDualMetricCard
                  title="Designers · pace"
                  leftLabel="Slow"
                  rightLabel="Active"
                  leftValue={kpi.employees.slowActive}
                  rightValue={kpi.employees.proactiveActive}
                  tone="pace"
                />
              </KpiMetricsWideCell>
              <KpiMetricsWideCell>
                <KpiTripleMetricCard
                  title="Designers · status"
                  unassignedLabel="Unassigned"
                  idleLabel="Idle"
                  workingLabel="Working"
                  unassignedValue={employeeKpi.designerUnassigned}
                  idleValue={employeeKpi.designerIdle}
                  workingValue={employeeKpi.designerWorking}
                />
              </KpiMetricsWideCell>
              <KpiMetricsWideCell>
                <KpiDualMetricCard
                  title="QC · pace"
                  leftLabel="Slow"
                  rightLabel="Active"
                  leftValue={kpi.employees.qcSlowActive}
                  rightValue={kpi.employees.qcProactiveActive}
                  tone="pace"
                />
              </KpiMetricsWideCell>
              <KpiMetricsWideCell>
                <KpiTripleMetricCard
                  title="QC · status"
                  unassignedLabel="Unassigned"
                  idleLabel="Idle"
                  workingLabel="Working"
                  unassignedValue={employeeKpi.qcUnassigned}
                  idleValue={employeeKpi.qcIdle}
                  workingValue={employeeKpi.qcWorking}
                />
              </KpiMetricsWideCell>
            </KpiMetricsRow>
          </div>
        ) : metricsTab === "orders" ? (
          <KpiMetricsRow>
            <KpiMetricsCell>
              <KpiCard label="Main Orders active" value={kpi.orders.activeMainOrders} />
            </KpiMetricsCell>
            <KpiMetricsCell>
              <KpiCard
                label={isCarryoverView ? "Carryover orders" : "Active orders"}
                value={isCarryoverView ? carry.orderCount : kpi.orders.activeOrders}
              />
            </KpiMetricsCell>
            {!isCarryoverView ? (
              <>
                <KpiMetricsCell>
                  <KpiCard
                    label="From last shift"
                    value={kpi.orders.carryoverOrders}
                    accent={kpi.orders.carryoverOrders > 0 ? "text-amber-700" : undefined}
                  />
                </KpiMetricsCell>
                <KpiMetricsCell>
                  <KpiCard label="Registered this shift" value={kpi.orders.registeredThisShift} />
                </KpiMetricsCell>
                <KpiMetricsCell>
                  <KpiCard
                    label="Closed category orders"
                    value={kpi.orders.closedCategoryOrders}
                    accent={kpi.orders.closedCategoryOrders > 0 ? "text-emerald-700" : undefined}
                  />
                </KpiMetricsCell>
                <KpiMetricsCell>
                  <KpiCard
                    label="Closed main orders"
                    value={kpi.orders.closedMainOrders}
                    accent={kpi.orders.closedMainOrders > 0 ? "text-slate-600" : undefined}
                  />
                </KpiMetricsCell>
              </>
            ) : (
              <>
                <KpiMetricsCell>
                  <KpiCard
                    label="Continuing only"
                    value={carry.continuingOnly}
                    sub="Prior shift team"
                  />
                </KpiMetricsCell>
                <KpiMetricsCell>
                  <KpiCard label="Handoff only" value={carry.handoffOnly} sub="This shift team" />
                </KpiMetricsCell>
                <KpiMetricsCell>
                  <KpiCard
                    label="Mixed handoff"
                    value={carry.mixed}
                    sub="Both teams on same order"
                  />
                </KpiMetricsCell>
              </>
            )}
          </KpiMetricsRow>
        ) : (
          <KpiMetricsRow>
            <KpiMetricsCell>
              <KpiCard label="In production" value={kpi.fileStatus.inProgress} accent="text-primary" />
            </KpiMetricsCell>
            <KpiMetricsCell>
              <KpiCard label="Need QC" value={kpi.fileStatus.needQc} />
            </KpiMetricsCell>
            <KpiMetricsCell>
              <KpiCard label="QC in progress" value={kpi.fileStatus.qcInProgress} />
            </KpiMetricsCell>
            <KpiMetricsCell>
              <KpiCard label="Need correction" value={kpi.fileStatus.needCorrection} />
            </KpiMetricsCell>
            <KpiMetricsCell>
              <KpiCard
                label="Completed (shift)"
                value={kpi.fileStatus.completedThisShift}
                accent="text-success"
              />
            </KpiMetricsCell>
          </KpiMetricsRow>
        )}
      </div>
    </div>
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function HandoffBadge({ type }: { type: HandoffType }) {
  if (type === "none") return null;
  const labels: Record<HandoffType, string> = {
    none: "",
    continuing_only: "Continuing (prior shift)",
    handoff_only: "Handoff (this shift)",
    mixed: "Mixed handoff",
  };
  const colors: Record<HandoffType, string> = {
    none: "",
    continuing_only: "bg-amber-500/10 text-amber-700 border-amber-500/30",
    handoff_only: "bg-sky-500/10 text-sky-700 border-sky-500/30",
    mixed: "bg-violet-500/10 text-violet-700 border-violet-500/30",
  };
  return (
    <span className={cn("text-[10px] px-1.5 py-0.5 rounded border font-medium", colors[type])}>
      {labels[type]}
    </span>
  );
}

function EmployeeChip({ emp, variant }: { emp: EmployeeContribution; variant: "continuing" | "handoff" }) {
  return (
    <div
      className={cn(
        "rounded-md border px-2 py-1.5 text-xs",
        variant === "continuing"
          ? "border-amber-500/30 bg-amber-500/5"
          : "border-sky-500/30 bg-sky-500/5"
      )}
    >
      <div className="font-medium">{emp.name}</div>
      <div className="text-muted-foreground capitalize">
        {emp.role}
        {emp.activeProduction > 0 && ` · ${emp.activeProduction} prod`}
        {emp.activeQc > 0 && ` · ${emp.activeQc} qc`}
        {emp.completedThisShift > 0 && ` · ${emp.completedThisShift} done`}
      </div>
    </div>
  );
}

function displayEmployeeWorkState(row: ShiftEmployeeRow, nowMs: number): ShiftEmployeeWorkState {
  return resolveEmployeeWorkState(
    row.activeFileCount,
    row.lastActiveAt ? new Date(row.lastActiveAt) : null,
    row.assignedOrderCount,
    new Date(nowMs)
  );
}

function summarizeWorkStatesFromRows(
  rows: ShiftEmployeeRow[],
  nowMs: number
): Pick<
  ShiftDashboardData["kpiGroups"]["employees"],
  | "designerWorking"
  | "designerIdle"
  | "designerUnassigned"
  | "qcWorking"
  | "qcIdle"
  | "qcUnassigned"
> {
  const designers = rows.filter((row) => row.role === "designer");
  const qcs = rows.filter((row) => row.role === "qc");
  const stateOf = (row: ShiftEmployeeRow) => displayEmployeeWorkState(row, nowMs);
  return {
    designerWorking: designers.filter((row) => stateOf(row) === "working").length,
    designerIdle: designers.filter((row) => stateOf(row) === "idle").length,
    designerUnassigned: designers.filter((row) => stateOf(row) === "unassigned").length,
    qcWorking: qcs.filter((row) => stateOf(row) === "working").length,
    qcIdle: qcs.filter((row) => stateOf(row) === "idle").length,
    qcUnassigned: qcs.filter((row) => stateOf(row) === "unassigned").length,
  };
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

function EmployeeTable({ rows, nowMs }: { rows: ShiftEmployeeRow[]; nowMs: number }) {
  if (rows.length === 0) {
    return <EmptyState message="No employees match this filter" />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border/60 text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Name</th>
            <th className="py-2 pr-3 font-medium">ID</th>
            <th className="py-2 pr-3 font-medium">Designation</th>
            <th className="py-2 pr-3 font-medium text-center">Status</th>
            <th className="py-2 pr-3 font-medium text-center">Pace</th>
            <th className="py-2 pr-3 font-medium text-center">Assigned orders</th>
            <th className="py-2 pr-3 font-medium text-center">Active files</th>
            <th className="py-2 pr-3 font-medium text-center">Total done</th>
            <th className="py-2 font-medium text-center">Working time</th>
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

function formatMilestoneValue(iso: string | null) {
  return iso ? formatDateTime(iso) : "—";
}

function AssignmentSection({
  designers,
  qcs,
}: {
  designers: string[];
  qcs: string[];
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-md border border-border/50 bg-muted/20 px-3 py-2">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
          Assigned designers
        </div>
        {designers.length === 0 ? (
          <p className="text-xs text-muted-foreground">None assigned</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {designers.map((name) => (
              <span
                key={name}
                className="rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-xs text-sky-800"
              >
                {name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="rounded-md border border-border/50 bg-muted/20 px-3 py-2">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
          Assigned QCs
        </div>
        {qcs.length === 0 ? (
          <p className="text-xs text-muted-foreground">None assigned</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {qcs.map((name) => (
              <span
                key={name}
                className="rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-xs text-violet-800"
              >
                {name}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function OrderMilestoneSection({ milestones }: { milestones: OrderMilestones }) {
  const rows: Array<{ label: string; value: string }> = [
    { label: "Assigned shift", value: milestones.assignedShift ?? "—" },
    { label: "Registered at", value: formatMilestoneValue(milestones.registeredAt) },
    { label: "Current status", value: milestones.currentStatus },
    { label: "Started at", value: formatMilestoneValue(milestones.startedAt) },
    { label: "QC completed at", value: formatMilestoneValue(milestones.qcCompletedAt) },
    { label: "Final QC completed at", value: formatMilestoneValue(milestones.finalQcCompletedAt) },
    { label: "Ready to upload at", value: formatMilestoneValue(milestones.readyToUploadAt) },
  ];

  return (
    <div className="rounded-md border border-border/50 bg-background/40 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">
        Order timeline
      </div>
      <dl className="grid gap-1.5 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="text-[11px] text-muted-foreground">{row.label}</dt>
            <dd className="text-xs font-medium text-foreground truncate">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CategoryOrderCard({ order }: { order: OrderRow }) {
  return (
    <div className="rounded-lg border border-border/50 bg-muted/10 p-3 space-y-3 ml-3 border-l-2 border-l-primary/20">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-sm truncate">{order.folderName}</span>
            {order.isCarryover && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-800 font-medium">
                Carryover
              </span>
            )}
            <HandoffBadge type={order.handoffType} />
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {order.imageCategory ?? "Uncategorized"} · {order.totalImageCount} imgs
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {order.isPriority && <StatusBadge status="priority" />}
          {order.flagCount > 0 && (
            <span className="text-xs text-danger flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              {order.flagCount}
            </span>
          )}
          <StatusBadge status={order.status} />
        </div>
      </div>

      <div>
        <div className="flex justify-between text-xs mb-1">
          <span>Order Progress</span>
          <span className="tabular-nums">{Math.round(order.qcProgress)}%</span>
        </div>
        <ProgressBar value={order.qcProgress} />
      </div>

      <AssignmentSection designers={order.assignedDesigners} qcs={order.assignedQcs} />
      <OrderMilestoneSection milestones={order.milestones} />

      <div className="flex flex-wrap gap-1.5">
        {Object.entries(order.statusCounts).map(([status, count]) => (
          <span key={status} className="px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground text-xs">
            {formatWorkflowStatusLabel(status)}: {count}
          </span>
        ))}
      </div>

      {order.isCarryover && order.continuingFromPriorShift.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold text-amber-700 mb-1.5">Continuing (prior shift)</div>
          <div className="flex flex-wrap gap-2">
            {order.continuingFromPriorShift.map((emp) => (
              <EmployeeChip key={`${emp.employeeKey}-${emp.role}`} emp={emp} variant="continuing" />
            ))}
          </div>
        </div>
      )}

      {order.isCarryover && order.pickedUpThisShift.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold text-sky-700 mb-1.5">Handoff (this shift)</div>
          <div className="flex flex-wrap gap-2">
            {order.pickedUpThisShift.map((emp) => (
              <EmployeeChip key={`${emp.employeeKey}-${emp.role}`} emp={emp} variant="handoff" />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MainOrderCard({ group }: { group: MainOrderGroup }) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="rounded-lg border border-border/60 bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExpanded((open) => !open)}
              className="inline-flex items-center gap-1.5 text-left"
            >
              <ChevronLeft
                className={cn(
                  "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                  expanded && "-rotate-90"
                )}
              />
              <span className="font-semibold text-sm truncate">
                {group.mainFolderName ?? "Main order"}
              </span>
            </button>
            {group.isOrphan && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-border/60 bg-muted/30 text-muted-foreground">
                Standalone
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5 ml-5">
            {group.clientName ?? "Unknown client"} · {group.categories.length} categor
            {group.categories.length === 1 ? "y" : "ies"} · {group.totalImageCount} imgs
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {group.isPriority && <StatusBadge status="priority" />}
          {group.flagCount > 0 && (
            <span className="text-xs text-danger flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              {group.flagCount}
            </span>
          )}
          {group.display.badges.map((badge) => (
            <StatusBadge
              key={badge}
              status={badge.toLowerCase().replace(/\s+/g, "_")}
            />
          ))}
        </div>
      </div>

      <div>
        <div className="flex justify-between text-xs mb-1">
          <span>Main Order Progress</span>
          <span className="tabular-nums">{Math.round(group.qcProgress)}%</span>
        </div>
        <ProgressBar value={group.qcProgress} />
      </div>

      <AssignmentSection designers={group.assignedDesigners} qcs={group.assignedQcs} />
      <OrderMilestoneSection milestones={group.milestones} />

      <div className="flex flex-wrap gap-1.5">
        {Object.entries(group.statusCounts).map(([status, count]) => (
          <span key={status} className="px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground text-xs">
            {formatWorkflowStatusLabel(status)}: {count}
          </span>
        ))}
      </div>

      {expanded && (
        <div className="space-y-3 pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Categories
          </div>
          {group.categories.map((category) => (
            <CategoryOrderCard key={category.orderId} order={category} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ShiftDashboardPage() {
  const [filter, setFilter] = useState<ShiftDashboardFilter>("all");
  const [mainTab, setMainTab] = useState<MainTab>("employees");
  const [metricsTab, setMetricsTab] = useState<MetricsTab>("employees");
  const [data, setData] = useState<ShiftDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [acting, setActing] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const initialLoadRef = useRef(true);
  const inFlightRef = useRef(false);
  const activeRequestRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      const isInitial = initialLoadRef.current && !silent;
      if (silent && (initialLoadRef.current || inFlightRef.current)) return;
      if (!silent && inFlightRef.current) activeRequestRef.current?.abort();

      const controller = new AbortController();
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      activeRequestRef.current = controller;
      inFlightRef.current = true;

      if (isInitial) setLoading(true);

      try {
        const result = await clientFetchJson<ShiftDashboardData>(
          `/api/shift-dashboard?filter=${filter}`,
          { signal: controller.signal }
        );
        if (controller.signal.aborted || requestId !== requestIdRef.current) return;
        if (!result.ok) {
          if (!silent) setError(result.error);
          return;
        }
        setData(result.data);
        setError("");
      } catch {
        if (controller.signal.aborted || requestId !== requestIdRef.current) return;
        if (!silent) setError("Failed to load shift dashboard");
      } finally {
        if (requestId === requestIdRef.current) {
          inFlightRef.current = false;
          activeRequestRef.current = null;
          if (isInitial) {
            setLoading(false);
            initialLoadRef.current = false;
          }
        }
      }
    },
    [filter]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => activeRequestRef.current?.abort();
  }, []);

  // The dashboard payload is intentionally broad; SSE handles status changes, polling is only a fallback.
  useRealtime(useCallback(() => load(true), [load]), { pollMs: 0 });

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  function handleMetricsTabChange(tab: MetricsTab) {
    setMetricsTab(tab);
    if (tab !== "file_status") {
      setMainTab(tab);
    }
  }

  function handleMainTabChange(tab: MainTab) {
    setMainTab(tab);
    setMetricsTab(tab);
  }

  async function handleOvertimeAction(sessionId: string, action: "end" | "approve") {
    setActing(sessionId);
    try {
      await fetch(`/api/overtime/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await load(true);
    } finally {
      setActing(null);
    }
  }

  if (loading) return <ShiftDashboardSkeleton />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <EmptyState message="No shift data" />;

  const { kpiGroups: kpi, carryoverSummary: carry } = data;
  const isCarryoverView = filter === "from_last_shift";
  const windowLabel = `${formatTime(data.shift.windowStart)} – ${formatTime(data.shift.windowEnd)}`;
  const prevLabel = `${data.shift.previousShift.name} · ${formatTime(data.shift.previousShift.windowStart)} – ${formatTime(data.shift.previousShift.windowEnd)}`;
  const rosterWeek = data.shift.rosterWeekLabel ?? data.roster.activeWeekLabel;
  const activeRoster = data.roster.active;
  const headerDescription = [
    data.shift.name,
    rosterWeek ? `Week ${rosterWeek}` : null,
    windowLabel,
    activeRoster ? formatWeekRange(activeRoster.weekStart, activeRoster.weekEnd) : null,
    activeRoster ? `${activeRoster.employeeCount} employees` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-5">
      {isCarryoverView && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-sm text-amber-900">
          Orders registered before this shift ({prevLabel}). Each card shows who is continuing from
          the prior shift vs who picked up the handoff this shift.
        </div>
      )}

      <MetricsPanel
        isCarryoverView={isCarryoverView}
        kpi={kpi}
        carry={carry}
        roster={data.roster}
        shiftDescription={headerDescription}
        onRosterUpdated={() => void load(true)}
        metricsTab={metricsTab}
        onMetricsTabChange={handleMetricsTabChange}
        employees={data.employees ?? []}
        nowMs={nowMs}
      />

      <div className="flex flex-wrap gap-2">
        {FILTER_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            onClick={() => setFilter(opt.value)}
            className={cn(
              "px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors",
              filter === opt.value
                ? "bg-primary-muted text-primary border-primary/30"
                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
            )}
          >
            {opt.label}
            {opt.value === "from_last_shift" && kpi.orders.carryoverOrders > 0 && (
              <span className="ml-1.5 tabular-nums opacity-80">
                ({kpi.orders.carryoverOrders})
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-4">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleMainTabChange("employees")}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                    mainTab === "employees"
                      ? "bg-primary-muted text-primary border-primary/30"
                      : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
                  )}
                >
                  <Users className="w-4 h-4" />
                  Employee ({data.employees?.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => handleMainTabChange("orders")}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                    mainTab === "orders"
                      ? "bg-primary-muted text-primary border-primary/30"
                      : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
                  )}
                >
                  <Layers className="w-4 h-4" />
                  Orders ({data.mainOrderGroups?.length ?? 0} main · {data.orders.length} cat.)
                </button>
              </div>
            </CardHeader>
            <div className="p-4 pt-0 max-h-[720px] overflow-y-auto">
              {mainTab === "orders" ? (
                (data.mainOrderGroups?.length ?? 0) === 0 ? (
                  <EmptyState message="No orders match this filter" />
                ) : (
                  <div className="space-y-4">
                    {(data.mainOrderGroups ?? []).map((group) => (
                      <MainOrderCard
                        key={group.mainOrderId ?? group.categories[0]?.orderId ?? group.mainFolderName}
                        group={group}
                      />
                    ))}
                  </div>
                )
              ) : (
                <EmployeeTable rows={data.employees ?? []} nowMs={nowMs} />
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Timer className="w-4 h-4" />
                Overtime
              </CardTitle>
            </CardHeader>
            <div className="p-4 pt-0 space-y-3">
              {[...data.overtimeSummary.active, ...data.overtimeSummary.pendingApproval].length ===
              0 ? (
                <EmptyState message="No overtime sessions" />
              ) : (
                [...data.overtimeSummary.active, ...data.overtimeSummary.pendingApproval].map(
                  (session) => (
                    <div
                      key={session.id}
                      className="rounded-lg border border-border/60 bg-card p-3 space-y-2"
                    >
                      <div className="flex justify-between gap-2">
                        <div className="font-medium text-sm">{session.employeeName}</div>
                        <StatusBadge status={session.status} />
                      </div>
                      <div className="text-xs text-primary font-medium tabular-nums">
                        {formatDuration(session.totalOvertimeSeconds)} total OT
                      </div>
                      {session.activities[0] && (
                        <div className="text-xs text-muted-foreground truncate">
                          {session.activities[0].orderFolderName}
                        </div>
                      )}
                      <div className="flex gap-2">
                        {session.status === "active" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={acting === session.id}
                            onClick={() => handleOvertimeAction(session.id, "end")}
                          >
                            End OT
                          </Button>
                        )}
                        {session.status === "ended" && (
                          <Button
                            size="sm"
                            disabled={acting === session.id}
                            onClick={() => handleOvertimeAction(session.id, "approve")}
                          >
                            Approve
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                )
              )}
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                Team ({data.team.length})
              </CardTitle>
            </CardHeader>
            <div className="p-4 pt-0 space-y-2 max-h-64 overflow-y-auto">
              {data.team.length === 0 ? (
                <EmptyState message="No active team members" />
              ) : (
                data.team.map((member) => (
                  <div
                    key={`${member.employeeKey}-${member.role}`}
                    className="flex justify-between items-center text-sm border-b border-border/40 pb-2 last:border-0"
                  >
                    <div className="min-w-0">
                      <span className="font-medium truncate block">{member.name}</span>
                      {member.scenario === "continuing" && (
                        <span className="text-[10px] text-amber-700">Continuing (prior shift)</span>
                      )}
                      {member.scenario === "handoff" && (
                        <span className="text-[10px] text-sky-700">Handoff (this shift)</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums shrink-0 text-right">
                      {member.activeProduction > 0 && (
                        <span className="text-primary">{member.activeProduction} prod</span>
                      )}
                      {member.activeQc > 0 && <span className="ml-2">{member.activeQc} qc</span>}
                      {member.orderCount > 0 && (
                        <span className="ml-2 opacity-70">{member.orderCount} ord</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          {isCarryoverView && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <ArrowRightLeft className="w-4 h-4" />
                  Handoff breakdown
                </CardTitle>
              </CardHeader>
              <div className="p-4 pt-0 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded border border-amber-500/30 p-2">
                  <div className="text-lg font-semibold tabular-nums">{carry.continuingOnly}</div>
                  <div className="text-muted-foreground">Continuing (prior shift)</div>
                </div>
                <div className="rounded border border-sky-500/30 p-2">
                  <div className="text-lg font-semibold tabular-nums">{carry.handoffOnly}</div>
                  <div className="text-muted-foreground">Handoff (this shift)</div>
                </div>
                <div className="rounded border border-violet-500/30 p-2">
                  <div className="text-lg font-semibold tabular-nums">{carry.mixed}</div>
                  <div className="text-muted-foreground">Mixed</div>
                </div>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Issues ({data.issues.length})
              </CardTitle>
            </CardHeader>
            <div className="p-4 pt-0 space-y-2 max-h-40 overflow-y-auto">
              {data.issues.length === 0 ? (
                <EmptyState message="No open issues" />
              ) : (
                data.issues.slice(0, 10).map((issue) => (
                  <div
                    key={`${issue.kind}-${issue.id}`}
                    className={cn(
                      "text-xs rounded border px-2 py-1.5",
                      issue.severity === "critical"
                        ? "border-danger/40 bg-danger/5"
                        : "border-border/60"
                    )}
                  >
                    <div className="font-medium">{issue.title}</div>
                    <div className="text-muted-foreground truncate">
                      {issue.orderFolderName} · {issue.details}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Recent activity</CardTitle>
            </CardHeader>
            <div className="p-4 pt-0 space-y-1 max-h-40 overflow-y-auto text-xs">
              {data.activity.slice(0, 12).map((ev) => (
                <div
                  key={ev.id}
                  className="flex justify-between gap-2 py-1 border-b border-border/30 last:border-0"
                >
                  <span className="truncate">
                    <span className="text-primary">{ev.eventType}</span> · {ev.fileName}
                    {ev.orderFolderName ? ` · ${ev.orderFolderName}` : ""}
                  </span>
                  <span className="text-muted-foreground shrink-0">{formatTime(ev.occurredAt)}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
