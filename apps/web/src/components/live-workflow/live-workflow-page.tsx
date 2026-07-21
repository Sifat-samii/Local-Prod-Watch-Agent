"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns3,
  Eye,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  LoadingState,
  PathWithCopy,
  CopyPathButton,
  WorkflowStatusBadge,
  StatusBadge,
  useRealtime,
  type RealtimeEvent,
} from "@/components/ui";
import { OrderTargetBadges } from "@/components/order-target-badges";
import { clientFetchJson } from "@/lib/client-fetch";
import { designerKeysMatch } from "@/lib/folder-utils";
import {
  computeCategoryQcProgress,
  isQcCompletedItem,
} from "@/lib/order-progress";
import type { WorkflowItemTimeline } from "@/lib/workflow-item-timeline";
import {
  computeAlerts,
  computeGlobalAlerts,
  formatStatusAge,
  ageCategory,
  statusAgeMs,
} from "@/lib/live-workflow-priority";
import { canShowOrderTimeTrackingPauseControl } from "@/lib/order-time-pause";
import { hasEffectiveWrongFolderStatus } from "@/lib/wrong-folder-recovery";
import {
  getWorkflowItemDisplayFileName,
  getWorkflowItemDisplayPath,
} from "@/lib/workflow-item-display";
import { cn } from "@/lib/utils";
import { readWorkflowStatusFilter } from "@/lib/admin-command-center";
import {
  extractRealtimeMainOrderId,
  extractRealtimeOrderId,
  isWorkflowCategoryRefreshPayload,
  mergeLiveCategoryOrder,
  mergeLiveMainOrder,
  removeLiveCategoryOrder,
  type LiveWorkflowCategory,
  type LiveWorkflowMainOrder,
} from "@/lib/live-workflow-merge";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WorkflowItem {
  id: string;
  baseName: string;
  rawFileName: string;
  needQcFileName?: string | null;
  completedFileName?: string | null;
  finalQcFileName?: string | null;
  rawRelativePath?: string | null;
  inventoryRelativePath?: string | null;
  status: string;
  hasFinalQc?: boolean;
  imageCategory: string | null;
  targetEditMinutes: number | null;
  designerName: string | null;
  qcName: string | null;
  isReverted: boolean;
  isReference?: boolean;
  hasWrongFolderStatus: boolean;
  wrongFolderDetails: string | null;
  wrongFolderAt: string | null;
  // Timestamps (added to workflowItemSelect)
  claimedAt?: string | null;
  inProgressAt?: string | null;
  needQcAt?: string | null;
  qcInProgressAt?: string | null;
  completedAt?: string | null;
  finalQcCompletedAt?: string | null;
  editDurationSeconds?: number | null;
  qcDurationSeconds?: number | null;
  fileFlags?: FileFlag[];
  revertLogs?: { revertedByDesigner: string | null; occurredAt: string }[];
}

interface FileFlag {
  id: string;
  flagType: string;
  details: string;
  fileName: string | null;
}

interface FileRevertLog {
  id?: string;
  fileName?: string;
  baseName?: string;
  revertedByDesigner?: string | null;
  previousStatus?: string;
  revertType?: string;
  occurredAt?: string;
  reclaimedBy: string | null;
  reclaimedAt: string | null;
  revertDurationSeconds: number | null;
}

interface FullFileRevertLog {
  id: string;
  fileName: string;
  baseName: string;
  revertedByDesigner: string | null;
  previousStatus: string;
  revertType: string;
  occurredAt: string;
  reclaimedBy: string | null;
  reclaimedAt: string | null;
  revertDurationSeconds: number | null;
}

interface CorrectionLog {
  id: string;
  fileName: string;
  baseName: string;
  correctionNumber: number;
  designerName: string | null;
  firstEditByDesigner?: string | null;
  qcName: string | null;
  occurredAt: string;
  reclaimedByDesigner: string | null;
  reclaimedAt: string | null;
  correctionFolderDurationSeconds: number | null;
  correctionDurationSeconds: number | null;
}

type OrderHistoryResponse = {
  order: { id: string; folderName: string };
  revertLogs: FullFileRevertLog[];
  correctionLogs: CorrectionLog[];
};

interface CategoryDisplay {
  primary: string;
  badges: string[];
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
  finalQcCompleted: boolean;
  hasFinalQc: boolean;
}

interface Order {
  id: string;
  folderName: string;
  folderPath: string;
  clientName: string | null;
  imageCategory: string | null;
  orderCategoryName?: string | null;
  isPriority?: boolean;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  registeredAt: string;
  timeTrackingPausedAt?: string | null;
  timePauses?: { pausedAt: string; resumedAt: string | null }[];
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: WorkflowItem[];
  fileRevertLogs: FileRevertLog[];
  correctionLogs?: CorrectionLog[];
  display?: CategoryDisplay;
}

interface MainOrderDisplay {
  primary: string;
  badges: string[];
  qcProgress: number;
  allQcComplete: boolean;
  allFinalQcComplete: boolean;
  allFinalQcCompleted: boolean;
  hasAnyFinalQc: boolean;
  readyToUpload: boolean;
}

interface MainOrder {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  status: string;
  registeredAt: string;
  categories: Order[];
  display: MainOrderDisplay;
  registrationShift?: { id: string | null; name: string | null } | null;
}

type WorkflowFilters = {
  search: string;
  status: string;
  designer: string;
  qc: string;
};

type OptionalCol = "target" | "age" | "path";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const WORKFLOW_STATUS_ORDER = [
  "not_started",
  "not_started_reverted",
  "reverted",
  "in_progress",
  "need_qc",
  "qc_in_progress",
  "need_correction",
  "completed",
  "final_qc",
  "final_qc_completed",
  "wrong_folder",
  "error_file_name",
  "critical_error",
];

const OPTIONAL_COLS: { key: OptionalCol; label: string }[] = [
  { key: "target", label: "Target time" },
  { key: "age", label: "Age in status" },
  { key: "path", label: "File path" },
];

const DEFAULT_FILTERS: WorkflowFilters = {
  search: "",
  status: "",
  designer: "",
  qc: "",
};

const DEFAULT_VISIBLE_COLS = new Set<OptionalCol>(["age", "path"]);
const LIVE_WORKFLOW_AUTO_SYNC_INTERVAL_MS = 2_000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function employeeIdFromLabel(name: string | null): string | null {
  if (!name) return null;
  const m = name.match(/_(\d+)(?:_.*)?$/i);
  return m?.[1] ?? null;
}

function nameFilterMatch(value: string | null, filter: string): boolean {
  if (!value) return false;
  return value.toLowerCase() === filter.toLowerCase() || designerKeysMatch(value, filter);
}

function itemMatchesSearch(item: WorkflowItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const revertedBy = latestRevertedByDesigner(item);
  const parts = [
    getWorkflowItemDisplayFileName(item),
    item.rawFileName,
    item.baseName,
    item.designerName,
    item.qcName,
    revertedBy,
    employeeIdFromLabel(item.designerName),
    employeeIdFromLabel(item.qcName),
    employeeIdFromLabel(revertedBy),
  ]
    .filter(Boolean)
    .map((p) => String(p).toLowerCase());
  return parts.some((p) => p.includes(q));
}

function isRevertedNotStarted(item: WorkflowItem): boolean {
  return item.isReverted && item.status === "not_started";
}

function latestRevertedByDesigner(item: WorkflowItem): string | null {
  return item.revertLogs?.[0]?.revertedByDesigner ?? null;
}

function itemHasFlag(item: WorkflowItem, flagType: string): boolean {
  return !!item.fileFlags?.some((f) => f.flagType === flagType);
}

function itemFlag(item: WorkflowItem, flagType: string): FileFlag | undefined {
  return item.fileFlags?.find((f) => f.flagType === flagType);
}

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function formatMinutes(seconds: number | null): string {
  if (seconds == null) return "-";
  return `${Math.round((seconds / 60) * 10) / 10}`;
}

function itemAgeMs(
  item: WorkflowItem,
  pauses: { pausedAt: string; resumedAt: string | null }[] = []
): number | null {
  return statusAgeMs(
    {
      status: item.status,
      inProgressAt: item.inProgressAt,
      needQcAt: item.needQcAt,
      qcInProgressAt: item.qcInProgressAt,
      completedAt: item.completedAt,
      finalQcCompletedAt: item.finalQcCompletedAt,
      wrongFolderAt: item.wrongFolderAt,
      claimedAt: item.claimedAt,
    },
    pauses.map((p) => ({
      pausedAt: new Date(p.pausedAt),
      resumedAt: p.resumedAt ? new Date(p.resumedAt) : null,
    }))
  );
}

function resolveItemCopyPath(item: WorkflowItem, orderFolderPath: string): string {
  const rel = getWorkflowItemDisplayPath(item).trim();
  if (!rel) return "";
  if (/^[a-zA-Z]:[\\/]/.test(rel) || rel.startsWith("\\\\")) return rel;
  const sep = orderFolderPath.includes("\\") ? "\\" : "/";
  const base = orderFolderPath.replace(/[/\\]+$/, "");
  const normalized = rel.replace(/^[/\\]+/, "").split(/[/\\]/).join(sep);
  return `${base}${sep}${normalized}`;
}

function filterWorkflowItems(
  items: WorkflowItem[],
  filters: WorkflowFilters
): WorkflowItem[] {
  return items.filter((item) => {
    // Status filter
    if (filters.status) {
      if (filters.status === "reverted") {
        if (!isRevertedNotStarted(item)) return false;
      } else if (filters.status === "wrong_folder") {
        if (!hasEffectiveWrongFolderStatus(item)) return false;
      } else if (filters.status === "final_qc") {
        if (!item.hasFinalQc && item.status !== "final_qc" && item.status !== "final_qc_completed") return false;
      } else if (filters.status === "completed") {
        if (item.status !== "completed" || item.hasFinalQc) return false;
      } else if (item.status !== filters.status) {
        return false;
      }
    }

    // Designer filter
    if (
      filters.designer &&
      !nameFilterMatch(item.designerName, filters.designer) &&
      !nameFilterMatch(latestRevertedByDesigner(item), filters.designer)
    )
      return false;

    // QC filter
    if (filters.qc && !nameFilterMatch(item.qcName, filters.qc)) return false;

    // Search filter
    if (!itemMatchesSearch(item, filters.search)) return false;

    return true;
  });
}

function hasActiveFilters(filters: WorkflowFilters): boolean {
  return !!(
    filters.search.trim() ||
    filters.status ||
    filters.designer ||
    filters.qc
  );
}

function flattenCategories(mainOrders: MainOrder[]): Order[] {
  return mainOrders.flatMap((m) => m.categories);
}

function sortCategories(categories: Order[]): Order[] {
  return [...categories].sort((a, b) => {
    if (a.isPriority !== b.isPriority) return Number(b.isPriority) - Number(a.isPriority);
    return (a.orderCategoryName ?? a.folderName).localeCompare(
      b.orderCategoryName ?? b.folderName
    );
  });
}

function mainOrderBadgeStatus(badge: string): string {
  if (badge === "QC Completed") return "qc_completed";
  if (badge === "Final QC") return "final_qc";
  if (badge === "QC Completed + Final QC Completed") return "qc_completed_final_qc_completed";
  if (badge === "Ready To Upload") return "ready_to_upload";
  if (badge === "In Progress") return "in_progress";
  if (badge === "Not Started") return "not_started";
  return badge;
}

function mainOrderAssignmentCounts(categories: Order[]) {
  const designers = new Set<string>();
  const qcs = new Set<string>();
  for (const cat of categories) {
    for (const d of cat.assignedDesigners) designers.add(d.designerName);
    for (const q of cat.assignedQcs) qcs.add(q.qcName);
  }
  return { orderCount: categories.length, designerCount: designers.size, qcCount: qcs.size };
}

// ---------------------------------------------------------------------------
// Relative-time hook (updates every 30 s)
// ---------------------------------------------------------------------------

function useRelativeTime(ts: number | null): string {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ts) return;
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, [ts]);
  if (!ts) return "";
  const mins = Math.floor((Date.now() - ts) / 60_000);
  if (mins < 1) return "just now";
  if (mins === 1) return "1m ago";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

const DEFAULT_NEW_ORDER_HREF = "/shift-incharge/orders?tab=create";

export function LiveWorkflowPage({
  readOnly = false,
  newOrderHref = DEFAULT_NEW_ORDER_HREF,
}: {
  readOnly?: boolean;
  newOrderHref?: string | null;
}) {
  const searchParams = useSearchParams();
  const [mainOrders, setMainOrders] = useState<MainOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadWarning, setLoadWarning] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const diskSyncInFlightRef = useRef(false);
  const pendingDiskSyncRef = useRef<string[] | "all" | null>(null);

  const [workflowFilters, setWorkflowFilters] = useState<WorkflowFilters>(() => {
    return {
      ...DEFAULT_FILTERS,
      status: readWorkflowStatusFilter(searchParams),
    };
  });
  const [visibleCols, setVisibleCols] = useState<Set<OptionalCol>>(DEFAULT_VISIBLE_COLS);

  const toggleCol = useCallback((col: OptionalCol) => {
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(col)) next.delete(col);
      else next.add(col);
      return next;
    });
  }, []);

  // Fetch
  const fetchAllOrders = useCallback(async () => {
    const result = await clientFetchJson<{ mainOrders?: MainOrder[] }>(
      "/api/orders?shape=main-orders&scope=active&view=live"
    );
    if (result.ok) {
      setMainOrders(result.data.mainOrders ?? []);
      setLoadWarning("");
      setLastSyncedAt(Date.now());
      return true;
    }
    setLoadWarning(result.error);
    return false;
  }, []);

  const refreshCategoryOrder = useCallback(async (orderId: string) => {
    const result = await clientFetchJson<{
      refresh?: string;
      mainOrderId?: string | null;
      orphanMainOrderId?: string | null;
      category?: LiveWorkflowCategory;
    }>(`/api/orders?shape=main-orders&scope=active&view=live&orderId=${encodeURIComponent(orderId)}`);

    if (!result.ok || result.data.refresh !== "category" || !result.data.category) {
      return false;
    }

    const category = result.data.category;
    setMainOrders((current) =>
      mergeLiveCategoryOrder(current as LiveWorkflowMainOrder[], {
        mainOrderId: result.data.mainOrderId ?? null,
        orphanMainOrderId: result.data.orphanMainOrderId ?? null,
        category,
      }) as MainOrder[]
    );
    setLoadWarning("");
    setLastSyncedAt(Date.now());
    return true;
  }, []);

  const refreshMainOrder = useCallback(async (mainOrderId: string) => {
    const result = await clientFetchJson<{
      refresh?: string;
      mainOrder?: LiveWorkflowMainOrder;
    }>(
      `/api/orders?shape=main-orders&scope=active&view=live&mainOrderId=${encodeURIComponent(mainOrderId)}`
    );

    if (!result.ok || result.data.refresh !== "mainOrder" || !result.data.mainOrder) {
      return false;
    }

    setMainOrders((current) =>
      mergeLiveMainOrder(current as LiveWorkflowMainOrder[], result.data.mainOrder!) as MainOrder[]
    );
    setLoadWarning("");
    setLastSyncedAt(Date.now());
    return true;
  }, []);

  const reloadFromDisk = useCallback(
    async (orderIds?: string[]) => {
      if (diskSyncInFlightRef.current) {
        pendingDiskSyncRef.current = orderIds && orderIds.length > 0 ? orderIds : "all";
        return;
      }
      diskSyncInFlightRef.current = true;
      setRefreshing(true);
      try {
        if (orderIds && orderIds.length > 0) {
          const uniqueOrderIds = [...new Set(orderIds)];
          const result = await clientFetchJson<{ synced?: number }>("/api/orders/reconcile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderIds: uniqueOrderIds }),
          });
          if (!result.ok) setLoadWarning(result.error);
          else setLoadWarning("");
        } else {
          const result = await clientFetchJson<{ synced?: number }>("/api/orders/reconcile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          if (!result.ok) setLoadWarning(result.error);
          else setLoadWarning("");
        }
        await fetchAllOrders();
      } finally {
        diskSyncInFlightRef.current = false;
        setRefreshing(false);
        const pending = pendingDiskSyncRef.current;
        pendingDiskSyncRef.current = null;
        if (pending) {
          void reloadFromDisk(pending === "all" ? undefined : pending);
        }
      }
    },
    [fetchAllOrders]
  );

  const reloadMainOrder = useCallback(
    (mo: MainOrder) => reloadFromDisk(mo.categories.map((c) => c.id)),
    [reloadFromDisk]
  );

  useEffect(() => {
    setLoading(true);
    fetchAllOrders().finally(() => setLoading(false));
  }, [fetchAllOrders]);

  const loadOrdersLive = useCallback(
    async (event?: RealtimeEvent) => {
      const liveEventTypes = new Set([
        "activity_instant",
        "activity_deferred",
        "order_created",
        "order_updated",
        "order_deleted",
        "qc2_arranged",
        "qc2_renamed",
      ]);
      if (event?.type && !liveEventTypes.has(event.type)) {
        return;
      }

      setRefreshing(true);
      try {
        const type = event?.type;
        const payload = event?.payload;

        if (type === "order_deleted") {
          const orderId = extractRealtimeOrderId(payload);
          if (orderId) {
            setMainOrders((current) => removeLiveCategoryOrder(current as LiveWorkflowMainOrder[], orderId) as MainOrder[]);
            setLastSyncedAt(Date.now());
            return;
          }
        }

        if (type === "order_created") {
          await fetchAllOrders();
          return;
        }

        if (
          (type === "activity_instant" || type === "activity_deferred") &&
          isWorkflowCategoryRefreshPayload(payload)
        ) {
          setMainOrders((current) => {
            const withCategory = mergeLiveCategoryOrder(current as LiveWorkflowMainOrder[], {
              mainOrderId: payload.mainOrderId,
              orphanMainOrderId: payload.orphanMainOrderId,
              category: payload.category,
            });
            return payload.mainOrder
              ? (mergeLiveMainOrder(withCategory, payload.mainOrder) as MainOrder[])
              : (withCategory as MainOrder[]);
          });
          setLoadWarning("");
          setLastSyncedAt(Date.now());
          return;
        }

        const orderId = extractRealtimeOrderId(payload);
        if (orderId && (await refreshCategoryOrder(orderId))) {
          return;
        }

        const mainOrderId = extractRealtimeMainOrderId(payload);
        if (mainOrderId && (await refreshMainOrder(mainOrderId))) {
          return;
        }

        await fetchAllOrders();
      } finally {
        setRefreshing(false);
      }
    },
    [fetchAllOrders, refreshCategoryOrder, refreshMainOrder]
  );

  useRealtime(loadOrdersLive);

  // Computed values
  const allCategories = useMemo(() => flattenCategories(mainOrders), [mainOrders]);
  const runningOrderIds = useMemo(
    () => allCategories.map((category) => category.id),
    [allCategories]
  );

  useEffect(() => {
    if (readOnly || loading || runningOrderIds.length === 0) return;
    const id = window.setInterval(() => {
      void reloadFromDisk(runningOrderIds);
    }, LIVE_WORKFLOW_AUTO_SYNC_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [loading, readOnly, reloadFromDisk, runningOrderIds]);

  const filterOptions = useMemo(() => {
    const statuses = new Set<string>();
    const designers = new Set<string>();
    const qcs = new Set<string>();
    for (const order of allCategories) {
      for (const item of order.workflowItems) {
        statuses.add(item.status);
        if (item.status === "final_qc_completed") statuses.add("final_qc_completed");
        else if (item.hasFinalQc || item.status === "final_qc") statuses.add("final_qc");
        if (item.status === "completed" && !item.hasFinalQc) statuses.add("completed");
        if (isRevertedNotStarted(item)) statuses.add("reverted");
        if (hasEffectiveWrongFolderStatus(item)) statuses.add("wrong_folder");
        if (item.designerName) designers.add(item.designerName);
        const revertedBy = latestRevertedByDesigner(item);
        if (revertedBy) designers.add(revertedBy);
        if (item.qcName) qcs.add(item.qcName);
      }
    }
    const sortNames = (a: string, b: string) =>
      a.localeCompare(b, undefined, { sensitivity: "base" });
    return {
      statuses: WORKFLOW_STATUS_ORDER.filter((s) => statuses.has(s)).concat(
        [...statuses].filter((s) => !WORKFLOW_STATUS_ORDER.includes(s)).sort()
      ),
      designers: [...designers].sort(sortNames),
      qcs: [...qcs].sort(sortNames),
    };
  }, [allCategories]);

  const filtersActive = hasActiveFilters(workflowFilters);

  const filteredCategoryCount = useMemo(() => {
    if (!filtersActive) return allCategories.length;
    return allCategories.filter(
      (o) => filterWorkflowItems(o.workflowItems, workflowFilters).length > 0
    ).length;
  }, [allCategories, workflowFilters, filtersActive]);

  const filteredMainOrderCount = useMemo(() => {
    if (!filtersActive) return mainOrders.length;
    return mainOrders.filter((m) =>
      m.categories.some((c) => filterWorkflowItems(c.workflowItems, workflowFilters).length > 0)
    ).length;
  }, [mainOrders, workflowFilters, filtersActive]);

  const totalFilteredItems = useMemo(
    () =>
      allCategories.reduce(
        (n, o) => n + filterWorkflowItems(o.workflowItems, workflowFilters).length,
        0
      ),
    [allCategories, workflowFilters]
  );

  const lastSyncLabel = useRelativeTime(lastSyncedAt);

  return (
    <div className="live-workflow w-full animate-fade-in">
      {loadWarning && (
        <p className="mb-3 rounded-lg border border-amber-200/60 bg-amber-50/50 px-3 py-2 text-xs text-amber-800">
          Could not refresh data: {loadWarning}. Will retry on next event…
        </p>
      )}

      <Card className="lw-shell-card w-full !p-0 overflow-hidden rounded-xl">
        <CardHeader className="mb-0 w-full border-b border-[var(--lw-border-subtle)] px-6 pb-4 pt-5 shadow-[0_8px_12px_-14px_rgba(15,23,42,0.3)]">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            <CardTitle className="lw-page-title">Live Workflow</CardTitle>
            <LiveStatusBadge refreshing={refreshing} />
            {lastSyncLabel && (
              <span className="lw-last-updated hidden sm:inline">
                Synced {lastSyncLabel}
              </span>
            )}
          </div>
          {!readOnly && newOrderHref != null && (
            <NewOrderButton
              href={newOrderHref}
              emphasize={!loading && mainOrders.length === 0}
            />
          )}
        </CardHeader>

        {/* ── Content ─────────────────────────────────────────────────── */}
        {loading ? (
          <LoadingState message="Loading workflow…" />
        ) : mainOrders.length === 0 ? (
          <EmptyState message="No orders registered yet" />
        ) : (
          <>
            <div className="px-6 pt-4">
              <WorkflowFilterBar
                filters={workflowFilters}
                options={filterOptions}
                onChange={setWorkflowFilters}
                resultCount={totalFilteredItems}
                categoryCount={filteredCategoryCount}
                mainOrderCount={filteredMainOrderCount}
                filtersActive={filtersActive}
              />
            </div>

            <div className="space-y-5 px-6 pb-6 pt-5">
              {mainOrders.map((mainOrder) => (
                <LiveMainOrderPanel
                  key={mainOrder.id}
                  mainOrder={mainOrder}
                  workflowFilters={workflowFilters}
                  filtersActive={filtersActive}
                  readOnly={readOnly}
                  refreshing={refreshing}
                  visibleCols={visibleCols}
                  onToggleCol={toggleCol}
                  onReload={() => void reloadMainOrder(mainOrder)}
                />
              ))}
              {filtersActive && totalFilteredItems === 0 && (
                <EmptyState message="No files match the current filters" />
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live status badge
// ---------------------------------------------------------------------------

function LiveStatusBadge({ refreshing }: { refreshing: boolean }) {
  return (
    <span className="lw-live-badge">
      <span
        className={cn("lw-live-dot", refreshing ? "animate-ping" : "animate-pulse")}
      />
      {refreshing ? "Updating…" : "Live"}
    </span>
  );
}

function NewOrderButton({ href, emphasize = false }: { href: string; emphasize?: boolean }) {
  return (
    <Link
      href={href}
      className={cn("lw-new-order-btn", emphasize && "lw-new-order-btn-emphasis")}
    >
      <span>New Order</span>
      <Plus className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden />
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Filter bar
// ---------------------------------------------------------------------------

function FilterColumn({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="lw-filter-label">{label}</label>
      {children}
    </div>
  );
}

function WorkflowFilterBar({
  filters,
  options,
  onChange,
  resultCount,
  categoryCount,
  mainOrderCount,
  filtersActive,
}: {
  filters: WorkflowFilters;
  options: { statuses: string[]; designers: string[]; qcs: string[] };
  onChange: (f: WorkflowFilters) => void;
  resultCount: number;
  categoryCount: number;
  mainOrderCount: number;
  filtersActive: boolean;
}) {
  return (
    <div className="space-y-3 border-t border-[var(--lw-border-subtle)] pt-4">
      {/* Dropdowns */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <FilterColumn label="Search">
          <div className="lw-search-wrap">
            <Search className="lw-search-icon" aria-hidden />
            <input
              type="search"
              className="lw-search-input"
              value={filters.search}
              onChange={(e) => onChange({ ...filters, search: e.target.value })}
              placeholder="Search files, name, or ID…"
            />
          </div>
        </FilterColumn>
        <FilterColumn label="Status">
          <select
            className="lw-filter-select"
            value={filters.status}
            onChange={(e) => onChange({ ...filters, status: e.target.value })}
          >
            <option value="">All statuses</option>
            {options.statuses.map((s) => (
              <option key={s} value={s}>
                {s === "completed"
                  ? "QC Completed"
                  : s === "final_qc"
                    ? "QC Completed + Final QC"
                    : s.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </FilterColumn>
        <FilterColumn label="Designer">
          <select
            className="lw-filter-select"
            value={filters.designer}
            onChange={(e) => onChange({ ...filters, designer: e.target.value })}
          >
            <option value="">All designers</option>
            {options.designers.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </FilterColumn>
        <FilterColumn label="QC">
          <select
            className="lw-filter-select"
            value={filters.qc}
            onChange={(e) => onChange({ ...filters, qc: e.target.value })}
          >
            <option value="">All QC</option>
            {options.qcs.map((q) => (
              <option key={q} value={q}>{q}</option>
            ))}
          </select>
        </FilterColumn>
      </div>

      {/* Results meta */}
      <div className="flex flex-wrap items-center justify-between gap-2 lw-filter-meta">
        <span>
          {filtersActive
            ? `${resultCount} file${resultCount === 1 ? "" : "s"} across ${categoryCount} categor${categoryCount === 1 ? "y" : "ies"} in ${mainOrderCount} main order${mainOrderCount === 1 ? "" : "s"}`
            : "Showing all files"}
        </span>
        {filtersActive && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange(DEFAULT_FILTERS)}
          >
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main order panel
// ---------------------------------------------------------------------------

function MainOrderStats({
  categoryCount,
  designerCount,
  qcCount,
}: {
  categoryCount: number;
  designerCount: number;
  qcCount: number;
}) {
  const items = [
    {
      value: categoryCount,
      label: categoryCount === 1 ? "category" : "categories",
    },
    {
      value: designerCount,
      label: designerCount === 1 ? "designer" : "designers",
    },
    { value: qcCount, label: "QC" },
  ];

  return (
    <div className="lw-main-stat-group" aria-label="Main order summary">
      {items.map((item, index) => (
        <span key={item.label} className="lw-main-stat-item">
          {index > 0 && (
            <span className="lw-main-stat-sep" aria-hidden="true">
              ·
            </span>
          )}
          <span className="lw-main-stat-value">{item.value}</span>
          <span className="lw-main-stat-label">{item.label}</span>
        </span>
      ))}
    </div>
  );
}

function LiveMainOrderPanel({
  mainOrder,
  workflowFilters,
  filtersActive,
  readOnly,
  refreshing,
  visibleCols,
  onToggleCol,
  onReload,
}: {
  mainOrder: MainOrder;
  workflowFilters: WorkflowFilters;
  filtersActive: boolean;
  readOnly: boolean;
  refreshing: boolean;
  visibleCols: Set<OptionalCol>;
  onToggleCol: (col: OptionalCol) => void;
  onReload: () => void;
}) {
  const visibleCategories = useMemo(() => {
    const sorted = sortCategories(mainOrder.categories);
    return sorted.filter(
      (c) =>
        !filtersActive ||
        filterWorkflowItems(c.workflowItems, workflowFilters).length > 0
    );
  }, [mainOrder.categories, workflowFilters, filtersActive]);

  const [activeTabId, setActiveTabId] = useState<string>(
    () => visibleCategories[0]?.id ?? ""
  );
  const [collapsed, setCollapsed] = useState(false);

  // Panel-level alert summary — must be above any early return
  const panelAlerts = useMemo(
    () =>
      computeGlobalAlerts([
        {
          categories: mainOrder.categories.map((c) => ({
            workflowItems: c.workflowItems,
            fileRevertLogs: c.fileRevertLogs,
          })),
        },
      ]),
    [mainOrder.categories]
  );

  useEffect(() => {
    if (visibleCategories.length === 0) return;
    if (!visibleCategories.some((c) => c.id === activeTabId)) {
      setActiveTabId(visibleCategories[0].id);
    }
  }, [visibleCategories, activeTabId]);

  if (visibleCategories.length === 0) return null;

  const activeOrder =
    visibleCategories.find((c) => c.id === activeTabId) ?? visibleCategories[0];
  const activeItems = filterWorkflowItems(activeOrder.workflowItems, workflowFilters);
  const { orderCount, designerCount, qcCount } = mainOrderAssignmentCounts(
    mainOrder.categories
  );
  const mainOrderQcCompleted = mainOrder.categories.reduce(
    (sum, category) => sum + category.workflowItems.filter(isQcCompletedItem).length,
    0
  );
  const mainOrderTotalFiles = mainOrder.categories.reduce(
    (sum, category) => sum + category.totalImageCount,
    0
  );

  return (
    <div className="lw-main-panel">
      {/* Panel header */}
      <div className="lw-main-header">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1.5">
              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                className="lw-collapse-btn -ml-0.5 mt-0.5 shrink-0"
                title={collapsed ? "Expand panel" : "Collapse panel"}
                aria-expanded={!collapsed}
                aria-label={collapsed ? "Expand main order panel" : "Collapse main order panel"}
              >
                {collapsed ? (
                  <ChevronRight className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div className="lw-main-title">{mainOrder.mainFolderName}</div>
                <PathWithCopy
                  path={mainOrder.mainFolderPath}
                  className="mt-1"
                  pathClassName="text-[var(--lw-text-muted)]"
                />
                <div className="mt-1 text-sm text-[var(--lw-text-muted)]">
                  Registered {formatDateTime(mainOrder.registeredAt)}
                </div>
                {(mainOrder.clientName ||
                  mainOrder.registrationShift?.name ||
                  mainOrder.display.badges.length > 0) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    {mainOrder.clientName && (
                      <span className="text-sm font-medium text-[var(--lw-text-secondary)]">
                        Client: {mainOrder.clientName}
                      </span>
                    )}
                    {(mainOrder.display.badges.length > 0 ||
                      mainOrder.registrationShift?.name) && (
                      <span className="flex flex-wrap items-center gap-2 text-sm text-[var(--lw-text-muted)]">
                        {mainOrder.registrationShift?.name && (
                          <span>
                            Registered shift:{" "}
                            <span className="font-medium text-[var(--lw-text-secondary)]">
                              {mainOrder.registrationShift.name}
                            </span>
                          </span>
                        )}
                        {mainOrder.display.badges.map((badge) => (
                          <StatusBadge key={badge} status={mainOrderBadgeStatus(badge)} />
                        ))}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right side: stat pills + badges + alert summary */}
          <div className="flex shrink-0 flex-col items-end gap-2">
            <div className="flex flex-wrap items-center justify-end">
              <MainOrderStats
                categoryCount={orderCount}
                designerCount={designerCount}
                qcCount={qcCount}
              />
            </div>
            {/* Panel-level alert pills */}
            {panelAlerts.total > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-1">
                {panelAlerts.wrongFolder > 0 && (
                  <span className="lw-panel-alert lw-panel-alert-danger">
                    <AlertTriangle className="h-3 w-3" />
                    {panelAlerts.wrongFolder} wrong folder
                  </span>
                )}
                {(panelAlerts.qcRevert > 0 || panelAlerts.unreclaimedRevert > 0) && (
                  <span className="lw-panel-alert lw-panel-alert-warning">
                    <AlertTriangle className="h-3 w-3" />
                    {panelAlerts.qcRevert + panelAlerts.unreclaimedRevert} revert
                  </span>
                )}
                {panelAlerts.needCorrection > 0 && (
                  <span className="lw-panel-alert lw-panel-alert-warning">
                    <AlertTriangle className="h-3 w-3" />
                    {panelAlerts.needCorrection} correction
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Progress bar — full header width, label aligned with title text */}
        <div className="mt-3 space-y-1.5">
          <div className="pl-[1.875rem]">
            <span className="text-sm text-[var(--lw-text-muted)]">
              Main order progress:{" "}
              <span className="font-medium text-[var(--lw-text-secondary)]">
                {mainOrder.display.qcProgress}%
              </span>
            </span>
          </div>
          <div className="flex items-center gap-3 pl-[1.875rem]">
            <div className="min-w-0 flex-1">
              <LiveWorkflowProgress value={mainOrder.display.qcProgress} />
            </div>
            <span className="lw-progress-value whitespace-nowrap tabular-nums">
              {mainOrderQcCompleted}/{mainOrderTotalFiles}
            </span>
          </div>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Category tab rail */}
          <div className="lw-tabs-bar">
        <div className="lw-tabs-scroll">
          {visibleCategories.map((category) => {
            const tabProgress =
              category.display?.qcProgress ??
              computeCategoryQcProgress(
                category.workflowItems,
                category.totalImageCount
              );
            const catAlerts = computeAlerts({
              workflowItems: category.workflowItems,
              fileRevertLogs: category.fileRevertLogs,
            });
            const tabLabel = category.orderCategoryName ?? category.folderName;
            const isActive = category.id === activeOrder.id;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => setActiveTabId(category.id)}
                className={cn(
                  "lw-tab",
                  isActive ? "lw-tab-active" : "lw-tab-inactive"
                )}
              >
                <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                  <span className="truncate">{tabLabel}</span>
                  {category.isPriority && (
                    <span className="lw-priority-pill">Priority</span>
                  )}
                  {catAlerts.total > 0 && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0"
                      title={`${catAlerts.total} alert${catAlerts.total !== 1 ? "s" : ""}`}
                    />
                  )}
                </span>
                <span className="truncate text-xs tabular-nums text-[var(--lw-text-muted)]">
                  {tabProgress}% · {category.totalImageCount} files
                </span>
              </button>
            );
          })}
        </div>
        {!readOnly && (
          <div className="lw-tabs-actions">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className={cn(
                "lw-reload-btn lw-reload-btn-strong",
                refreshing && "lw-reload-btn-syncing"
              )}
              title="Reconcile this order from disk and refresh (auto every 2 seconds)"
              onClick={onReload}
            >
              <RefreshCw
                className={cn("lw-reload-btn-icon", refreshing && "animate-spin")}
                strokeWidth={2.5}
              />
              <span>{refreshing ? "Syncing…" : "Sync"}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Category workspace */}
      <LiveOrderWorkflow
        order={activeOrder}
        items={activeItems}
        filtersActive={filtersActive}
        visibleCols={visibleCols}
        onToggleCol={onToggleCol}
        embedded
        readOnly={readOnly}
        refreshing={refreshing}
        onReload={onReload}
      />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Progress bar
// ---------------------------------------------------------------------------

function LiveWorkflowProgress({ value }: { value: number }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div className="lw-progress-track">
      <div className="lw-progress-fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category workspace (table + drawer)
// ---------------------------------------------------------------------------

function LiveOrderWorkflow({
  order,
  items,
  filtersActive,
  embedded = false,
  visibleCols,
  onToggleCol,
  readOnly = false,
  refreshing = false,
  onReload,
}: {
  order: Order;
  items: WorkflowItem[];
  filtersActive: boolean;
  embedded?: boolean;
  visibleCols: Set<OptionalCol>;
  onToggleCol: (col: OptionalCol) => void;
  readOnly?: boolean;
  refreshing?: boolean;
  onReload?: () => void;
}) {
  const [openLog, setOpenLog] = useState<"revert" | "correction" | null>(null);
  const [selectedItem, setSelectedItem] = useState<WorkflowItem | null>(null);
  const [previewItem, setPreviewItem] = useState<WorkflowItem | null>(null);
  const [showFullTimeline, setShowFullTimeline] = useState(false);
  const [markingReference, setMarkingReference] = useState(false);
  const [pendingReferenceIds, setPendingReferenceIds] = useState<Set<string>>(() => new Set());
  const [referenceSaving, setReferenceSaving] = useState(false);
  const [referenceError, setReferenceError] = useState("");
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseError, setPauseError] = useState<string | null>(null);

  const orderTimePauses = order.timePauses ?? [];
  const showPauseControl =
    !readOnly &&
    canShowOrderTimeTrackingPauseControl(order.status, order.timeTrackingPausedAt);

  async function toggleTimeTrackingPause() {
    if (!onReload) return;
    setPauseBusy(true);
    setPauseError(null);
    try {
      const action = order.timeTrackingPausedAt
        ? "resume_time_tracking"
        : "pause_time_tracking";
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Request failed");
      }
      onReload();
    } catch (e) {
      setPauseError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setPauseBusy(false);
    }
  }

  const displayItems = filtersActive ? items : order.workflowItems;
  const referenceCount = order.workflowItems.filter((item) => item.isReference).length;
  const progress = computeCategoryQcProgress(order.workflowItems, order.totalImageCount);
  const qcCompletedCount = order.workflowItems.filter(isQcCompletedItem).length;

  const statusCounts = displayItems.reduce<Record<string, number>>((acc, w) => {
    if (w.isReference) {
      acc.reference = (acc.reference ?? 0) + 1;
      return acc;
    }
    const key =
      w.status === "final_qc_completed"
        ? "final_qc_completed"
        : w.hasFinalQc || w.status === "final_qc"
        ? "final_qc"
        : w.status === "completed"
          ? "completed"
          : w.status;
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  const revertedCount = displayItems.filter(isRevertedNotStarted).length;
  const qcRevertCount = displayItems.filter((i) => itemHasFlag(i, "qc_revert")).length;
  const wrongFolderCount = displayItems.filter((i) => hasEffectiveWrongFolderStatus(i)).length;

  const sortedStatuses = [
    ...WORKFLOW_STATUS_ORDER.filter((s) => statusCounts[s]),
    ...Object.keys(statusCounts).filter((s) => !WORKFLOW_STATUS_ORDER.includes(s)),
  ];

  const categoryTitle = order.orderCategoryName ?? order.folderName;

  // When drawer closes, clear selection
  const closeDrawer = useCallback(() => {
    setSelectedItem(null);
    setShowFullTimeline(false);
  }, []);

  const closePreviewDrawer = useCallback(() => {
    setPreviewItem(null);
  }, []);

  const togglePreviewDrawer = useCallback((item: WorkflowItem) => {
    setPreviewItem((current) => (current?.id === item.id ? null : item));
  }, []);

  const enterMarkReferenceMode = useCallback(() => {
    setMarkingReference(true);
    setReferenceError("");
    setPendingReferenceIds(
      new Set(order.workflowItems.filter((item) => item.isReference).map((item) => item.id))
    );
    setSelectedItem(null);
    setShowFullTimeline(false);
  }, [order.workflowItems]);

  const cancelMarkReferenceMode = useCallback(() => {
    setMarkingReference(false);
    setPendingReferenceIds(new Set());
    setReferenceError("");
  }, []);

  const togglePendingReference = useCallback((itemId: string) => {
    setPendingReferenceIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }, []);

  const applyReferenceMarks = useCallback(async () => {
    const updates = order.workflowItems
      .map((item) => ({
        id: item.id,
        isReference: pendingReferenceIds.has(item.id),
      }))
      .filter((update) => Boolean(order.workflowItems.find((item) => item.id === update.id)?.isReference) !== update.isReference);

    if (updates.length === 0) {
      cancelMarkReferenceMode();
      return;
    }

    setReferenceSaving(true);
    setReferenceError("");
    try {
      const result = await clientFetchJson<{ ok?: boolean; error?: string }>(
        `/api/orders/${encodeURIComponent(order.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set_reference", updates }),
        }
      );
      if (!result.ok) {
        setReferenceError(result.error || "Failed to update reference files");
        return;
      }
      cancelMarkReferenceMode();
    } finally {
      setReferenceSaving(false);
    }
  }, [cancelMarkReferenceMode, order.id, order.workflowItems, pendingReferenceIds]);

  // Navigate prev/next inside display items
  const navigateDrawer = useCallback(
    (dir: "prev" | "next") => {
      if (!selectedItem) return;
      const idx = displayItems.findIndex((i) => i.id === selectedItem.id);
      const next =
        dir === "prev"
          ? displayItems[idx - 1]
          : displayItems[idx + 1];
      if (next) {
        setSelectedItem(next);
        setShowFullTimeline(false);
      }
    },
    [selectedItem, displayItems]
  );

  const navigatePreview = useCallback(
    (dir: "prev" | "next") => {
      if (!previewItem) return;
      const idx = displayItems.findIndex((i) => i.id === previewItem.id);
      const next =
        dir === "prev"
          ? displayItems[idx - 1]
          : displayItems[idx + 1];
      if (next) setPreviewItem(next);
    },
    [previewItem, displayItems]
  );

  const selectedIdx = selectedItem
    ? displayItems.findIndex((i) => i.id === selectedItem.id)
    : -1;

  const previewIdx = previewItem
    ? displayItems.findIndex((i) => i.id === previewItem.id)
    : -1;

  return (
    <div className={embedded ? "lw-order-panel" : "lw-main-panel"}>
      {/* Category header */}
      <div className="lw-category-header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="lw-category-title">{categoryTitle}</div>
              {order.isPriority && <StatusBadge status="priority" />}
              {order.timeTrackingPausedAt && <StatusBadge status="paused" />}
            </div>
            <PathWithCopy
              path={order.folderPath}
              className="mt-1"
              pathClassName="text-[var(--lw-text-muted)]"
            />
            <div className="mt-1 text-sm text-[var(--lw-text-muted)]">
              Registered {formatDateTime(order.registeredAt)}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {showPauseControl && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pauseBusy || refreshing}
                onClick={() => void toggleTimeTrackingPause()}
                className="gap-1.5"
              >
                {order.timeTrackingPausedAt ? (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    {pauseBusy ? "Resuming…" : "Resume"}
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    {pauseBusy ? "Pausing…" : "Pause"}
                  </>
                )}
              </Button>
            )}
            <OrderTargetBadges order={order} />
            <StatusBadge
              status={
                order.display?.hasFinalQc && order.display.qcComplete
                  ? order.display.finalQcCompleted
                    ? "qc_completed_final_qc_completed"
                    : "qc_completed_final_qc"
                  : order.display?.qcComplete
                    ? "qc_completed"
                    : order.status
              }
            />
          </div>
        </div>
        {pauseError && (
          <p className="mt-2 text-sm text-red-600" role="alert">
            {pauseError}
          </p>
        )}

        {/* Progress */}
        <div className="mt-3 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <LiveWorkflowProgress value={progress} />
          </div>
          <span className="lw-progress-value whitespace-nowrap tabular-nums">
            {qcCompletedCount}/{order.totalImageCount}
          </span>
        </div>

        {/* Stat chips + log actions */}
        <div className="mt-3 flex flex-wrap items-center gap-2 lw-stat-chip-row">
          {sortedStatuses.map((status) => (
            <span key={status} className="lw-stat-chip">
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
              <span>×{statusCounts[status]}</span>
            </span>
          ))}
          {revertedCount > 0 && (
            <span className="lw-stat-chip">
              <StatusBadge status="reverted" />
              <span>×{revertedCount}</span>
            </span>
          )}
          {qcRevertCount > 0 && (
            <span className="lw-stat-chip">
              <StatusBadge status="qc_revert" />
              <span>×{qcRevertCount}</span>
            </span>
          )}
          {wrongFolderCount > 0 && (
            <span className="lw-stat-chip">
              <StatusBadge status="wrong_folder" />
              <span>×{wrongFolderCount}</span>
            </span>
          )}

          {/* Log buttons */}
          <div className="flex items-center gap-1 ml-auto">
            {markingReference ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={referenceSaving}
                  onClick={cancelMarkReferenceMode}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={referenceSaving}
                  onClick={() => void applyReferenceMarks()}
                >
                  {referenceSaving ? "Saving…" : "Apply reference"}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={enterMarkReferenceMode}
                title="Mark inventory files that should not go through production"
              >
                Mark reference
                {referenceCount > 0 ? (
                  <span className="ml-1 tabular-nums text-[var(--lw-text-muted)]">
                    ({referenceCount})
                  </span>
                ) : null}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setOpenLog("revert")}
            >
              Revert history
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setOpenLog("correction")}
            >
              Correction history
            </Button>
          </div>

          {filtersActive && displayItems.length !== order.workflowItems.length && (
            <span className="self-center text-xs text-[var(--lw-text-muted)]">
              ({displayItems.length} of {order.workflowItems.length} shown)
            </span>
          )}
        </div>
        {markingReference && (
          <p className="mt-2 text-xs text-[var(--lw-text-muted)]">
            Tick reference files, then Apply. Untick to remove the reference flag.
          </p>
        )}
        {referenceError && (
          <p className="mt-2 text-xs text-red-600" role="alert">
            {referenceError}
          </p>
        )}
      </div>

      {/* Preview drawer + table + detail drawer */}
      <div className="lw-workspace">
        {/* Left preview drawer */}
        <div
          className={cn(
            "lw-preview-drawer-zone",
            previewItem && "lw-preview-drawer-open"
          )}
          aria-hidden={!previewItem}
        >
          {previewItem && (
            <LiveFilePreviewDrawer
              item={previewItem}
              items={displayItems}
              selectedIdx={previewIdx}
              onClose={closePreviewDrawer}
              onNavigate={navigatePreview}
            />
          )}
        </div>

        {/* Table zone */}
        <div className="lw-table-zone">
          {displayItems.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-[var(--lw-text-muted)]">
              No files in this category
            </p>
          ) : (
            <table className="lw-workflow-table">
              <thead>
                <tr>
                  <th className="lw-file-cell">
                    <div className="flex items-center gap-1">
                      {markingReference ? (
                        <span className="w-4" aria-hidden="true" />
                      ) : (
                        <span className="lw-preview-eye-spacer" aria-hidden="true" />
                      )}
                      <span>File</span>
                    </div>
                  </th>
                  <th>Status</th>
                  <th>Designer</th>
                  <th>QC</th>
                  {visibleCols.has("target") && <th>Target</th>}
                  {visibleCols.has("age") && <th>Age</th>}
                  {visibleCols.has("path") && <th>Path</th>}
                  {/* Column picker lives in last header cell */}
                  <th className="w-8 text-right">
                    <ColumnVisibilityMenu
                      visibleCols={visibleCols}
                      onToggle={onToggleCol}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayItems.map((item) => {
                  const revertedBy = latestRevertedByDesigner(item);
                  const designerLabel =
                    isRevertedNotStarted(item) && revertedBy
                      ? `${revertedBy} (before revert)`
                      : item.designerName ?? "—";
                  const isSelected = selectedItem?.id === item.id;
                  const isPreviewOpen = previewItem?.id === item.id;
                  const ageMs = itemAgeMs(item, orderTimePauses);
                  const displayFileName = getWorkflowItemDisplayFileName(item);
                  const displayPath = getWorkflowItemDisplayPath(item);
                  const isRef = Boolean(item.isReference);

                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        "group",
                        !markingReference && "lw-row-clickable",
                        isSelected && "lw-row-selected",
                        isPreviewOpen && "lw-row-preview-active",
                        isRef && "opacity-80"
                      )}
                      onClick={() => {
                        if (markingReference) {
                          togglePendingReference(item.id);
                          return;
                        }
                        if (isSelected) {
                          closeDrawer();
                        } else {
                          setSelectedItem(item);
                          setShowFullTimeline(false);
                        }
                      }}
                      title={
                        markingReference
                          ? "Click to toggle reference"
                          : "Click to inspect file details"
                      }
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          if (markingReference) {
                            togglePendingReference(item.id);
                            return;
                          }
                          setSelectedItem(isSelected ? null : item);
                        }
                        if (e.key === "ArrowDown")
                          (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
                        if (e.key === "ArrowUp")
                          (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
                      }}
                      aria-selected={isSelected}
                    >
                      {/* File cell */}
                      <td
                        className="lw-file-cell"
                        title={displayPath}
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          {markingReference ? (
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-[var(--lw-accent,#2563eb)]"
                              checked={pendingReferenceIds.has(item.id)}
                              disabled={referenceSaving}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => togglePendingReference(item.id)}
                              aria-label={`Mark ${displayFileName} as reference`}
                            />
                          ) : (
                            <button
                              type="button"
                              className={cn(
                                "lw-preview-eye-btn",
                                isPreviewOpen && "lw-preview-eye-btn-active"
                              )}
                              title={
                                isPreviewOpen ? "Close image preview" : "Preview image"
                              }
                              aria-label={
                                isPreviewOpen ? "Close image preview" : "Preview image"
                              }
                              aria-pressed={isPreviewOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePreviewDrawer(item);
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <span className="max-w-[180px] truncate">{displayFileName}</span>
                          {isRef && <StatusBadge status="reference" />}
                          {itemHasFlag(item, "duplicate_file_name") && (
                            <span
                              title={itemFlag(item, "duplicate_file_name")?.details}
                            >
                              <StatusBadge status="duplicate_file_name" />
                            </span>
                          )}
                          {hasEffectiveWrongFolderStatus(item) && (
                            <span title={item.wrongFolderDetails ?? undefined}>
                              <StatusBadge status="wrong_folder" />
                            </span>
                          )}
                          {itemHasFlag(item, "qc_revert") && (
                            <StatusBadge status="qc_revert" />
                          )}
                          {itemFlag(item, "correction") && (
                            <span title={itemFlag(item, "correction")?.details}>
                              <StatusBadge
                                status={
                                  itemFlag(item, "correction")?.details ?? "correction"
                                }
                              />
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Status cell */}
                      <td>
                        {isRef ? (
                          <StatusBadge status="reference" />
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            <WorkflowStatusBadge
                              status={item.status}
                              hasFinalQc={item.hasFinalQc}
                            />
                            {isRevertedNotStarted(item) && (
                              <StatusBadge status="reverted" />
                            )}
                          </div>
                        )}
                      </td>

                      {/* Designer */}
                      <td className="!text-[13px]">{designerLabel}</td>

                      {/* QC */}
                      <td className="!text-[13px]">{isRef ? "—" : item.qcName ?? "—"}</td>

                      {/* Target (optional) */}
                      {visibleCols.has("target") && (
                        <td className="tabular-nums text-[12px] text-[var(--lw-text-muted)]">
                          {isRef
                            ? "—"
                            : item.targetEditMinutes != null
                              ? `${item.targetEditMinutes}m`
                              : "—"}
                        </td>
                      )}

                      {/* Age (optional) */}
                      {visibleCols.has("age") && (
                        <td>
                          {isRef ? (
                            <span className="text-[12px] text-[var(--lw-text-muted)]">—</span>
                          ) : ageMs != null ? (
                            <AgeCell ms={ageMs} />
                          ) : (
                            <span className="text-[12px] text-[var(--lw-text-muted)]">—</span>
                          )}
                        </td>
                      )}

                      {/* Path (optional) — copy icon only */}
                      {visibleCols.has("path") && (
                        <td className="w-10 text-center">
                          {(() => {
                            const path = resolveItemCopyPath(item, order.folderPath);
                            return path ? (
                              <CopyPathButton
                                value={path}
                                title="Copy current file path"
                              />
                            ) : (
                              <span className="text-[12px] text-[var(--lw-text-muted)]">—</span>
                            );
                          })()}
                        </td>
                      )}

                      {/* Spacer for column picker header */}
                      <td />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Right drawer zone */}
        <div
          className={cn(
            "lw-drawer-zone",
            selectedItem && "lw-drawer-open"
          )}
          aria-hidden={!selectedItem}
        >
          {selectedItem && (
            <LiveFileDetailDrawer
              item={selectedItem}
              items={displayItems}
              selectedIdx={selectedIdx}
              timePauses={orderTimePauses}
              onClose={closeDrawer}
              onNavigate={navigateDrawer}
              onOpenFullTimeline={() => setShowFullTimeline(true)}
            />
          )}
        </div>
      </div>

      {/* Modals */}
      {openLog === "revert" && (
        <RevertLogModal order={order} onClose={() => setOpenLog(null)} />
      )}
      {openLog === "correction" && (
        <CorrectionLogModal order={order} onClose={() => setOpenLog(null)} />
      )}
      {showFullTimeline && selectedItem && (
        <FileTimelineModal
          itemId={selectedItem.id}
          fileName={getWorkflowItemDisplayFileName(selectedItem)}
          status={selectedItem.status}
          hasFinalQc={selectedItem.hasFinalQc}
          onClose={() => setShowFullTimeline(false)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Age badge cell
// ---------------------------------------------------------------------------

function AgeCell({ ms }: { ms: number }) {
  const cat = ageCategory(ms);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[12px] tabular-nums font-medium",
        cat === "stale" && "text-red-600",
        cat === "warning" && "text-amber-600",
        cat === "normal" && "text-[var(--lw-text-muted)]"
      )}
      title={cat === "stale" ? "Stale — over 4 hours in this status" : undefined}
    >
      {cat !== "normal" && <Clock className="h-3 w-3 shrink-0" />}
      {formatStatusAge(ms)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Column visibility menu
// ---------------------------------------------------------------------------

function ColumnVisibilityMenu({
  visibleCols,
  onToggle,
}: {
  visibleCols: Set<OptionalCol>;
  onToggle: (col: OptionalCol) => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Toggle optional columns"
        className="lw-col-picker-btn"
        aria-label="Column visibility"
      >
        <Columns3 className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className="lw-col-menu">
          <p className="lw-col-menu-title">Optional columns</p>
          {OPTIONAL_COLS.map((col) => (
            <label key={col.key} className="lw-col-menu-item">
              <input
                type="checkbox"
                checked={visibleCols.has(col.key)}
                onChange={() => onToggle(col.key)}
                className="h-3.5 w-3.5 rounded"
              />
              <span>{col.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Left file preview drawer
// ---------------------------------------------------------------------------

function LiveFilePreviewDrawer({
  item,
  items,
  selectedIdx,
  onClose,
  onNavigate,
}: {
  item: WorkflowItem;
  items: WorkflowItem[];
  selectedIdx: number;
  onClose: () => void;
  onNavigate: (dir: "prev" | "next") => void;
}) {
  const [imgState, setImgState] = useState<"loading" | "loaded" | "error">("loading");
  const previewUrl = `/api/workflow-items/${item.id}/preview`;

  useEffect(() => {
    setImgState("loading");
  }, [item.id]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowUp") onNavigate("prev");
      if (e.key === "ArrowDown") onNavigate("next");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onNavigate]);

  const displayFileName = getWorkflowItemDisplayFileName(item);

  return (
    <div className="lw-file-preview-drawer">
      <div className="lw-drawer-header">
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[13px] font-semibold text-[var(--lw-text)]"
            title={displayFileName}
          >
            {displayFileName}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--lw-text-muted)]">Image preview</p>
        </div>
        <button
          type="button"
          className="lw-drawer-close"
          onClick={onClose}
          aria-label="Close preview"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="lw-preview-body">
        {imgState === "loading" && (
          <div className="lw-preview-loading">
            <LoadingState message="Loading preview…" />
          </div>
        )}
        {imgState === "error" && (
          <div className="lw-preview-error">
            <AlertTriangle className="mb-2 h-5 w-5 text-amber-600" />
            <p className="text-[13px] font-medium text-[var(--lw-text)]">
              Preview unavailable
            </p>
            <p className="mt-1 text-[12px] text-[var(--lw-text-muted)]">
              This format may not render in the browser, or the file is missing on disk.
            </p>
          </div>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={item.id}
          src={previewUrl}
          alt={displayFileName}
          className={cn(
            "lw-preview-image",
            imgState !== "loaded" && "hidden"
          )}
          onLoad={() => setImgState("loaded")}
          onError={() => setImgState("error")}
        />
      </div>

      <div className="lw-drawer-nav">
        <button
          type="button"
          className="lw-drawer-nav-btn"
          disabled={selectedIdx <= 0}
          onClick={() => onNavigate("prev")}
        >
          ↑ Prev
        </button>
        <span className="text-[11px] tabular-nums text-[var(--lw-text-muted)]">
          {selectedIdx + 1} / {items.length}
        </span>
        <button
          type="button"
          className="lw-drawer-nav-btn"
          disabled={selectedIdx >= items.length - 1}
          onClick={() => onNavigate("next")}
        >
          Next ↓
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Right file detail drawer
// ---------------------------------------------------------------------------

function LiveFileDetailDrawer({
  item,
  items,
  selectedIdx,
  timePauses = [],
  onClose,
  onNavigate,
  onOpenFullTimeline,
}: {
  item: WorkflowItem;
  items: WorkflowItem[];
  selectedIdx: number;
  timePauses?: { pausedAt: string; resumedAt: string | null }[];
  onClose: () => void;
  onNavigate: (dir: "prev" | "next") => void;
  onOpenFullTimeline: () => void;
}) {
  const [timeline, setTimeline] = useState<WorkflowItemTimeline | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState("");

  const loadTimeline = useCallback(async (id: string) => {
    setTimelineLoading(true);
    setTimelineError("");
    setTimeline(null);
    const result = await clientFetchJson<WorkflowItemTimeline>(
      `/api/workflow-items/${id}/timeline`
    );
    setTimelineLoading(false);
    if (result.ok) {
      setTimeline(result.data);
    } else {
      setTimelineError(result.error);
    }
  }, []);

  useEffect(() => {
    void loadTimeline(item.id);
  }, [item.id, loadTimeline]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") onNavigate("prev");
      if (e.key === "ArrowRight") onNavigate("next");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onNavigate]);

  const ageMs = itemAgeMs(item, timePauses);
  const displayFileName = getWorkflowItemDisplayFileName(item);
  const filePath =
    timeline?.currentPath ??
    getWorkflowItemDisplayPath(item) ??
    item.inventoryRelativePath ??
    item.rawRelativePath ??
    null;
  const recentEntries = timeline?.timeline.slice(-4) ?? [];

  return (
    <div className="lw-file-drawer">
      {/* Drawer header */}
      <div className="lw-drawer-header">
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[13px] font-semibold text-[var(--lw-text)]"
            title={displayFileName}
          >
            {displayFileName}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <WorkflowStatusBadge status={item.status} hasFinalQc={item.hasFinalQc} />
            {isRevertedNotStarted(item) && <StatusBadge status="reverted" />}
            {hasEffectiveWrongFolderStatus(item) && <StatusBadge status="wrong_folder" />}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="lw-drawer-close"
          aria-label="Close detail panel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Drawer body */}
      <div className="lw-drawer-body">
        {/* Age */}
        {ageMs != null && (
          <div className="lw-drawer-section">
            <p className="lw-drawer-section-title">Age in status</p>
            <AgeCell ms={ageMs} />
          </div>
        )}

        {/* Target time */}
        {item.targetEditMinutes != null && (
          <div className="lw-drawer-section">
            <p className="lw-drawer-section-title">Target edit time</p>
            <p className="text-[13px] font-medium text-[var(--lw-text)]">
              {item.targetEditMinutes} min
            </p>
          </div>
        )}

        {/* Actual times */}
        {(item.editDurationSeconds != null || item.qcDurationSeconds != null) && (
          <div className="lw-drawer-section">
            <p className="lw-drawer-section-title">Recorded times</p>
            <div className="flex gap-4 text-[12px] text-[var(--lw-text-secondary)]">
              {item.editDurationSeconds != null && (
                <span>
                  Edit:{" "}
                  <span className="font-medium">
                    {formatMinutes(item.editDurationSeconds)}m
                  </span>
                </span>
              )}
              {item.qcDurationSeconds != null && (
                <span>
                  QC:{" "}
                  <span className="font-medium">
                    {formatMinutes(item.qcDurationSeconds)}m
                  </span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Current location */}
        <div className="lw-drawer-section">
          <p className="lw-drawer-section-title">Current location</p>
          {timelineLoading && (
            <p className="text-[12px] text-[var(--lw-text-muted)]">Loading path…</p>
          )}
          {!timelineLoading && filePath ? (
            <PathWithCopy
              path={filePath}
              multiline
              pathClassName="text-[var(--lw-text-muted)] text-[11px]"
            />
          ) : (
            !timelineLoading && (
              <p className="text-[12px] text-[var(--lw-text-muted)]">
                Path unavailable — sync to refresh.
              </p>
            )
          )}
        </div>

        {/* Assignment */}
        {(item.designerName || item.qcName) && (
          <div className="lw-drawer-section">
            <p className="lw-drawer-section-title">Assignment</p>
            <div className="flex flex-col gap-1 text-[12px] text-[var(--lw-text-secondary)]">
              {item.designerName && (
                <span>
                  Designer: <span className="font-medium">{item.designerName}</span>
                </span>
              )}
              {item.qcName && (
                <span>
                  QC: <span className="font-medium">{item.qcName}</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Wrong folder details */}
        {hasEffectiveWrongFolderStatus(item) && item.wrongFolderDetails && (
          <div className="lw-drawer-section lw-drawer-section-alert">
            <p className="lw-drawer-section-title">Wrong folder</p>
            <p className="text-[12px] text-red-700">{item.wrongFolderDetails}</p>
          </div>
        )}

        {/* Active flags */}
        {(item.fileFlags?.length ?? 0) > 0 && (
          <div className="lw-drawer-section">
            <p className="lw-drawer-section-title">Flags</p>
            <div className="flex flex-wrap gap-1">
              {item.fileFlags?.map((flag) => (
                <span
                  key={flag.id}
                  className="text-[11px] rounded border border-[var(--lw-border)] bg-[var(--lw-row-alt)] px-1.5 py-0.5"
                  title={flag.details}
                >
                  {flag.flagType.replace(/_/g, " ")}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Recent timeline (last 4 events) */}
        <div className="lw-drawer-section">
          <p className="lw-drawer-section-title">Recent activity</p>
          {timelineLoading && (
            <div className="space-y-1.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-4 rounded bg-[var(--lw-row-alt)] animate-pulse"
                />
              ))}
            </div>
          )}
          {!timelineLoading && timelineError && (
            <div>
              <p className="text-[12px] text-[var(--lw-text-muted)]">
                {timelineError}
              </p>
              <button
                type="button"
                className="mt-1 text-[11px] text-primary underline"
                onClick={() => void loadTimeline(item.id)}
              >
                Retry
              </button>
            </div>
          )}
          {!timelineLoading && !timelineError && recentEntries.length === 0 && (
            <p className="text-[12px] text-[var(--lw-text-muted)]">
              No history recorded yet.
            </p>
          )}
          {!timelineLoading && recentEntries.length > 0 && (
            <div className="space-y-1.5">
              {recentEntries.map((entry, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 text-[11px] leading-snug"
                >
                  <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-[var(--lw-text-muted)] shrink-0" />
                  <div className="min-w-0">
                    <span className="font-medium text-[var(--lw-text)]">
                      {entry.state}
                    </span>
                    <span className="ml-1.5 text-[var(--lw-text-muted)]">
                      {new Date(entry.occurredAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {entry.note && (
                      <p className="text-[var(--lw-text-muted)] truncate">
                        {entry.note}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Open full timeline */}
        <div className="lw-drawer-section !pb-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={onOpenFullTimeline}
          >
            Open full timeline
          </Button>
        </div>
      </div>

      {/* Prev / Next navigation */}
      <div className="lw-drawer-nav">
        <button
          type="button"
          className="lw-drawer-nav-btn"
          disabled={selectedIdx <= 0}
          onClick={() => onNavigate("prev")}
          title="Previous file (←)"
        >
          ← Prev
        </button>
        <span className="text-[11px] text-[var(--lw-text-muted)]">
          {selectedIdx + 1} / {items.length}
        </span>
        <button
          type="button"
          className="lw-drawer-nav-btn"
          disabled={selectedIdx >= items.length - 1}
          onClick={() => onNavigate("next")}
          title="Next file (→)"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// File timeline modal (full, existing behavior)
// ---------------------------------------------------------------------------

function FileTimelineModal({
  itemId,
  fileName,
  status,
  hasFinalQc,
  onClose,
}: {
  itemId: string;
  fileName: string;
  status: string;
  hasFinalQc?: boolean;
  onClose: () => void;
}) {
  const [data, setData] = useState<WorkflowItemTimeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const result = await clientFetchJson<WorkflowItemTimeline>(
      `/api/workflow-items/${itemId}/timeline`
    );
    setLoading(false);
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
  }, [itemId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <LogModal title={`File timeline — ${fileName}`} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <WorkflowStatusBadge status={status} hasFinalQc={hasFinalQc} />
        {data && (
          <span className="text-xs text-[var(--lw-text-muted)]">
            {data.currentStatus}
          </span>
        )}
      </div>

      <div className="mb-5 rounded-lg border border-[var(--lw-border)] bg-[var(--lw-row-base)] p-4">
        <span className="lw-progress-label mb-2 block">Current location</span>
        {loading && (
          <p className="text-sm text-[var(--lw-text-muted)]">Loading path…</p>
        )}
        {!loading && data?.currentPath && (
          <PathWithCopy
            path={data.currentPath}
            multiline
            pathClassName="text-[var(--lw-text-muted)]"
          />
        )}
        {!loading && !data?.currentPath && (
          <p className="text-sm text-[var(--lw-text-muted)]">
            Path unavailable — run reconcile or wait for the next folder event.
          </p>
        )}
      </div>

      {loading && <LoadingState message="Loading timeline…" />}
      {!loading && error && (
        <p className="py-4 text-center text-sm text-[var(--lw-text-muted)]">{error}</p>
      )}
      {!loading && data && data.timeline.length === 0 && (
        <p className="py-4 text-center text-sm text-[var(--lw-text-muted)]">
          No state history recorded yet.
        </p>
      )}
      {!loading && data && data.timeline.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-[var(--lw-border)]">
          <table className="lw-timeline-table w-full text-sm">
            <thead>
              <tr>
                <th>State</th>
                <th>Timestamp</th>
                <th>Path</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {data.timeline.map((entry, index) => (
                <tr
                  key={`${entry.occurredAt}-${entry.eventType ?? entry.state}-${index}`}
                >
                  <td className="font-medium text-[var(--lw-text)]">
                    {entry.state}
                  </td>
                  <td className="whitespace-nowrap tabular-nums">
                    {formatDateTime(entry.occurredAt)}
                  </td>
                  <td
                    className="max-w-[240px] truncate lw-meta-mono"
                    title={entry.path ?? undefined}
                  >
                    {entry.path ?? "—"}
                  </td>
                  <td className="text-[var(--lw-text-muted)]">
                    {entry.note ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </LogModal>
  );
}

// ---------------------------------------------------------------------------
// Revert log modal
// ---------------------------------------------------------------------------

function RevertLogModal({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<OrderHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        setError(null);
        const data = await clientFetchJson<OrderHistoryResponse>(
          `/api/orders/${order.id}/history`
        );
        if (!data.ok) throw new Error(data.error);
        if (!cancelled) setHistory(data.data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load revert history");
        }
      }
    }

    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [order.id]);

  const designerLogs = history?.revertLogs.filter((l) => l.revertType !== "qc") ?? [];
  const qcLogs = history?.revertLogs.filter((l) => l.revertType === "qc") ?? [];
  return (
    <LogModal title={`Revert history — ${order.folderName}`} onClose={onClose} wide>
      {!history && !error ? (
        <LoadingState message="Loading revert history..." />
      ) : error ? (
        <div className="lw-log-empty">
          <p>{error}</p>
        </div>
      ) : (
        <>
          <HistoryLogSection title="Designer revert log">
            <HistoryLogTable
              logs={designerLogs}
              empty="No designer revert records"
              columns="revert"
            />
          </HistoryLogSection>
          <HistoryLogSection title="QC revert log" className="mt-6">
            <HistoryLogTable
              logs={qcLogs}
              empty="No QC revert records"
              columns="revert"
            />
          </HistoryLogSection>
        </>
      )}
    </LogModal>
  );
}

function HistoryLogSection({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <h4 className="lw-log-section-title">{title}</h4>
      {children}
    </section>
  );
}

type HistoryLogRow = FullFileRevertLog | CorrectionLog;

function HistoryLogTable({
  logs,
  empty,
  columns,
}: {
  logs: HistoryLogRow[];
  empty: string;
  columns: "revert" | "correction";
}) {
  if (logs.length === 0) {
    return (
      <div className="lw-log-empty">
        <p>{empty}</p>
      </div>
    );
  }

  return (
    <div className="lw-log-table-wrap">
      <table className="lw-log-table">
        <thead>
          <tr>
            <th>File</th>
            {columns === "correction" && <th>Correction</th>}
            {columns === "revert" ? (
              <>
                <th>Reverted by</th>
                <th>Revert at</th>
              </>
            ) : (
              <>
                <th>First edit by</th>
                <th>QC</th>
                <th>Correction at</th>
              </>
            )}
            <th>Reclaimed by</th>
            <th>Reclaimed at</th>
            {columns === "correction" ? (
              <>
                <th>In folder</th>
                <th>Fix time</th>
              </>
            ) : (
              <th>Duration</th>
            )}
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => {
            if (columns === "revert") {
              const revertLog = log as FullFileRevertLog;
              return (
                <tr key={revertLog.id}>
                  <td className="lw-log-file-cell" title={revertLog.fileName}>
                    {revertLog.fileName}
                  </td>
                  <td className="lw-log-person-cell">
                    {revertLog.revertedByDesigner ?? "—"}
                  </td>
                  <td className="lw-log-time-cell">
                    {formatDateTime(revertLog.occurredAt)}
                  </td>
                  <td className="lw-log-person-cell">
                    {revertLog.reclaimedBy ?? "—"}
                  </td>
                  <td className="lw-log-time-cell">
                    {formatDateTime(revertLog.reclaimedAt)}
                  </td>
                  <td className="lw-log-duration-cell">
                    {formatDurationMinutes(revertLog.revertDurationSeconds)}
                  </td>
                </tr>
              );
            }

            const correctionLog = log as CorrectionLog;
            return (
              <tr key={correctionLog.id}>
                <td className="lw-log-file-cell" title={correctionLog.fileName}>
                  {correctionLog.fileName}
                </td>
                <td>
                  <StatusBadge status={`correction x ${correctionLog.correctionNumber}`} />
                </td>
                <td className="lw-log-person-cell">
                  {correctionLog.firstEditByDesigner ?? correctionLog.designerName ?? "—"}
                </td>
                <td className="lw-log-person-cell">{correctionLog.qcName ?? "—"}</td>
                <td className="lw-log-time-cell">
                  {formatDateTime(correctionLog.occurredAt)}
                </td>
                <td className="lw-log-person-cell">
                  {correctionLog.reclaimedByDesigner ?? "—"}
                </td>
                <td className="lw-log-time-cell">
                  {formatDateTime(correctionLog.reclaimedAt)}
                </td>
                <td className="lw-log-duration-cell">
                  {formatDurationMinutes(correctionLog.correctionFolderDurationSeconds)}
                </td>
                <td className="lw-log-duration-cell">
                  {formatDurationMinutes(correctionLog.correctionDurationSeconds)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function formatDurationMinutes(seconds: number | null): string {
  if (seconds == null) return "—";
  return `${formatMinutes(seconds)} min`;
}

// ---------------------------------------------------------------------------
// Correction log modal
// ---------------------------------------------------------------------------

function CorrectionLogModal({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<OrderHistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        setError(null);
        const data = await clientFetchJson<OrderHistoryResponse>(
          `/api/orders/${order.id}/history`
        );
        if (!data.ok) throw new Error(data.error);
        if (!cancelled) setHistory(data.data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load correction history");
        }
      }
    }

    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [order.id]);

  return (
    <LogModal title={`Correction history — ${order.folderName}`} onClose={onClose} wide>
      {!history && !error ? (
        <LoadingState message="Loading correction history..." />
      ) : error ? (
        <div className="lw-log-empty">
          <p>{error}</p>
        </div>
      ) : (
        <HistoryLogTable
          logs={history?.correctionLogs ?? []}
          empty="No correction records"
          columns="correction"
        />
      )}
    </LogModal>
  );
}

// ---------------------------------------------------------------------------
// Log modal wrapper
// ---------------------------------------------------------------------------

function LogModal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div className="live-workflow">
      <div
        className="lw-modal-overlay"
        onClick={onClose}
        role="presentation"
      >
        <div
          className={cn("lw-modal-panel", wide && "lw-modal-panel-wide")}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="lw-log-modal-title"
        >
          <div className="lw-modal-header">
            <h3 id="lw-log-modal-title" className="lw-modal-title">
              {title}
            </h3>
            <button
              type="button"
              className="lw-drawer-close"
              onClick={onClose}
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="lw-modal-body">{children}</div>
        </div>
      </div>
    </div>,
    document.body
  );
}
