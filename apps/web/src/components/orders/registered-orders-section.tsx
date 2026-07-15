"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  PathWithCopy,
  PriorityToggle,
  ProgressBar,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { DeleteOrderButton } from "@/components/delete-order-dialog";
import { EmployeeAssignDropdown } from "@/components/orders/employee-assign-dropdown";
import { OrderTargetBadges } from "@/components/order-target-badges";
import type { TeamAssignmentEmployee } from "@/components/orders/team-assignment-panel";
import { clientFetchJson } from "@/lib/client-fetch";
import { formatCategoryStatusLabel } from "@/lib/order-progress";

interface WorkflowItem {
  id: string;
  status: string;
  hasFinalQc?: boolean;
}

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
  shift?: { id: string; name: string } | null;
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: WorkflowItem[];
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
  finalDoneRootPath: string | null;
  status: string;
  readyToUploadAt: string | null;
  registrationShift?: { id: string | null; name: string | null } | null;
  categories: Order[];
  display: MainOrderDisplay;
}

function DesignerTag({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary-muted text-primary text-xs font-medium border border-primary/20">
      {name}
      <button
        type="button"
        onClick={onRemove}
        className="w-4 h-4 rounded-full hover:bg-primary/20 flex items-center justify-center text-xs leading-none transition-colors"
        aria-label={`Remove ${name}`}
      >
        x
      </button>
    </span>
  );
}

function MainOrderPanel({
  mainOrder,
  designerOptions,
  qcOptions,
  onAssign,
  onRemoveAssignment,
  onReadyToUpload,
  onPriorityChange,
  onDeleted,
}: {
  mainOrder: MainOrder;
  designerOptions: TeamAssignmentEmployee[];
  qcOptions: TeamAssignmentEmployee[];
  onAssign: (id: string, names: string[], assignmentType?: "designer" | "qc") => void;
  onRemoveAssignment: (orderId: string, assignmentId: string, assignmentType?: "designer" | "qc") => void;
  onReadyToUpload: (mainOrderId: string) => void;
  onPriorityChange: (orderId: string, isPriority: boolean) => void | Promise<void>;
  onDeleted: (orderId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const sortedCategories = [...mainOrder.categories].sort((a, b) => {
    if (a.isPriority !== b.isPriority) return Number(b.isPriority) - Number(a.isPriority);
    return (a.orderCategoryName ?? a.folderName).localeCompare(b.orderCategoryName ?? b.folderName);
  });
  const canUpload =
    mainOrder.display.allFinalQcCompleted && mainOrder.status !== "ready_to_upload";

  return (
    <div className="border border-border/70 rounded-xl overflow-hidden bg-background/30">
      <div className="px-4 py-4 border-b border-border/50 bg-card/40">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              className="flex items-center gap-2 text-left"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              <span className="font-semibold text-foreground">{mainOrder.mainFolderName}</span>
            </button>
            <PathWithCopy path={mainOrder.mainFolderPath} className="mt-1 ml-6" />
            {(mainOrder.clientName || mainOrder.registrationShift?.name) && (
              <div className="text-xs text-muted mt-1 ml-6 flex flex-wrap gap-x-3 gap-y-0.5">
                {mainOrder.clientName && <span>Client: {mainOrder.clientName}</span>}
                {mainOrder.registrationShift?.name && (
                  <span>
                    Registered shift:{" "}
                    <span className="font-medium text-foreground">
                      {mainOrder.registrationShift.name}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mainOrder.display.badges.map((badge) => (
              <StatusBadge
                key={badge}
                status={
                  badge === "QC Completed"
                    ? "qc_completed"
                    : badge === "Final QC"
                      ? "final_qc"
                      : badge === "QC Completed + Final QC Completed"
                        ? "qc_completed_final_qc_completed"
                      : badge === "Ready To Upload"
                        ? "ready_to_upload"
                        : badge === "In Progress"
                          ? "in_progress"
                          : badge === "Not Started"
                            ? "not_started"
                            : badge
                }
              />
            ))}
            {canUpload && (
              <Button size="sm" onClick={() => onReadyToUpload(mainOrder.id)}>
                Ready to Upload
              </Button>
            )}
          </div>
        </div>
        <div className="mt-3 ml-6 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Main order progress</span>
            <span>{mainOrder.display.qcProgress}%</span>
          </div>
          <ProgressBar value={mainOrder.display.qcProgress} />
          <div className="text-xs text-muted-foreground">
            {mainOrder.categories.length} category order{mainOrder.categories.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      {expanded && (
        <div className="p-3 space-y-2">
          {sortedCategories.map((order) => (
            <RegisteredOrderCard
              key={order.id}
              order={order}
              nested
              designerOptions={designerOptions}
              qcOptions={qcOptions}
              onAssign={onAssign}
              onRemoveAssignment={onRemoveAssignment}
              onPriorityChange={onPriorityChange}
              onDeleted={onDeleted}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RegisteredOrderCard({
  order,
  nested = false,
  designerOptions,
  qcOptions,
  onAssign,
  onRemoveAssignment,
  onPriorityChange,
  onDeleted,
}: {
  order: Order;
  nested?: boolean;
  designerOptions: TeamAssignmentEmployee[];
  qcOptions: TeamAssignmentEmployee[];
  onAssign: (id: string, names: string[], assignmentType?: "designer" | "qc") => void;
  onRemoveAssignment: (orderId: string, assignmentId: string, assignmentType?: "designer" | "qc") => void;
  onPriorityChange: (orderId: string, isPriority: boolean) => void | Promise<void>;
  onDeleted: (orderId: string) => void;
}) {
  const [savingPriority, setSavingPriority] = useState(false);
  const display = order.display;
  const qcProgress = display?.qcProgress ?? 0;
  const statusLabel = display ? formatCategoryStatusLabel(display) : order.status.replace(/_/g, " ");

  async function handlePriorityChange(checked: boolean) {
    setSavingPriority(true);
    try {
      await onPriorityChange(order.id, checked);
    } finally {
      setSavingPriority(false);
    }
  }

  return (
    <div
      className={[
        "border rounded-lg p-4 bg-background/40 transition-colors hover:border-border",
        order.isPriority ? "border-amber-300/80 bg-amber-50/30" : "border-border/60",
        nested ? "ml-2" : "",
      ].join(" ")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="font-medium">{order.orderCategoryName ?? order.folderName}</div>
            {order.isPriority && <StatusBadge status="priority" />}
          </div>
          {nested && order.folderName !== (order.orderCategoryName ?? order.folderName) && (
            <div className="text-xs text-muted-foreground">{order.folderName}</div>
          )}
          <PathWithCopy path={order.folderPath} className="mt-0.5" />
          <div className="text-xs mt-2 flex flex-wrap items-center gap-2">
            <span className="text-muted">{order.totalImageCount} images</span>
            {order.shift?.name && (
              <span className="text-muted">
                Registered shift:{" "}
                <span className="font-medium text-foreground">{order.shift.name}</span>
              </span>
            )}
            <OrderTargetBadges order={order} />
            <StatusBadge
              status={
                display?.hasFinalQc && display.qcComplete
                  ? display.finalQcCompleted
                    ? "qc_completed_final_qc_completed"
                    : "qc_completed_final_qc"
                  : display?.qcComplete
                    ? "qc_completed"
                    : order.status
              }
            />
            <span className="text-muted">{statusLabel}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <PriorityToggle
            size="sm"
            checked={!!order.isPriority}
            disabled={savingPriority}
            label="Priority"
            className="w-fit"
            onChange={(checked) => void handlePriorityChange(checked)}
          />
          <DeleteOrderButton
            orderId={order.id}
            folderName={order.folderName}
            onDeleted={() => onDeleted(order.id)}
          />
        </div>
      </div>

      <div className="mt-2 w-full">
        <div className="mb-1 flex justify-between text-xs text-muted-foreground">
          <span>Progress</span>
          <span>{qcProgress}%</span>
        </div>
        <ProgressBar value={qcProgress} />
      </div>

      <div className="mt-4 grid gap-3 border-t border-border/60 pt-4 sm:grid-cols-2">
        <div className="flex min-h-[11rem] flex-col rounded-lg border border-border/60 bg-background/50 p-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
            Designers
          </span>
          <div className="mt-1.5 flex-1 min-h-[3rem]">
            {order.assignedDesigners.length === 0 ? (
              <p className="text-xs text-muted-foreground">None assigned</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {order.assignedDesigners.map((d) => (
                  <DesignerTag
                    key={d.id}
                    name={d.designerName}
                    onRemove={() => onRemoveAssignment(order.id, d.id, "designer")}
                  />
                ))}
              </div>
            )}
          </div>
          <EmployeeAssignDropdown
            className="mt-3"
            employees={designerOptions}
            assignedNames={order.assignedDesigners.map((d) => d.designerName)}
            placeholder="Search or select designer"
            onAssign={(assignmentNames) => onAssign(order.id, assignmentNames)}
          />
        </div>

        <div className="flex min-h-[11rem] flex-col rounded-lg border border-border/60 bg-background/50 p-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
            QC
          </span>
          <div className="mt-1.5 flex-1 min-h-[3rem]">
            {order.assignedQcs.length === 0 ? (
              <p className="text-xs text-muted-foreground">None assigned</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {order.assignedQcs.map((q) => (
                  <DesignerTag
                    key={q.id}
                    name={q.qcName}
                    onRemove={() => onRemoveAssignment(order.id, q.id, "qc")}
                  />
                ))}
              </div>
            )}
          </div>
          <EmployeeAssignDropdown
            className="mt-3"
            employees={qcOptions}
            assignedNames={order.assignedQcs.map((q) => q.qcName)}
            placeholder="Search or select QC"
            onAssign={(assignmentNames) => onAssign(order.id, assignmentNames, "qc")}
          />
        </div>
      </div>
    </div>
  );
}

export function RegisteredOrdersSection({ refreshKey = 0 }: { refreshKey?: number }) {
  const [mainOrders, setMainOrders] = useState<MainOrder[]>([]);
  const [loadWarning, setLoadWarning] = useState("");
  const [designerOptions, setDesignerOptions] = useState<TeamAssignmentEmployee[]>([]);
  const [qcOptions, setQcOptions] = useState<TeamAssignmentEmployee[]>([]);

  const fetchOrders = useCallback(async () => {
    const result = await clientFetchJson<{ mainOrders?: MainOrder[] }>(
      "/api/orders?shape=main-orders&view=registered"
    );
    if (result.ok) {
      setMainOrders(result.data.mainOrders ?? []);
      setLoadWarning("");
    } else {
      setLoadWarning(result.error);
    }
  }, []);

  const loadOrdersWithSync = useCallback(
    async (orderId?: string) => {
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
    },
    [fetchOrders]
  );

  useEffect(() => {
    async function loadEmployeeOptions() {
      const [designerResult, qcResult] = await Promise.all([
        clientFetchJson<{ employees?: TeamAssignmentEmployee[] }>("/api/employees?role=designer"),
        clientFetchJson<{ employees?: TeamAssignmentEmployee[] }>("/api/employees?role=qc"),
      ]);
      if (designerResult.ok) setDesignerOptions(designerResult.data.employees ?? []);
      if (qcResult.ok) setQcOptions(qcResult.data.employees ?? []);
    }

    void loadEmployeeOptions();
  }, []);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders, refreshKey]);

  useRealtime(fetchOrders);

  const handleOrderDeleted = useCallback(
    (orderId: string) => {
      // Drop the category immediately so a slow/failed full reconcile cannot leave
      // a deleted order visible. fetchOrders confirms server state.
      setMainOrders((current) =>
        current
          .map((main) => {
            const categories = main.categories.filter((category) => category.id !== orderId);
            if (categories.length === main.categories.length) return main;
            if (categories.length === 0) return null;
            return { ...main, categories };
          })
          .filter((main): main is MainOrder => main != null)
      );
      void fetchOrders();
    },
    [fetchOrders]
  );

  async function setOrderPriority(orderId: string, nextPriority: boolean) {
    const result = await clientFetchJson(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_priority", isPriority: nextPriority }),
    });
    if (!result.ok) {
      setLoadWarning(result.error);
      return;
    }
    await loadOrdersWithSync();
  }

  async function removeAssignment(
    orderId: string,
    assignmentId: string,
    assignmentType: "designer" | "qc" = "designer"
  ) {
    const res = await fetch(`/api/orders/${orderId}/assignments`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId, assignmentType }),
    });
    if (res.ok) await loadOrdersWithSync(orderId);
  }

  async function assignToExisting(
    orderId: string,
    names: string[],
    assignmentType: "designer" | "qc" = "designer"
  ) {
    await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        assignmentType === "qc"
          ? { existingOrderId: orderId, qcNames: names }
          : { existingOrderId: orderId, designerNames: names }
      ),
    });
    await loadOrdersWithSync(orderId);
  }

  async function markMainReadyToUpload(mainOrderId: string) {
    const isOrphan = mainOrderId.startsWith("orphan-");
    const endpoint = isOrphan
      ? `/api/orders/${mainOrderId.slice("orphan-".length)}`
      : `/api/main-orders/${mainOrderId}`;
    const result = await clientFetchJson(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ready_to_upload" }),
    });
    if (!result.ok) {
      setLoadWarning(result.error);
      return;
    }
    await loadOrdersWithSync();
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>Registered Orders</CardTitle>
      </CardHeader>
      {loadWarning && (
        <p className="text-warning text-xs px-5 -mt-2 mb-2">Could not refresh: {loadWarning}</p>
      )}
      {mainOrders.length === 0 ? (
        <EmptyState message="No orders registered yet" />
      ) : (
        <div className="space-y-4">
          {mainOrders.map((main) => (
            <MainOrderPanel
              key={main.id}
              mainOrder={main}
              designerOptions={designerOptions}
              qcOptions={qcOptions}
              onAssign={assignToExisting}
              onRemoveAssignment={removeAssignment}
              onReadyToUpload={markMainReadyToUpload}
              onPriorityChange={setOrderPriority}
              onDeleted={handleOrderDeleted}
            />
          ))}
        </div>
      )}
    </Card>
  );
}
