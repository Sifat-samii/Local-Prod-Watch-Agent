"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { RefreshCw, Search } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  LoadingState,
  PathWithCopy,
  WorkflowStatusBadge,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { OrderTargetBadges } from "@/components/order-target-badges";
import { clientFetchJson } from "@/lib/client-fetch";
import { designerKeysMatch } from "@/lib/folder-utils";
import { computeCategoryQcProgress, formatCategoryStatusLabel, isQcCompletedItem } from "@/lib/order-progress";
import type { WorkflowItemTimeline } from "@/lib/workflow-item-timeline";
import { cn } from "@/lib/utils";

interface WorkflowItem {
  id: string;
  baseName: string;
  rawFileName: string;
  status: string;
  hasFinalQc?: boolean;
  imageCategory: string | null;
  targetEditMinutes: number | null;
  designerName: string | null;
  qcName: string | null;
  isReverted: boolean;
  hasWrongFolderStatus: boolean;
  wrongFolderDetails: string | null;
  wrongFolderAt: string | null;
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
  qcName: string | null;
  occurredAt: string;
  reclaimedByDesigner: string | null;
  reclaimedAt: string | null;
  correctionDurationSeconds: number | null;
}

interface CategoryDisplay {
  primary: string;
  badges: string[];
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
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
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: WorkflowItem[];
  fileRevertLogs: FileRevertLog[];
  correctionLogs: CorrectionLog[];
  display?: CategoryDisplay;
}

interface MainOrderDisplay {
  primary: string;
  badges: string[];
  qcProgress: number;
  allQcComplete: boolean;
  allFinalQcComplete: boolean;
  hasAnyFinalQc: boolean;
  readyToUpload: boolean;
}

interface MainOrder {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  status: string;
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
  "wrong_folder",
  "error_file_name",
  "critical_error",
];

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

  const revertedByDesigner = latestRevertedByDesigner(item);
  const parts = [
    item.rawFileName,
    item.baseName,
    item.designerName,
    item.qcName,
    revertedByDesigner,
    employeeIdFromLabel(item.designerName),
    employeeIdFromLabel(item.qcName),
    employeeIdFromLabel(revertedByDesigner),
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
  return !!item.fileFlags?.some((flag) => flag.flagType === flagType);
}

function itemFlag(item: WorkflowItem, flagType: string): FileFlag | undefined {
  return item.fileFlags?.find((flag) => flag.flagType === flagType);
}

function formatDateTime(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function formatMinutes(seconds: number | null): string {
  if (seconds == null) return "-";
  return `${Math.round((seconds / 60) * 10) / 10}`;
}

function filterWorkflowItems(items: WorkflowItem[], filters: WorkflowFilters): WorkflowItem[] {
  return items.filter((item) => {
    if (filters.status) {
      if (filters.status === "reverted") {
        if (!isRevertedNotStarted(item)) return false;
      } else if (filters.status === "wrong_folder") {
        if (!item.hasWrongFolderStatus) return false;
      } else if (filters.status === "final_qc") {
        if (!item.hasFinalQc && item.status !== "final_qc") return false;
      } else if (filters.status === "completed") {
        if (item.status !== "completed" || item.hasFinalQc) return false;
      } else if (item.status !== filters.status) {
        return false;
      }
    }

    if (
      filters.designer &&
      !nameFilterMatch(item.designerName, filters.designer) &&
      !nameFilterMatch(latestRevertedByDesigner(item), filters.designer)
    ) {
      return false;
    }
    if (filters.qc && !nameFilterMatch(item.qcName, filters.qc)) return false;
    if (!itemMatchesSearch(item, filters.search)) return false;
    return true;
  });
}

function hasActiveFilters(filters: WorkflowFilters): boolean {
  return !!(filters.search.trim() || filters.status || filters.designer || filters.qc);
}

function flattenCategories(mainOrders: MainOrder[]): Order[] {
  return mainOrders.flatMap((main) => main.categories);
}

function sortCategories(categories: Order[]): Order[] {
  return [...categories].sort((a, b) => {
    if (a.isPriority !== b.isPriority) return Number(b.isPriority) - Number(a.isPriority);
    return (a.orderCategoryName ?? a.folderName).localeCompare(b.orderCategoryName ?? b.folderName);
  });
}

function mainOrderBadgeStatus(badge: string): string {
  if (badge === "QC Completed") return "qc_completed";
  if (badge === "Final QC") return "final_qc";
  if (badge === "Ready To Upload") return "ready_to_upload";
  if (badge === "In Progress") return "in_progress";
  if (badge === "Not Started") return "not_started";
  return badge;
}

export function LiveWorkflowPage({ readOnly = false }: { readOnly?: boolean }) {
  const [mainOrders, setMainOrders] = useState<MainOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadWarning, setLoadWarning] = useState("");
  const [workflowFilters, setWorkflowFilters] = useState<WorkflowFilters>({
    search: "",
    status: "",
    designer: "",
    qc: "",
  });

  const fetchOrders = useCallback(async () => {
    const result = await clientFetchJson<{ mainOrders?: MainOrder[] }>("/api/orders");
    if (result.ok) {
      setMainOrders(result.data.mainOrders ?? []);
      setLoadWarning("");
    } else {
      setLoadWarning(result.error);
    }
  }, []);

  const reloadFromDisk = useCallback(
    async (orderIds?: string[]) => {
      setRefreshing(true);
      try {
        if (orderIds && orderIds.length > 0) {
          const results = await Promise.all(
            orderIds.map((orderId) =>
              clientFetchJson<{ synced?: number }>("/api/orders/reconcile", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ orderId }),
              })
            )
          );
          const failed = results.find((result) => !result.ok);
          if (failed && !failed.ok) {
            setLoadWarning(failed.error);
          } else {
            setLoadWarning("");
          }
        } else {
          const result = await clientFetchJson<{ synced?: number }>("/api/orders/reconcile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          if (!result.ok) {
            setLoadWarning(result.error);
          } else {
            setLoadWarning("");
          }
        }
        await fetchOrders();
      } finally {
        setRefreshing(false);
      }
    },
    [fetchOrders]
  );

  const reconcileOrders = useCallback(async () => {
    await reloadFromDisk();
  }, [reloadFromDisk]);

  const reloadMainOrder = useCallback(
    (mainOrder: MainOrder) => reloadFromDisk(mainOrder.categories.map((category) => category.id)),
    [reloadFromDisk]
  );

  const loadOrdersInitial = useCallback(async () => {
    setLoading(true);
    await fetchOrders();
    setLoading(false);
    if (!readOnly) {
      void reconcileOrders();
    }
  }, [fetchOrders, reconcileOrders, readOnly]);

  const loadOrdersLive = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchOrders();
    } finally {
      setRefreshing(false);
    }
  }, [fetchOrders]);

  useEffect(() => {
    void loadOrdersInitial();
  }, [loadOrdersInitial]);

  useRealtime(loadOrdersLive);

  const allCategories = useMemo(() => flattenCategories(mainOrders), [mainOrders]);

  const filterOptions = useMemo(() => {
    const statuses = new Set<string>();
    const designers = new Set<string>();
    const qcs = new Set<string>();

    for (const order of allCategories) {
      for (const item of order.workflowItems) {
        statuses.add(item.status);
        if (item.hasFinalQc || item.status === "final_qc") statuses.add("final_qc");
        if (item.status === "completed" && !item.hasFinalQc) statuses.add("completed");
        if (isRevertedNotStarted(item)) statuses.add("reverted");
        if (item.hasWrongFolderStatus) statuses.add("wrong_folder");
        if (item.designerName) designers.add(item.designerName);
        const revertedByDesigner = latestRevertedByDesigner(item);
        if (revertedByDesigner) designers.add(revertedByDesigner);
        if (item.qcName) qcs.add(item.qcName);
      }
    }

    const sortNames = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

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
    return mainOrders.filter((main) =>
      main.categories.some(
        (category) => filterWorkflowItems(category.workflowItems, workflowFilters).length > 0
      )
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

  return (
    <div className="live-workflow w-full animate-fade-in">
      {loadWarning && (
        <p className="mb-3 rounded-lg border border-amber-200/60 bg-amber-50/50 px-3 py-2 text-xs text-amber-800">
          Could not refresh data: {loadWarning}. Will retry on next event…
        </p>
      )}

      <Card className="lw-shell-card w-full !p-0 overflow-hidden rounded-xl">
        <CardHeader className="mb-0 border-b border-[var(--lw-border-subtle)] px-6 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3">
              <CardTitle className="lw-page-title">
                {readOnly ? "Live Workflow" : "Live Workflow"}
              </CardTitle>
              <LiveStatusBadge refreshing={refreshing} />
            </div>
          </div>
        </CardHeader>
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

function LiveWorkflowReloadButton({
  onReload,
  refreshing,
}: {
  onReload: () => void;
  refreshing: boolean;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="lw-reload-btn"
      title="Sync from disk — update statuses, file names, and paths"
      aria-label="Sync workflow from disk"
      disabled={refreshing}
      onClick={onReload}
    >
      <RefreshCw className={cn("lw-reload-btn-icon", refreshing && "animate-spin")} />
      <span>{refreshing ? "Syncing…" : "Sync"}</span>
    </Button>
  );
}

function LiveWorkflowProgress({ value }: { value: number }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div className="lw-progress-track">
      <div className="lw-progress-fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}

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
              <option key={d} value={d}>
                {d}
              </option>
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
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </FilterColumn>
      </div>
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
            onClick={() => onChange({ search: "", status: "", designer: "", qc: "" })}
          >
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}

function mainOrderAssignmentCounts(categories: Order[]) {
  const designers = new Set<string>();
  const qcs = new Set<string>();
  for (const category of categories) {
    for (const designer of category.assignedDesigners) designers.add(designer.designerName);
    for (const qc of category.assignedQcs) qcs.add(qc.qcName);
  }
  return {
    orderCount: categories.length,
    designerCount: designers.size,
    qcCount: qcs.size,
  };
}

function MainOrderStatPill({ value, label }: { value: number; label: string }) {
  return (
    <div className="lw-main-stat">
      <span className="lw-main-stat-value">{value}</span>
      <span className="lw-main-stat-label">{label}</span>
    </div>
  );
}

function LiveMainOrderPanel({
  mainOrder,
  workflowFilters,
  filtersActive,
  readOnly,
  refreshing,
  onReload,
}: {
  mainOrder: MainOrder;
  workflowFilters: WorkflowFilters;
  filtersActive: boolean;
  readOnly: boolean;
  refreshing: boolean;
  onReload: () => void;
}) {
  const visibleCategories = useMemo(() => {
    const sorted = sortCategories(mainOrder.categories);
    return sorted.filter(
      (category) =>
        !filtersActive ||
        filterWorkflowItems(category.workflowItems, workflowFilters).length > 0
    );
  }, [mainOrder.categories, workflowFilters, filtersActive]);

  const [activeTabId, setActiveTabId] = useState<string>(() => visibleCategories[0]?.id ?? "");

  useEffect(() => {
    if (visibleCategories.length === 0) return;
    if (!visibleCategories.some((category) => category.id === activeTabId)) {
      setActiveTabId(visibleCategories[0].id);
    }
  }, [visibleCategories, activeTabId]);

  if (visibleCategories.length === 0) return null;

  const activeOrder =
    visibleCategories.find((category) => category.id === activeTabId) ?? visibleCategories[0];
  const activeItems = filterWorkflowItems(activeOrder.workflowItems, workflowFilters);
  const { orderCount, designerCount, qcCount } = mainOrderAssignmentCounts(mainOrder.categories);

  return (
    <div className="lw-main-panel">
      <div className="lw-main-header">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="lw-main-title">{mainOrder.mainFolderName}</div>
            <PathWithCopy
              path={mainOrder.mainFolderPath}
              inline
              className="mt-1"
              pathClassName="text-[var(--lw-text-muted)]"
            />
            {(mainOrder.clientName || mainOrder.registrationShift?.name) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                {mainOrder.clientName && (
                  <span className="text-sm font-medium text-[var(--lw-text-secondary)]">
                    Client: {mainOrder.clientName}
                  </span>
                )}
                {mainOrder.registrationShift?.name && (
                  <span className="text-sm text-[var(--lw-text-muted)]">
                    Registered shift:{" "}
                    <span className="font-medium text-[var(--lw-text-secondary)]">
                      {mainOrder.registrationShift.name}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <div className="flex flex-wrap items-stretch justify-end gap-2">
              {!readOnly && (
                <>
                  <LiveWorkflowReloadButton onReload={onReload} refreshing={refreshing} />
                  <span className="lw-stat-divider" aria-hidden />
                </>
              )}
              <MainOrderStatPill value={orderCount} label={orderCount === 1 ? "Order" : "Orders"} />
              <MainOrderStatPill
                value={designerCount}
                label={designerCount === 1 ? "Designer" : "Designers"}
              />
              <MainOrderStatPill value={qcCount} label="QC" />
            </div>
            {mainOrder.display.badges.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {mainOrder.display.badges.map((badge) => (
                  <StatusBadge key={badge} status={mainOrderBadgeStatus(badge)} />
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="lw-progress-label">Main order progress</span>
            <span className="lw-progress-value">{mainOrder.display.qcProgress}%</span>
          </div>
          <LiveWorkflowProgress value={mainOrder.display.qcProgress} />
        </div>
      </div>

      <div className="lw-tabs-bar">
        {visibleCategories.map((category) => {
          const tabProgress =
            category.display?.qcProgress ??
            computeCategoryQcProgress(category.workflowItems, category.totalImageCount);
          const tabLabel = category.orderCategoryName ?? category.folderName;
          const isActive = category.id === activeOrder.id;

          return (
            <button
              key={category.id}
              type="button"
              onClick={() => setActiveTabId(category.id)}
              className={cn("lw-tab", isActive ? "lw-tab-active" : "lw-tab-inactive")}
            >
              <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                <span className="truncate">{tabLabel}</span>
                {category.isPriority && <span className="lw-priority-pill">Priority</span>}
              </span>
              <span className="truncate text-xs tabular-nums text-[var(--lw-text-muted)]">
                {tabProgress}% · {category.totalImageCount} files
              </span>
            </button>
          );
        })}
      </div>

      <LiveOrderWorkflow
        order={activeOrder}
        items={activeItems}
        filtersActive={filtersActive}
        embedded
      />
    </div>
  );
}

function LiveOrderWorkflow({
  order,
  items,
  filtersActive,
  embedded = false,
}: {
  order: Order;
  items: WorkflowItem[];
  filtersActive: boolean;
  embedded?: boolean;
}) {
  const [openLog, setOpenLog] = useState<"revert" | "correction" | null>(null);
  const [selectedItem, setSelectedItem] = useState<WorkflowItem | null>(null);
  const displayItems = filtersActive ? items : order.workflowItems;
  const progress = computeCategoryQcProgress(order.workflowItems, order.totalImageCount);
  const qcCompletedCount = order.workflowItems.filter(isQcCompletedItem).length;

  const statusCounts = displayItems.reduce<Record<string, number>>((acc, w) => {
    const key =
      w.hasFinalQc || w.status === "final_qc"
        ? "final_qc"
        : w.status === "completed"
          ? "completed"
          : w.status;
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const revertedCount = displayItems.filter(isRevertedNotStarted).length;
  const newlyAddedCount = displayItems.filter((item) => itemHasFlag(item, "newly_added")).length;
  const qcRevertCount = displayItems.filter((item) => itemHasFlag(item, "qc_revert")).length;
  const wrongFolderCount = displayItems.filter((item) => item.hasWrongFolderStatus).length;

  const sortedStatuses = [
    ...WORKFLOW_STATUS_ORDER.filter((status) => statusCounts[status]),
    ...Object.keys(statusCounts).filter((status) => !WORKFLOW_STATUS_ORDER.includes(status)),
  ];

  const categoryTitle = order.orderCategoryName ?? order.folderName;
  const categoryStatusLabel = order.display
    ? formatCategoryStatusLabel(order.display)
    : order.status.replace(/_/g, " ");

  return (
    <div className={embedded ? "lw-order-panel" : "lw-main-panel"}>
      <div className="lw-category-header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="lw-category-title">{categoryTitle}</div>
              {order.isPriority && <StatusBadge status="priority" />}
            </div>
            <PathWithCopy
              path={order.folderPath}
              className="mt-1"
              pathClassName="text-[var(--lw-text-muted)]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <OrderTargetBadges order={order} />
            <StatusBadge
              status={
                order.display?.hasFinalQc && order.display.qcComplete
                  ? "qc_completed_final_qc"
                  : order.display?.qcComplete
                    ? "qc_completed"
                    : order.status
              }
            />
            <span className="text-xs text-[var(--lw-text-muted)]">{categoryStatusLabel}</span>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <LiveWorkflowProgress value={progress} />
          </div>
          <span className="lw-progress-value whitespace-nowrap tabular-nums">
            {qcCompletedCount}/{order.totalImageCount}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 lw-stat-chip-row">
          {sortedStatuses.map((status) => (
            <span key={status} className="lw-stat-chip">
              <StatusBadge
                status={
                  status === "completed"
                    ? "qc_completed"
                    : status === "final_qc"
                      ? "qc_completed_final_qc"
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
          {newlyAddedCount > 0 && (
            <span className="lw-stat-chip">
              <StatusBadge status="newly_added" />
              <span>×{newlyAddedCount}</span>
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
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpenLog("revert")}>
            Revert Log
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpenLog("correction")}>
            Correction Log
          </Button>
          {filtersActive && displayItems.length !== order.workflowItems.length && (
            <span className="self-center text-xs text-[var(--lw-text-muted)]">
              ({displayItems.length} of {order.workflowItems.length} shown)
            </span>
          )}
        </div>
      </div>
      <div className="lw-order-table-wrap max-h-80 overflow-x-auto overflow-y-auto">
        {displayItems.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-[var(--lw-text-muted)]">No files in this order</p>
        ) : (
        <table className="lw-workflow-table">
          <thead>
            <tr>
              <th>File</th>
              <th>Status</th>
              <th>Designer</th>
              <th>QC</th>
            </tr>
          </thead>
          <tbody>
            {displayItems.map((item) => {
              const revertedByDesigner = latestRevertedByDesigner(item);
              const designerLabel =
                isRevertedNotStarted(item) && revertedByDesigner
                  ? `${revertedByDesigner} (before revert)`
                  : item.designerName ?? "—";

              return (
                <tr
                  key={item.id}
                  className="lw-row-clickable"
                  onClick={() => setSelectedItem(item)}
                  title="View file timeline and location"
                >
                  <td className="max-w-[220px] truncate lw-file-cell" title={item.rawFileName}>
                    <div className="flex flex-wrap items-center gap-1">
                      <span>{item.rawFileName}</span>
                      {itemHasFlag(item, "newly_added") && <StatusBadge status="newly_added" />}
                      {itemHasFlag(item, "missing_target_time") && (
                        <span title={itemFlag(item, "missing_target_time")?.details}>
                          <StatusBadge status="missing_target_time" />
                        </span>
                      )}
                      {item.hasWrongFolderStatus && (
                        <span title={item.wrongFolderDetails ?? undefined}>
                          <StatusBadge status="wrong_folder" />
                        </span>
                      )}
                      {itemHasFlag(item, "qc_revert") && <StatusBadge status="qc_revert" />}
                      {itemFlag(item, "correction") && (
                        <span title={itemFlag(item, "correction")?.details}>
                          <StatusBadge status={itemFlag(item, "correction")?.details ?? "correction"} />
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      <WorkflowStatusBadge status={item.status} hasFinalQc={item.hasFinalQc} />
                      {isRevertedNotStarted(item) && <StatusBadge status="reverted" />}
                    </div>
                  </td>
                  <td className="!text-[13px]">{designerLabel}</td>
                  <td className="!text-[13px]">{item.qcName ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
      </div>
      {openLog === "revert" && <RevertLogModal order={order} onClose={() => setOpenLog(null)} />}
      {openLog === "correction" && <CorrectionLogModal order={order} onClose={() => setOpenLog(null)} />}
      {selectedItem && (
        <FileTimelineModal
          itemId={selectedItem.id}
          fileName={selectedItem.rawFileName}
          status={selectedItem.status}
          hasFinalQc={selectedItem.hasFinalQc}
          onClose={() => setSelectedItem(null)}
        />
      )}
    </div>
  );
}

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
    const result = await clientFetchJson<WorkflowItemTimeline>(`/api/workflow-items/${itemId}/timeline`);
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

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <LogModal title={`File timeline — ${fileName}`} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <WorkflowStatusBadge status={status} hasFinalQc={hasFinalQc} />
        {data && (
          <span className="text-xs text-[var(--lw-text-muted)]">{data.currentStatus}</span>
        )}
      </div>

      <div className="mb-5 rounded-lg border border-[var(--lw-border)] bg-[var(--lw-row-base)] p-4">
        <span className="lw-progress-label mb-2 block">Current location</span>
        {loading && <p className="text-sm text-[var(--lw-text-muted)]">Loading path…</p>}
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
        <p className="text-sm text-[var(--lw-text-muted)] py-4 text-center">{error}</p>
      )}
      {!loading && data && data.timeline.length === 0 && (
        <p className="text-sm text-[var(--lw-text-muted)] py-4 text-center">No state history recorded yet.</p>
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
                <tr key={`${entry.occurredAt}-${entry.eventType ?? entry.state}-${index}`}>
                  <td className="font-medium text-[var(--lw-text)]">{entry.state}</td>
                  <td className="whitespace-nowrap tabular-nums">{formatDateTime(entry.occurredAt)}</td>
                  <td className="max-w-[240px] truncate lw-meta-mono" title={entry.path ?? undefined}>
                    {entry.path ?? "—"}
                  </td>
                  <td className="text-[var(--lw-text-muted)]">{entry.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </LogModal>
  );
}

function RevertLogModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const designerLogs = order.fileRevertLogs.filter((log) => log.revertType !== "qc");
  const qcLogs = order.fileRevertLogs.filter((log) => log.revertType === "qc");
  return (
    <LogModal title={`Revert Log - ${order.folderName}`} onClose={onClose}>
      <LogTable logs={designerLogs} empty="No designer revert records" />
      <div className="mt-5">
        <h4 className="text-sm font-medium mb-2">QC Revert Log</h4>
        <LogTable logs={qcLogs} empty="No QC revert records" />
      </div>
    </LogModal>
  );
}

function LogTable({ logs, empty }: { logs: FileRevertLog[]; empty: string }) {
  if (logs.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="table-base text-sm">
        <thead>
          <tr>
            <th>File</th>
            <th>Reverted by</th>
            <th>Revert at</th>
            <th>Reclaimed by</th>
            <th>Reclaimed at</th>
            <th>In revert duration</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => (
            <tr key={log.id}>
              <td className="font-mono text-xs">{log.fileName}</td>
              <td>{log.revertedByDesigner ?? "-"}</td>
              <td>{formatDateTime(log.occurredAt)}</td>
              <td>{log.reclaimedBy ?? "-"}</td>
              <td>{formatDateTime(log.reclaimedAt)}</td>
              <td>{formatMinutes(log.revertDurationSeconds)} min</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CorrectionLogModal({ order, onClose }: { order: Order; onClose: () => void }) {
  return (
    <LogModal title={`Correction Log - ${order.folderName}`} onClose={onClose}>
      {order.correctionLogs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No correction records</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base text-sm">
            <thead>
              <tr>
                <th>File</th>
                <th>Correction</th>
                <th>QC</th>
                <th>Correction at</th>
                <th>Reclaimed by</th>
                <th>Reclaimed at</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {order.correctionLogs.map((log) => (
                <tr key={log.id}>
                  <td className="font-mono text-xs">{log.fileName}</td>
                  <td>
                    <StatusBadge status={`correction x ${log.correctionNumber}`} />
                  </td>
                  <td>{log.qcName ?? "-"}</td>
                  <td>{formatDateTime(log.occurredAt)}</td>
                  <td>{log.reclaimedByDesigner ?? "-"}</td>
                  <td>{formatDateTime(log.reclaimedAt)}</td>
                  <td>{formatMinutes(log.correctionDurationSeconds)} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </LogModal>
  );
}

function LogModal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="lw-modal-overlay">
      <div className="lw-modal-panel">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--lw-border-subtle)] px-5 py-3.5">
          <h3 className="text-sm font-semibold text-[var(--lw-text)]">{title}</h3>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
