"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  ExternalLink,
  Layers,
  RefreshCw,
  Search,
  Timer,
} from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PathWithCopy,
  PriorityToggle,
  ProgressBar,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { DeleteOrderButton } from "@/components/delete-order-dialog";
import { AdminOrderCharts } from "@/components/admin/admin-order-charts";
import { OrderTargetBadges } from "@/components/order-target-badges";
import { clientFetchJson } from "@/lib/client-fetch";
import { formatCategoryStatusLabel } from "@/lib/order-progress";
import { hasEffectiveWrongFolderStatus } from "@/lib/wrong-folder-recovery";
import { cn, formatMinutes } from "@/lib/utils";

type StatusCounts = Record<string, number>;

interface IssueSummary {
  wrongFolder: number;
  qcRevert: number;
  correction: number;
  correctionLogs: number;
  unreclaimedReverts: number;
  total: number;
}

interface CategorySummary {
  id: string;
  folderName: string;
  folderPath: string;
  orderCategoryName: string | null;
  imageCategory: string | null;
  clientName: string | null;
  isPriority: boolean;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  referenceCount?: number;
  registeredAt: string;
  shift: { id: string; name: string } | null;
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  display: {
    primary: string;
    badges: string[];
    qcProgress: number;
    qcComplete: boolean;
    finalQcComplete: boolean;
    finalQcCompleted: boolean;
    hasFinalQc: boolean;
  };
  statusCounts: StatusCounts;
  issues: IssueSummary;
}

interface MainOrderSummary {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  finalDoneRootPath: string | null;
  status: string;
  registeredAt: string;
  readyToUploadAt: string | null;
  registrationShift?: { id: string | null; name: string | null } | null;
  display: {
    primary: string;
    badges: string[];
    qcProgress: number;
    allQcComplete: boolean;
    allFinalQcComplete: boolean;
    allFinalQcCompleted: boolean;
    readyToUpload: boolean;
  };
  categoryCount: number;
  totalImages: number;
  issueCount: number;
  statusCounts: StatusCounts;
  categories: CategorySummary[];
  isOrphan: boolean;
}

interface CategoryDetail extends CategorySummary {
  mainOrder: {
    id: string;
    mainFolderName: string;
    mainFolderPath: string;
    clientName: string | null;
    status: string;
    readyToUploadAt: string | null;
    finalDoneRootPath: string | null;
    registeredAt: string;
  } | null;
  discoveredDesigners: { id: string; folderName: string; discoveredAt: string }[];
  workflowFolders: Array<{
    id: string;
    folderName: string;
    folderType: string;
    employeeName: string | null;
    relativePath: string;
  }>;
  fileFlags: Array<{ id: string; flagType: string; details: string; fileName: string | null }>;
  recentReverts: Array<{
    id: string;
    fileName: string;
    revertedByDesigner: string | null;
    occurredAt: string;
    reclaimedAt: string | null;
  }>;
  recentCorrections: Array<{
    id: string;
    fileName: string;
    correctionNumber: number;
    occurredAt: string;
  }>;
  files: Array<{
    id: string;
    rawFileName: string;
    status: string;
    hasFinalQc: boolean;
    isReference?: boolean;
    designerName: string | null;
    qcName: string | null;
    targetEditMinutes: number | null;
    hasWrongFolderStatus: boolean;
    flags: { flagType: string; details: string }[];
  }>;
}

interface OverviewResponse {
  floor: {
    mainOrderCount: number;
    categoryOrderCount: number;
    totalImages: number;
    readyToUploadCount: number;
    issueOrderCount: number;
    inProgressCount: number;
  };
  mainOrders: MainOrderSummary[];
  categoryDetail?: CategoryDetail;
}

interface TimingSummary {
  averageActualMinutes: number | null;
  averageProductionMinutes: number | null;
  averageGapMinutes: number | null;
}

const STATUS_FILTER_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "qc_done", label: "QC done" },
  { value: "final_qc", label: "QC Completed + Final QC" },
  { value: "ready_to_upload", label: "Ready to upload" },
];

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function KpiCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 p-3">
      <div className="text-[11px] text-muted-foreground mb-1">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function StatusChips({ counts }: { counts: StatusCounts }) {
  const entries = Object.entries(counts).filter(([, n]) => n > 0);
  if (entries.length === 0) return <span className="text-xs text-muted-foreground">No files tracked</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([status, count]) => (
        <span key={status} className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md bg-muted/50">
          <StatusBadge
            status={
              status === "completed"
                ? "qc_completed"
                : status === "final_qc"
                  ? "qc_completed_final_qc"
                  : status === "final_qc_completed"
                    ? "qc_completed_final_qc_completed"
                  : status
            }
          />
          <span className="tabular-nums">×{count}</span>
        </span>
      ))}
    </div>
  );
}

function FilterBtn({
  active,
  onClick,
  title,
  subtitle,
  indent,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  subtitle?: string;
  indent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full text-left rounded-lg border px-3 py-2.5 transition-colors",
        indent && "ml-3 w-[calc(100%-0.75rem)]",
        active ? "border-primary/40 bg-primary-muted/30" : "border-border/60 hover:bg-background/60"
      )}
    >
      <div className="font-medium text-sm truncate">{title}</div>
      {subtitle && <div className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</div>}
    </button>
  );
}

function DesignerTag({ name, onRemove }: { name: string; onRemove?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/60 px-2 py-0.5 text-xs">
      {name}
      {onRemove ? (
        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onRemove}>
          ×
        </button>
      ) : null}
    </span>
  );
}

export function OrderOverview({
  readOnly = false,
  liveWorkflowHref = "/shift-incharge/production",
  timeTrackingHref = "/shift-incharge/time-tracking",
}: {
  readOnly?: boolean;
  liveWorkflowHref?: string;
  timeTrackingHref?: string;
}) {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [categoryDetail, setCategoryDetail] = useState<CategoryDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityOnly, setPriorityOnly] = useState(false);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [selectedMainId, setSelectedMainId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [timing, setTiming] = useState<TimingSummary | null>(null);
  const [assignDesigner, setAssignDesigner] = useState("");
  const [assignQc, setAssignQc] = useState("");
  const [acting, setActing] = useState(false);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    const result = await clientFetchJson<OverviewResponse>("/api/orders/overview");
    if (result.ok) {
      setData(result.data);
      setError("");
    } else {
      setError(result.error);
    }
    if (!silent) setLoading(false);
    else setRefreshing(false);
  }, []);

  const loadCategoryDetail = useCallback(async (orderId: string) => {
    setDetailLoading(true);
    const result = await clientFetchJson<OverviewResponse>(
      `/api/orders/overview?orderId=${encodeURIComponent(orderId)}`
    );
    if (result.ok && result.data.categoryDetail) {
      setCategoryDetail(result.data.categoryDetail);
    }
    setDetailLoading(false);
  }, []);

  const loadTiming = useCallback(async (orderId: string | null, mainOrderId: string | null) => {
    setTiming(null);
    const url = orderId
      ? `/api/analytics/time-tracking?orderId=${encodeURIComponent(orderId)}`
      : mainOrderId && !mainOrderId.startsWith("orphan-")
        ? `/api/analytics/time-tracking?mainOrderId=${encodeURIComponent(mainOrderId)}`
        : null;
    if (!url) return;
    const res = await fetch(url);
    if (!res.ok) return;
    const body = await res.json();
    const summary = body.report?.summary;
    if (summary) {
      setTiming({
        averageActualMinutes: summary.averageActualMinutes ?? null,
        averageProductionMinutes: summary.averageProductionMinutes ?? null,
        averageGapMinutes: summary.averageGapMinutes ?? null,
      });
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (selectedOrderId) {
      void loadCategoryDetail(selectedOrderId);
      void loadTiming(selectedOrderId, selectedMainId);
    } else {
      setCategoryDetail(null);
      if (selectedMainId) void loadTiming(null, selectedMainId);
      else setTiming(null);
    }
  }, [selectedOrderId, selectedMainId, loadCategoryDetail, loadTiming]);

  useRealtime(useCallback(() => loadOverview(true), [loadOverview]));

  const filteredMainOrders = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.mainOrders.filter((main) => {
      if (statusFilter && main.status !== statusFilter) return false;
      if (priorityOnly && !main.categories.some((c) => c.isPriority)) return false;
      if (issuesOnly && main.issueCount === 0) return false;
      if (!q) return true;
      return (
        main.mainFolderName.toLowerCase().includes(q) ||
        (main.clientName?.toLowerCase().includes(q) ?? false) ||
        main.categories.some(
          (c) =>
            c.folderName.toLowerCase().includes(q) ||
            (c.orderCategoryName?.toLowerCase().includes(q) ?? false) ||
            (c.imageCategory?.toLowerCase().includes(q) ?? false)
        )
      );
    });
  }, [data, search, statusFilter, priorityOnly, issuesOnly]);

  const selectedMain = data?.mainOrders.find((m) => m.id === selectedMainId) ?? null;

  async function reconcile(orderId?: string) {
    setActing(true);
    try {
      await clientFetchJson("/api/orders/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderId ? { orderId } : {}),
      });
      await loadOverview(true);
      if (selectedOrderId) await loadCategoryDetail(selectedOrderId);
    } finally {
      setActing(false);
    }
  }

  async function assignToOrder(orderId: string, names: string[], type: "designer" | "qc") {
    setActing(true);
    try {
      await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          type === "qc"
            ? { existingOrderId: orderId, qcNames: names }
            : { existingOrderId: orderId, designerNames: names }
        ),
      });
      await loadOverview(true);
      await loadCategoryDetail(orderId);
    } finally {
      setActing(false);
    }
  }

  async function removeAssignment(orderId: string, assignmentId: string, type: "designer" | "qc") {
    setActing(true);
    try {
      await fetch(`/api/orders/${orderId}/assignments`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId, assignmentType: type }),
      });
      await loadOverview(true);
      await loadCategoryDetail(orderId);
    } finally {
      setActing(false);
    }
  }

  async function setPriority(orderId: string, isPriority: boolean) {
    setActing(true);
    try {
      await fetch(`/api/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_priority", isPriority }),
      });
      await loadOverview(true);
      if (selectedOrderId === orderId) await loadCategoryDetail(orderId);
    } finally {
      setActing(false);
    }
  }

  async function markReadyToUpload(mainOrderId: string) {
    const isOrphan = mainOrderId.startsWith("orphan-");
    const endpoint = isOrphan
      ? `/api/orders/${mainOrderId.slice("orphan-".length)}`
      : `/api/main-orders/${mainOrderId}`;
    setActing(true);
    try {
      const result = await clientFetchJson(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ready_to_upload" }),
      });
      if (!result.ok) setError(result.error);
      await loadOverview(true);
    } finally {
      setActing(false);
    }
  }

  if (loading) return <LoadingState message="Loading order overview…" />;
  if (error && !data) return <ErrorState message={error} />;

  const floor = data?.floor;

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-danger">{error}</p>}

      {floor && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <KpiCard label="Main orders" value={floor.mainOrderCount} />
          <KpiCard label="Category orders" value={floor.categoryOrderCount} />
          <KpiCard label="Total images" value={floor.totalImages} />
          <KpiCard label="In progress" value={floor.inProgressCount} />
          <KpiCard label="Ready to upload" value={floor.readyToUploadCount} />
          <KpiCard label="With issues" value={floor.issueOrderCount} />
        </div>
      )}

      {readOnly && data?.mainOrders ? (
        <AdminOrderCharts mainOrders={data.mainOrders} />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {!readOnly ? (
        <Button size="sm" variant="secondary" disabled={acting || refreshing} onClick={() => void reconcile()}>
          <RefreshCw className={cn("w-3.5 h-3.5 mr-1.5", refreshing && "animate-spin")} />
          Reconcile all
        </Button>
        ) : null}
        <Link href={liveWorkflowHref}>
          <Button size="sm" variant="secondary">
            <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
            Live Workflow
          </Button>
        </Link>
      </div>

      <div className="grid w-full min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(280px,0.95fr)_minmax(0,1.05fr)]">
        <Card className="min-w-0 space-y-4">
          <CardHeader className="!mb-0">
            <CardTitle>Filters</CardTitle>
          </CardHeader>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              className="pl-10"
              placeholder="Search main order, client, category…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              className="input-base text-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <PriorityToggle
              size="sm"
              checked={priorityOnly}
              label="Priority only"
              onChange={setPriorityOnly}
              className="shrink-0"
            />
            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground px-2 sm:col-span-2">
              <input type="checkbox" checked={issuesOnly} onChange={(e) => setIssuesOnly(e.target.checked)} />
              Has issues only
            </label>
          </div>

          {filteredMainOrders.length === 0 ? (
            <EmptyState message="No orders match filters." />
          ) : (
            <div className="space-y-4 max-h-[640px] overflow-y-auto pr-1">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Layers className="w-3.5 h-3.5" />
                  Main orders
                </div>
                {filteredMainOrders.map((main) => {
                  const isSelected = selectedMainId === main.id;
                  return (
                    <div key={main.id} className="space-y-2">
                      <FilterBtn
                        active={isSelected && !selectedOrderId}
                        onClick={() => {
                          setSelectedMainId(main.id);
                          setSelectedOrderId(null);
                        }}
                        title={main.mainFolderName}
                        subtitle={`${main.clientName ?? "No client"} · ${main.categoryCount} categories · ${main.display.qcProgress}%${
                          main.registrationShift?.name
                            ? ` · ${main.registrationShift.name}`
                            : ""
                        }`}
                      />
                      {isSelected && (
                        <div className="flex flex-wrap gap-1 pl-1">
                          <StatusBadge status={main.status} />
                          {main.issueCount > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border border-danger/30 bg-danger/5 text-danger inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              {main.issueCount}
                            </span>
                          )}
                        </div>
                      )}
                      {isSelected && (
                        <div className="space-y-2 border-l-2 border-primary/20 pl-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                            <ChevronRight className="w-3 h-3" />
                            Category orders
                          </div>
                          <FilterBtn
                            active={!selectedOrderId}
                            onClick={() => setSelectedOrderId(null)}
                            title="All category orders"
                            subtitle="Main order summary"
                            indent
                          />
                          {main.categories.map((cat) => (
                            <FilterBtn
                              key={cat.id}
                              active={selectedOrderId === cat.id}
                              onClick={() => {
                                setSelectedMainId(main.id);
                                setSelectedOrderId(cat.id);
                              }}
                              title={cat.orderCategoryName ?? cat.folderName}
                              subtitle={`${cat.imageCategory ?? "—"} · ${cat.display.qcProgress}% · ${cat.totalImageCount} files${
                                (cat.referenceCount ?? 0) > 0
                                  ? ` · ${cat.referenceCount} ref`
                                  : ""
                              }${cat.shift?.name ? ` · ${cat.shift.name}` : ""}`}
                              indent
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="min-w-0">
          {!selectedMain ? (
            <EmptyState message="Select a main order to view details." />
          ) : selectedOrderId && (detailLoading || !categoryDetail) ? (
            <LoadingState message="Loading category details…" />
          ) : selectedOrderId && categoryDetail ? (
            <CategoryDetailPanel
              detail={categoryDetail}
              timing={timing}
              acting={acting}
              readOnly={readOnly}
              liveWorkflowHref={liveWorkflowHref}
              assignDesigner={assignDesigner}
              assignQc={assignQc}
              onAssignDesignerChange={setAssignDesigner}
              onAssignQcChange={setAssignQc}
              onAssign={(type) => {
                const name = type === "designer" ? assignDesigner.trim() : assignQc.trim();
                if (!name) return;
                void assignToOrder(categoryDetail.id, [name], type);
                if (type === "designer") setAssignDesigner("");
                else setAssignQc("");
              }}
              onRemoveAssignment={removeAssignment}
              onSetPriority={setPriority}
              onReconcile={() => void reconcile(categoryDetail.id)}
              onDeleted={() => {
                setSelectedOrderId(null);
                void loadOverview(true);
              }}
            />
          ) : (
            <MainOrderDetailPanel
              main={selectedMain}
              timing={timing}
              acting={acting}
              readOnly={readOnly}
              timeTrackingHref={timeTrackingHref}
              onReadyToUpload={() => void markReadyToUpload(selectedMain.id)}
              onSelectCategory={(id) => setSelectedOrderId(id)}
            />
          )}
        </Card>
      </div>
    </div>
  );
}

function MainOrderDetailPanel({
  main,
  timing,
  acting,
  readOnly = false,
  timeTrackingHref = "/shift-incharge/time-tracking",
  onReadyToUpload,
  onSelectCategory,
}: {
  main: MainOrderSummary;
  timing: TimingSummary | null;
  acting: boolean;
  readOnly?: boolean;
  timeTrackingHref?: string;
  onReadyToUpload: () => void;
  onSelectCategory: (id: string) => void;
}) {
  const canUpload = main.display.allFinalQcCompleted && main.status !== "ready_to_upload";

  return (
    <div className="space-y-5">
      <CardHeader className="!mb-0">
        <CardTitle>{main.mainFolderName}</CardTitle>
        <PathWithCopy path={main.mainFolderPath} className="mt-1" />
        <p className="text-xs text-muted-foreground mt-1">
          {main.clientName ?? "No client"} · Registered {formatDateTime(main.registeredAt)}
          {main.registrationShift?.name && ` · Registered shift: ${main.registrationShift.name}`}
          {main.readyToUploadAt && ` · Ready ${formatDateTime(main.readyToUploadAt)}`}
        </p>
      </CardHeader>

      <div className="flex flex-wrap gap-2">
        {main.display.badges.map((badge) => (
          <StatusBadge key={badge} status={badge.toLowerCase().replace(/\s+/g, "_")} />
        ))}
        {canUpload && !readOnly && (
          <Button size="sm" disabled={acting} onClick={onReadyToUpload}>
            Ready to Upload
          </Button>
        )}
        <Link href={timeTrackingHref}>
          <Button size="sm" variant="secondary">
            <Timer className="w-3.5 h-3.5 mr-1" />
            Time Tracking
          </Button>
        </Link>
      </div>

      <div>
        <div className="flex justify-between text-xs text-muted-foreground mb-1">
          <span>Main order progress</span>
          <span>{main.display.qcProgress}%</span>
        </div>
        <ProgressBar value={main.display.qcProgress} />
      </div>

      {timing && (
        <div className="grid grid-cols-3 gap-2">
          <KpiCard
            label="Avg edit time"
            value={timing.averageActualMinutes != null ? formatMinutes(timing.averageActualMinutes) : "—"}
          />
          <KpiCard
            label="Avg production"
            value={
              timing.averageProductionMinutes != null ? formatMinutes(timing.averageProductionMinutes) : "—"
            }
          />
          <KpiCard
            label="Avg gap"
            value={
              timing.averageGapMinutes != null
                ? `${timing.averageGapMinutes > 0 ? "+" : ""}${timing.averageGapMinutes.toFixed(2)} min`
                : "—"
            }
          />
        </div>
      )}

      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          File status · all categories
        </h4>
        <StatusChips counts={main.statusCounts} />
      </div>

      {main.finalDoneRootPath && (
        <div className="text-xs text-muted-foreground space-y-1">
          <div>Final Done root:</div>
          <PathWithCopy path={main.finalDoneRootPath} />
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-border/60">
        <table className="table-base text-xs">
          <thead>
            <tr>
              <th>Category</th>
              <th>Type</th>
              <th>Registered shift</th>
              <th>Images</th>
              <th>Progress</th>
              <th>Issues</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {main.categories.map((cat) => (
              <tr key={cat.id}>
                <td className="font-medium">
                  {cat.orderCategoryName ?? cat.folderName}
                  {cat.isPriority && (
                    <span className="ml-1">
                      <StatusBadge status="priority" />
                    </span>
                  )}
                </td>
                <td>{cat.imageCategory ?? "—"}</td>
                <td>{cat.shift?.name ?? "—"}</td>
                <td className="tabular-nums">
                  {cat.totalImageCount}
                  {(cat.referenceCount ?? 0) > 0 ? (
                    <span className="ml-1 text-muted-foreground">
                      (+{cat.referenceCount} ref)
                    </span>
                  ) : null}
                </td>
                <td className="tabular-nums">{cat.display.qcProgress}%</td>
                <td className="tabular-nums">{cat.issues.total > 0 ? cat.issues.total : "—"}</td>
                <td>
                  <Button size="sm" variant="ghost" onClick={() => onSelectCategory(cat.id)}>
                    Open
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CategoryDetailPanel({
  detail,
  timing,
  acting,
  readOnly = false,
  liveWorkflowHref = "/shift-incharge/production",
  assignDesigner,
  assignQc,
  onAssignDesignerChange,
  onAssignQcChange,
  onAssign,
  onRemoveAssignment,
  onSetPriority,
  onReconcile,
  onDeleted,
}: {
  detail: CategoryDetail;
  timing: TimingSummary | null;
  acting: boolean;
  readOnly?: boolean;
  liveWorkflowHref?: string;
  assignDesigner: string;
  assignQc: string;
  onAssignDesignerChange: (v: string) => void;
  onAssignQcChange: (v: string) => void;
  onAssign: (type: "designer" | "qc") => void;
  onRemoveAssignment: (orderId: string, id: string, type: "designer" | "qc") => void;
  onSetPriority: (orderId: string, isPriority: boolean) => void;
  onReconcile: () => void;
  onDeleted: () => void;
}) {
  const statusLabel = formatCategoryStatusLabel(detail.display);

  return (
    <div className="space-y-5">
      <CardHeader className="!mb-0">
        <CardTitle className="flex flex-wrap items-center gap-2">
          {detail.orderCategoryName ?? detail.folderName}
          {detail.isPriority && <StatusBadge status="priority" />}
        </CardTitle>
        <PathWithCopy path={detail.folderPath} className="mt-1" />
        <p className="text-xs text-muted-foreground mt-1">
          {detail.clientName ?? "No client"} · {detail.imageCategory ?? "Uncategorized"} · Registered{" "}
          {formatDateTime(detail.registeredAt)}
          {detail.shift?.name && ` · Registered shift: ${detail.shift.name}`}
        </p>
      </CardHeader>

      <div className="flex flex-wrap gap-2 items-center">
        <OrderTargetBadges
          order={{
            imageCategory: detail.imageCategory,
            avgEditMinutes: detail.avgEditMinutes,
          }}
        />
        <StatusBadge
          status={
            detail.display.hasFinalQc && detail.display.qcComplete
              ? detail.display.finalQcCompleted
                ? "qc_completed_final_qc_completed"
                : "qc_completed_final_qc"
              : detail.display.qcComplete
                ? "qc_completed"
                : detail.status
          }
        />
        <span className="text-xs text-muted-foreground">{statusLabel}</span>
        <PriorityToggle
          size="sm"
          checked={detail.isPriority}
          disabled={acting || readOnly}
          onChange={(checked) => void onSetPriority(detail.id, checked)}
          className="ml-auto"
        />
      </div>

      <div>
        <div className="flex justify-between text-xs text-muted-foreground mb-1">
          <span>QC progress</span>
          <span>
            {detail.display.qcProgress}% · {detail.totalImageCount} images
            {(detail.referenceCount ?? 0) > 0
              ? ` · ${detail.referenceCount} reference`
              : ""}
          </span>
        </div>
        <ProgressBar value={detail.display.qcProgress} />
      </div>

      {timing && (
        <div className="grid grid-cols-3 gap-2">
          <KpiCard
            label="Avg edit time"
            value={timing.averageActualMinutes != null ? formatMinutes(timing.averageActualMinutes) : "—"}
          />
          <KpiCard
            label="Avg production"
            value={
              timing.averageProductionMinutes != null ? formatMinutes(timing.averageProductionMinutes) : "—"
            }
          />
          <KpiCard
            label="Avg gap"
            value={
              timing.averageGapMinutes != null
                ? `${timing.averageGapMinutes > 0 ? "+" : ""}${timing.averageGapMinutes.toFixed(2)} min`
                : "—"
            }
          />
        </div>
      )}

      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">File status</h4>
        <StatusChips counts={detail.statusCounts} />
      </div>

      {detail.issues.total > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs space-y-1">
          <div className="font-medium text-amber-900">Issues ({detail.issues.total})</div>
          <div className="flex flex-wrap gap-2 text-muted-foreground">
            {detail.issues.wrongFolder > 0 && <span>Wrong folder: {detail.issues.wrongFolder}</span>}
            {detail.issues.qcRevert > 0 && <span>QC revert: {detail.issues.qcRevert}</span>}
            {detail.issues.unreclaimedReverts > 0 && (
              <span>Unreclaimed reverts: {detail.issues.unreclaimedReverts}</span>
            )}
            {detail.issues.correctionLogs > 0 && (
              <span>Correction logs: {detail.issues.correctionLogs}</span>
            )}
          </div>
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <h4 className="text-xs font-semibold mb-2">Assigned designers</h4>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {detail.assignedDesigners.map((d) => (
              <DesignerTag
                key={d.id}
                name={d.designerName}
                onRemove={readOnly ? undefined : () => onRemoveAssignment(detail.id, d.id, "designer")}
              />
            ))}
            {detail.assignedDesigners.length === 0 && (
              <span className="text-xs text-muted-foreground">None</span>
            )}
          </div>
          {!readOnly ? (
          <div className="flex gap-2">
            <Input
              className="text-sm"
              placeholder="Add designer"
              list="designer-assignment-options"
              value={assignDesigner}
              onChange={(e) => onAssignDesignerChange(e.target.value)}
            />
            <Button size="sm" variant="secondary" disabled={acting} onClick={() => onAssign("designer")}>
              Add
            </Button>
          </div>
          ) : null}
        </div>
        <div>
          <h4 className="text-xs font-semibold mb-2">Assigned QC</h4>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {detail.assignedQcs.map((q) => (
              <DesignerTag
                key={q.id}
                name={q.qcName}
                onRemove={readOnly ? undefined : () => onRemoveAssignment(detail.id, q.id, "qc")}
              />
            ))}
            {detail.assignedQcs.length === 0 && <span className="text-xs text-muted-foreground">None</span>}
          </div>
          {!readOnly ? (
          <div className="flex gap-2">
            <Input
              className="text-sm"
              placeholder="Add QC"
              list="qc-assignment-options"
              value={assignQc}
              onChange={(e) => onAssignQcChange(e.target.value)}
            />
            <Button size="sm" variant="secondary" disabled={acting} onClick={() => onAssign("qc")}>
              Add
            </Button>
          </div>
          ) : null}
        </div>
      </div>

      {detail.discoveredDesigners.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold mb-1">Discovered designer folders</h4>
          <div className="flex flex-wrap gap-1">
            {detail.discoveredDesigners.map((d) => (
              <span key={d.id} className="text-xs px-2 py-0.5 rounded bg-muted/50 font-mono">
                {d.folderName}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {!readOnly ? (
        <Button size="sm" variant="secondary" disabled={acting} onClick={onReconcile}>
          Reconcile
        </Button>
        ) : null}
        <Link href={liveWorkflowHref}>
          <Button size="sm" variant="secondary">
            <ExternalLink className="w-3.5 h-3.5 mr-1" />
            Live Workflow
          </Button>
        </Link>
        {!readOnly ? (
        <DeleteOrderButton orderId={detail.id} folderName={detail.folderName} onDeleted={onDeleted} />
        ) : null}
      </div>

      {(detail.recentReverts.length > 0 || detail.recentCorrections.length > 0) && (
        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          {detail.recentReverts.length > 0 && (
            <div>
              <h4 className="font-semibold mb-2">Recent reverts</h4>
              <ul className="space-y-1 text-muted-foreground">
                {detail.recentReverts.slice(0, 5).map((log) => (
                  <li key={log.id} className="truncate">
                    {log.fileName} · {log.revertedByDesigner ?? "—"} · {formatDateTime(log.occurredAt)}
                    {!log.reclaimedAt && " · open"}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {detail.recentCorrections.length > 0 && (
            <div>
              <h4 className="font-semibold mb-2">Recent corrections</h4>
              <ul className="space-y-1 text-muted-foreground">
                {detail.recentCorrections.slice(0, 5).map((log) => (
                  <li key={log.id} className="truncate">
                    {log.fileName} · #{log.correctionNumber} · {formatDateTime(log.occurredAt)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="overflow-x-auto max-h-72 rounded-lg border border-border/60">
        <table className="table-base text-xs">
          <thead className="sticky top-0 bg-card z-10">
            <tr>
              <th>File</th>
              <th>Status</th>
              <th>Designer</th>
              <th>QC</th>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            {detail.files.map((file, index) => {
              const isRef = Boolean(file.isReference);
              return (
              <tr key={file.id} className={cn(index % 2 === 1 && "bg-muted/20", isRef && "opacity-80")}>
                <td className="font-mono max-w-[160px] truncate" title={file.rawFileName}>
                  <span className="inline-flex items-center gap-1">
                    <span className="truncate">{file.rawFileName}</span>
                    {isRef ? <StatusBadge status="reference" /> : null}
                  </span>
                </td>
                <td>
                  {isRef ? (
                    <StatusBadge status="reference" />
                  ) : (
                    <StatusBadge
                      status={
                        file.status === "final_qc_completed"
                          ? "qc_completed_final_qc_completed"
                          : file.hasFinalQc
                          ? "qc_completed_final_qc"
                          : file.status === "completed"
                            ? "qc_completed"
                            : file.status
                      }
                    />
                  )}
                </td>
                <td className="max-w-[100px] truncate">{file.designerName ?? "—"}</td>
                <td className="max-w-[100px] truncate">{isRef ? "—" : file.qcName ?? "—"}</td>
                <td>
                  {isRef ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-0.5">
                      {hasEffectiveWrongFolderStatus(file) && <StatusBadge status="wrong_folder" />}
                      {file.flags.map((f, i) => (
                        <StatusBadge key={i} status={f.flagType} />
                      ))}
                    </div>
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
