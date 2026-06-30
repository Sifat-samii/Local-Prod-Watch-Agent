"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  PageHeader,
  ProgressBar,
  StatusBadge,
  SuccessAlert,
  useRealtime,
} from "@/components/ui";
import { clientFetchJson } from "@/lib/client-fetch";
import { designerKeysMatch } from "@/lib/folder-utils";
import { DeleteOrderButton } from "@/components/delete-order-dialog";

interface ScanResult {
  imageCount: number;
  files: { fileName: string; relativePath: string }[];
  truncated?: boolean;
}

interface WorkflowItem {
  id: string;
  baseName: string;
  rawFileName: string;
  status: string;
  designerName: string | null;
  qcName: string | null;
  isReverted: boolean;
  revertLogs?: { revertedByDesigner: string | null; occurredAt: string }[];
}

interface Order {
  id: string;
  folderName: string;
  folderPath: string;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  assignedDesigners: { id: string; designerName: string }[];
  workflowItems: WorkflowItem[];
}

type WorkflowFilters = {
  search: string;
  status: string;
  designer: string;
  qc: string;
};

const WORKFLOW_STATUS_ORDER = [
  "claimed",
  "not_started",
  "reverted",
  "in_progress",
  "need_qc",
  "in_qc",
  "qc_in_progress",
  "completed",
  "error_file_name",
  "critical_error",
];

function employeeIdFromLabel(name: string | null): string | null {
  if (!name) return null;
  const m = name.match(/_(\d+)(?:_QC)?$/i);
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

function filterWorkflowItems(items: WorkflowItem[], filters: WorkflowFilters): WorkflowItem[] {
  return items.filter((item) => {
    if (filters.status) {
      if (filters.status === "reverted") {
        if (!isRevertedNotStarted(item)) return false;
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
  const [folderName, setFolderName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [avgEditMinutes, setAvgEditMinutes] = useState(15);
  const [designerInput, setDesignerInput] = useState("");
  const [designers, setDesigners] = useState<string[]>([]);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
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

  const loadOrdersWithSync = useCallback(
    async (orderId?: string) => {
      await reconcileOrders(orderId);
    },
    [reconcileOrders]
  );

  useEffect(() => {
    void loadOrdersInitial();
  }, [loadOrdersInitial]);

  useRealtime(loadOrdersLive);

  const activeFileCount = useMemo(
    () =>
      registeredOrders.reduce(
        (n, o) => n + o.workflowItems.filter((w) => w.status !== "not_started" && w.status !== "completed").length,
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

  function handlePathChange(path: string) {
    setFolderPath(path);
    const base = path.split(/[/\\]/).filter(Boolean).pop();
    if (base && !folderName) {
      setFolderName(base);
    }
  }

  async function handleScan() {
    setScanning(true);
    setError("");
    const res = await fetch("/api/orders/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderPath }),
    });
    const data = await res.json();
    setScanning(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setScan(data);
    if (data.folderName && !folderName) {
      setFolderName(data.folderName);
    }
  }

  function addDesigner() {
    const name = designerInput.trim();
    if (name && !designers.includes(name)) {
      setDesigners([...designers, name]);
      setDesignerInput("");
    }
  }

  async function handlePush() {
    setPushing(true);
    setError("");
    setSuccess("");
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderPath, folderName, avgEditMinutes, designerNames: designers }),
    });
    const data = await res.json();
    setPushing(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setSuccess(`Order "${data.order.folderName}" pushed to production`);
    setFolderPath("");
    setFolderName("");
    setDesigners([]);
    setScan(null);
    loadOrdersWithSync();
  }

  async function removeAssignment(orderId: string, assignmentId: string) {
    const res = await fetch(`/api/orders/${orderId}/assignments`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId }),
    });
    if (res.ok) loadOrdersWithSync(orderId);
  }

  async function assignToExisting(orderId: string, names: string[]) {
    await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ existingOrderId: orderId, designerNames: names }),
    });
    loadOrdersWithSync(orderId);
  }

  return (
    <div className="space-y-8 animate-fade-in">
      <PageHeader
        title="Production Control"
        description="Register orders and track every file in real time"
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

      <Card>
        <CardHeader>
          <CardTitle>Live Workflow</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Updates instantly when folders are created, files are claimed, edited, or moved through QC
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

      {registeredOrders.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Registered Orders</CardTitle>
          </CardHeader>
          <div className="space-y-3">
            {registeredOrders.map((o) => (
              <InProgressOrderCard
                key={o.id}
                order={o}
                onAssign={assignToExisting}
                onRemoveAssignment={removeAssignment}
                onDeleted={loadOrdersWithSync}
              />
            ))}
          </div>
        </Card>
      )}

      <Card className="space-y-5">
        <CardHeader>
          <CardTitle>New Order</CardTitle>
        </CardHeader>
        {error && <ErrorState message={error} />}
        {success && <SuccessAlert message={success} />}
        <div>
          <Label hint="Display name for this order (e.g. client batch name)">Order folder name</Label>
          <Input
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="FN_Summer_2026"
          />
        </div>
        <div>
          <Label>Order folder path</Label>
          <Input
            className="font-mono"
            value={folderPath}
            onChange={(e) => handlePathChange(e.target.value)}
            placeholder="E:\Production\FN_Summer_2026"
          />
        </div>
        <div>
          <Button
            variant="secondary"
            onClick={handleScan}
            disabled={!folderPath || scanning}
            loading={scanning}
          >
            {scanning ? "Scanning…" : "Preview scan"}
          </Button>
        </div>
        {scan && (
          <div className="text-sm text-muted px-3 py-2 rounded-lg bg-primary-muted border border-primary/15">
            Found <strong className="text-foreground">{scan.imageCount}</strong> image files
            {scan.truncated && " (showing first 100)"}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label hint="Target pace per image">Average edit time (minutes)</Label>
            <Input
              type="number"
              min={1}
              className="w-32"
              value={avgEditMinutes}
              onChange={(e) => setAvgEditMinutes(Number(e.target.value))}
            />
          </div>
        </div>
        <div>
          <Label>Assigned designers (Name_ID format)</Label>
          <div className="flex gap-2">
            <Input
              className="flex-1"
              value={designerInput}
              onChange={(e) => setDesignerInput(e.target.value)}
              placeholder="Asif_2312"
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addDesigner())}
            />
            <Button type="button" variant="secondary" onClick={addDesigner}>
              Add
            </Button>
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            {designers.map((d) => (
              <DesignerTag key={d} name={d} onRemove={() => setDesigners(designers.filter((x) => x !== d))} />
            ))}
          </div>
        </div>
        <Button
          onClick={handlePush}
          disabled={!folderPath || !folderName.trim()}
          loading={pushing}
        >
          {pushing ? "Pushing…" : "Push to Production"}
        </Button>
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
          placeholder="Search files, Asif, 2312, asif_2312…"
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
  const displayItems = filtersActive ? items : order.workflowItems;
  const completed = order.workflowItems.filter((w) => w.status === "completed").length;
  const progress = order.totalImageCount > 0 ? Math.round((completed / order.totalImageCount) * 100) : 0;

  const statusCounts = displayItems.reduce<Record<string, number>>((acc, w) => {
    acc[w.status] = (acc[w.status] ?? 0) + 1;
    return acc;
  }, {});
  const revertedCount = displayItems.filter(isRevertedNotStarted).length;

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
          <StatusBadge status={order.status} />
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
                    {item.rawFileName}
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
    </div>
  );
}

function DesignerTag({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="px-2.5 py-1 bg-primary-muted text-primary border border-primary/20 rounded-md text-sm inline-flex items-center gap-1.5">
      {name}
      <button
        type="button"
        onClick={onRemove}
        className="w-4 h-4 rounded-full hover:bg-primary/20 flex items-center justify-center text-xs leading-none transition-colors"
        aria-label={`Remove ${name}`}
      >
        ×
      </button>
    </span>
  );
}

function InProgressOrderCard({
  order,
  onAssign,
  onRemoveAssignment,
  onDeleted,
}: {
  order: Order;
  onAssign: (id: string, names: string[]) => void;
  onRemoveAssignment: (orderId: string, assignmentId: string) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState("");
  return (
    <div className="border border-border/60 rounded-lg p-4 bg-background/40 flex flex-wrap items-center justify-between gap-3 transition-colors hover:border-border">
      <div className="flex-1 min-w-0">
        <div className="font-medium">{order.folderName}</div>
        <div className="text-xs text-muted-foreground font-mono truncate mt-0.5">{order.folderPath}</div>
        <div className="text-xs mt-2 flex flex-wrap items-center gap-2">
          <span className="text-muted">{order.totalImageCount} images</span>
          <StatusBadge status={order.status} />
        </div>
        <div className="mt-2.5">
          <span className="text-xs text-muted-foreground">Assigned:</span>
          {order.assignedDesigners.length === 0 ? (
            <span className="text-xs text-muted-foreground ml-1">—</span>
          ) : (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {order.assignedDesigners.map((d) => (
                <DesignerTag
                  key={d.id}
                  name={d.designerName}
                  onRemove={() => onRemoveAssignment(order.id, d.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-2 items-center shrink-0">
        <Input
          className="w-36"
          placeholder="Add designer"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            if (name.trim()) {
              onAssign(order.id, [name.trim()]);
              setName("");
            }
          }}
        >
          Assign
        </Button>
        <DeleteOrderButton orderId={order.id} folderName={order.folderName} onDeleted={onDeleted} />
      </div>
    </div>
  );
}
