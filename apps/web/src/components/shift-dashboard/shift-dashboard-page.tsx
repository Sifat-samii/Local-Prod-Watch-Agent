"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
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
  LoadingState,
  ProgressBar,
  StatusBadge,
} from "@/components/ui";
import { cn, formatDuration } from "@/lib/utils";
import { formatWorkflowStatusLabel } from "@/lib/order-progress";

type ShiftDashboardFilter =
  | "all_active"
  | "registered_this_shift"
  | "from_last_shift"
  | "priority"
  | "has_issues";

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

const FILTER_OPTIONS: { value: ShiftDashboardFilter; label: string }[] = [
  { value: "all_active", label: "All active" },
  { value: "registered_this_shift", label: "Registered this shift" },
  { value: "from_last_shift", label: "From last shift" },
  { value: "priority", label: "Priority" },
  { value: "has_issues", label: "Has issues" },
];

const SHIFT_DASHBOARD_SYNC_EVENTS = new Set([
  "order_created",
  "order_updated",
  "order_deleted",
  "activity_instant",
  "activity_deferred",
  "overtime_updated",
  "shift_roster_updated",
]);

function useShiftDashboardSync(onRefresh: () => void) {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const schedule = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => onRefreshRef.current(), 400);
    };

    const connect = () => {
      if (closed) return;
      es?.close();
      es = new EventSource("/api/sse");
      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as { type?: string };
          if (data.type && SHIFT_DASHBOARD_SYNC_EVENTS.has(data.type)) schedule();
        } catch {
          /* ignore */
        }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        if (!closed) reconnectTimer = setTimeout(connect, 1500);
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      es?.close();
    };
  }, []);
}

function KpiCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: number | string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 p-3 h-full min-h-[88px] flex flex-col justify-center">
      <div className="text-[11px] font-medium text-muted-foreground leading-tight mb-1">{label}</div>
      <div className={cn("text-2xl font-semibold tabular-nums", accent)}>{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground mt-1 leading-snug">{sub}</div>}
    </div>
  );
}

function KpiPaceCard({ slow, proactive }: { slow: number; proactive: number }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 p-3 h-full">
      <div className="text-[11px] font-medium text-muted-foreground mb-2">
        Editing pace · active designers
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-danger/25 bg-danger/5 px-2 py-2 text-center">
          <div className="text-[10px] uppercase tracking-wide text-danger/80 font-medium">Slow</div>
          <div className="text-xl font-semibold tabular-nums text-danger">{slow}</div>
        </div>
        <div className="rounded-md border border-success/25 bg-success/5 px-2 py-2 text-center">
          <div className="text-[10px] uppercase tracking-wide text-success/80 font-medium">
            Proactive
          </div>
          <div className="text-xl font-semibold tabular-nums text-success">{proactive}</div>
        </div>
      </div>
    </div>
  );
}

function MetricsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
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
    <div className="space-y-1">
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
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
      >
        <Upload className="w-3.5 h-3.5 mr-1.5" />
        {uploading ? "Uploading…" : "Upload next shift CSV"}
      </Button>
      {uploadError && <div className="text-xs text-danger">{uploadError}</div>}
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

  return (
    <div className="rounded-lg border border-border/60 bg-card/40 p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 shrink-0" />
            Shift Dashboard
          </h1>
          {shiftDescription && (
            <p className="text-muted text-sm mt-1.5 max-w-2xl leading-relaxed">{shiftDescription}</p>
          )}
          {!active && (
            <p className="text-muted text-sm mt-1.5">
              No active roster week loaded. Import a CSV to populate shift assignments.
            </p>
          )}
        </div>
        <ShiftRosterUpload onUploaded={onRosterUpdated} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <KpiCard
          label="On duty (roster)"
          value={kpi.rosterOnDuty}
          sub={active?.currentShiftName ?? "Current shift"}
          accent="text-primary"
        />
        <KpiCard label="Shift A" value={kpi.rosterShiftA} sub="07:00 – 15:00" />
        <KpiCard label="Shift B" value={kpi.rosterShiftB} sub="15:00 – 23:00" />
        <KpiCard label="Shift C" value={kpi.rosterShiftC} sub="23:00 – 07:00" />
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
}: {
  isCarryoverView: boolean;
  kpi: ShiftDashboardData["kpiGroups"];
  carry: ShiftDashboardData["carryoverSummary"];
  roster: ShiftDashboardData["roster"];
  shiftDescription?: string;
  onRosterUpdated: () => void;
}) {
  return (
    <div className="space-y-5">
      {!isCarryoverView && (
        <RosterPanel
          roster={roster}
          kpi={kpi.employees}
          shiftDescription={shiftDescription}
          onRosterUpdated={onRosterUpdated}
        />
      )}
      <MetricsSection
        title={isCarryoverView ? "File status · carryover orders" : "File status · floor"}
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <KpiCard label="In production" value={kpi.fileStatus.inProgress} accent="text-primary" />
          <KpiCard label="Need QC" value={kpi.fileStatus.needQc} />
          <KpiCard label="QC in progress" value={kpi.fileStatus.qcInProgress} />
          <KpiCard label="Need correction" value={kpi.fileStatus.needCorrection} />
          <KpiCard
            label="Completed (shift)"
            value={kpi.fileStatus.completedThisShift}
            accent="text-success"
          />
        </div>
      </MetricsSection>

      <div className="grid lg:grid-cols-2 gap-5">
        <MetricsSection title="Orders">
          <div className="grid grid-cols-2 gap-3">
            <KpiCard label="Main Orders active" value={kpi.orders.activeMainOrders} />
            <KpiCard
              label={isCarryoverView ? "Carryover orders" : "Active orders"}
              value={isCarryoverView ? carry.orderCount : kpi.orders.activeOrders}
            />
            {!isCarryoverView ? (
              <>
                <KpiCard
                  label="From last shift"
                  value={kpi.orders.carryoverOrders}
                  accent={kpi.orders.carryoverOrders > 0 ? "text-amber-700" : undefined}
                />
                <KpiCard label="Registered this shift" value={kpi.orders.registeredThisShift} />
              </>
            ) : (
              <>
                <KpiCard label="Continuing only" value={carry.continuingOnly} sub="Prior shift team" />
                <KpiCard label="Handoff only" value={carry.handoffOnly} sub="This shift team" />
                <div className="col-span-2">
                  <KpiCard label="Mixed handoff" value={carry.mixed} sub="Both teams on same order" />
                </div>
              </>
            )}
          </div>
        </MetricsSection>

        <MetricsSection title="Employees">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <KpiCard label="Total this shift" value={kpi.employees.totalThisShift} />
            <KpiCard label="Designers" value={kpi.employees.designersThisShift} accent="text-primary" />
            <KpiCard label="QC" value={kpi.employees.qcThisShift} />
            <KpiCard
              label="Continuing (prior shift)"
              value={kpi.employees.continuingFromPriorShift}
              accent="text-amber-700"
              sub="On carryover orders"
            />
            <KpiCard
              label="Handoff (this shift)"
              value={kpi.employees.handoffThisShift}
              accent="text-sky-700"
              sub="Took over carryover"
            />
            <KpiCard label="On overtime" value={kpi.employees.onOvertime} accent="text-warning" />
            <div className="col-span-2 sm:col-span-3">
              <KpiPaceCard slow={kpi.employees.slowActive} proactive={kpi.employees.proactiveActive} />
            </div>
          </div>
        </MetricsSection>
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

function OrderCard({ order }: { order: OrderRow }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/30 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-sm truncate">{order.folderName}</span>
            {order.isCarryover && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-800 font-medium">
                Carryover
              </span>
            )}
            <HandoffBadge type={order.handoffType} />
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {order.clientName ?? "Unknown client"}
            {order.mainFolderName && (
              <span className="opacity-70"> · Main Order: {order.mainFolderName}</span>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1">
            Type: {order.imageCategory ?? "Uncategorized"} · {order.totalImageCount} imgs · Registered{" "}
            {formatDateTime(order.registeredAt)}
            {order.originShift.name && ` · Origin ${order.originShift.name}`}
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
          <span>QC progress</span>
          <span className="tabular-nums">{Math.round(order.qcProgress)}%</span>
        </div>
        <ProgressBar value={order.qcProgress} />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {Object.entries(order.statusCounts).map(([status, count]) => (
          <span key={status} className="px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground text-xs">
            {formatWorkflowStatusLabel(status)}: {count}
          </span>
        ))}
      </div>

      {order.isCarryover && order.continuingFromPriorShift.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold text-amber-700 mb-1.5">
            Continuing (prior shift)
          </div>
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

export function ShiftDashboardPage() {
  const [filter, setFilter] = useState<ShiftDashboardFilter>("all_active");
  const [data, setData] = useState<ShiftDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [acting, setActing] = useState<string | null>(null);
  const initialLoadRef = useRef(true);

  const load = useCallback(
    async (silent = false) => {
      const isInitial = initialLoadRef.current && !silent;
      if (isInitial) setLoading(true);

      try {
        const res = await fetch(`/api/shift-dashboard?filter=${filter}`);
        if (!res.ok) {
          if (!silent) setError("Failed to load shift dashboard");
          return;
        }
        setData(await res.json());
        setError("");
      } catch {
        if (!silent) setError("Failed to load shift dashboard");
      } finally {
        if (isInitial) {
          setLoading(false);
          initialLoadRef.current = false;
        }
      }
    },
    [filter]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useShiftDashboardSync(useCallback(() => load(true), [load]));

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

  if (loading) return <LoadingState />;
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
    <div className="space-y-5 animate-fade-in">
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
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Layers className="w-4 h-4" />
                Orders ({data.orders.length})
              </CardTitle>
            </CardHeader>
            <div className="p-4 pt-0 space-y-3 max-h-[720px] overflow-y-auto">
              {data.orders.length === 0 ? (
                <EmptyState message="No orders match this filter" />
              ) : (
                data.orders.map((order) => (
                  <OrderCard key={order.orderId} order={order} />
                ))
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
                      className="rounded-lg border border-border/60 bg-background/30 p-3 space-y-2"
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
