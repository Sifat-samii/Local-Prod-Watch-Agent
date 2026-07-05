"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  LoadingState,
  PageHeader,
  ProgressBar,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { OrderTargetBadges } from "@/components/order-target-badges";
import { clientFetchJson } from "@/lib/client-fetch";
import { designerKeysMatch } from "@/lib/folder-utils";

interface WorkflowItem {
  id: string;
  baseName: string;
  rawFileName: string;
  status: string;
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

interface Order {
  id: string;
  folderName: string;
  folderPath: string;
  clientName: string | null;
  imageCategory: string | null;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: WorkflowItem[];
  fileRevertLogs: FileRevertLog[];
  correctionLogs: CorrectionLog[];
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
  "need_qc_reverted",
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

export default function ProductionPage() {
  const [registeredOrders, setRegisteredOrders] = useState<Order[]>([]);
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
    const result = await clientFetchJson<{ orders?: Order[] }>("/api/orders");
    if (result.ok) {
      setRegisteredOrders(result.data.orders ?? []);
      setLoadWarning("");
    } else {
      setLoadWarning(result.error);
    }
  }, []);

  const reconcileOrders = useCallback(
    async (orderId?: string) => {
      setRefreshing(true);
      try {
        const result = await clientFetchJson<{ synced?: number }>("/api/orders/reconcile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(orderId ? { orderId } : {}),
        });
        if (result.ok) {
          await fetchOrders();
        } else {
          setLoadWarning(result.error);
        }
      } finally {
        setRefreshing(false);
      }
    },
    [fetchOrders]
  );

  const loadOrdersInitial = useCallback(async () => {
    setLoading(true);
    await fetchOrders();
    setLoading(false);
    void reconcileOrders();
  }, [fetchOrders, reconcileOrders]);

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

  const activeFileCount = useMemo(
    () =>
      registeredOrders.reduce(
        (n, o) =>
          n +
          o.workflowItems.filter(
            (w) => w.status !== "not_started" && w.status !== "completed" && w.status !== "final_qc"
          ).length,
        0
      ),
    [registeredOrders]
  );

  const filterOptions = useMemo(() => {
    const statuses = new Set<string>();
    const designers = new Set<string>();
    const qcs = new Set<string>();

    for (const order of registeredOrders) {
      for (const item of order.workflowItems) {
        statuses.add(item.status);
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
  }, [registeredOrders]);

  const filteredOrderCount = useMemo(() => {
    if (!hasActiveFilters(workflowFilters)) return registeredOrders.length;
    return registeredOrders.filter(
      (o) => filterWorkflowItems(o.workflowItems, workflowFilters).length > 0
    ).length;
  }, [registeredOrders, workflowFilters]);

  const totalFilteredItems = useMemo(
    () =>
      registeredOrders.reduce(
        (n, o) => n + filterWorkflowItems(o.workflowItems, workflowFilters).length,
        0
      ),
    [registeredOrders, workflowFilters]
  );

  return (
    <div className="w-full space-y-8 animate-fade-in">
      <PageHeader
        title="Live Workflow"
        description="Track every file in real time as it moves through production"
        badge={
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-success-muted text-success border border-success/20">
            <span
              className={`w-1.5 h-1.5 rounded-full bg-success ${refreshing ? "animate-ping" : "animate-pulse"}`}
            />
            {refreshing ? "Updating…" : "Live"}
          </span>
        }
      />
      {loadWarning && (
        <p className="text-warning text-xs -mt-4">
          Could not refresh data: {loadWarning}. Will retry on next event…
        </p>
      )}

      <Card className="w-full">
        <CardHeader>
          <CardTitle>Live Workflow</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Updates instantly when folders are created, files enter progress, or files move through QC
            {activeFileCount > 0 && ` · ${activeFileCount} active file${activeFileCount === 1 ? "" : "s"}`}
          </p>
        </CardHeader>
        {loading ? (
          <LoadingState message="Loading workflow…" />
        ) : registeredOrders.length === 0 ? (
          <EmptyState message="No orders registered yet" />
        ) : (
          <>
            <WorkflowFilterBar
              filters={workflowFilters}
              options={filterOptions}
              onChange={setWorkflowFilters}
              resultCount={totalFilteredItems}
              orderCount={filteredOrderCount}
              filtersActive={hasActiveFilters(workflowFilters)}
            />
            <div className="space-y-6 mt-5">
              {registeredOrders.map((order) => {
                const items = filterWorkflowItems(order.workflowItems, workflowFilters);
                if (hasActiveFilters(workflowFilters) && items.length === 0) return null;
                return (
                  <LiveOrderWorkflow
                    key={order.id}
                    order={order}
                    items={items}
                    filtersActive={hasActiveFilters(workflowFilters)}
                  />
                );
              })}
              {hasActiveFilters(workflowFilters) && totalFilteredItems === 0 && (
                <EmptyState message="No files match the current filters" />
              )}
            </div>
          </>
        )}
      </Card>

    </div>
  );
}

function WorkflowFilterBar({
  filters,
  options,
  onChange,
  resultCount,
  orderCount,
  filtersActive,
}: {
  filters: WorkflowFilters;
  options: { statuses: string[]; designers: string[]; qcs: string[] };
  onChange: (f: WorkflowFilters) => void;
  resultCount: number;
  orderCount: number;
  filtersActive: boolean;
}) {
  const selectClass =
    "input-base w-full min-w-0 text-sm appearance-none cursor-pointer bg-[length:1rem] bg-[right_0.65rem_center] bg-no-repeat pr-9";

  return (
    <div className="space-y-3 pt-1 border-t border-border/50">
      <div>
        <Label hint="File name, employee name, or numeric ID">Search</Label>
        <Input
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Search files, Abul Kalam, 1474, abul kalam_1474…"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <Label>Status</Label>
          <select
            className={selectClass}
            value={filters.status}
            onChange={(e) => onChange({ ...filters, status: e.target.value })}
          >
            <option value="">All statuses</option>
            {options.statuses.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Designer</Label>
          <select
            className={selectClass}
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
        </div>
        <div>
          <Label>QC</Label>
          <select
            className={selectClass}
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
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {filtersActive
            ? `${resultCount} file${resultCount === 1 ? "" : "s"} across ${orderCount} order${orderCount === 1 ? "" : "s"}`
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

function LiveOrderWorkflow({
  order,
  items,
  filtersActive,
}: {
  order: Order;
  items: WorkflowItem[];
  filtersActive: boolean;
}) {
  const [openLog, setOpenLog] = useState<"revert" | "correction" | null>(null);
  const displayItems = filtersActive ? items : order.workflowItems;
  const completed = order.workflowItems.filter((w) => w.status === "completed" || w.status === "final_qc").length;
  const progress = order.totalImageCount > 0 ? Math.round((completed / order.totalImageCount) * 100) : 0;

  const statusCounts = displayItems.reduce<Record<string, number>>((acc, w) => {
    acc[w.status] = (acc[w.status] ?? 0) + 1;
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

  return (
    <div className="border border-border/60 rounded-lg overflow-hidden">
      <div className="px-4 py-3 bg-background/40 border-b border-border/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-medium">{order.folderName}</div>
            <div className="text-xs text-muted-foreground font-mono truncate">{order.folderPath}</div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <OrderTargetBadges order={order} />
            <StatusBadge status={order.status} />
          </div>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <ProgressBar value={progress} />
          <span className="text-xs text-muted whitespace-nowrap">
            {completed}/{order.totalImageCount}
          </span>
        </div>
        <div className="flex flex-wrap gap-2 mt-2">
          {sortedStatuses.map((status) => (
            <span key={status} className="text-xs flex items-center gap-1">
              <StatusBadge status={status} />
              <span className="text-muted-foreground">×{statusCounts[status]}</span>
            </span>
          ))}
          {revertedCount > 0 && (
            <span className="text-xs flex items-center gap-1">
              <StatusBadge status="reverted" />
              <span className="text-muted-foreground">×{revertedCount}</span>
            </span>
          )}
          {newlyAddedCount > 0 && (
            <span className="text-xs flex items-center gap-1">
              <StatusBadge status="newly_added" />
              <span className="text-muted-foreground">x{newlyAddedCount}</span>
            </span>
          )}
          {qcRevertCount > 0 && (
            <span className="text-xs flex items-center gap-1">
              <StatusBadge status="qc_revert" />
              <span className="text-muted-foreground">x{qcRevertCount}</span>
            </span>
          )}
          {wrongFolderCount > 0 && (
            <span className="text-xs flex items-center gap-1">
              <StatusBadge status="wrong_folder" />
              <span className="text-muted-foreground">x{wrongFolderCount}</span>
            </span>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpenLog("revert")}>
            Revert Log
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpenLog("correction")}>
            Correction Log
          </Button>
          {filtersActive && displayItems.length !== order.workflowItems.length && (
            <span className="text-xs text-muted-foreground self-center">
              ({displayItems.length} of {order.workflowItems.length} shown)
            </span>
          )}
        </div>
      </div>
      <div className="overflow-x-auto max-h-80 overflow-y-auto">
        {displayItems.length === 0 ? (
          <p className="text-sm text-muted-foreground px-4 py-6 text-center">No files in this order</p>
        ) : (
        <table className="table-base text-sm">
          <thead className="sticky top-0 bg-card z-10">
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
                <tr key={item.id}>
                  <td className="font-mono text-xs max-w-[200px] truncate" title={item.rawFileName}>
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
                      <StatusBadge status={item.status} />
                      {isRevertedNotStarted(item) && <StatusBadge status="reverted" />}
                    </div>
                  </td>
                  <td className="text-xs">{designerLabel}</td>
                  <td className="text-xs">{item.qcName ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
      </div>
      {openLog === "revert" && <RevertLogModal order={order} onClose={() => setOpenLog(null)} />}
      {openLog === "correction" && <CorrectionLogModal order={order} onClose={() => setOpenLog(null)} />}
    </div>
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
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-lg w-full max-w-5xl max-h-[80vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
          <h3 className="font-semibold">{title}</h3>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
